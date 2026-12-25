import { NextResponse } from "next/server";
import { requireOwnerOperator } from "@/lib/api-v2/server/auth";
import { executeV2Rpc } from "@/lib/api-v2/server/db";
import type {
  UpdateCommissionRuleParams,
  V2ApiResponse,
} from "@/lib/api-v2/types";
import type {
  CommissionOperationType,
  CommissionRule,
} from "@/types/commission";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapDbOpType(opType: string): CommissionOperationType {
  return opType === "deposit" ? "deposito" : "retiro";
}

function mapUiOpTypeToDb(
  opType: CommissionOperationType | undefined,
): "deposit" | "withdrawal" | null {
  if (!opType) return null;
  return opType === "deposito" ? "deposit" : "withdrawal";
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse<V2ApiResponse<CommissionRule>>> {
  try {
    const authCheck = await requireOwnerOperator(request);
    if (!authCheck.ok) {
      return authCheck.response as NextResponse<V2ApiResponse<CommissionRule>>;
    }
    const ownerSession = authCheck.ownerSession;

    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "ID de regla inválido.",
        },
        { status: 400 },
      );
    }

    const body = (await request.json()) as Partial<UpdateCommissionRuleParams>;
    const hasMaxKey = Object.hasOwn(body, "maxAmountCents");
    const clearMaxAmount = hasMaxKey && body.maxAmountCents === null;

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
      "rpc_update_commission_rule",
      [
        ownerSession.businessId,
        id,
        mapUiOpTypeToDb(body.operationType),
        body.minAmountCents ?? null,
        clearMaxAmount ? null : (body.maxAmountCents ?? null),
        clearMaxAmount,
        body.fixedAmountCents ?? null,
        body.status !== undefined ? body.status === "active" : null,
        ownerSession.memberId,
      ],
      { authenticatedUserId: ownerSession.ownerUserId },
    );

    if (!res.ok) {
      return NextResponse.json(res, {
        status: res.code === "OWNER_EXCLUSIVE" ? 403 : 400,
      });
    }

    const updated = res.data;
    return NextResponse.json(
      {
        ok: true,
        data: {
          id: updated.id,
          operationType: mapDbOpType(updated.operationType),
          minAmountCents: Number(updated.minAmountCents),
          maxAmountCents:
            updated.maxAmountCents === null
              ? null
              : Number(updated.maxAmountCents),
          calculationType: "fixed",
          fixedAmountCents: Number(updated.fixedFeeCents),
          status: updated.isActive ? "active" : "inactive",
          version: 1,
          validFrom: new Date(updated.effectiveFrom).toISOString(),
          validTo: updated.effectiveTo
            ? new Date(updated.effectiveTo).toISOString()
            : undefined,
          createdBy: "Administración",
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
            : "Error actualizando regla de comisión.",
      },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<
  NextResponse<V2ApiResponse<{ success: boolean; deletedId: string }>>
> {
  try {
    const authCheck = await requireOwnerOperator(request);
    if (!authCheck.ok) {
      return authCheck.response as NextResponse<
        V2ApiResponse<{ success: boolean; deletedId: string }>
      >;
    }
    const ownerSession = authCheck.ownerSession;

    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "ID de regla inválido.",
        },
        { status: 400 },
      );
    }

    const res = await executeV2Rpc<{ success: boolean; deletedId: string }>(
      "rpc_delete_commission_rule",
      [ownerSession.businessId, id, ownerSession.memberId],
      { authenticatedUserId: ownerSession.ownerUserId },
    );

    if (!res.ok) {
      return NextResponse.json(res, {
        status: res.code === "OWNER_EXCLUSIVE" ? 403 : 400,
      });
    }

    return NextResponse.json(res, { status: 200 });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Error eliminando regla de comisión.",
      },
      { status: 500 },
    );
  }
}
