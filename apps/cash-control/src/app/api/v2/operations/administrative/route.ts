import { NextResponse } from "next/server";
import {
  buildSafeErrorDetails,
  getAuthenticatedOwner,
  requireOwnerOperator,
} from "@/lib/api-v2/server/auth";
import { executeV2Rpc, getV2LocalPool } from "@/lib/api-v2/server/db";
import {
  consumeRateLimit,
  getClientIp,
  resetRateLimit,
} from "@/lib/api-v2/server/rateLimit";
import type {
  AdministrativeMovementCategory,
  AdministrativeMovementResult,
  RegisterAdministrativeMovementParams,
  V2AdministrativeMovementItem,
  V2ApiResponse,
} from "@/lib/api-v2/types";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_CATEGORIES: ReadonlySet<AdministrativeMovementCategory> = new Set([
  "transfer_internal",
  "expense_out",
  "funding_in",
  "owner_capital_injection",
  "owner_drawing_withdrawal",
  "reconciliation_adjustment",
]);

function mapResourceType(
  dbType: string | null | undefined,
): "cash" | "bank" | null {
  if (!dbType) return null;
  return dbType === "cash_box" ? "cash" : "bank";
}

export async function GET(
  request: Request,
): Promise<NextResponse<V2ApiResponse<V2AdministrativeMovementItem[]>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Inicia sesión para consultar los fondos del negocio.",
        },
        { status: 401 },
      );
    }

    const url = new URL(request.url);
    const shiftId = url.searchParams.get("shiftId");
    const limitParam = Number(url.searchParams.get("limit") ?? "200");
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(Math.trunc(limitParam), 1), 500)
      : 200;

    if (shiftId && !UUID_REGEX.test(shiftId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "shiftId debe ser un UUID válido.",
        },
        { status: 400 },
      );
    }

    const pool = getV2LocalPool();
    const params: unknown[] = [ownerSession.businessId];
    let shiftFilterSql = "";
    if (shiftId) {
      params.push(shiftId);
      shiftFilterSql = `AND am.shift_id = $${params.length}`;
    }
    params.push(limit);

    const { rows } = await pool.query(
      `
        SELECT
          am.id,
          am.folio,
          am.shift_id,
          am.category,
          am.amount_cents,
          am.origin_resource_id,
          orig.name AS origin_resource_name,
          orig.type AS origin_resource_type,
          fle_orig.balance_after_cents AS origin_balance_after_cents,
          fle_orig.signed_amount_cents AS origin_signed_amount_cents,
          am.destination_resource_id,
          dest.name AS destination_resource_name,
          dest.type AS destination_resource_type,
          fle_dest.balance_after_cents AS destination_balance_after_cents,
          fle_dest.signed_amount_cents AS destination_signed_amount_cents,
          am.notes,
          am.voucher_url,
          am.operator_member_id,
          bm.full_name AS operator_name,
          bm.role AS operator_role,
          am.created_at
        FROM public.administrative_movements am
        JOIN public.business_members bm
          ON bm.id = am.operator_member_id
         AND bm.business_id = am.business_id
        LEFT JOIN public.treasury_resources orig
          ON orig.id = am.origin_resource_id
         AND orig.business_id = am.business_id
        LEFT JOIN public.treasury_resources dest
          ON dest.id = am.destination_resource_id
         AND dest.business_id = am.business_id
        LEFT JOIN LATERAL (
          SELECT je.id
          FROM public.journal_entries je
          WHERE je.business_id = am.business_id
            AND je.source_entity = 'administrative_movements'
            AND je.source_id = am.id
          ORDER BY je.created_at DESC
          LIMIT 1
        ) je ON true
        LEFT JOIN public.financial_ledger_entries fle_orig
          ON fle_orig.journal_entry_id = je.id
         AND fle_orig.resource_id = am.origin_resource_id
         AND fle_orig.direction = 'OUTFLOW'
        LEFT JOIN public.financial_ledger_entries fle_dest
          ON fle_dest.journal_entry_id = je.id
         AND fle_dest.resource_id = am.destination_resource_id
         AND fle_dest.direction = 'INFLOW'
        WHERE am.business_id = $1
          ${shiftFilterSql}
        ORDER BY am.created_at DESC
        LIMIT $${params.length};
      `,
      params,
    );

    const items: V2AdministrativeMovementItem[] = rows.map((row) => {
      const originAfter =
        row.origin_balance_after_cents !== null &&
        row.origin_balance_after_cents !== undefined
          ? Number(row.origin_balance_after_cents)
          : null;
      const originSigned =
        row.origin_signed_amount_cents !== null &&
        row.origin_signed_amount_cents !== undefined
          ? Number(row.origin_signed_amount_cents)
          : null;
      const destAfter =
        row.destination_balance_after_cents !== null &&
        row.destination_balance_after_cents !== undefined
          ? Number(row.destination_balance_after_cents)
          : null;
      const destSigned =
        row.destination_signed_amount_cents !== null &&
        row.destination_signed_amount_cents !== undefined
          ? Number(row.destination_signed_amount_cents)
          : null;

      return {
        id: row.id,
        folio: row.folio,
        shiftId: row.shift_id ?? null,
        category: row.category as AdministrativeMovementCategory,
        amountCents: Number(row.amount_cents),
        originResourceId: row.origin_resource_id ?? null,
        originResourceName: row.origin_resource_name ?? null,
        originResourceType: mapResourceType(row.origin_resource_type),
        originBalanceBeforeCents:
          originAfter !== null && originSigned !== null
            ? originAfter - originSigned
            : null,
        originBalanceAfterCents: originAfter,
        destinationResourceId: row.destination_resource_id ?? null,
        destinationResourceName: row.destination_resource_name ?? null,
        destinationResourceType: mapResourceType(row.destination_resource_type),
        destinationBalanceBeforeCents:
          destAfter !== null && destSigned !== null
            ? destAfter - destSigned
            : null,
        destinationBalanceAfterCents: destAfter,
        notes: row.notes ?? null,
        voucherUrl: row.voucher_url ?? null,
        operatorMemberId: row.operator_member_id,
        operatorName: row.operator_name,
        operatorRole: row.operator_role as "owner" | "manager" | "cashier",
        createdAt: new Date(row.created_at).toISOString(),
      };
    });

    return NextResponse.json({ ok: true, data: items }, { status: 200 });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Error interno consultando movimientos administrativos.";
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

export async function POST(
  request: Request,
): Promise<NextResponse<V2ApiResponse<AdministrativeMovementResult>>> {
  try {
    // 1. Verificación obligatoria de sesión web autenticada
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Se requiere una sesión válida en el servidor para registrar movimientos de fondos.",
        },
        { status: 401 },
      );
    }

    const body =
      (await request.json()) as Partial<RegisterAdministrativeMovementParams>;

    const {
      businessId: rawBusinessId,
      workstationId: rawWorkstationId,
      idempotencyKey,
      category,
      amountCents,
      originResourceId,
      destinationResourceId,
      accountId,
      sessionToken: bodyToken,
      operatorMemberId: rawOperatorMemberId,
      operatorPin,
      voucherUrl,
      notes,
      authorizedByMemberId,
      supervisorPin,
    } = body;

    // Token operativo de terminal: priorizar cabecera x-terminal-session
    const headerToken = request.headers.get("x-terminal-session");
    const sessionToken = headerToken || bodyToken || null;

    const businessId = rawBusinessId || ownerSession?.businessId || "";

    // 2. Validaciones generales de entrada en servidor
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

    // Control multi-inquilino si el dueño se autenticó
    if (ownerSession && ownerSession.businessId !== businessId) {
      return NextResponse.json(
        {
          ok: false,
          code: "FORBIDDEN_BUSINESS_ACCESS",
          message:
            "El usuario autenticado no tiene autorización sobre esta empresa.",
        },
        { status: 403 },
      );
    }

    let workstationId = rawWorkstationId || "";
    if (!workstationId && ownerSession) {
      const pool = getV2LocalPool();
      const openShiftRes = await pool.query(
        `
          SELECT workstation_id
          FROM public.shifts
          WHERE business_id = $1 AND status = 'open'
          ORDER BY opened_at DESC
          LIMIT 1;
        `,
        [businessId],
      );
      if (openShiftRes.rows[0]?.workstation_id) {
        workstationId = openShiftRes.rows[0].workstation_id;
      } else {
        const wsRes = await pool.query(
          `
            SELECT id
            FROM public.workstations
            WHERE business_id = $1 AND is_active = true
            ORDER BY created_at ASC
            LIMIT 1;
          `,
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

    if (!category || !VALID_CATEGORIES.has(category)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: `Categoría inválida: '${category}'. Categorías válidas: ${Array.from(VALID_CATEGORIES).join(", ")}.`,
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
          code: "INVALID_AMOUNT",
          message: "amountCents debe ser un entero positivo mayor a cero.",
        },
        { status: 400 },
      );
    }

    // Validaciones específicas por categoría
    if (category === "transfer_internal") {
      if (!originResourceId || !UUID_REGEX.test(originResourceId)) {
        return NextResponse.json(
          {
            ok: false,
            code: "VALIDATION_ERROR",
            message:
              "transfer_internal requiere originResourceId como UUID válido.",
          },
          { status: 400 },
        );
      }
      if (!destinationResourceId || !UUID_REGEX.test(destinationResourceId)) {
        return NextResponse.json(
          {
            ok: false,
            code: "VALIDATION_ERROR",
            message:
              "transfer_internal requiere destinationResourceId como UUID válido.",
          },
          { status: 400 },
        );
      }
      if (originResourceId === destinationResourceId) {
        return NextResponse.json(
          {
            ok: false,
            code: "INVALID_TRANSFER_RESOURCES",
            message: "Traslado requiere origen y destino distintos.",
          },
          { status: 400 },
        );
      }
    } else if (
      category === "funding_in" ||
      category === "owner_capital_injection"
    ) {
      if (!destinationResourceId || !UUID_REGEX.test(destinationResourceId)) {
        return NextResponse.json(
          {
            ok: false,
            code: "DESTINATION_REQUIRED",
            message: `${category} requiere destinationResourceId como UUID válido.`,
          },
          { status: 400 },
        );
      }
    } else if (
      category === "expense_out" ||
      category === "owner_drawing_withdrawal"
    ) {
      if (!originResourceId || !UUID_REGEX.test(originResourceId)) {
        return NextResponse.json(
          {
            ok: false,
            code: "ORIGIN_REQUIRED",
            message: `${category} requiere originResourceId como UUID válido.`,
          },
          { status: 400 },
        );
      }
    } else if (category === "reconciliation_adjustment") {
      if (
        (!originResourceId || !UUID_REGEX.test(originResourceId)) &&
        (!destinationResourceId || !UUID_REGEX.test(destinationResourceId))
      ) {
        return NextResponse.json(
          {
            ok: false,
            code: "VALIDATION_ERROR",
            message:
              "reconciliation_adjustment requiere al menos originResourceId o destinationResourceId.",
          },
          { status: 400 },
        );
      }
    }

    const operatorMemberId =
      rawOperatorMemberId ||
      (!sessionToken ? ownerSession?.memberId : null) ||
      null;

    // Validar UUIDs opcionales
    if (accountId && !UUID_REGEX.test(accountId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "accountId debe ser un UUID válido si se proporciona.",
        },
        { status: 400 },
      );
    }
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
    if (authorizedByMemberId && !UUID_REGEX.test(authorizedByMemberId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message:
            "authorizedByMemberId debe ser un UUID válido si se proporciona.",
        },
        { status: 400 },
      );
    }

    // Categorías patrimoniales exclusivas del Dueño/Co-Dueño (validar cookie de operador)
    if (
      category === "owner_capital_injection" ||
      category === "owner_drawing_withdrawal"
    ) {
      const ownerOpCheck = await requireOwnerOperator(request);
      if (!ownerOpCheck.ok) {
        return ownerOpCheck.response as NextResponse<
          V2ApiResponse<AdministrativeMovementResult>
        >;
      }
    }

    const pinRateKey =
      operatorPin || supervisorPin
        ? `adm-pin:${businessId}:${operatorMemberId || authorizedByMemberId || "anon"}:${getClientIp(request)}`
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

    // 3. Invocación RPC v2 a PostgreSQL local
    const result = await executeV2Rpc<AdministrativeMovementResult>(
      "rpc_register_administrative_movement",
      [
        businessId,
        workstationId,
        idempotencyKey.trim(),
        category,
        amountCents,
        originResourceId || null,
        destinationResourceId || null,
        accountId || null,
        sessionToken,
        operatorMemberId,
        operatorPin || null,
        voucherUrl || null,
        notes?.trim() || null,
        authorizedByMemberId || null,
        supervisorPin || null,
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
              result.code === "OWNER_EXCLUSIVE" ||
              result.code === "OPERATOR_NOT_ACTIVE" ||
              result.code === "SUPERVISOR_APPROVAL_REQUIRED"
            ? 403
            : result.code === "IDEMPOTENCY_CONFLICT" ||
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

    if (result.data?.movement_id) {
      const pool = getV2LocalPool();
      const fRes = await pool.query(
        "SELECT folio FROM public.administrative_movements WHERE id = $1 AND business_id = $2 LIMIT 1;",
        [result.data.movement_id, businessId],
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
        : "Error interno procesando movimiento administrativo.";
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          process.env.NODE_ENV === "production"
            ? "Error interno procesando movimiento administrativo."
            : message,
        details: buildSafeErrorDetails(error),
      },
      { status: 500 },
    );
  }
}
