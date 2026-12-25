import { NextResponse } from "next/server";
import { requireOwnerOperator } from "@/lib/api-v2/server/auth";
import { getV2LocalPool } from "@/lib/api-v2/server/db";
import type {
  ReportChartBucketItem,
  ReportChartGranularity,
  ReportCutBankAuditItem,
  ReportCutBankAuditItemRow,
  ReportCutCashCountItem,
  ReportCutItem,
  ReportDailyBreakdownItem,
  ReportIncidenceItem,
  ReportIncidenceResolutionItem,
  ReportPeriodPreset,
  ReportRecentOperationItem,
  ReportsSummaryData,
  V2ApiResponse,
} from "@/lib/api-v2/types";

export const dynamic = "force-dynamic";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TZ = "America/Mexico_City";

const MONTH_SHORT_ES = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];

const WEEKDAY_SHORT_ES = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

function diffDaysInclusive(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.max(1, Math.round((t2 - t1) / 86_400_000) + 1);
}

function resolveChartGranularity(
  preset: ReportPeriodPreset,
  from: string,
  to: string,
): ReportChartGranularity {
  if (preset === "day" || from === to) return "hour";
  if (preset === "year") return "month";
  const days = diffDaysInclusive(from, to);
  if (days > 45) return "month";
  return "day";
}

function getTodayMexicoDateString(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

function addDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function getMondayOfWeek(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0=Sun, 1=Mon...
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(dateStr, diff);
}

function resolveDateRange(
  preset: ReportPeriodPreset,
  fromParam: string | null,
  toParam: string | null,
): { preset: ReportPeriodPreset; from: string; to: string; label: string } {
  const today = getTodayMexicoDateString();

  if (preset === "week") {
    const monday = getMondayOfWeek(today);
    return {
      preset: "week",
      from: monday,
      to: today,
      label: `Esta semana (${monday} a ${today})`,
    };
  }

  if (preset === "month") {
    const firstOfMonth = `${today.slice(0, 7)}-01`;
    return {
      preset: "month",
      from: firstOfMonth,
      to: today,
      label: `Este mes (${firstOfMonth} a ${today})`,
    };
  }

  if (preset === "year") {
    const yearStr = today.slice(0, 4);
    const firstOfYear = `${yearStr}-01-01`;
    return {
      preset: "year",
      from: firstOfYear,
      to: today,
      label: `Este año (${firstOfYear} a ${today})`,
    };
  }

  if (
    preset === "custom" &&
    fromParam &&
    toParam &&
    DATE_REGEX.test(fromParam) &&
    DATE_REGEX.test(toParam)
  ) {
    const from = fromParam <= toParam ? fromParam : toParam;
    const to = fromParam <= toParam ? toParam : fromParam;
    return {
      preset: "custom",
      from,
      to,
      label: from === to ? from : `${from} a ${to}`,
    };
  }

  return {
    preset: "day",
    from: today,
    to: today,
    label: `Hoy (${today})`,
  };
}

export async function GET(
  request: Request,
): Promise<NextResponse<V2ApiResponse<ReportsSummaryData>>> {
  try {
    const authCheck = await requireOwnerOperator(request);
    if (!authCheck.ok) {
      return authCheck.response as NextResponse<
        V2ApiResponse<ReportsSummaryData>
      >;
    }
    const ownerSession = authCheck.ownerSession;

    const url = new URL(request.url);
    const rawPreset = url.searchParams.get("preset") ?? "day";
    const preset: ReportPeriodPreset =
      rawPreset === "week" ||
      rawPreset === "month" ||
      rawPreset === "year" ||
      rawPreset === "custom"
        ? rawPreset
        : "day";

    const range = resolveDateRange(
      preset,
      url.searchParams.get("from"),
      url.searchParams.get("to"),
    );

    const chartGranularity = resolveChartGranularity(
      range.preset,
      range.from,
      range.to,
    );

    const businessId = ownerSession.businessId;
    const pool = getV2LocalPool();

    // Consultas en paralelo sobre PostgreSQL local V2
    const [
      econPeriodRes,
      opsPeriodRes,
      correctionsPeriodRes,
      dailyEconRes,
      dailyOpsRes,
      dailyCorrRes,
      incidencesRes,
      resolutionsRes,
      cutsRes,
      cashCountsRes,
      bankAuditsRes,
      bankAuditItemsRes,
      cutShiftsRes,
      cutCommissionsRes,
      recentOpsRes,
      defaultWsRes,
      hourlyEconRes,
      hourlyOpsRes,
      hourlyCorrRes,
      inOpResourcesRes,
      systemCumulativeEconRes,
      ownerDrawingsRes,
    ] = await Promise.all([
      // 1. P&L del periodo (separando comisiones, sobrantes confirmados, gastos operativos y pérdidas confirmadas)
      pool.query(
        `
        SELECT
          coa.code,
          coa.type,
          je.entry_type,
          SUM(ele.signed_amount_cents)::bigint AS net_signed_cents
        FROM public.economic_ledger_entries ele
        JOIN public.journal_entries je ON je.id = ele.journal_entry_id
        JOIN public.chart_of_accounts coa ON coa.id = ele.account_id
        WHERE ele.business_id = $1
          AND (je.occurred_at AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date
          AND coa.type IN ('revenue', 'expense')
        GROUP BY coa.code, coa.type, je.entry_type;
        `,
        [businessId, range.from, range.to],
      ),

      // 2. Resumen de operaciones del periodo (excluyendo reversiones internas)
      pool.query(
        `
        SELECT
          COUNT(*)::int AS total_count,
          COUNT(*) FILTER (WHERE type = 'deposit')::int AS deposits_count,
          COUNT(*) FILTER (WHERE type = 'withdrawal')::int AS withdrawals_count,
          COALESCE(SUM(amount_cents), 0)::bigint AS total_volume_cents,
          COALESCE(SUM(commission_cents), 0)::bigint AS total_commissions_cents
        FROM public.operations
        WHERE business_id = $1
          AND status = 'completed'
          AND (created_at AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date;
        `,
        [businessId, range.from, range.to],
      ),

      // 3. Operaciones editadas/corregidas en el periodo
      pool.query(
        `
        SELECT COUNT(*)::int AS edited_count
        FROM public.operation_corrections
        WHERE business_id = $1
          AND (created_at AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date;
        `,
        [businessId, range.from, range.to],
      ),

      // 4. Desglose diario económico
      pool.query(
        `
        SELECT
          TO_CHAR((je.occurred_at AT TIME ZONE '${TZ}')::date, 'YYYY-MM-DD') AS day_str,
          COALESCE(SUM(CASE WHEN coa.type = 'revenue' AND je.entry_type != 'incidence_resolution' THEN -ele.signed_amount_cents ELSE 0 END), 0)::bigint AS commissions_cents,
          COALESCE(SUM(CASE WHEN coa.type = 'revenue' AND je.entry_type = 'incidence_resolution' THEN -ele.signed_amount_cents ELSE 0 END), 0)::bigint AS confirmed_surplus_cents,
          COALESCE(SUM(CASE WHEN coa.type = 'expense' THEN ele.signed_amount_cents ELSE 0 END), 0)::bigint AS expenses_losses_cents
        FROM public.economic_ledger_entries ele
        JOIN public.journal_entries je ON je.id = ele.journal_entry_id
        JOIN public.chart_of_accounts coa ON coa.id = ele.account_id
        WHERE ele.business_id = $1
          AND (je.occurred_at AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date
          AND coa.type IN ('revenue', 'expense')
        GROUP BY 1
        ORDER BY 1 DESC;
        `,
        [businessId, range.from, range.to],
      ),

      // 5. Desglose diario de operaciones
      pool.query(
        `
        SELECT
          TO_CHAR((created_at AT TIME ZONE '${TZ}')::date, 'YYYY-MM-DD') AS day_str,
          COUNT(*)::int AS ops_count,
          COUNT(*) FILTER (WHERE type = 'deposit')::int AS deposits_count,
          COUNT(*) FILTER (WHERE type = 'withdrawal')::int AS withdrawals_count
        FROM public.operations
        WHERE business_id = $1
          AND status = 'completed'
          AND (created_at AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date
        GROUP BY 1
        ORDER BY 1 DESC;
        `,
        [businessId, range.from, range.to],
      ),

      // 6. Desglose diario de correcciones
      pool.query(
        `
        SELECT
          TO_CHAR((created_at AT TIME ZONE '${TZ}')::date, 'YYYY-MM-DD') AS day_str,
          COUNT(*)::int AS edited_count
        FROM public.operation_corrections
        WHERE business_id = $1
          AND (created_at AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date
        GROUP BY 1;
        `,
        [businessId, range.from, range.to],
      ),

      // 7. Incidencias (todas las abiertas/parciales + resueltas recientes)
      pool.query(
        `
        SELECT
          i.id,
          i.folio,
          i.type,
          i.direction,
          i.status,
          i.original_amount_cents,
          i.unresolved_amount_cents,
          i.origin_resource_id,
          tr.name AS resource_name,
          tr.type AS resource_type,
          i.origin_cut_id,
          c.folio AS origin_cut_folio,
          i.review_deadline,
          i.notes,
          i.created_at,
          i.closed_at
        FROM public.incidences i
        JOIN public.treasury_resources tr ON tr.id = i.origin_resource_id
        LEFT JOIN public.cuts c ON c.id = i.origin_cut_id
        WHERE i.business_id = $1
        ORDER BY
          CASE WHEN i.unresolved_amount_cents > 0 THEN 0 ELSE 1 END ASC,
          i.created_at DESC
        LIMIT 100;
        `,
        [businessId],
      ),

      // 8. Historial de resoluciones de incidencias
      pool.query(
        `
        SELECT
          ir.id,
          ir.incidence_id,
          ir.event_type,
          ir.amount_resolved_cents,
          ir.linked_operation_id,
          op.folio AS linked_operation_folio,
          bm.full_name AS actor_name,
          ir.notes,
          ir.created_at
        FROM public.incidence_resolutions ir
        LEFT JOIN public.operations op ON op.id = ir.linked_operation_id
        LEFT JOIN public.business_members bm ON bm.id = ir.actor_member_id
        WHERE ir.business_id = $1
        ORDER BY ir.created_at DESC
        LIMIT 250;
        `,
        [businessId],
      ),

      // 9. Cortes del periodo
      pool.query(
        `
        SELECT
          c.id,
          c.folio,
          c.status,
          c.started_at,
          c.closed_at,
          bm.full_name AS auditor_name,
          c.notes
        FROM public.cuts c
        LEFT JOIN public.business_members bm ON bm.id = c.auditor_member_id
        WHERE c.business_id = $1
          AND (COALESCE(c.closed_at, c.started_at) AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date
        ORDER BY COALESCE(c.closed_at, c.started_at) DESC
        LIMIT 60;
        `,
        [businessId, range.from, range.to],
      ),

      // 10. Conteos de efectivo de cortes del periodo
      pool.query(
        `
        SELECT
          ccc.cut_id,
          ccc.resource_id,
          tr.name AS resource_name,
          ccc.theoretical_balance_cents,
          ccc.counted_amount_cents,
          ccc.difference_cents,
          ccc.difference_type,
          ccc.notes
        FROM public.cut_cash_counts ccc
        JOIN public.cuts c ON c.id = ccc.cut_id
        JOIN public.treasury_resources tr ON tr.id = ccc.resource_id
        WHERE ccc.business_id = $1
          AND (COALESCE(c.closed_at, c.started_at) AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date
        ORDER BY tr.name ASC;
        `,
        [businessId, range.from, range.to],
      ),

      // 11. Auditorías bancarias de cortes del periodo
      pool.query(
        `
        SELECT
          ba.id,
          ba.cut_id,
          ba.resource_id,
          tr.name AS resource_name,
          tr.code AS resource_code,
          ba.theoretical_balance_cents,
          ba.observed_balance_cents,
          ba.difference_cents,
          ba.difference_type,
          ba.observations
        FROM public.bank_audits ba
        JOIN public.cuts c ON c.id = ba.cut_id
        JOIN public.treasury_resources tr ON tr.id = ba.resource_id
        WHERE ba.business_id = $1
          AND (COALESCE(c.closed_at, c.started_at) AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date
        ORDER BY tr.name ASC;
        `,
        [businessId, range.from, range.to],
      ),

      // 12. Movimientos bancarios auditados (bank_audit_items) del periodo
      pool.query(
        `
        SELECT
          bai.id,
          bai.bank_audit_id,
          bai.bank_movement_ref,
          TO_CHAR(bai.movement_date, 'YYYY-MM-DD') AS movement_date,
          bai.category,
          bai.amount_cents,
          bai.verdict,
          bai.notes
        FROM public.bank_audit_items bai
        JOIN public.bank_audits ba ON ba.id = bai.bank_audit_id
        JOIN public.cuts c ON c.id = ba.cut_id
        WHERE bai.business_id = $1
          AND (COALESCE(c.closed_at, c.started_at) AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date
        ORDER BY bai.created_at ASC;
        `,
        [businessId, range.from, range.to],
      ),

      // 13. Turnos vinculados a cortes del periodo
      pool.query(
        `
        SELECT
          cas.cut_id,
          s.folio AS shift_folio
        FROM public.cut_audited_shifts cas
        JOIN public.cuts c ON c.id = cas.cut_id
        JOIN public.shifts s ON s.id = cas.shift_id
        WHERE cas.business_id = $1
          AND (COALESCE(c.closed_at, c.started_at) AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date;
        `,
        [businessId, range.from, range.to],
      ),

      // 13b. Comisiones generadas por los turnos auditados en cada corte del periodo
      pool.query(
        `
        SELECT
          cas.cut_id,
          COALESCE(SUM(o.commission_cents), 0)::bigint AS total_commissions_cents,
          COALESCE(SUM(
            CASE
              WHEN o.type = 'withdrawal' AND COALESCE(o.commission_snapshot->>'commission_mode', '') = 'deposited'
                THEN 0
              ELSE o.commission_cents
            END
          ), 0)::bigint AS cash_commissions_cents,
          COALESCE(SUM(
            CASE
              WHEN o.type = 'withdrawal' AND COALESCE(o.commission_snapshot->>'commission_mode', '') = 'deposited'
                THEN o.commission_cents
              ELSE 0
            END
          ), 0)::bigint AS bank_commissions_cents,
          COALESCE(SUM(CASE WHEN o.type = 'deposit' THEN o.commission_cents ELSE 0 END), 0)::bigint AS deposit_commissions_cents,
          COALESCE(SUM(CASE WHEN o.type = 'withdrawal' THEN o.commission_cents ELSE 0 END), 0)::bigint AS withdrawal_commissions_cents,
          COUNT(o.id)::int AS operations_count
        FROM public.cut_audited_shifts cas
        JOIN public.cuts c ON c.id = cas.cut_id
        JOIN public.operations o
          ON o.shift_id = cas.shift_id
          AND o.business_id = cas.business_id
          AND o.status != 'cancelled'
        WHERE cas.business_id = $1
          AND (COALESCE(c.closed_at, c.started_at) AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date
        GROUP BY cas.cut_id;
        `,
        [businessId, range.from, range.to],
      ),

      // 14. Operaciones recientes para vincular en "Aclarar con operación"
      pool.query(
        `
        SELECT
          id,
          folio,
          type,
          status,
          amount_cents,
          commission_cents,
          sender_name,
          receiver_name,
          bank_folio,
          created_at
        FROM public.operations
        WHERE business_id = $1
          AND status = 'completed'
        ORDER BY created_at DESC
        LIMIT 60;
        `,
        [businessId],
      ),

      // 15. Estación por defecto de la empresa
      pool.query(
        `
        SELECT id
        FROM public.workstations
        WHERE business_id = $1 AND is_active = true
        ORDER BY created_at ASC
        LIMIT 1;
        `,
        [businessId],
      ),

      // 16. Desglose horario económico (solo cuando el rango es 1 día)
      chartGranularity === "hour"
        ? pool.query(
            `
            SELECT
              EXTRACT(HOUR FROM (je.occurred_at AT TIME ZONE '${TZ}'))::int AS hr,
              COALESCE(SUM(CASE WHEN coa.type = 'revenue' THEN -ele.signed_amount_cents ELSE 0 END), 0)::bigint AS revenue_cents,
              COALESCE(SUM(CASE WHEN coa.type = 'expense' THEN ele.signed_amount_cents ELSE 0 END), 0)::bigint AS expenses_losses_cents
            FROM public.economic_ledger_entries ele
            JOIN public.journal_entries je ON je.id = ele.journal_entry_id
            JOIN public.chart_of_accounts coa ON coa.id = ele.account_id
            WHERE ele.business_id = $1
              AND (je.occurred_at AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date
              AND coa.type IN ('revenue', 'expense')
            GROUP BY 1
            ORDER BY 1 ASC;
            `,
            [businessId, range.from, range.to],
          )
        : Promise.resolve({ rows: [] }),

      // 17. Desglose horario de operaciones (solo cuando el rango es 1 día)
      chartGranularity === "hour"
        ? pool.query(
            `
            SELECT
              EXTRACT(HOUR FROM (created_at AT TIME ZONE '${TZ}'))::int AS hr,
              COUNT(*)::int AS ops_count,
              COUNT(*) FILTER (WHERE type = 'deposit')::int AS deposits_count,
              COUNT(*) FILTER (WHERE type = 'withdrawal')::int AS withdrawals_count
            FROM public.operations
            WHERE business_id = $1
              AND status = 'completed'
              AND (created_at AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date
            GROUP BY 1
            ORDER BY 1 ASC;
            `,
            [businessId, range.from, range.to],
          )
        : Promise.resolve({ rows: [] }),

      // 18. Desglose horario de correcciones (solo cuando el rango es 1 día)
      chartGranularity === "hour"
        ? pool.query(
            `
            SELECT
              EXTRACT(HOUR FROM (created_at AT TIME ZONE '${TZ}'))::int AS hr,
              COUNT(*)::int AS edited_count
            FROM public.operation_corrections
            WHERE business_id = $1
              AND (created_at AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date
            GROUP BY 1
            ORDER BY 1 ASC;
            `,
            [businessId, range.from, range.to],
          )
        : Promise.resolve({ rows: [] }),

      // 19. Dinero actualmente en operación (Caja 1 + Caja 2 + Bancos activos)
      pool.query(
        `
        SELECT
          COALESCE(SUM(CASE WHEN type = 'cash_reserved_envelope' OR (type = 'cash_box' AND code <> 'CASH-RESERVE') THEN current_balance_cents ELSE 0 END), 0)::bigint AS cash1_cents,
          COALESCE(SUM(CASE WHEN type = 'cash_box' AND code = 'CASH-RESERVE' THEN current_balance_cents ELSE 0 END), 0)::bigint AS cash2_cents,
          COALESCE(SUM(CASE WHEN type IN ('cash_box', 'cash_reserved_envelope') THEN current_balance_cents ELSE 0 END), 0)::bigint AS cash_cents,
          COALESCE(SUM(CASE WHEN type = 'bank_account' THEN current_balance_cents ELSE 0 END), 0)::bigint AS banks_cents
        FROM public.treasury_resources
        WHERE business_id = $1 AND is_active = true;
        `,
        [businessId],
      ),

      // 20. Ganancia neta acumulada histórica en el sistema (todo el tiempo)
      pool.query(
        `
        SELECT
          COALESCE(SUM(CASE WHEN coa.type = 'revenue' THEN -ele.signed_amount_cents ELSE 0 END), 0)::bigint AS total_rev_cents,
          COALESCE(SUM(CASE WHEN coa.type = 'expense' THEN ele.signed_amount_cents ELSE 0 END), 0)::bigint AS total_exp_cents
        FROM public.economic_ledger_entries ele
        JOIN public.chart_of_accounts coa ON coa.id = ele.account_id
        WHERE ele.business_id = $1
          AND coa.type IN ('revenue', 'expense');
        `,
        [businessId],
      ),

      // 21. Total histórico de retiros de utilidades del dueño
      pool.query(
        `
        SELECT COALESCE(SUM(amount_cents), 0)::bigint AS total_drawings_cents
        FROM public.administrative_movements
        WHERE business_id = $1
          AND category = 'owner_drawing_withdrawal';
        `,
        [businessId],
      ),
    ]);

    // Calcular P&L del periodo
    let commissionsRevenueCents = 0;
    let confirmedSurplusCents = 0;
    let operationalExpensesCents = 0;
    let confirmedLossesCents = 0;

    for (const row of econPeriodRes.rows) {
      const signed = Number(row.net_signed_cents);
      if (row.type === "revenue") {
        // Ingresos son CREDIT (negativos en signed_amount_cents)
        const amount = -signed;
        if (row.entry_type === "incidence_resolution") {
          confirmedSurplusCents += amount;
        } else {
          commissionsRevenueCents += amount;
        }
      } else if (row.type === "expense") {
        // Gastos/Pérdidas son DEBIT (positivos en signed_amount_cents)
        if (
          row.code === "EXP_CONFIRMED_LOSS" ||
          row.entry_type === "incidence_resolution"
        ) {
          confirmedLossesCents += signed;
        } else {
          operationalExpensesCents += signed;
        }
      }
    }

    const netProfitCents =
      commissionsRevenueCents +
      confirmedSurplusCents -
      operationalExpensesCents -
      confirmedLossesCents;

    // Agrupar resoluciones por incidencia
    const resolutionsByInc = new Map<string, ReportIncidenceResolutionItem[]>();
    for (const r of resolutionsRes.rows) {
      const list = resolutionsByInc.get(r.incidence_id) ?? [];
      list.push({
        id: r.id,
        eventType: r.event_type,
        amountResolvedCents: Number(r.amount_resolved_cents),
        linkedOperationId: r.linked_operation_id ?? null,
        linkedOperationFolio: r.linked_operation_folio ?? null,
        actorName: r.actor_name ?? "Usuario",
        notes: r.notes ?? null,
        createdAt: new Date(r.created_at).toISOString(),
      });
      resolutionsByInc.set(r.incidence_id, list);
    }

    let pendingShortagesCents = 0;
    let pendingSurplusesCents = 0;
    let pendingIncidencesCount = 0;

    const incidencesByCut = new Map<
      string,
      ReportCutItem["originatedIncidences"]
    >();

    const incidences: ReportIncidenceItem[] = incidencesRes.rows.map((i) => {
      const unresolved = Number(i.unresolved_amount_cents);
      const original = Number(i.original_amount_cents);
      if (unresolved > 0) {
        pendingIncidencesCount++;
        if (i.direction === "shortage") pendingShortagesCents += unresolved;
        else pendingSurplusesCents += unresolved;
      }

      if (i.origin_cut_id) {
        const list = incidencesByCut.get(i.origin_cut_id) ?? [];
        list.push({
          id: i.id,
          folio: i.folio,
          direction: i.direction,
          originalAmountCents: original,
          unresolvedAmountCents: unresolved,
          status: i.status,
        });
        incidencesByCut.set(i.origin_cut_id, list);
      }

      return {
        id: i.id,
        folio: i.folio,
        type: i.type,
        direction: i.direction,
        status: i.status,
        originalAmountCents: original,
        unresolvedAmountCents: unresolved,
        resourceId: i.origin_resource_id,
        resourceName: i.resource_name,
        resourceType: i.resource_type,
        originCutId: i.origin_cut_id ?? null,
        originCutFolio: i.origin_cut_folio ?? null,
        reviewDeadline: i.review_deadline
          ? new Date(i.review_deadline).toISOString()
          : null,
        notes: i.notes ?? null,
        createdAt: new Date(i.created_at).toISOString(),
        closedAt: i.closed_at ? new Date(i.closed_at).toISOString() : null,
        resolutions: resolutionsByInc.get(i.id) ?? [],
      };
    });

    // Construir desglose diario unificado
    const dailyMap = new Map<string, ReportDailyBreakdownItem>();
    const ensureDay = (date: string): ReportDailyBreakdownItem => {
      let existing = dailyMap.get(date);
      if (!existing) {
        existing = {
          date,
          operationsCount: 0,
          depositsCount: 0,
          withdrawalsCount: 0,
          editedCount: 0,
          commissionsCents: 0,
          expensesAndLossesCents: 0,
          confirmedSurplusCents: 0,
          netProfitCents: 0,
        };
        dailyMap.set(date, existing);
      }
      return existing;
    };

    for (const r of dailyEconRes.rows) {
      const item = ensureDay(r.day_str);
      item.commissionsCents = Number(r.commissions_cents);
      item.confirmedSurplusCents = Number(r.confirmed_surplus_cents);
      item.expensesAndLossesCents = Number(r.expenses_losses_cents);
      item.netProfitCents =
        item.commissionsCents +
        item.confirmedSurplusCents -
        item.expensesAndLossesCents;
    }

    for (const r of dailyOpsRes.rows) {
      const item = ensureDay(r.day_str);
      item.operationsCount = Number(r.ops_count);
      item.depositsCount = Number(r.deposits_count);
      item.withdrawalsCount = Number(r.withdrawals_count);
    }

    for (const r of dailyCorrRes.rows) {
      const item = ensureDay(r.day_str);
      item.editedCount = Number(r.edited_count);
    }

    const dailyBreakdown = Array.from(dailyMap.values()).sort((a, b) =>
      b.date.localeCompare(a.date),
    );

    // Construir serie temporal continua para gráficas según granularidad (hour | day | month)
    const chartSeries: ReportChartBucketItem[] = [];

    if (chartGranularity === "hour") {
      const hourMap = new Map<number, ReportChartBucketItem>();
      const ensureHour = (hr: number): ReportChartBucketItem => {
        let item = hourMap.get(hr);
        if (!item) {
          const hh = String(hr).padStart(2, "0");
          item = {
            key: `${range.from}T${hh}`,
            label: `${hh}h`,
            fullLabel: `${range.from} · ${hh}:00 - ${hh}:59`,
            revenueCents: 0,
            expensesAndLossesCents: 0,
            netProfitCents: 0,
            operationsCount: 0,
            depositsCount: 0,
            withdrawalsCount: 0,
            editedCount: 0,
          };
          hourMap.set(hr, item);
        }
        return item;
      };

      for (const r of hourlyEconRes.rows) {
        const item = ensureHour(Number(r.hr));
        item.revenueCents = Number(r.revenue_cents);
        item.expensesAndLossesCents = Number(r.expenses_losses_cents);
        item.netProfitCents = item.revenueCents - item.expensesAndLossesCents;
      }
      for (const r of hourlyOpsRes.rows) {
        const item = ensureHour(Number(r.hr));
        item.operationsCount = Number(r.ops_count);
        item.depositsCount = Number(r.deposits_count);
        item.withdrawalsCount = Number(r.withdrawals_count);
      }
      for (const r of hourlyCorrRes.rows) {
        const item = ensureHour(Number(r.hr));
        item.editedCount = Number(r.edited_count);
      }

      const activeHours = Array.from(hourMap.keys());
      const startHour =
        activeHours.length > 0 ? Math.min(8, ...activeHours) : 8;
      const endHour =
        activeHours.length > 0 ? Math.max(21, ...activeHours) : 21;

      for (let h = startHour; h <= endHour; h++) {
        chartSeries.push(ensureHour(h));
      }
    } else if (chartGranularity === "month") {
      const monthMap = new Map<string, ReportChartBucketItem>();
      const [startY, startM] = range.from.split("-").map(Number);
      const [endY, endM] =
        range.preset === "year"
          ? [startY, 12]
          : range.to.split("-").map(Number);

      let cy = startY;
      let cm = startM;
      while (cy < endY || (cy === endY && cm <= endM)) {
        const ym = `${cy}-${String(cm).padStart(2, "0")}`;
        const monthShort = MONTH_SHORT_ES[cm - 1] ?? ym;
        monthMap.set(ym, {
          key: ym,
          label:
            startY === endY
              ? monthShort
              : `${monthShort} ${String(cy).slice(-2)}`,
          fullLabel: `${monthShort} ${cy}`,
          revenueCents: 0,
          expensesAndLossesCents: 0,
          netProfitCents: 0,
          operationsCount: 0,
          depositsCount: 0,
          withdrawalsCount: 0,
          editedCount: 0,
        });
        cm++;
        if (cm > 12) {
          cm = 1;
          cy++;
        }
      }

      for (const d of dailyBreakdown) {
        const ym = d.date.slice(0, 7);
        const bucket = monthMap.get(ym);
        if (!bucket) continue;
        bucket.revenueCents += d.commissionsCents + d.confirmedSurplusCents;
        bucket.expensesAndLossesCents += d.expensesAndLossesCents;
        bucket.netProfitCents =
          bucket.revenueCents - bucket.expensesAndLossesCents;
        bucket.operationsCount += d.operationsCount;
        bucket.depositsCount += d.depositsCount;
        bucket.withdrawalsCount += d.withdrawalsCount;
        bucket.editedCount += d.editedCount;
      }

      chartSeries.push(...monthMap.values());
    } else {
      // Granularidad diaria continua del rango
      const totalDays = diffDaysInclusive(range.from, range.to);
      for (let i = 0; i < totalDays; i++) {
        const dateStr = addDays(range.from, i);
        const [y, m, d] = dateStr.split("-").map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d));
        const wd = WEEKDAY_SHORT_ES[dt.getUTCDay()] ?? "";
        const mShort = MONTH_SHORT_ES[m - 1] ?? "";
        const dayData = dailyMap.get(dateStr);
        const revenueCents = dayData
          ? dayData.commissionsCents + dayData.confirmedSurplusCents
          : 0;
        const expensesAndLossesCents = dayData?.expensesAndLossesCents ?? 0;

        chartSeries.push({
          key: dateStr,
          label:
            range.preset === "week"
              ? `${wd} ${d}`
              : `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`,
          fullLabel: `${wd} ${d} ${mShort} ${y}`,
          revenueCents,
          expensesAndLossesCents,
          netProfitCents: revenueCents - expensesAndLossesCents,
          operationsCount: dayData?.operationsCount ?? 0,
          depositsCount: dayData?.depositsCount ?? 0,
          withdrawalsCount: dayData?.withdrawalsCount ?? 0,
          editedCount: dayData?.editedCount ?? 0,
        });
      }
    }

    // Agrupar detalles de cortes
    const cashCountsByCut = new Map<string, ReportCutCashCountItem[]>();
    for (const c of cashCountsRes.rows) {
      const list = cashCountsByCut.get(c.cut_id) ?? [];
      list.push({
        resourceId: c.resource_id,
        resourceName: c.resource_name,
        theoreticalCents: Number(c.theoretical_balance_cents),
        countedCents: Number(c.counted_amount_cents),
        differenceCents: Number(c.difference_cents),
        differenceType: c.difference_type,
        notes: c.notes ?? null,
      });
      cashCountsByCut.set(c.cut_id, list);
    }

    const auditItemsByBankAudit = new Map<
      string,
      ReportCutBankAuditItemRow[]
    >();
    for (const it of bankAuditItemsRes.rows) {
      const list = auditItemsByBankAudit.get(it.bank_audit_id) ?? [];
      list.push({
        id: it.id,
        bankMovementRef: it.bank_movement_ref,
        movementDate: it.movement_date,
        category: it.category,
        amountCents: Number(it.amount_cents),
        verdict: it.verdict,
        notes: it.notes ?? null,
      });
      auditItemsByBankAudit.set(it.bank_audit_id, list);
    }

    const bankAuditsByCut = new Map<string, ReportCutBankAuditItem[]>();
    for (const ba of bankAuditsRes.rows) {
      const list = bankAuditsByCut.get(ba.cut_id) ?? [];
      list.push({
        id: ba.id,
        resourceId: ba.resource_id,
        resourceName: ba.resource_name,
        resourceCode: ba.resource_code,
        theoreticalCents: Number(ba.theoretical_balance_cents),
        observedCents: Number(ba.observed_balance_cents),
        differenceCents: Number(ba.difference_cents),
        differenceType: ba.difference_type,
        observations: ba.observations ?? null,
        items: auditItemsByBankAudit.get(ba.id) ?? [],
      });
      bankAuditsByCut.set(ba.cut_id, list);
    }

    const shiftsByCut = new Map<string, string[]>();
    for (const s of cutShiftsRes.rows) {
      const list = shiftsByCut.get(s.cut_id) ?? [];
      list.push(s.shift_folio);
      shiftsByCut.set(s.cut_id, list);
    }

    const commissionsByCut = new Map<string, ReportCutItem["commissions"]>();
    for (const row of cutCommissionsRes.rows) {
      commissionsByCut.set(row.cut_id, {
        totalCents: Number(row.total_commissions_cents ?? 0),
        cashCents: Number(row.cash_commissions_cents ?? 0),
        bankCents: Number(row.bank_commissions_cents ?? 0),
        depositsCents: Number(row.deposit_commissions_cents ?? 0),
        withdrawalsCents: Number(row.withdrawal_commissions_cents ?? 0),
        operationsCount: Number(row.operations_count ?? 0),
      });
    }

    const cuts: ReportCutItem[] = cutsRes.rows.map((c) => ({
      id: c.id,
      folio: c.folio,
      status: c.status,
      startedAt: new Date(c.started_at).toISOString(),
      closedAt: c.closed_at ? new Date(c.closed_at).toISOString() : null,
      auditorName: c.auditor_name ?? "Operador",
      notes: c.notes ?? null,
      shiftFolios: shiftsByCut.get(c.id) ?? [],
      commissions: commissionsByCut.get(c.id) ?? {
        totalCents: 0,
        cashCents: 0,
        bankCents: 0,
        depositsCents: 0,
        withdrawalsCents: 0,
        operationsCount: 0,
      },
      cashCounts: cashCountsByCut.get(c.id) ?? [],
      bankAudits: bankAuditsByCut.get(c.id) ?? [],
      originatedIncidences: incidencesByCut.get(c.id) ?? [],
    }));

    const opsRow = opsPeriodRes.rows[0] ?? {};
    const corrRow = correctionsPeriodRes.rows[0] ?? {};

    const recentOperations: ReportRecentOperationItem[] = recentOpsRes.rows.map(
      (o) => ({
        id: o.id,
        folio: o.folio,
        type: o.type,
        status: o.status,
        amountCents: Number(o.amount_cents),
        commissionCents: Number(o.commission_cents),
        senderName: o.sender_name,
        receiverName: o.receiver_name,
        bankFolio: o.bank_folio ?? null,
        createdAt: new Date(o.created_at).toISOString(),
      }),
    );

    // Panorama patrimonial: dinero en operación (Caja 1 + Caja 2 + Bancos) + ganancias acumuladas del sistema
    const inOpRow = inOpResourcesRes.rows[0] ?? {};
    const inOperationCash1Cents = Number(inOpRow.cash1_cents ?? 0);
    const inOperationCash2Cents = Number(inOpRow.cash2_cents ?? 0);
    const inOperationCashCents = Number(inOpRow.cash_cents ?? 0);
    const inOperationBanksCents = Number(inOpRow.banks_cents ?? 0);
    const inOperationTotalCents = inOperationCashCents + inOperationBanksCents;

    const cumEconRow = systemCumulativeEconRes.rows[0] ?? {};
    const systemCumulativeProfitCents =
      Number(cumEconRow.total_rev_cents ?? 0) -
      Number(cumEconRow.total_exp_cents ?? 0);

    const ownerDrawingsCents = Number(
      ownerDrawingsRes.rows[0]?.total_drawings_cents ?? 0,
    );
    const unwithdrawnSystemProfitCents =
      systemCumulativeProfitCents - ownerDrawingsCents;
    // El total de ganancias acumuladas refleja la utilidad neta histórica real del negocio
    // (Caja 2 ya forma parte del dinero en operación y no duplica las ganancias).
    const totalAccumulatedProfitCents = systemCumulativeProfitCents;

    const payload: ReportsSummaryData = {
      businessId,
      workstationId: defaultWsRes.rows[0]?.id ?? null,
      range,
      overview: {
        inOperationCashCents,
        inOperationCash1Cents,
        inOperationCash2Cents,
        inOperationBanksCents,
        inOperationTotalCents,
        systemCumulativeProfitCents,
        ownerDrawingsCents,
        unwithdrawnSystemProfitCents,
        totalAccumulatedProfitCents,
      },
      profit: {
        commissionsRevenueCents,
        confirmedSurplusCents,
        operationalExpensesCents,
        confirmedLossesCents,
        netProfitCents,
        pendingShortagesCents,
        pendingSurplusesCents,
        pendingIncidencesCount,
      },
      operations: {
        totalCount: Number(opsRow.total_count ?? 0),
        depositsCount: Number(opsRow.deposits_count ?? 0),
        withdrawalsCount: Number(opsRow.withdrawals_count ?? 0),
        totalVolumeCents: Number(opsRow.total_volume_cents ?? 0),
        totalCommissionsCents: Number(opsRow.total_commissions_cents ?? 0),
        editedCount: Number(corrRow.edited_count ?? 0),
        cutsCount: cuts.length,
      },
      dailyBreakdown,
      chartGranularity,
      chartSeries,
      incidences,
      cuts,
      recentOperations,
    };

    return NextResponse.json(
      { ok: true as const, data: payload },
      { status: 200 },
    );
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Error consultando resumen de ganancias y reportes.";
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
