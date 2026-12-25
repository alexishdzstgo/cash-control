import { NextResponse } from "next/server";
import { getAuthenticatedOwner } from "@/lib/api-v2/server/auth";
import { executeV2Rpc, getV2LocalPool } from "@/lib/api-v2/server/db";
import {
  consumeRateLimit,
  getClientIp,
  resetRateLimit,
} from "@/lib/api-v2/server/rateLimit";
import type {
  DeliverPendingWithdrawalParams,
  DeliverPendingWithdrawalResult,
  V2ApiResponse,
} from "@/lib/api-v2/types";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
): Promise<NextResponse<V2ApiResponse<DeliverPendingWithdrawalResult>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Se requiere sesión activa para entregar retiros pendientes.",
        },
        { status: 401 },
      );
    }
    const body =
      (await request.json()) as Partial<DeliverPendingWithdrawalParams>;

    const headerToken = request.headers.get("x-terminal-session");
    const sessionToken = headerToken || body.sessionToken || null;

    const businessId = body.businessId || ownerSession?.businessId || "";
    if (!businessId || !UUID_REGEX.test(businessId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "businessId debe ser un UUID válido.",
        },
        { status: 400 },
      );
    }

    if (ownerSession && ownerSession.businessId !== businessId) {
      return NextResponse.json(
        {
          ok: false,
          code: "FORBIDDEN_BUSINESS_ACCESS",
          message: "Sin autorización sobre esta empresa.",
        },
        { status: 403 },
      );
    }

    let workstationId = body.workstationId || "";
    if (!workstationId && ownerSession) {
      const pool = getV2LocalPool();
      const openShiftRes = await pool.query(
        `SELECT workstation_id FROM public.shifts WHERE business_id = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 1;`,
        [businessId],
      );
      if (openShiftRes.rows[0]?.workstation_id) {
        workstationId = openShiftRes.rows[0].workstation_id;
      } else {
        const wsRes = await pool.query(
          `SELECT id FROM public.workstations WHERE business_id = $1 AND is_active = true ORDER BY created_at ASC LIMIT 1;`,
          [businessId],
        );
        workstationId = wsRes.rows[0]?.id ?? "";
      }
    }

    if (!workstationId || !UUID_REGEX.test(workstationId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "workstationId debe ser un UUID válido.",
        },
        { status: 400 },
      );
    }

    if (!body.idempotencyKey?.trim()) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "idempotencyKey es obligatorio.",
        },
        { status: 400 },
      );
    }

    if (!body.operationId || !UUID_REGEX.test(body.operationId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "operationId debe ser un UUID válido.",
        },
        { status: 400 },
      );
    }

    if (!body.receiverName?.trim()) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "Captura el nombre de quien recibe el efectivo.",
        },
        { status: 400 },
      );
    }

    const operatorMemberId =
      body.operatorMemberId ||
      (!sessionToken ? ownerSession?.memberId : null) ||
      null;

    const pinRateKey = body.operatorPin
      ? `pwd-pin:${businessId}:${operatorMemberId || "anon"}:${getClientIp(request)}`
      : null;
    if (pinRateKey) {
      const rate = consumeRateLimit(pinRateKey, {
        maxAttempts: 8,
        windowMs: 5 * 60 * 1000,
      });
      if (!rate.allowed) {
        return NextResponse.json(
          {
            ok: false,
            code: "RATE_LIMITED",
            message: `Demasiados intentos de PIN. Intenta nuevamente en ${rate.retryAfterSeconds} segundos.`,
          },
          {
            status: 429,
            headers: { "Retry-After": String(rate.retryAfterSeconds) },
          },
        );
      }
    }

    const result = await executeV2Rpc<DeliverPendingWithdrawalResult>(
      "rpc_deliver_pending_withdrawal",
      [
        businessId,
        workstationId,
        body.idempotencyKey.trim(),
        body.operationId,
        body.receiverName.trim(),
        body.commissionMode || "deposited",
        body.commissionOverrideCents ?? null,
        sessionToken,
        operatorMemberId,
        body.operatorPin || null,
      ],
      { authenticatedUserId: ownerSession?.ownerUserId },
    );

    if (!result.ok) {
      const status =
        result.code === "AUTH_REQUIRED" ||
        result.code === "OPERATIONAL_SESSION_EXPIRED" ||
        result.code === "OPERATIONAL_SESSION_REVOKED" ||
        result.code === "INVALID_OPERATOR_CREDENTIALS"
          ? 401
          : result.code === "FORBIDDEN_BUSINESS_ACCESS" ||
              result.code === "OPERATOR_NOT_ACTIVE"
            ? 403
            : 400;
      return NextResponse.json(result, { status });
    }

    if (pinRateKey) {
      resetRateLimit(pinRateKey);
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
            : "Error interno entregando retiro pendiente.",
      },
      { status: 500 },
    );
  }
}
