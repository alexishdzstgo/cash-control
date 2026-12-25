import { NextResponse } from "next/server";
import {
  buildSafeErrorDetails,
  getAuthenticatedOwner,
} from "@/lib/api-v2/server/auth";
import { executeV2Rpc, getV2LocalPool } from "@/lib/api-v2/server/db";
import {
  consumeRateLimit,
  getClientIp,
  resetRateLimit,
} from "@/lib/api-v2/server/rateLimit";
import type {
  CorrectOperationParams,
  CorrectOperationResult,
  V2ApiResponse,
} from "@/lib/api-v2/types";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
): Promise<NextResponse<V2ApiResponse<CorrectOperationResult>>> {
  try {
    // 1. Verificación obligatoria de sesión web autenticada
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Se requiere una sesión válida en el servidor para corregir operaciones.",
        },
        { status: 401 },
      );
    }

    const body = (await request.json()) as Partial<CorrectOperationParams>;

    const {
      businessId: rawBusinessId,
      workstationId: rawWorkstationId,
      idempotencyKey,
      originalOperationId,
      reason,
      replacementAmountCents,
      replacementSourceResourceId,
      replacementDestinationResourceId,
      replacementSenderName,
      replacementReceiverName,
      sessionToken: bodyToken,
      operatorMemberId: rawOperatorMemberId,
      operatorPin,
      replacementCustomerAccountRef,
      replacementBankFolio,
      replacementCommissionOverrideCents,
      supervisorPin,
      supervisorMemberId,
    } = body;

    // Token operativo de terminal: priorizar cabecera x-terminal-session
    const headerToken = request.headers.get("x-terminal-session");
    const sessionToken = headerToken || bodyToken || null;

    const businessId = rawBusinessId || ownerSession?.businessId || "";

    // 2. Validaciones de entrada en el servidor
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

    // Control multi-inquilino si el dueño está autenticado
    if (ownerSession && ownerSession.businessId !== businessId) {
      return NextResponse.json(
        {
          ok: false,
          code: "FORBIDDEN_BUSINESS_ACCESS",
          message:
            "El dueño autenticado no tiene autorización sobre esta empresa.",
        },
        { status: 403 },
      );
    }

    let workstationId = rawWorkstationId || "";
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

    const operatorMemberId =
      rawOperatorMemberId ||
      (!sessionToken ? ownerSession?.memberId : null) ||
      null;

    if (
      !idempotencyKey ||
      typeof idempotencyKey !== "string" ||
      !idempotencyKey.trim()
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "idempotencyKey debe ser una cadena no vacía.",
        },
        { status: 400 },
      );
    }

    if (!originalOperationId || !UUID_REGEX.test(originalOperationId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "originalOperationId debe ser un UUID válido.",
        },
        { status: 400 },
      );
    }

    if (!reason || typeof reason !== "string" || !reason.trim()) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "reason (motivo de la corrección) no puede estar vacío.",
        },
        { status: 400 },
      );
    }

    if (
      typeof replacementAmountCents !== "number" ||
      !Number.isInteger(replacementAmountCents) ||
      replacementAmountCents <= 0
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_AMOUNT",
          message:
            "replacementAmountCents debe ser un entero positivo mayor a cero.",
        },
        { status: 400 },
      );
    }

    if (
      !replacementSourceResourceId ||
      !UUID_REGEX.test(replacementSourceResourceId)
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "replacementSourceResourceId debe ser un UUID válido.",
        },
        { status: 400 },
      );
    }

    if (
      !replacementDestinationResourceId ||
      !UUID_REGEX.test(replacementDestinationResourceId)
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "replacementDestinationResourceId debe ser un UUID válido.",
        },
        { status: 400 },
      );
    }

    if (replacementSourceResourceId === replacementDestinationResourceId) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message:
            "replacementSourceResourceId y replacementDestinationResourceId deben ser distintos.",
        },
        { status: 400 },
      );
    }

    if (
      !replacementSenderName ||
      typeof replacementSenderName !== "string" ||
      !replacementSenderName.trim()
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "replacementSenderName no puede estar vacío.",
        },
        { status: 400 },
      );
    }

    if (
      !replacementReceiverName ||
      typeof replacementReceiverName !== "string" ||
      !replacementReceiverName.trim()
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "replacementReceiverName no puede estar vacío.",
        },
        { status: 400 },
      );
    }

    // Validar UUIDs y campos opcionales
    if (operatorMemberId && !UUID_REGEX.test(operatorMemberId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message:
            "operatorMemberId debe ser un UUID válido si se proporciona.",
        },
        { status: 400 },
      );
    }
    if (supervisorMemberId && !UUID_REGEX.test(supervisorMemberId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message:
            "supervisorMemberId debe ser un UUID válido si se proporciona.",
        },
        { status: 400 },
      );
    }

    const pinRateKey =
      operatorPin || supervisorPin
        ? `corr-pin:${businessId}:${operatorMemberId || supervisorMemberId || "anon"}:${getClientIp(request)}`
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

    // 3. Invocación RPC v2 canónica
    const result = await executeV2Rpc<CorrectOperationResult>(
      "rpc_correct_operation",
      [
        businessId,
        workstationId,
        idempotencyKey.trim(),
        originalOperationId,
        reason.trim(),
        replacementAmountCents,
        replacementSourceResourceId,
        replacementDestinationResourceId,
        replacementSenderName.trim(),
        replacementReceiverName.trim(),
        sessionToken,
        operatorMemberId || null,
        operatorPin || null,
        replacementCustomerAccountRef || null,
        replacementBankFolio || null,
        replacementCommissionOverrideCents ?? null,
        supervisorPin || null,
        supervisorMemberId || null,
      ],
      { authenticatedUserId: ownerSession?.ownerUserId },
    );

    if (!result.ok) {
      const statusCode =
        result.code === "OPERATIONAL_SESSION_EXPIRED" ||
        result.code === "OPERATIONAL_SESSION_REVOKED" ||
        result.code === "INVALID_OPERATOR_PIN" ||
        result.code === "INVALID_OPERATOR_CREDENTIALS" ||
        result.code === "AUTH_REQUIRED"
          ? 401
          : result.code === "FORBIDDEN_BUSINESS_ACCESS" ||
              result.code === "SUPERVISOR_REQUIRED_FOR_CORRECTION" ||
              result.code === "INVALID_SUPERVISOR_PIN"
            ? 403
            : result.code === "ALREADY_CORRECTED" ||
                result.code === "ORIGINAL_NOT_COMPLETED" ||
                result.code === "IDEMPOTENCY_CONFLICT" ||
                result.code === "CONCURRENT_OPERATION_IN_PROGRESS" ||
                result.code === "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_RPC" ||
                result.code === "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD"
              ? 409
              : 400;

      return NextResponse.json(result, { status: statusCode });
    }

    if (pinRateKey) {
      resetRateLimit(pinRateKey);
    }

    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Error interno procesando corrección de operación.";
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          process.env.NODE_ENV === "production"
            ? "Error interno procesando corrección de operación."
            : message,
        details: buildSafeErrorDetails(error),
      },
      { status: 500 },
    );
  }
}
