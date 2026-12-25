import { NextResponse } from "next/server";
import { getAuthenticatedOwner } from "@/lib/api-v2/server/auth";
import { getV2LocalPool } from "@/lib/api-v2/server/db";
import type {
  ShiftBankMovement,
  ShiftBankMovementsData,
  V2ApiResponse,
} from "@/lib/api-v2/types";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
): Promise<NextResponse<V2ApiResponse<ShiftBankMovementsData>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Se requiere una sesión válida para consultar movimientos bancarios.",
        },
        { status: 401 },
      );
    }

    const { searchParams } = new URL(request.url);
    const shiftId = searchParams.get("shiftId");
    const resourceId = searchParams.get("resourceId");

    if (
      !shiftId ||
      !UUID_REGEX.test(shiftId) ||
      !resourceId ||
      !UUID_REGEX.test(resourceId)
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "shiftId y resourceId deben ser UUIDs válidos.",
        },
        { status: 400 },
      );
    }

    const pool = getV2LocalPool();

    // 0. Verificar que el turno pertenezca a la empresa autenticada
    const shiftRes = await pool.query(
      `
      SELECT id
      FROM public.shifts
      WHERE id = $1 AND business_id = $2
      LIMIT 1;
    `,
      [shiftId, ownerSession.businessId],
    );

    if (shiftRes.rows.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          code: "SHIFT_NOT_FOUND",
          message: "El turno solicitado no existe o no pertenece a tu empresa.",
        },
        { status: 404 },
      );
    }

    // 1. Obtener la cuenta bancaria de tesorería perteneciente a la empresa
    const resourceRes = await pool.query(
      `
      SELECT id, code, name, type, current_balance_cents
      FROM public.treasury_resources
      WHERE id = $1 AND business_id = $2 AND is_active = true
      LIMIT 1;
    `,
      [resourceId, ownerSession.businessId],
    );

    if (resourceRes.rows.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          code: "RESOURCE_NOT_FOUND",
          message: "La cuenta bancaria solicitada no existe o está inactiva.",
        },
        { status: 404 },
      );
    }

    const resource = resourceRes.rows[0];

    // 2. Obtener movimientos en el ledger financiero para este turno y recurso
    const movementsRes = await pool.query(
      `
      SELECT 
        fle.id,
        fle.entry_sequence,
        fle.created_at,
        fle.direction,
        fle.amount_cents,
        fle.signed_amount_cents,
        fle.balance_after_cents,
        je.concept,
        je.entry_type,
        je.source_entity,
        op.id as operation_id,
        op.folio as operation_folio,
        op.type as operation_type,
        op.status as operation_status,
        op.amount_cents as operation_amount_cents,
        op.commission_cents as operation_commission_cents,
        op.customer_account_ref,
        op.source_resource_id,
        op.destination_resource_id,
        op.commission_snapshot,
        op.sender_name,
        op.receiver_name,
        op.bank_folio,
        oc.id as correction_id,
        om.id as other_movement_id,
        om.folio as other_movement_folio,
        om.direction as other_movement_direction,
        om.status as other_movement_status,
        om.amount_cents as other_movement_amount_cents,
        om.reason as other_movement_reason,
        om.reference as other_movement_reference,
        (om.status = 'edited') as other_movement_is_edited,
        am.id as admin_movement_id,
        am.folio as admin_movement_folio,
        am.category as admin_movement_category,
        am.notes as admin_movement_notes,
        am.amount_cents as admin_movement_amount_cents,
        am_orig.name as admin_origin_name,
        am_dst.name as admin_destination_name,
        bm.full_name as operator_name
      FROM public.financial_ledger_entries fle
      JOIN public.journal_entries je ON je.id = fle.journal_entry_id
      LEFT JOIN public.operations op
        ON je.source_entity = 'operations' AND op.id = je.source_id
      LEFT JOIN public.operation_corrections oc
        ON oc.original_operation_id = op.id
      LEFT JOIN public.other_movements om
        ON je.source_entity IN ('other_movements', 'other_movement_reversals')
        AND om.id = je.source_id
      LEFT JOIN public.administrative_movements am
        ON je.source_entity = 'administrative_movements'
        AND am.id = je.source_id
      LEFT JOIN public.treasury_resources am_orig
        ON am_orig.id = am.origin_resource_id AND am_orig.business_id = am.business_id
      LEFT JOIN public.treasury_resources am_dst
        ON am_dst.id = am.destination_resource_id AND am_dst.business_id = am.business_id
      LEFT JOIN public.business_members bm ON bm.id = je.operator_member_id
      WHERE je.shift_id = $1 AND fle.resource_id = $2
      ORDER BY fle.entry_sequence ASC;
    `,
      [shiftId, resourceId],
    );

    const rows = movementsRes.rows;

    // 3. Determinar saldo inicial de la cuenta en el periodo del turno
    let openingBalanceCents = Number(resource.current_balance_cents);
    if (rows.length > 0) {
      const first = rows[0];
      const amt = Number(first.amount_cents);
      const after = Number(first.balance_after_cents);
      // Si la primera entrada fue OUTFLOW (salida), el saldo antes era after + amt
      // Si fue INFLOW (entrada), el saldo antes era after - amt
      openingBalanceCents =
        first.direction === "OUTFLOW" ? after + amt : after - amt;
    }

    const currentBalanceCents = Number(resource.current_balance_cents);

    const movements: ShiftBankMovement[] = rows.map((m) => {
      const amtCents = Number(m.amount_cents);
      const balAfterCents = Number(m.balance_after_cents);
      const rawCommMode = m.commission_snapshot?.commission_mode;
      const commissionMode =
        rawCommMode === "deposited" ||
        rawCommMode === "cash" ||
        rawCommMode === "deducted"
          ? rawCommMode
          : null;

      const isOtherMovement = Boolean(m.other_movement_id);
      const isOtherReversal =
        isOtherMovement && m.source_entity === "other_movement_reversals";
      const isAdminMovement = Boolean(m.admin_movement_id);

      const isReversal =
        isOtherReversal ||
        m.entry_type === "operation_correction" ||
        (typeof m.operation_folio === "string" &&
          m.operation_folio.startsWith("REV-"));

      const adminCategoryLabels: Record<string, string> = {
        funding_in: "Fondeo",
        expense_out: "Gasto operativo",
        transfer_internal: "Traslado interno",
        owner_capital_injection: "Aportación de capital",
        owner_drawing_withdrawal: "Retiro del dueño",
        reconciliation_adjustment: "Ajuste de conciliación",
      };

      const resolvedFolio = isOtherMovement
        ? isOtherReversal
          ? `REV-${m.other_movement_folio}`
          : m.other_movement_folio
        : isAdminMovement
          ? m.admin_movement_folio || `MOV-${m.entry_sequence}`
          : m.operation_folio || `MOV-${m.entry_sequence}`;

      const resolvedType = isOtherMovement
        ? m.other_movement_direction === "bank_in_cash_out"
          ? "other_bank_in_cash_out"
          : m.other_movement_direction === "bank_out_cash_in"
            ? "other_bank_out_cash_in"
            : m.other_movement_direction === "income"
              ? "other_income"
              : "other_expense"
        : isAdminMovement
          ? m.admin_movement_category === "transfer_internal"
            ? "fondo_transferencia"
            : m.direction === "INFLOW"
              ? "fondo_ingreso"
              : "fondo_egreso"
          : m.operation_type ||
            (m.direction === "INFLOW" ? "retiro" : "deposito");

      const adminConcept = (() => {
        if (!isAdminMovement) return null;
        const catLabel =
          adminCategoryLabels[String(m.admin_movement_category || "")] ||
          "Fondo del negocio";
        const notes =
          typeof m.admin_movement_notes === "string"
            ? m.admin_movement_notes.trim()
            : "";
        if (
          m.admin_movement_category === "transfer_internal" &&
          m.admin_origin_name &&
          m.admin_destination_name
        ) {
          const routeLabel = `${catLabel}: ${m.admin_origin_name} → ${m.admin_destination_name}`;
          return notes ? `${routeLabel} · ${notes}` : routeLabel;
        }
        return notes ? `${catLabel} · ${notes}` : catLabel;
      })();

      const resolvedConcept = isOtherMovement
        ? isOtherReversal
          ? m.concept || `Reversión · ${m.other_movement_reason}`
          : m.other_movement_reason || m.concept || "Movimiento en Otros"
        : isAdminMovement
          ? adminConcept || "Fondo del negocio"
          : m.concept || "Movimiento bancario";

      return {
        id: m.id,
        entrySequence: Number(m.entry_sequence),
        createdAt:
          m.created_at instanceof Date
            ? m.created_at.toISOString()
            : String(m.created_at),
        direction: m.direction,
        amountCents: amtCents,
        amountPesos: amtCents / 100,
        signedAmountCents: Number(m.signed_amount_cents),
        balanceAfterCents: balAfterCents,
        balanceAfterPesos: balAfterCents / 100,
        concept: resolvedConcept,
        entryType: m.entry_type || "customer_operation",
        operatorName: m.operator_name || "Operador en turno",
        operationId:
          isOtherMovement || isAdminMovement ? null : m.operation_id || null,
        operationFolio: resolvedFolio,
        operationType: resolvedType,
        operationStatus: isOtherMovement
          ? m.other_movement_status || null
          : isAdminMovement
            ? "completed"
            : m.operation_status || null,
        operationAmountCents: isOtherMovement
          ? m.other_movement_amount_cents != null
            ? Number(m.other_movement_amount_cents)
            : amtCents
          : isAdminMovement
            ? m.admin_movement_amount_cents != null
              ? Number(m.admin_movement_amount_cents)
              : amtCents
            : m.operation_amount_cents != null
              ? Number(m.operation_amount_cents)
              : null,
        operationCommissionCents:
          isOtherMovement || isAdminMovement
            ? 0
            : m.operation_commission_cents != null
              ? Number(m.operation_commission_cents)
              : null,
        customerAccountRef: m.customer_account_ref || null,
        sourceResourceId: m.source_resource_id || null,
        destinationResourceId: m.destination_resource_id || null,
        commissionMode,
        isCorrected: isOtherMovement
          ? !isOtherReversal && Boolean(m.other_movement_is_edited)
          : Boolean(m.correction_id),
        isReversal,
        senderName: m.sender_name || null,
        receiverName: m.receiver_name || null,
        bankFolio: isOtherMovement
          ? m.other_movement_reference || null
          : m.bank_folio || null,
      };
    });

    const data: ShiftBankMovementsData = {
      bank: {
        id: resource.id,
        code: resource.code,
        name: resource.name,
        openingBalanceCents,
        openingBalancePesos: openingBalanceCents / 100,
        currentBalanceCents,
        currentBalancePesos: currentBalanceCents / 100,
      },
      movements,
    };

    return NextResponse.json(
      {
        ok: true as const,
        data,
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Error consultando movimientos bancarios del turno.";
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message,
      },
      { status: 500 },
    );
  }
}
