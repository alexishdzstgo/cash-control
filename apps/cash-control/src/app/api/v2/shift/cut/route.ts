import { NextResponse } from "next/server";
import {
  buildSafeErrorDetails,
  getAuthenticatedOperator,
  getAuthenticatedOwner,
} from "@/lib/api-v2/server/auth";
import { executeV2Rpc, getV2LocalPool } from "@/lib/api-v2/server/db";
import {
  consumeRateLimit,
  getClientIp,
  resetRateLimit,
} from "@/lib/api-v2/server/rateLimit";
import type {
  PerformCutParams,
  PerformCutResult,
  V2ApiResponse,
} from "@/lib/api-v2/types";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
): Promise<NextResponse<V2ApiResponse<PerformCutResult>>> {
  try {
    // 1. Verificación obligatoria de sesión de estación autenticada
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Se requiere una sesión válida en el servidor para confirmar el corte de caja.",
        },
        { status: 401 },
      );
    }
    const operatorCookie = await getAuthenticatedOperator(
      request,
      ownerSession,
    );

    const body = (await request.json()) as Partial<PerformCutParams>;

    const {
      businessId,
      workstationId,
      idempotencyKey,
      auditedShiftIds,
      cashCounts,
      bankAudits,
      sessionToken: bodyToken,
      operatorMemberId,
      operatorPin,
      notes,
    } = body;

    // Token operativo de terminal: priorizar cabecera x-terminal-session
    const headerToken = request.headers.get("x-terminal-session");
    const sessionToken = headerToken || bodyToken || null;

    // 2. Validaciones generales de entrada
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

    if (ownerSession.businessId !== businessId) {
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

    // Validar auditedShiftIds si se proporcionó
    if (auditedShiftIds !== undefined && auditedShiftIds !== null) {
      if (!Array.isArray(auditedShiftIds)) {
        return NextResponse.json(
          {
            ok: false,
            code: "VALIDATION_ERROR",
            message: "auditedShiftIds debe ser un arreglo de UUIDs.",
          },
          { status: 400 },
        );
      }
      for (const shiftId of auditedShiftIds) {
        if (!shiftId || !UUID_REGEX.test(shiftId)) {
          return NextResponse.json(
            {
              ok: false,
              code: "VALIDATION_ERROR",
              message: `ID de turno auditado inválido: '${shiftId}'. Debe ser un UUID.`,
            },
            { status: 400 },
          );
        }
      }
    }

    // Validar conteos de caja física (cashCounts)
    if (cashCounts !== undefined && cashCounts !== null) {
      if (!Array.isArray(cashCounts)) {
        return NextResponse.json(
          {
            ok: false,
            code: "VALIDATION_ERROR",
            message: "cashCounts debe ser un arreglo.",
          },
          { status: 400 },
        );
      }
      for (const item of cashCounts) {
        if (!item.resource_id || !UUID_REGEX.test(item.resource_id)) {
          return NextResponse.json(
            {
              ok: false,
              code: "VALIDATION_ERROR",
              message: `resource_id inválido en conteo de caja: '${item.resource_id}'. Debe ser un UUID.`,
            },
            { status: 400 },
          );
        }
        if (
          typeof item.counted_amount_cents !== "number" ||
          !Number.isInteger(item.counted_amount_cents) ||
          item.counted_amount_cents < 0
        ) {
          return NextResponse.json(
            {
              ok: false,
              code: "VALIDATION_ERROR",
              message:
                "counted_amount_cents debe ser un entero mayor o igual a cero.",
            },
            { status: 400 },
          );
        }
      }
    }

    // Validar auditorías bancarias (bankAudits)
    if (bankAudits !== undefined && bankAudits !== null) {
      if (!Array.isArray(bankAudits)) {
        return NextResponse.json(
          {
            ok: false,
            code: "VALIDATION_ERROR",
            message: "bankAudits debe ser un arreglo.",
          },
          { status: 400 },
        );
      }
      for (const item of bankAudits) {
        if (!item.resource_id || !UUID_REGEX.test(item.resource_id)) {
          return NextResponse.json(
            {
              ok: false,
              code: "VALIDATION_ERROR",
              message: `resource_id inválido en auditoría bancaria: '${item.resource_id}'. Debe ser un UUID.`,
            },
            { status: 400 },
          );
        }
        if (
          typeof item.observed_balance_cents !== "number" ||
          !Number.isInteger(item.observed_balance_cents) ||
          item.observed_balance_cents < 0
        ) {
          return NextResponse.json(
            {
              ok: false,
              code: "VALIDATION_ERROR",
              message:
                "observed_balance_cents debe ser un entero mayor o igual a cero.",
            },
            { status: 400 },
          );
        }
      }
    }

    // Autenticación de operador / terminal
    let effectiveSessionToken = sessionToken?.trim() || null;
    let effectiveOperatorMemberId = operatorMemberId || null;

    // Si la petición proviene de un dueño o responsable autenticado vía sesión web (sin token o con token expirado)
    if (ownerSession.businessId === businessId) {
      const pool = getV2LocalPool();

      let tokenIsValid = false;
      if (effectiveSessionToken) {
        const crypto = await import("node:crypto");
        const hash = crypto
          .createHash("sha256")
          .update(effectiveSessionToken)
          .digest("hex");
        const sessRes = await pool.query(
          `SELECT id FROM public.terminal_operator_sessions
           WHERE session_token_hash = $1
             AND business_id = $2
             AND workstation_id = $3
             AND expires_at > clock_timestamp()
             AND revoked_at IS NULL
           LIMIT 1;`,
          [hash, businessId, workstationId],
        );
        tokenIsValid = Boolean(sessRes.rows[0]);
      }

      if (!tokenIsValid) {
        // Priorizar la identidad firmada de la cookie de operador sobre el body
        if (operatorCookie?.memberId) {
          effectiveOperatorMemberId = operatorCookie.memberId;
        }
        if (!effectiveOperatorMemberId) {
          const memberRes = await pool.query(
            `SELECT id FROM public.business_members
             WHERE business_id = $1 AND (auth_user_id = $2 OR role = 'owner') AND status = 'active'
             ORDER BY created_at ASC
             LIMIT 1;`,
            [businessId, ownerSession.ownerUserId],
          );
          effectiveOperatorMemberId = memberRes.rows[0]?.id || null;
        }

        if (effectiveOperatorMemberId) {
          const actorRes = await pool.query(
            `SELECT id, role, status FROM public.business_members
             WHERE id = $1 AND business_id = $2 AND status = 'active'
             LIMIT 1;`,
            [effectiveOperatorMemberId, businessId],
          );
          const actorRow = actorRes.rows[0];
          if (!actorRow) {
            return NextResponse.json(
              {
                ok: false,
                code: "INVALID_OPERATOR_CREDENTIALS",
                message: "El operador no existe o está inactivo.",
              },
              { status: 403 },
            );
          }

          const shiftRes = await pool.query(
            `SELECT id FROM public.shifts
             WHERE business_id = $1 AND workstation_id = $2 AND status = 'open'
             ORDER BY opened_at DESC
             LIMIT 1;`,
            [businessId, workstationId],
          );
          const openShiftId =
            shiftRes.rows[0]?.id || auditedShiftIds?.[0] || null;

          if (openShiftId) {
            const partRes = await pool.query(
              `SELECT id, role_in_shift FROM public.shift_participants
               WHERE business_id = $1 AND shift_id = $2 AND member_id = $3 AND status = 'active'
               LIMIT 1;`,
              [businessId, openShiftId, effectiveOperatorMemberId],
            );
            const activePart = partRes.rows[0];
            const isOwnerOrManager =
              actorRow.role === "owner" || actorRow.role === "manager";
            const isShiftResponsible =
              activePart?.role_in_shift === "responsible";

            // Solo el responsable activo del turno o un Dueño/Co-Dueño pueden autorizar el corte
            if (!isOwnerOrManager && !isShiftResponsible) {
              return NextResponse.json(
                {
                  ok: false,
                  code: "OWNER_EXCLUSIVE",
                  message:
                    "Solo el responsable actual del turno o el Dueño pueden confirmar y cerrar el corte de caja.",
                },
                { status: 403 },
              );
            }

            if (!activePart && isOwnerOrManager) {
              const hasResponsibleRes = await pool.query(
                `SELECT 1 FROM public.shift_participants
                 WHERE business_id = $1 AND shift_id = $2 AND role_in_shift = 'responsible' AND status = 'active'
                 LIMIT 1;`,
                [businessId, openShiftId],
              );
              const assignedRole = hasResponsibleRes.rows[0]
                ? "support"
                : "responsible";
              await pool.query(
                `INSERT INTO public.shift_participants (business_id, shift_id, member_id, role_in_shift, joined_at, status)
                 VALUES ($1, $2, $3, $4, clock_timestamp(), 'active');`,
                [
                  businessId,
                  openShiftId,
                  effectiveOperatorMemberId,
                  assignedRole,
                ],
              );
            }

            const crypto = await import("node:crypto");
            const rawToken = crypto.randomBytes(32).toString("hex");
            const tokenHash = crypto
              .createHash("sha256")
              .update(rawToken)
              .digest("hex");

            await pool.query(
              `UPDATE public.terminal_operator_sessions
               SET revoked_at = clock_timestamp(), revoked_reason = 'SUPERSEDED_FOR_CUT'
               WHERE business_id = $1 AND workstation_id = $2 AND revoked_at IS NULL;`,
              [businessId, workstationId],
            );

            await pool.query(
              `INSERT INTO public.terminal_operator_sessions (
                business_id, workstation_id, shift_id, operator_member_id, session_token_hash,
                created_at, expires_at
              ) VALUES (
                $1, $2, $3, $4, $5,
                clock_timestamp(), clock_timestamp() + INTERVAL '16 hours'
              );`,
              [
                businessId,
                workstationId,
                openShiftId,
                effectiveOperatorMemberId,
                tokenHash,
              ],
            );

            effectiveSessionToken = rawToken;
          }
        }
      }
    }

    const pinRateKey =
      operatorPin && effectiveOperatorMemberId
        ? `cut-pin:${businessId}:${effectiveOperatorMemberId}:${getClientIp(request)}`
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

    const hasSessionToken = Boolean(effectiveSessionToken?.trim());
    const hasOperatorCredentials = Boolean(
      effectiveOperatorMemberId &&
        UUID_REGEX.test(effectiveOperatorMemberId) &&
        operatorPin &&
        /^\d{4}$/.test(operatorPin),
    );

    if (!hasSessionToken && !hasOperatorCredentials) {
      return NextResponse.json(
        {
          ok: false,
          code: "AUTH_REQUIRED",
          message:
            "Se requiere token de sesión operativo o credenciales de operador (memberId + PIN).",
        },
        { status: 401 },
      );
    }

    // 3. Invocar rpc_perform_cut_reconciliation
    const result = await executeV2Rpc<PerformCutResult>(
      "rpc_perform_cut_reconciliation",
      [
        businessId,
        workstationId,
        idempotencyKey.trim(),
        auditedShiftIds && auditedShiftIds.length > 0 ? auditedShiftIds : null,
        cashCounts ? JSON.stringify(cashCounts) : JSON.stringify([]),
        bankAudits ? JSON.stringify(bankAudits) : JSON.stringify([]),
        effectiveSessionToken,
        effectiveOperatorMemberId || null,
        operatorPin || null,
        notes || null,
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
              result.code === "OWNER_EXCLUSIVE"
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

    // 8. Al confirmarse el corte exitosamente, cerrar formalmente el turno y liberar participantes
    try {
      const pool = getV2LocalPool();
      const closedByMemberId =
        effectiveOperatorMemberId && UUID_REGEX.test(effectiveOperatorMemberId)
          ? effectiveOperatorMemberId
          : null;

      if (auditedShiftIds && auditedShiftIds.length > 0) {
        await pool.query(
          `UPDATE public.shifts
           SET status = 'closed',
               closed_at = clock_timestamp(),
               closed_by_member_id = COALESCE(closed_by_member_id, $3::uuid),
               updated_at = clock_timestamp()
           WHERE business_id = $1 AND id = ANY($2::uuid[]) AND status = 'open';`,
          [businessId, auditedShiftIds, closedByMemberId],
        );
        await pool.query(
          `UPDATE public.shift_participants
           SET status = 'left', left_at = clock_timestamp()
           WHERE business_id = $1 AND shift_id = ANY($2::uuid[]) AND status = 'active';`,
          [businessId, auditedShiftIds],
        );
      } else {
        const closedShifts = await pool.query(
          `UPDATE public.shifts
           SET status = 'closed',
               closed_at = clock_timestamp(),
               closed_by_member_id = COALESCE(closed_by_member_id, $3::uuid),
               updated_at = clock_timestamp()
           WHERE business_id = $1 AND workstation_id = $2 AND status = 'open'
           RETURNING id;`,
          [businessId, workstationId, closedByMemberId],
        );
        if (closedShifts.rowCount && closedShifts.rowCount > 0) {
          const shiftIds = closedShifts.rows.map((r) => r.id);
          await pool.query(
            `UPDATE public.shift_participants
             SET status = 'left', left_at = clock_timestamp()
             WHERE business_id = $1 AND shift_id = ANY($2::uuid[]) AND status = 'active';`,
            [businessId, shiftIds],
          );
        }
      }

      await pool.query(
        `UPDATE public.terminal_operator_sessions
         SET revoked_at = clock_timestamp(), revoked_reason = 'SHIFT_CLOSED_BY_CUT'
         WHERE business_id = $1 AND workstation_id = $2 AND revoked_at IS NULL;`,
        [businessId, workstationId],
      );
    } catch (cleanupErr) {
      const detail =
        cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr);
      console.error(
        "Error cerrando turnos tras confirmación de corte:",
        cleanupErr,
      );
      return NextResponse.json(
        {
          ok: false,
          code: "SHIFT_CLOSE_FAILED",
          message: `El corte contable se registró (${result.data.folio}), pero no se pudo cerrar el estado del turno en la base de datos. Recarga y verifica el estado del turno antes de volver a intentarlo.`,
          details:
            process.env.NODE_ENV === "production"
              ? {
                  cutId: result.data.cut_id,
                  cutFolio: result.data.folio,
                }
              : {
                  cutId: result.data.cut_id,
                  cutFolio: result.data.folio,
                  raw: detail,
                },
        },
        { status: 500 },
      );
    }

    if (result.data?.cut_id) {
      const pool = getV2LocalPool();
      const fRes = await pool.query(
        "SELECT folio FROM public.cuts WHERE id = $1 AND business_id = $2 LIMIT 1;",
        [result.data.cut_id, businessId],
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
        : "Error interno procesando corte y conciliación.";
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          process.env.NODE_ENV === "production"
            ? "Error interno procesando corte y conciliación."
            : message,
        details: buildSafeErrorDetails(error),
      },
      { status: 500 },
    );
  }
}
