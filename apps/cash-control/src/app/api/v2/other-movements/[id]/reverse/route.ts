import { NextResponse } from "next/server";
import { getAuthenticatedOwner } from "@/lib/api-v2/server/auth";
import { executeV2Rpc, getV2LocalPool } from "@/lib/api-v2/server/db";
import type {
  ReverseOtherMovementParams,
  ReverseOtherMovementResult,
  V2ApiResponse,
} from "@/lib/api-v2/types";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse<V2ApiResponse<ReverseOtherMovementResult>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Inicia sesión para revertir movimientos de Otros.",
        },
        { status: 401 },
      );
    }

    const { id: movementId } = await params;
    if (!movementId || !UUID_REGEX.test(movementId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "El identificador del movimiento no es válido.",
        },
        { status: 400 },
      );
    }

    const body = (await request.json()) as Partial<ReverseOtherMovementParams>;
    const headerToken = request.headers.get("x-terminal-session");
    const sessionToken = headerToken || body.sessionToken || null;
    const businessId = body.businessId || ownerSession.businessId;

    if (businessId !== ownerSession.businessId) {
      return NextResponse.json(
        {
          ok: false,
          code: "FORBIDDEN_BUSINESS_ACCESS",
          message: "No tienes autorización sobre esta empresa.",
        },
        { status: 403 },
      );
    }

    let workstationId = body.workstationId || null;
    if (!workstationId || !UUID_REGEX.test(workstationId)) {
      const pool = getV2LocalPool();
      const wsRes = await pool.query(
        `SELECT id FROM public.workstations WHERE business_id = $1 AND is_active = true ORDER BY created_at ASC LIMIT 1;`,
        [businessId],
      );
      workstationId = wsRes.rows[0]?.id || null;
    }

    if (!workstationId) {
      return NextResponse.json(
        {
          ok: false,
          code: "WORKSTATION_INACTIVE",
          message: "No se encontró una estación de trabajo activa.",
        },
        { status: 400 },
      );
    }

    const reversalReason =
      typeof body.reversalReason === "string" ? body.reversalReason.trim() : "";
    if (reversalReason.length < 3) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "Indica el motivo de la reversión (mínimo 3 caracteres).",
        },
        { status: 400 },
      );
    }

    const idempotencyKey =
      body.idempotencyKey?.trim() ||
      `otr-rev-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

    const result = await executeV2Rpc<ReverseOtherMovementResult>(
      "rpc_reverse_other_movement",
      [
        businessId,
        workstationId,
        idempotencyKey,
        movementId,
        reversalReason,
        sessionToken,
        body.operatorMemberId || ownerSession.memberId || null,
        body.operatorPin || null,
      ],
      { authenticatedUserId: ownerSession.ownerUserId },
    );

    if (!result.ok) {
      const status =
        result.code === "OPERATIONAL_SESSION_EXPIRED" ||
        result.code === "OPERATIONAL_SESSION_REVOKED" ||
        result.code === "AUTH_REQUIRED"
          ? 401
          : result.code === "FORBIDDEN_BUSINESS_ACCESS" ||
              result.code === "OPERATOR_NOT_ACTIVE"
            ? 403
            : 400;
      return NextResponse.json(result, { status });
    }

    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Error revirtiendo el movimiento de Otros.",
      },
      { status: 500 },
    );
  }
}
