import { NextResponse } from "next/server";
import {
  getAuthenticatedOwner,
  requireOwnerOperator,
} from "@/lib/api-v2/server/auth";
import { executeV2Rpc, getV2LocalPool } from "@/lib/api-v2/server/db";
import type {
  CreateCommissionRuleParams,
  V2ApiResponse,
} from "@/lib/api-v2/types";
import type {
  CommissionOperationType,
  CommissionRule,
} from "@/types/commission";

export const dynamic = "force-dynamic";

const OPEN_ENDED_MAX_CENTS = 999999999999;

function mapDbOpType(opType: string): CommissionOperationType {
  return opType === "deposit" ? "deposito" : "retiro";
}

function mapUiOpTypeToDb(
  opType: CommissionOperationType,
): "deposit" | "withdrawal" {
  return opType === "deposito" ? "deposit" : "withdrawal";
}

export async function GET(
  request: Request,
): Promise<NextResponse<V2ApiResponse<CommissionRule[]>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message: "No autenticado. Inicia sesión para consultar comisiones.",
        },
        { status: 401 },
      );
    }

    const pool = getV2LocalPool();
    const { rows } = await pool.query(
      `
        SELECT
          cr.id,
          cr.operation_type,
          cr.min_amount_cents,
          cr.max_amount_cents,
          cr.fixed_fee_cents,
          cr.is_active,
          cr.effective_from,
          cr.effective_to,
          cr.created_at,
          EXISTS (
            SELECT 1 FROM public.operations op
            WHERE op.business_id = cr.business_id
              AND op.commission_snapshot->>'rule_id' = cr.id::text
          ) AS has_been_applied
        FROM public.commission_rules cr
        WHERE cr.business_id = $1
        ORDER BY cr.operation_type ASC, cr.is_active DESC, cr.min_amount_cents ASC, cr.created_at DESC;
      `,
      [ownerSession.businessId],
    );

    const rules: CommissionRule[] = rows.map((row, idx) => {
      const maxVal = Number(row.max_amount_cents);
      return {
        id: row.id,
        operationType: mapDbOpType(row.operation_type),
        minAmountCents: Number(row.min_amount_cents),
        maxAmountCents: maxVal >= OPEN_ENDED_MAX_CENTS ? null : maxVal,
        calculationType: "fixed",
        fixedAmountCents: Number(row.fixed_fee_cents),
        status: row.is_active ? "active" : "inactive",
        version: idx + 1,
        validFrom: new Date(row.effective_from).toISOString(),
        validTo: row.effective_to
          ? new Date(row.effective_to).toISOString()
          : undefined,
        createdBy: "Administración",
        hasBeenApplied: Boolean(row.has_been_applied),
      };
    });

    return NextResponse.json({ ok: true, data: rules }, { status: 200 });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Error consultando reglas de comisión.",
      },
      { status: 500 },
    );
  }
}

export async function POST(
  request: Request,
): Promise<NextResponse<V2ApiResponse<CommissionRule>>> {
  try {
    const authCheck = await requireOwnerOperator(request);
    if (!authCheck.ok) {
      return authCheck.response as NextResponse<V2ApiResponse<CommissionRule>>;
    }
    const ownerSession = authCheck.ownerSession;

    const body = (await request.json()) as Partial<CreateCommissionRuleParams>;
    if (body.operationType !== "deposito" && body.operationType !== "retiro") {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "operationType debe ser 'deposito' o 'retiro'.",
        },
        { status: 400 },
      );
    }

    const res = await executeV2Rpc<{
      id: string;
      operationType: string;
      minAmountCents: number;
      maxAmountCents: number | null;
      fixedFeeCents: number;
      isActive: boolean;
      effectiveFrom: string;
      effectiveTo: string | null;
    }>(
      "rpc_create_commission_rule",
      [
        ownerSession.businessId,
        mapUiOpTypeToDb(body.operationType),
        body.minAmountCents ?? 0,
        body.maxAmountCents ?? null,
        body.fixedAmountCents ?? 0,
        body.status !== "inactive",
        body.replaceRuleId || null,
        ownerSession.memberId,
      ],
      { authenticatedUserId: ownerSession.ownerUserId },
    );

    if (!res.ok) {
      return NextResponse.json(res, {
        status: res.code === "OWNER_EXCLUSIVE" ? 403 : 400,
      });
    }

    const created = res.data;
    return NextResponse.json(
      {
        ok: true,
        data: {
          id: created.id,
          operationType: mapDbOpType(created.operationType),
          minAmountCents: Number(created.minAmountCents),
          maxAmountCents:
            created.maxAmountCents === null
              ? null
              : Number(created.maxAmountCents),
          calculationType: "fixed",
          fixedAmountCents: Number(created.fixedFeeCents),
          status: created.isActive ? "active" : "inactive",
          version: 1,
          validFrom: new Date(created.effectiveFrom).toISOString(),
          validTo: created.effectiveTo
            ? new Date(created.effectiveTo).toISOString()
            : undefined,
          createdBy: "Administración",
          hasBeenApplied: false,
        },
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Error creando regla de comisión.",
      },
      { status: 500 },
    );
  }
}
