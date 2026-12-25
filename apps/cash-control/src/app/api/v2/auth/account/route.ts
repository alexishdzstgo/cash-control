import { NextResponse } from "next/server";
import {
  hashPassword,
  requireOwnerOperator,
  verifyPassword,
} from "@/lib/api-v2/server/auth";
import { executeV2Rpc, getV2LocalPool } from "@/lib/api-v2/server/db";
import {
  consumeRateLimit,
  getClientIp,
  resetRateLimit,
} from "@/lib/api-v2/server/rateLimit";
import type {
  UpdateOwnCredentialsParams,
  V2ApiResponse,
} from "@/lib/api-v2/types";

export async function PATCH(
  request: Request,
): Promise<NextResponse<V2ApiResponse<{ updated: boolean; email: string }>>> {
  try {
    const authCheck = await requireOwnerOperator(request);
    if (!authCheck.ok) {
      return authCheck.response as NextResponse<
        V2ApiResponse<{ updated: boolean; email: string }>
      >;
    }
    const ownerSession = authCheck.ownerSession;

    const body = (await request.json()) as Partial<UpdateOwnCredentialsParams>;
    const currentPassword =
      typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newEmail =
      typeof body.newEmail === "string" ? body.newEmail.trim() : "";
    const newPassword =
      typeof body.newPassword === "string" ? body.newPassword : "";
    const newPin = typeof body.newPin === "string" ? body.newPin.trim() : "";

    if (!currentPassword) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message:
            "Ingresa tu contraseña actual para confirmar los cambios de seguridad.",
        },
        { status: 400 },
      );
    }

    if (!newEmail && !newPassword && !newPin) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message:
            "Indica al menos un dato a actualizar (nuevo correo, nueva contraseña o nuevo PIN).",
        },
        { status: 400 },
      );
    }

    if (newEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(newEmail)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "El nuevo correo electrónico no tiene un formato válido.",
        },
        { status: 400 },
      );
    }

    if (newPassword && newPassword.length < 6) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "La nueva contraseña debe tener al menos 6 caracteres.",
        },
        { status: 400 },
      );
    }

    if (newPin && !/^\d{4}$/.test(newPin)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "El nuevo PIN debe tener exactamente 4 dígitos numéricos.",
        },
        { status: 400 },
      );
    }

    const webAuthUid = ownerSession.webAuthUserId ?? ownerSession.ownerUserId;
    const rateKey = `account-update:${webAuthUid}:${getClientIp(request)}`;
    const rate = consumeRateLimit(rateKey, {
      maxAttempts: 8,
      windowMs: 15 * 60 * 1000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        {
          ok: false,
          code: "RATE_LIMITED",
          message: `Demasiados intentos fallidos. Intenta nuevamente en ${rate.retryAfterSeconds} segundos.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const pool = getV2LocalPool();

    const userRes = await pool.query(
      `SELECT id, email, encrypted_password FROM auth.users WHERE id = $1 LIMIT 1;`,
      [webAuthUid],
    );
    const userRow = userRes.rows[0];

    if (
      !userRow?.encrypted_password ||
      !verifyPassword(currentPassword, userRow.encrypted_password)
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message: "La contraseña actual es incorrecta.",
        },
        { status: 401 },
      );
    }

    resetRateLimit(rateKey);

    let memberId = ownerSession.memberId ?? null;
    if (!memberId) {
      const mRes = await pool.query(
        `SELECT id FROM public.business_members WHERE business_id = $1 AND role = 'owner' AND status = 'active' ORDER BY created_at ASC LIMIT 1;`,
        [ownerSession.businessId],
      );
      memberId = mRes.rows[0]?.id ?? null;
    }

    const newPasswordHash = newPassword ? hashPassword(newPassword) : null;

    const result = await executeV2Rpc<{ updated: boolean; email: string }>(
      "rpc_update_own_credentials",
      [
        ownerSession.businessId,
        webAuthUid,
        memberId,
        newEmail || null,
        newPasswordHash,
        newPin || null,
      ],
      { authenticatedUserId: ownerSession.ownerUserId },
    );

    if (!result.ok) {
      return NextResponse.json(result, { status: 400 });
    }

    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Error actualizando credenciales de la cuenta.";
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
