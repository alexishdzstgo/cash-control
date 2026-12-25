import { NextResponse } from "next/server";
import {
  buildSafeErrorDetails,
  getAuthenticatedOwner,
} from "@/lib/api-v2/server/auth";
import { executeV2Rpc, getV2LocalPool } from "@/lib/api-v2/server/db";
import type {
  CustomerOperationResult,
  RegisterCustomerOperationParams,
  V2ApiResponse,
} from "@/lib/api-v2/types";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
): Promise<NextResponse<V2ApiResponse<CustomerOperationResult>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "Tu sesión expiró o no estás autenticado. Inicia sesión para registrar operaciones.",
        },
        { status: 401 },
      );
    }

    const body =
      (await request.json()) as Partial<RegisterCustomerOperationParams>;

    const {
      businessId,
      workstationId,
      idempotencyKey,
      type,
      amountCents,
      sourceResourceId,
      destinationResourceId,
      senderName,
      receiverName,
      sessionToken: bodyToken,
      operatorMemberId,
      operatorPin,
      customerAccountRef,
      whatsappLast4,
      bankFolio,
      notes,
      commissionOverrideCents,
      supervisorPin,
      supervisorMemberId,
      commissionMode,
    } = body;

    // Token operativo de terminal: priorizar cabecera x-terminal-session
    const headerToken = request.headers.get("x-terminal-session");
    const sessionToken = headerToken || bodyToken || null;

    // 1. Validaciones de entrada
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

    if (type !== "deposit" && type !== "withdrawal") {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "type debe ser 'deposit' o 'withdrawal'.",
        },
        { status: 400 },
      );
    }

    if (
      commissionMode &&
      commissionMode !== "deposited" &&
      commissionMode !== "cash" &&
      commissionMode !== "deducted"
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "commissionMode debe ser 'deposited', 'cash' o 'deducted'.",
        },
        { status: 400 },
      );
    }

    if (
      typeof amountCents !== "number" ||
      !Number.isInteger(amountCents) ||
      amountCents <= 0
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "amountCents debe ser un entero positivo mayor a cero.",
        },
        { status: 400 },
      );
    }

    if (!sourceResourceId || !UUID_REGEX.test(sourceResourceId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "sourceResourceId debe ser un UUID válido.",
        },
        { status: 400 },
      );
    }

    if (!destinationResourceId || !UUID_REGEX.test(destinationResourceId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "destinationResourceId debe ser un UUID válido.",
        },
        { status: 400 },
      );
    }

    if (sourceResourceId === destinationResourceId) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message:
            "sourceResourceId y destinationResourceId deben ser distintos.",
        },
        { status: 400 },
      );
    }

    if (!senderName || typeof senderName !== "string" || !senderName.trim()) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "senderName no puede estar vacío.",
        },
        { status: 400 },
      );
    }

    if (
      !receiverName ||
      typeof receiverName !== "string" ||
      !receiverName.trim()
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "receiverName no puede estar vacío.",
        },
        { status: 400 },
      );
    }

    const normalizedWhatsappLast4 =
      typeof whatsappLast4 === "string" ? whatsappLast4.trim() : "";

    if (
      normalizedWhatsappLast4 !== "" &&
      !/^\d{4}$/.test(normalizedWhatsappLast4)
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message:
            "Los últimos 4 dígitos de WhatsApp deben ser exactamente 4 números.",
        },
        { status: 400 },
      );
    }

    // 2. Invocar RPC canónica de operación financiera (con contexto de dueño autenticado)
    const result = await executeV2Rpc<CustomerOperationResult>(
      "rpc_register_customer_operation",
      [
        businessId,
        workstationId,
        idempotencyKey.trim(),
        type,
        amountCents,
        sourceResourceId,
        destinationResourceId,
        senderName.trim(),
        receiverName.trim(),
        sessionToken,
        operatorMemberId || ownerSession.memberId || null,
        operatorPin || null,
        customerAccountRef || null,
        bankFolio || null,
        notes || null,
        commissionOverrideCents ?? null,
        supervisorPin || null,
        supervisorMemberId || null,
        commissionMode || "deposited",
      ],
      { authenticatedUserId: ownerSession.ownerUserId },
    );

    if (!result.ok) {
      const statusCode =
        result.code === "OPERATIONAL_SESSION_EXPIRED" ||
        result.code === "OPERATIONAL_SESSION_REVOKED" ||
        result.code === "INVALID_OPERATOR_PIN" ||
        result.code === "AUTH_REQUIRED"
          ? 401
          : result.code === "FORBIDDEN_BUSINESS_ACCESS" ||
              result.code === "OPERATOR_NOT_ACTIVE" ||
              result.code === "SUPERVISOR_APPROVAL_REQUIRED"
            ? 403
            : result.code === "IDEMPOTENCY_CONFLICT" ||
                result.code === "CONCURRENT_OPERATION_IN_PROGRESS"
              ? 409
              : 400;

      return NextResponse.json(result, { status: statusCode });
    }

    if (result.data?.operation_id) {
      if (normalizedWhatsappLast4 !== "") {
        const waRes = await executeV2Rpc(
          "rpc_set_operation_whatsapp_last4",
          [businessId, result.data.operation_id, normalizedWhatsappLast4],
          { authenticatedUserId: ownerSession.ownerUserId },
        );
        if (!waRes.ok) {
          console.error(
            "[v2/operations/customer] No se pudo guardar whatsapp_last4:",
            waRes.message,
          );
        }
      }

      const pool = getV2LocalPool();
      const fRes = await pool.query(
        "SELECT folio FROM public.operations WHERE id = $1 LIMIT 1;",
        [result.data.operation_id],
      );
      if (fRes.rows[0]?.folio) {
        result.data.folio = fRes.rows[0].folio;
      }
    }

    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Error interno procesando operación de cliente.";
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          process.env.NODE_ENV === "production"
            ? "Error interno procesando operación de cliente."
            : message,
        details: buildSafeErrorDetails(error),
      },
      { status: 500 },
    );
  }
}
