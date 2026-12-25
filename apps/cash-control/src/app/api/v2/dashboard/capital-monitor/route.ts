import { NextResponse } from "next/server";
import { getAuthenticatedOwner } from "@/lib/api-v2/server/auth";
import { getV2LocalPool } from "@/lib/api-v2/server/db";
import type {
  CapitalMonitorData,
  CapitalMonitorPoint,
  CapitalMonitorPointStatus,
  V2ApiResponse,
} from "@/lib/api-v2/types";

export const dynamic = "force-dynamic";

function formatSignedPesosShort(cents: number): string {
  const abs = (Math.abs(cents) / 100).toLocaleString("es-MX", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return cents >= 0 ? `+$${abs}` : `-$${abs}`;
}

function resolveCategoryLabel(row: {
  entry_type: string;
  source_entity: string;
  op_type: string | null;
  op_status: string | null;
  adm_category: string | null;
  other_direction: string | null;
  concept: string | null;
}): string {
  if (
    row.source_entity === "operations" ||
    row.entry_type === "customer_operation"
  ) {
    if (row.source_entity === "pending_withdrawal_deliveries") {
      return "Entrega de retiro";
    }
    if (row.op_type === "deposit") return "Depósito";
    if (row.op_type === "withdrawal") {
      return row.op_status === "pending_cash_delivery"
        ? "Retiro pendiente"
        : "Retiro";
    }
    return "Operación de cliente";
  }

  if (row.entry_type === "operation_correction") {
    return "Corrección de operación";
  }

  if (row.entry_type === "other_movement") {
    if (row.source_entity === "other_movement_reversals") {
      return "Reversión de Otro";
    }
    if (row.other_direction === "bank_in_cash_out") {
      return "Otro · Cobro tienda";
    }
    if (row.other_direction === "bank_out_cash_in") {
      return "Otro · Pago tienda";
    }
    return row.other_direction === "expense"
      ? "Otro · Egreso"
      : "Otro · Ingreso";
  }

  if (row.entry_type === "administrative_movement") {
    switch (row.adm_category) {
      case "funding_in":
        return "Fondeo";
      case "expense_out":
        return "Gasto operativo";
      case "transfer_internal":
        return "Traslado interno";
      case "owner_capital_injection":
        return "Aportación de capital";
      case "owner_drawing_withdrawal":
        return "Retiro del dueño";
      case "reconciliation_adjustment":
        return "Ajuste de conciliación";
      default:
        return "Fondo del negocio";
    }
  }

  if (row.entry_type === "cut_reconciliation") {
    return "Ajuste de corte de caja";
  }

  if (row.entry_type === "incidence_resolution") {
    return "Resolución de incidencia";
  }

  return row.concept || "Movimiento";
}

export async function GET(
  request: Request,
): Promise<NextResponse<V2ApiResponse<CapitalMonitorData>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message: "No autenticado. Inicia sesión para consultar el monitor.",
        },
        { status: 401 },
      );
    }

    const pool = getV2LocalPool();
    const businessId = ownerSession.businessId;

    // 1. Obtener únicamente el turno abierto actual + saldos vivos y apartados
    const [openShiftRes, liveRes, pendingRes] = await Promise.all([
      pool.query(
        `
        SELECT id, folio, status, opened_at, closed_at
        FROM public.shifts
        WHERE business_id = $1 AND status = 'open'
        ORDER BY opened_at DESC
        LIMIT 1;
        `,
        [businessId],
      ),
      pool.query(
        `
        SELECT COALESCE(SUM(current_balance_cents), 0)::bigint AS live_total_cents
        FROM public.treasury_resources
        WHERE business_id = $1 AND is_active = true;
        `,
        [businessId],
      ),
      pool.query(
        `
        SELECT COALESCE(SUM(amount_cents), 0)::bigint AS reserved_cents
        FROM public.operations
        WHERE business_id = $1 AND status = 'pending_cash_delivery';
        `,
        [businessId],
      ),
    ]);

    const targetShift = openShiftRes.rows[0] ?? null;
    const liveGrossTotalCents = Number(liveRes.rows[0]?.live_total_cents ?? 0);
    const pendingReservedCents = Number(
      pendingRes.rows[0]?.reserved_cents ?? 0,
    );
    // Dinero propio real del negocio en operación (descontando sobres de retiros pendientes por entregar)
    const liveOwnedTotalCents = liveGrossTotalCents - pendingReservedCents;

    if (!targetShift) {
      return NextResponse.json(
        {
          ok: true,
          data: {
            shift: null,
            openingTotalCents: liveOwnedTotalCents,
            adjustedBaseCents: liveOwnedTotalCents,
            capitalAdjustmentsCents: 0,
            currentTotalCents: liveOwnedTotalCents,
            liveTotalCents: liveOwnedTotalCents,
            netVariationCents: 0,
            operationalNetCents: 0,
            breakdown: {
              commissionsCents: 0,
              inflowsCents: 0,
              ownerDrawingsCents: 0,
              expensesCents: 0,
              lossesCents: 0,
              outflowsCents: 0,
            },
            postCutOwnerDrawingsCents: 0,
            postCutOwnerCapitalCents: 0,
            points: [],
            alertEvents: [],
          },
        },
        { status: 200 },
      );
    }

    // 2. Cargar los asientos del turno abierto en orden cronológico exacto (entry_number ASC)
    const entriesQuery = `
      SELECT
        je.id,
        je.entry_number,
        je.entry_type,
        je.source_entity,
        je.source_id,
        je.concept,
        je.occurred_at,
        COALESCE(bm.full_name, 'Operador') AS actor_name,
        COALESCE(fl_agg.fin_delta_cents, 0)::bigint AS fin_delta_cents,
        COALESCE(fl_agg.fin_count, 0)::int AS fin_count,
        COALESCE(el_agg.pending_clearing_delta_cents, 0)::bigint AS pending_clearing_delta_cents,
        COALESCE(el_agg.comm_rev_cents, 0)::bigint AS comm_rev_cents,
        op.folio AS op_folio,
        op.type AS op_type,
        op.status AS op_status,
        am.folio AS adm_folio,
        am.category AS adm_category,
        am.notes AS adm_notes,
        om.folio AS other_folio,
        om.direction AS other_direction,
        om.reason AS other_reason,
        ct.folio AS cut_folio
      FROM public.journal_entries je
      LEFT JOIN public.business_members bm ON bm.id = je.operator_member_id
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*)::int AS fin_count,
          COALESCE(SUM(CASE WHEN fl.direction = 'INFLOW' THEN fl.amount_cents ELSE -fl.amount_cents END), 0)::bigint AS fin_delta_cents
        FROM public.financial_ledger_entries fl
        WHERE fl.journal_entry_id = je.id
      ) fl_agg ON true
      LEFT JOIN LATERAL (
        SELECT
          COALESCE(SUM(CASE WHEN coa.code = 'CLEARING_PENDING_WITHDRAWALS' THEN -el.signed_amount_cents ELSE 0 END), 0)::bigint AS pending_clearing_delta_cents,
          COALESCE(SUM(CASE WHEN coa.type = 'revenue' THEN -el.signed_amount_cents ELSE 0 END), 0)::bigint AS comm_rev_cents
        FROM public.economic_ledger_entries el
        JOIN public.chart_of_accounts coa ON coa.id = el.account_id
        WHERE el.journal_entry_id = je.id
      ) el_agg ON true
      LEFT JOIN public.operations op
        ON je.source_entity = 'operations' AND op.id = je.source_id
      LEFT JOIN public.administrative_movements am
        ON je.source_entity = 'administrative_movements' AND am.id = je.source_id
      LEFT JOIN public.other_movements om
        ON je.source_entity IN ('other_movements', 'other_movement_reversals') AND om.id = je.source_id
      LEFT JOIN public.cuts ct
        ON je.source_entity = 'cuts' AND ct.id = je.source_id
      WHERE je.business_id = $1
        AND (
          je.shift_id = $2
          OR (je.shift_id IS NULL AND je.created_at >= $3)
        )
      ORDER BY je.entry_number ASC;
    `;

    const entriesRes = await pool.query(entriesQuery, [
      businessId,
      targetShift.id,
      targetShift.opened_at,
    ]);
    const rawEntries = entriesRes.rows;

    const postCutOwnerDrawingsCents = 0;
    const postCutOwnerCapitalCents = 0;

    // 4. Construir la serie cronológica exacta del turno, consolidando pares de corrección (reversión + reemplazo)
    const rawFinancialEntries = rawEntries.filter(
      (r) => Number(r.fin_count ?? 0) > 0,
    );

    type ConsolidatedEntry = (typeof rawFinancialEntries)[number];
    const filteredEntries: ConsolidatedEntry[] = [];
    const correctionIndexBySourceId = new Map<string, number>();

    for (const row of rawFinancialEntries) {
      if (
        row.entry_type === "operation_correction" &&
        row.source_entity === "operation_corrections" &&
        row.source_id
      ) {
        const existingIdx = correctionIndexBySourceId.get(row.source_id);
        if (existingIdx !== undefined) {
          const prev = filteredEntries[existingIdx];
          filteredEntries[existingIdx] = {
            ...prev,
            occurred_at: row.occurred_at,
            fin_delta_cents:
              Number(prev.fin_delta_cents ?? 0) +
              Number(row.fin_delta_cents ?? 0),
            pending_clearing_delta_cents:
              Number(prev.pending_clearing_delta_cents ?? 0) +
              Number(row.pending_clearing_delta_cents ?? 0),
            comm_rev_cents:
              Number(prev.comm_rev_cents ?? 0) +
              Number(row.comm_rev_cents ?? 0),
          };
          continue;
        }
        correctionIndexBySourceId.set(row.source_id, filteredEntries.length);
      }
      filteredEntries.push({ ...row });
    }

    const totalShiftEffectiveDeltaCents = filteredEntries.reduce(
      (sum, r) =>
        sum +
        (Number(r.fin_delta_cents ?? 0) -
          Number(r.pending_clearing_delta_cents ?? 0)),
      0,
    );

    const currentTotalCents = liveOwnedTotalCents;
    const openingTotalCents = currentTotalCents - totalShiftEffectiveDeltaCents;

    let runningBalanceCents = openingTotalCents;
    let runningOperationalNetCents = 0;
    let capitalAdjustmentsCents = 0;
    let commissionsCents = 0;
    let inflowsCents = 0;
    let ownerDrawingsCents = 0;
    let expensesCents = 0;
    let lossesCents = 0;
    let outflowsCents = 0;

    const points: CapitalMonitorPoint[] = [
      {
        id: `opening-${targetShift.id}`,
        occurredAt: new Date(targetShift.opened_at).toISOString(),
        folio: targetShift.folio,
        categoryLabel: "Apertura del turno",
        detail: "Punto de partida ($0.00 de resultado operativo)",
        actorName: "Sistema",
        deltaCents: 0,
        balanceAfterCents: openingTotalCents,
        operationalDeltaCents: 0,
        operationalBalanceAfterCents: 0,
        status: "opening",
      },
    ];

    for (const row of filteredEntries) {
      const finDelta = Number(row.fin_delta_cents ?? 0);
      const pendingClearingDelta = Number(
        row.pending_clearing_delta_cents ?? 0,
      );
      const deltaCents = finDelta - pendingClearingDelta;
      runningBalanceCents += deltaCents;

      const commRev = Number(row.comm_rev_cents ?? 0);
      if (commRev !== 0) {
        commissionsCents += commRev;
      }

      const isCustomerOp =
        row.entry_type === "customer_operation" &&
        row.source_entity !== "pending_withdrawal_deliveries" &&
        row.op_status !== "pending_cash_delivery";
      const isPendingRegistration =
        row.entry_type === "customer_operation" &&
        row.op_status === "pending_cash_delivery" &&
        pendingClearingDelta > 0;
      const isPendingDelivery =
        row.source_entity === "pending_withdrawal_deliveries" ||
        (row.entry_type === "customer_operation" && pendingClearingDelta < 0);
      const isInternalTransfer =
        row.entry_type === "administrative_movement" &&
        row.adm_category === "transfer_internal";
      const isCapitalFlow =
        row.entry_type === "administrative_movement" &&
        (row.adm_category === "funding_in" ||
          row.adm_category === "owner_capital_injection" ||
          row.adm_category === "owner_drawing_withdrawal");
      const isOtherReversal = row.source_entity === "other_movement_reversals";
      const isOperationalExpense =
        (row.entry_type === "administrative_movement" &&
          row.adm_category === "expense_out") ||
        (row.entry_type === "other_movement" &&
          !isOtherReversal &&
          row.other_direction === "expense");
      const isCorrection = row.entry_type === "operation_correction";
      const isOtherExchange =
        row.entry_type === "other_movement" &&
        (row.other_direction === "bank_in_cash_out" ||
          row.other_direction === "bank_out_cash_in");

      // Movimientos patrimoniales (fondeos, aportaciones y retiros del dueño) ajustan el piso,
      // pero NO representan ganancia ni pérdida operativa del turno.
      let operationalDeltaCents = 0;
      if (isCapitalFlow) {
        capitalAdjustmentsCents += deltaCents;
        if (deltaCents > 0) {
          inflowsCents += deltaCents;
        } else if (deltaCents < 0) {
          ownerDrawingsCents += Math.abs(deltaCents);
        }
      } else {
        operationalDeltaCents = deltaCents;
        runningOperationalNetCents += operationalDeltaCents;

        if (operationalDeltaCents > 0 && commRev === 0) {
          inflowsCents += operationalDeltaCents;
        } else if (operationalDeltaCents < 0) {
          outflowsCents += Math.abs(operationalDeltaCents);
          if (isOtherReversal) {
            // Reversión contable de un "Otro · Ingreso": corrige el saldo sin contabilizarse como pérdida
          } else if (isOperationalExpense) {
            expensesCents += Math.abs(operationalDeltaCents);
          } else {
            lossesCents += Math.abs(operationalDeltaCents);
          }
        }
      }

      let status: CapitalMonitorPointStatus;
      if (isCapitalFlow) {
        status = "capital_flow";
      } else if (isOtherReversal) {
        status = "neutral";
      } else if (operationalDeltaCents < 0) {
        status = isOperationalExpense ? "expense" : "drop";
      } else if (operationalDeltaCents > 0) {
        status = "growth";
      } else if (
        isInternalTransfer ||
        isPendingRegistration ||
        isPendingDelivery ||
        isOtherExchange ||
        isCorrection
      ) {
        status = "neutral";
      } else if (isCustomerOp) {
        // Operación de cliente completada sin comisión ($0.00 de ganancia)
        status = "flat_warning";
      } else {
        status = "neutral";
      }

      const folio =
        row.op_folio ||
        row.adm_folio ||
        row.other_folio ||
        row.cut_folio ||
        `#${row.entry_number}`;

      let detail: string | null = row.adm_notes || row.other_reason || null;
      if (!detail) {
        if (isCapitalFlow) {
          detail =
            deltaCents >= 0
              ? `Ajusta el piso de capital (${formatSignedPesosShort(deltaCents)}); no altera la ganancia`
              : `Retiro patrimonial (${formatSignedPesosShort(deltaCents)}); no cuenta como pérdida`;
        } else if (isInternalTransfer) {
          detail = "Reubicación entre Caja 1, Caja 2 o Bancos (sin pérdida)";
        } else if (isOtherExchange) {
          detail = "Intercambio equivalente entre banco y caja (sin pérdida)";
        } else if (isPendingDelivery && operationalDeltaCents === 0) {
          detail = "Entrega de efectivo apartado (comisión ya registrada)";
        } else if (isCorrection) {
          detail =
            operationalDeltaCents === 0
              ? "Corrección sin impacto en comisión ($0.00)"
              : `Ajuste neto por corrección (${formatSignedPesosShort(operationalDeltaCents)})`;
        } else if (status === "flat_warning") {
          detail = "Operación registrada sin comisión ($0.00 de crecimiento)";
        } else if (row.op_type === "withdrawal" && operationalDeltaCents > 0) {
          detail = `Banco sube, efectivo sale · Comisión ${formatSignedPesosShort(operationalDeltaCents)}`;
        } else if (row.op_type === "deposit" && operationalDeltaCents > 0) {
          detail = `Efectivo entra, banco sale · Comisión ${formatSignedPesosShort(operationalDeltaCents)}`;
        }
      }

      points.push({
        id: row.id,
        occurredAt: new Date(row.occurred_at).toISOString(),
        folio,
        categoryLabel: resolveCategoryLabel(row),
        detail,
        actorName: row.actor_name || "Operador",
        deltaCents,
        balanceAfterCents: runningBalanceCents,
        operationalDeltaCents,
        operationalBalanceAfterCents: runningOperationalNetCents,
        status,
      });
    }

    const adjustedBaseCents = openingTotalCents + capitalAdjustmentsCents;
    const operationalNetCents = currentTotalCents - adjustedBaseCents;

    const alertEvents = points.filter(
      (p) =>
        p.status === "drop" ||
        p.status === "expense" ||
        p.status === "flat_warning",
    );

    return NextResponse.json(
      {
        ok: true,
        data: {
          shift: {
            id: targetShift.id,
            folio: targetShift.folio,
            status: targetShift.status === "open" ? "open" : "closed",
            openedAt: new Date(targetShift.opened_at).toISOString(),
            closedAt: targetShift.closed_at
              ? new Date(targetShift.closed_at).toISOString()
              : null,
          },
          openingTotalCents,
          adjustedBaseCents,
          capitalAdjustmentsCents,
          currentTotalCents,
          liveTotalCents: liveOwnedTotalCents,
          netVariationCents: currentTotalCents - openingTotalCents,
          operationalNetCents,
          breakdown: {
            commissionsCents,
            inflowsCents,
            ownerDrawingsCents,
            expensesCents,
            lossesCents,
            outflowsCents,
          },
          postCutOwnerDrawingsCents,
          postCutOwnerCapitalCents,
          points,
          alertEvents,
        },
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Error consultando el monitor de capital del turno.",
      },
      { status: 500 },
    );
  }
}
