import { NextResponse } from "next/server";
import {
  consumeRateLimit,
  getClientIp,
  resetRateLimit,
} from "@/lib/api-v2/server/rateLimit";
import {
  createSuperadminSessionToken,
  SUPERADMIN_SESSION_COOKIE,
  verifySuperadminCredentials,
} from "@/lib/api-v2/server/superadminAuth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      email?: string;
      password?: string;
    };

    const email = typeof body.email === "string" ? body.email.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !password) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "Ingresa el correo y la contraseña de superadministrador.",
        },
        { status: 400 },
      );
    }

    const rateKey = `superadmin-login:${getClientIp(request)}:${email.toLowerCase()}`;
    const rate = consumeRateLimit(rateKey, {
      maxAttempts: 8,
      windowMs: 15 * 60 * 1000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        {
          ok: false,
          code: "RATE_LIMITED",
          message: `Demasiados intentos. Intenta nuevamente en ${rate.retryAfterSeconds} segundos.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const result = verifySuperadminCredentials(email, password);
    if (result.notConfigured) {
      return NextResponse.json(
        {
          ok: false,
          code: "SUPERADMIN_NOT_CONFIGURED",
          message:
            "El acceso de superadministrador no está habilitado en las variables de entorno del servidor.",
        },
        { status: 503 },
      );
    }

    if (!result.ok || !result.normalizedEmail) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message: "Credenciales de superadministrador inválidas.",
        },
        { status: 401 },
      );
    }

    resetRateLimit(rateKey);
    const token = createSuperadminSessionToken(result.normalizedEmail);

    const response = NextResponse.json(
      {
        ok: true,
        data: {
          email: result.normalizedEmail,
          role: "superadmin",
        },
      },
      { status: 200 },
    );

    response.cookies.set(SUPERADMIN_SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 12 * 60 * 60,
    });

    return response;
  } catch (error: unknown) {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Error autenticando superadministrador.",
      },
      { status: 500 },
    );
  }
}
