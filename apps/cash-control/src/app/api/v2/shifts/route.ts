import { NextResponse } from "next/server";
import { getAuthenticatedOwner } from "@/lib/api-v2/server/auth";
import { getV2LocalPool } from "@/lib/api-v2/server/db";
import type { V2ApiResponse } from "@/lib/api-v2/types";
import type { Shift, ShiftClosing } from "@/types/shift";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
): Promise<NextResponse<V2ApiResponse<Shift[]>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message: "No autenticado. Inicia sesión para consultar turnos.",
        },
        { status: 401 },
      );
    }

    const pool = getV2LocalPool();
    const { rows } = await pool.query(
      `
        SELECT
          s.id,
          s.folio,
          s.status,
          s.opened_at,
          s.closed_at,
          s.opened_by_member_id,
          opener.full_name AS opener_name,
          s.closed_by_member_id,
          closer.full_name AS closer_name,
          resp.member_id AS responsible_member_id,
          resp.full_name AS responsible_name,
          last_cut.id AS cut_id,
          last_cut.status AS cut_status,
          last_cut.closed_at AS cut_closed_at,
          last_cut.notes AS cut_notes,
          last_cut.operator_member_id AS cut_operator_id,
          cut_op.full_name AS cut_operator_name,
          last_cut.expected_cash1_cents,
          last_cut.counted_cash1_cents,
          last_cut.diff_cash1_cents,
          last_cut.expected_cash2_cents,
          last_cut.counted_cash2_cents,
          last_cut.diff_cash2_cents,
          last_cut.has_cash2,
          last_cut.banks_json,
          COALESCE(comm_agg.total_commissions_cents, 0) AS total_commissions_cents,
          COALESCE(comm_agg.cash_commissions_cents, 0) AS cash_commissions_cents,
          COALESCE(comm_agg.bank_commissions_cents, 0) AS bank_commissions_cents,
          COALESCE(comm_agg.deposit_commissions_cents, 0) AS deposit_commissions_cents,
          COALESCE(comm_agg.withdrawal_commissions_cents, 0) AS withdrawal_commissions_cents,
          COALESCE(comm_agg.operations_count, 0) AS operations_count
        FROM public.shifts s
        LEFT JOIN public.business_members opener
          ON opener.id = s.opened_by_member_id AND opener.business_id = s.business_id
        LEFT JOIN public.business_members closer
          ON closer.id = s.closed_by_member_id AND closer.business_id = s.business_id
        LEFT JOIN LATERAL (
          SELECT sp.member_id, bm.full_name
          FROM public.shift_participants sp
          JOIN public.business_members bm
            ON bm.id = sp.member_id AND bm.business_id = s.business_id
          WHERE sp.shift_id = s.id
            AND sp.role_in_shift = 'responsible'
          ORDER BY (sp.status = 'active') DESC, sp.joined_at DESC
          LIMIT 1
        ) resp ON true
        LEFT JOIN LATERAL (
          SELECT
            c.id,
            c.status,
            c.closed_at,
            c.notes,
            c.auditor_member_id AS operator_member_id,
            COALESCE(cash_agg.expected_cash1_cents, 0) AS expected_cash1_cents,
            COALESCE(cash_agg.counted_cash1_cents, 0) AS counted_cash1_cents,
            COALESCE(cash_agg.diff_cash1_cents, 0) AS diff_cash1_cents,
            COALESCE(cash_agg.expected_cash2_cents, 0) AS expected_cash2_cents,
            COALESCE(cash_agg.counted_cash2_cents, 0) AS counted_cash2_cents,
            COALESCE(cash_agg.diff_cash2_cents, 0) AS diff_cash2_cents,
            COALESCE(cash_agg.has_cash2, false) AS has_cash2,
            (
              SELECT COALESCE(
                jsonb_agg(
                  jsonb_build_object(
                    'bankId', ba.resource_id,
                    'bankName', COALESCE(tr.name, 'Banco'),
                    'expectedBalance', ba.theoretical_balance_cents::numeric / 100.0,
                    'countedBalance', ba.observed_balance_cents::numeric / 100.0,
                    'difference', ba.difference_cents::numeric / 100.0
                  )
                ),
                '[]'::jsonb
              )
              FROM public.bank_audits ba
              LEFT JOIN public.treasury_resources tr ON tr.id = ba.resource_id
              WHERE ba.cut_id = c.id
            ) AS banks_json
          FROM public.cut_audited_shifts cas
          JOIN public.cuts c
            ON c.id = cas.cut_id AND c.business_id = cas.business_id
          LEFT JOIN LATERAL (
            SELECT
              COALESCE(SUM(CASE WHEN COALESCE(tr.code, '') != 'CASH-RESERVE' THEN cc.theoretical_balance_cents ELSE 0 END), 0) AS expected_cash1_cents,
              COALESCE(SUM(CASE WHEN COALESCE(tr.code, '') != 'CASH-RESERVE' THEN cc.counted_amount_cents ELSE 0 END), 0) AS counted_cash1_cents,
              COALESCE(SUM(CASE WHEN COALESCE(tr.code, '') != 'CASH-RESERVE' THEN cc.difference_cents ELSE 0 END), 0) AS diff_cash1_cents,
              COALESCE(SUM(CASE WHEN tr.code = 'CASH-RESERVE' THEN cc.theoretical_balance_cents ELSE 0 END), 0) AS expected_cash2_cents,
              COALESCE(SUM(CASE WHEN tr.code = 'CASH-RESERVE' THEN cc.counted_amount_cents ELSE 0 END), 0) AS counted_cash2_cents,
              COALESCE(SUM(CASE WHEN tr.code = 'CASH-RESERVE' THEN cc.difference_cents ELSE 0 END), 0) AS diff_cash2_cents,
              BOOL_OR(tr.code = 'CASH-RESERVE') AS has_cash2
            FROM public.cut_cash_counts cc
            LEFT JOIN public.treasury_resources tr ON tr.id = cc.resource_id
            WHERE cc.cut_id = c.id AND cc.business_id = c.business_id
          ) cash_agg ON true
          WHERE cas.shift_id = s.id AND cas.business_id = s.business_id
          ORDER BY c.closed_at DESC NULLS LAST, c.started_at DESC
          LIMIT 1
        ) last_cut ON true
        LEFT JOIN public.business_members cut_op
          ON cut_op.id = last_cut.operator_member_id AND cut_op.business_id = s.business_id
        LEFT JOIN LATERAL (
          SELECT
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
            COUNT(*)::int AS operations_count
          FROM public.operations o
          WHERE o.shift_id = s.id
            AND o.business_id = s.business_id
            AND o.status != 'cancelled'
        ) comm_agg ON true
        WHERE s.business_id = $1
        ORDER BY s.opened_at DESC
        LIMIT 100;
      `,
      [ownerSession.businessId],
    );

    const shifts: Shift[] = rows.map((row) => {
      const commissions = {
        total: Number(row.total_commissions_cents ?? 0) / 100,
        cash: Number(row.cash_commissions_cents ?? 0) / 100,
        bank: Number(row.bank_commissions_cents ?? 0) / 100,
        deposits: Number(row.deposit_commissions_cents ?? 0) / 100,
        withdrawals: Number(row.withdrawal_commissions_cents ?? 0) / 100,
        operationsCount: Number(row.operations_count ?? 0),
      };

      let closing: ShiftClosing | undefined;
      if (row.status === "closed" && row.cut_id) {
        const expectedCash1 = Number(row.expected_cash1_cents ?? 0) / 100;
        const countedCash1 = Number(row.counted_cash1_cents ?? 0) / 100;
        const diffCash1 = Number(row.diff_cash1_cents ?? 0) / 100;
        const hasCash2 = Boolean(row.has_cash2);
        const expectedCash2 = Number(row.expected_cash2_cents ?? 0) / 100;
        const countedCash2 = Number(row.counted_cash2_cents ?? 0) / 100;
        const diffCash2 = hasCash2
          ? Number(row.diff_cash2_cents ?? 0) / 100
          : 0;
        const banks: ShiftClosing["banks"] = Array.isArray(row.banks_json)
          ? row.banks_json.map((b: Record<string, unknown>) => ({
              bankId: String(b.bankId ?? ""),
              bankName: String(b.bankName ?? "Banco"),
              expectedBalance: Number(b.expectedBalance ?? 0),
              countedBalance: Number(b.countedBalance ?? 0),
              difference: Number(b.difference ?? 0),
            }))
          : [];
        const totalDiff =
          diffCash1 +
          diffCash2 +
          banks.reduce((sum, b) => sum + b.difference, 0);
        const allDifferences = [
          diffCash1,
          ...(hasCash2 ? [diffCash2] : []),
          ...banks.map((b) => b.difference),
        ];
        const isBalanced =
          row.cut_status !== "completed_with_issues" &&
          allDifferences.every((diff) => Math.round(diff * 100) === 0);
        const hasAnyShortage = allDifferences.some(
          (diff) => Math.round(diff * 100) < 0,
        );

        closing = {
          status: isBalanced
            ? "balanced"
            : Math.round(totalDiff * 100) < 0
              ? "shortage"
              : Math.round(totalDiff * 100) > 0
                ? "surplus"
                : hasAnyShortage
                  ? "shortage"
                  : "surplus",
          closedAt: new Date(
            row.cut_closed_at ?? row.closed_at ?? row.opened_at,
          ).toISOString(),
          closedByUserId:
            row.cut_operator_id ??
            row.closed_by_member_id ??
            row.opened_by_member_id ??
            "",
          closedByUserName:
            row.cut_operator_name ??
            row.closer_name ??
            row.opener_name ??
            "Operador",
          expectedCashPhysical: expectedCash1,
          countedCashPhysical: countedCash1,
          expectedReservedCash: 0,
          countedReservedCash: 0,
          ...(hasCash2
            ? {
                expectedCash2,
                countedCash2,
              }
            : {}),
          banks,
          totalDifference: totalDiff,
          commissions,
          observations: row.cut_notes ?? undefined,
        };
      }

      return {
        id: row.id,
        folio: row.folio,
        status: row.status === "open" ? "open" : "closed",
        openedAt: new Date(row.opened_at).toISOString(),
        closedAt: row.closed_at
          ? new Date(row.closed_at).toISOString()
          : undefined,
        closing,
        commissions,
        responsibleUserId:
          row.responsible_member_id ?? row.opened_by_member_id ?? "",
        responsibleUserName:
          row.responsible_name ?? row.opener_name ?? "Operador",
        openingBalances: {
          cashPhysical: 0,
          cashReserved: 0,
          banks: [],
        },
      };
    });

    return NextResponse.json({ ok: true, data: shifts }, { status: 200 });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Error consultando el historial de turnos V2.",
      },
      { status: 500 },
    );
  }
}
