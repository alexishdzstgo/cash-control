import { NextResponse } from "next/server";
import {
  createOperatorSessionToken,
  createOwnerSessionToken,
  OPERATOR_SESSION_COOKIE,
  OWNER_SESSION_COOKIE,
  verifyPassword,
} from "@/lib/api-v2/server/auth";
import { getV2LocalPool } from "@/lib/api-v2/server/db";
import {
  consumeRateLimit,
  getClientIp,
  resetRateLimit,
} from "@/lib/api-v2/server/rateLimit";
import type {
  OwnerLoginParams,
  OwnerLoginResult,
  V2ApiResponse,
} from "@/lib/api-v2/types";

const GENERIC_AUTH_ERROR =
  "Credenciales inválidas. Correo o contraseña incorrectos.";

export async function POST(
  request: Request,
): Promise<NextResponse<V2ApiResponse<OwnerLoginResult>>> {
  try {
    const body = (await request.json()) as Partial<OwnerLoginParams>;
    const { email, password } = body;

    if (!email || typeof email !== "string" || !email.includes("@")) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "Se requiere un correo electrónico válido.",
        },
        { status: 400 },
      );
    }

    if (!password || typeof password !== "string" || password.length < 4) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "La contraseña debe tener al menos 4 caracteres.",
        },
        { status: 400 },
      );
    }

    const normalizedEmail = email.trim().toLowerCase();
    const rateKey = `login:${getClientIp(request)}:${normalizedEmail}`;
    const rate = consumeRateLimit(rateKey, {
      maxAttempts: 10,
      windowMs: 15 * 60 * 1000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        {
          ok: false,
          code: "RATE_LIMITED",
          message: `Demasiados intentos de inicio de sesión. Intenta nuevamente en ${rate.retryAfterSeconds} segundos.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const pool = getV2LocalPool();

    // 1. Buscar primero si corresponde al Dueño titular de una empresa activa
    const ownerQuery = `
      SELECT
        u.id AS web_auth_user_id,
        b.owner_user_id AS owner_user_id,
        u.email,
        u.encrypted_password,
        b.id AS business_id,
        b.commercial_name,
        b.legal_name,
        bm.id AS member_id,
        bm.role AS member_role
      FROM auth.users u
      JOIN public.businesses b ON b.owner_user_id = u.id
      JOIN public.business_members bm
        ON bm.business_id = b.id AND bm.role = 'owner' AND bm.status = 'active'
      WHERE LOWER(u.email) = LOWER($1) AND b.status = 'active'
      ORDER BY b.created_at ASC, bm.created_at ASC
      LIMIT 1;
    `;

    let res = await pool.query(ownerQuery, [normalizedEmail]);
    let row = res.rows[0];

    // 2. Si no es titular, buscar si corresponde a un Co-Dueño / Administrador (manager) activo con acceso web
    if (!row) {
      const coOwnerQuery = `
        SELECT
          u.id AS web_auth_user_id,
          b.owner_user_id AS owner_user_id,
          u.email,
          u.encrypted_password,
          b.id AS business_id,
          b.commercial_name,
          b.legal_name,
          bm.id AS member_id,
          bm.role AS member_role
        FROM auth.users u
        JOIN public.business_member_web_credentials wc ON wc.auth_user_id = u.id
        JOIN public.business_members bm
          ON bm.id = wc.member_id AND bm.role = 'manager' AND bm.status = 'active'
        JOIN public.businesses b ON b.id = wc.business_id AND b.status = 'active'
        WHERE LOWER(u.email) = LOWER($1)
        ORDER BY b.created_at ASC, bm.created_at ASC
        LIMIT 1;
      `;
      res = await pool.query(coOwnerQuery, [normalizedEmail]);
      row = res.rows[0];
    }

    if (
      !row ||
      !row.encrypted_password ||
      !verifyPassword(password, row.encrypted_password)
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message: GENERIC_AUTH_ERROR,
        },
        { status: 401 },
      );
    }

    resetRateLimit(rateKey);

    const wsRes = await pool.query(
      `
      SELECT id, name, code
      FROM public.workstations
      WHERE business_id = $1 AND is_active = true
      ORDER BY created_at ASC
      LIMIT 1;
      `,
      [row.business_id],
    );
    const wsRow = wsRes.rows[0];

    const sessionToken = createOwnerSessionToken({
      ownerUserId: row.owner_user_id,
      webAuthUserId: row.web_auth_user_id,
      memberId: row.member_id,
      memberRole: row.member_role === "manager" ? "manager" : "owner",
      businessId: row.business_id,
      expiresInSeconds: 24 * 60 * 60,
    });

    const responseData: OwnerLoginResult = {
      ownerUserId: row.owner_user_id,
      email: row.email,
      business: {
        id: row.business_id,
        commercialName: row.commercial_name,
        legalName: row.legal_name,
      },
      defaultWorkstation: wsRow
        ? {
            id: wsRow.id,
            name: wsRow.name,
            code: wsRow.code,
          }
        : undefined,
    };

    const response = NextResponse.json(
      {
        ok: true as const,
        data: responseData,
      },
      { status: 200 },
    );

    response.cookies.set({
      name: OWNER_SESSION_COOKIE,
      value: sessionToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 24 * 60 * 60,
    });

    const operatorToken = createOperatorSessionToken({
      businessId: row.business_id,
      memberId: row.member_id,
      memberRole: row.member_role === "manager" ? "manager" : "owner",
      expiresInSeconds: 24 * 60 * 60,
    });
    response.cookies.set({
      name: OPERATOR_SESSION_COOKIE,
      value: operatorToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 24 * 60 * 60,
    });

    return response;
  } catch (error: unknown) {
    console.error("Error interno en /api/v2/auth/login:", error);
    const message =
      process.env.NODE_ENV === "production"
        ? "Error interno al autenticar sesión."
        : error instanceof Error
          ? error.message
          : "Error interno al autenticar sesión.";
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
