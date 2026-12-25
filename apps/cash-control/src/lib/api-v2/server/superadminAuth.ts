import crypto from "node:crypto";
import { cookies } from "next/headers";
import { verifyPassword } from "./auth";

/**
 * Autenticación independiente de Superadministrador de plataforma (Cash-Control V2).
 *
 * REGLAS DE SEGURIDAD:
 * 1. Usa una cookie HttpOnly completamente separada (`cash_control_superadmin_session`)
 *    para no interferir nunca con la sesión de un dueño o cajero.
 * 2. Exige explícitamente las variables de entorno `V2_SUPERADMIN_EMAIL` y
 *    `V2_SUPERADMIN_PASSWORD` en cualquier entorno (sin credenciales por defecto).
 *    Si faltan, el acceso de superadministrador permanece bloqueado por seguridad.
 */

export const SUPERADMIN_SESSION_COOKIE = "cash_control_superadmin_session";
const SUPERADMIN_TTL_SECONDS = 12 * 60 * 60; // 12 horas

export interface SuperadminSessionPayload {
  role: "superadmin";
  email: string;
  iat: number;
  exp: number;
}

function getSuperadminSigningSecret(): string {
  const baseSecret =
    process.env.V2_SUPERADMIN_SECRET || process.env.V2_AUTH_SECRET;
  if (!baseSecret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "CRITICAL SECURITY CONFIGURATION ERROR: V2_AUTH_SECRET es obligatorio en producción.",
      );
    }
    return "cash_control_v2_local_superadmin_secret_2026";
  }
  return `superadmin:${baseSecret}`;
}

export function getSuperadminConfig(): {
  configured: boolean;
  email: string;
  passwordSpec: string;
} {
  const envEmail = process.env.V2_SUPERADMIN_EMAIL?.trim().toLowerCase() ?? "";
  const envPassword = process.env.V2_SUPERADMIN_PASSWORD?.trim() ?? "";

  if (envEmail && envPassword) {
    return {
      configured: true,
      email: envEmail,
      passwordSpec: envPassword,
    };
  }

  return {
    configured: false,
    email: "",
    passwordSpec: "",
  };
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf-8");
  const bufB = Buffer.from(b, "utf-8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifySuperadminCredentials(
  email: string,
  password: string,
): { ok: boolean; notConfigured?: boolean; normalizedEmail?: string } {
  const cfg = getSuperadminConfig();
  if (!cfg.configured) {
    return { ok: false, notConfigured: true };
  }

  const cleanEmail = email.trim().toLowerCase();
  const emailMatches = timingSafeStringEqual(cleanEmail, cfg.email);
  const passwordMatches = cfg.passwordSpec.startsWith("scrypt:")
    ? verifyPassword(password, cfg.passwordSpec)
    : timingSafeStringEqual(password, cfg.passwordSpec);

  if (!emailMatches || !passwordMatches) {
    return { ok: false };
  }

  return { ok: true, normalizedEmail: cfg.email };
}

export function createSuperadminSessionToken(email: string): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SuperadminSessionPayload = {
    role: "superadmin",
    email: email.trim().toLowerCase(),
    iat: now,
    exp: now + SUPERADMIN_TTL_SECONDS,
  };

  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto
    .createHmac("sha256", getSuperadminSigningSecret())
    .update(payloadB64)
    .digest("base64url");

  return `${payloadB64}.${signature}`;
}

export function verifySuperadminSessionToken(
  token: string,
): SuperadminSessionPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payloadB64, signature] = parts;
  const expectedSignature = crypto
    .createHmac("sha256", getSuperadminSigningSecret())
    .update(payloadB64)
    .digest("base64url");

  if (!timingSafeStringEqual(signature, expectedSignature)) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf-8"),
    ) as SuperadminSessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (
      payload.role !== "superadmin" ||
      !payload.email ||
      typeof payload.exp !== "number" ||
      payload.exp < now
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function getAuthenticatedSuperadmin(
  request: Request,
): Promise<SuperadminSessionPayload | null> {
  let token: string | undefined;

  try {
    const cookieStore = await cookies();
    token = cookieStore.get(SUPERADMIN_SESSION_COOKIE)?.value;
  } catch {
    // Fallback al header Cookie
  }

  if (!token) {
    const cookieHeader = request.headers.get("cookie");
    if (cookieHeader) {
      const match = cookieHeader.match(
        new RegExp(`(?:^|;\\s*)${SUPERADMIN_SESSION_COOKIE}=([^;]+)`),
      );
      if (match) {
        token = match[1];
      }
    }
  }

  if (!token) return null;
  return verifySuperadminSessionToken(token);
}
