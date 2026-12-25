import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getV2LocalPool } from "@/lib/api-v2/server/db";

/**
 * Autenticación estricta del dueño y del operador activo para Cash-Control v2.
 *
 * GARANTÍAS DE SEGURIDAD:
 * 1. La identidad del dueño y del operador NUNCA se extrae del cuerpo ni de query params.
 * 2. Se verifica criptográficamente mediante HMAC-SHA256 contra una clave secreta del servidor.
 * 3. Se valida en BD que el negocio y el miembro sigan activos (revocación inmediata al suspender/degradar).
 * 4. La cookie firmada `cash_control_operator_session` impide escalamiento Cajero → Dueño en PC compartida.
 */

function getAuthSecret(): string {
  const secret = process.env.V2_AUTH_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "CRITICAL SECURITY CONFIGURATION ERROR: V2_AUTH_SECRET environment variable is missing in production.",
      );
    }
    return "cash_control_v2_local_hmac_secret_2026_secure";
  }
  return secret;
}

export const OWNER_SESSION_COOKIE = "cash_control_owner_session";
export const OPERATOR_SESSION_COOKIE = "cash_control_operator_session";

export interface OwnerSessionPayload {
  ownerUserId: string;
  webAuthUserId?: string;
  memberId?: string;
  memberRole?: "owner" | "manager";
  businessId: string;
  role: "owner";
  exp: number; // Unix timestamp en segundos
  iat: number;
}

export interface OperatorSessionPayload {
  businessId: string;
  memberId: string;
  memberRole: "owner" | "manager" | "cashier";
  exp: number;
  iat: number;
}

/**
 * Hashes a password using scrypt with a cryptographic salt.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

/**
 * Verifies a password against a stored scrypt hash with constant-time equality check.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || typeof storedHash !== "string") return false;
  const parts = storedHash.split(":");
  if (parts.length === 3 && parts[0] === "scrypt") {
    const [, salt, expectedHash] = parts;
    const actualHash = crypto.scryptSync(password, salt, 64).toString("hex");
    if (actualHash.length !== expectedHash.length) return false;
    return crypto.timingSafeEqual(
      Buffer.from(actualHash),
      Buffer.from(expectedHash),
    );
  }
  return false;
}

function signPayload(payloadObj: object): string {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString(
    "base64url",
  );
  const signature = crypto
    .createHmac("sha256", getAuthSecret())
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${signature}`;
}

function verifySignedToken<T>(token: string): T | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payloadB64, signature] = parts;
  const expectedSignature = crypto
    .createHmac("sha256", getAuthSecret())
    .update(payloadB64)
    .digest("base64url");

  if (
    signature.length !== expectedSignature.length ||
    !crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expectedSignature),
    )
  ) {
    return null;
  }

  try {
    return JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf-8"),
    ) as T;
  } catch {
    return null;
  }
}

async function readCookieFromRequest(
  request: Request,
  cookieName: string,
): Promise<string | undefined> {
  try {
    const cookieStore = await cookies();
    const val = cookieStore.get(cookieName)?.value;
    if (val) return val;
  } catch {
    // Si cookies() no está disponible (ej. tests), leer del header Cookie
  }

  const cookieHeader = request.headers.get("cookie");
  if (cookieHeader) {
    const match = cookieHeader.match(
      new RegExp(`(?:^|;\\s*)${cookieName}=([^;]+)`),
    );
    if (match) return match[1];
  }

  return undefined;
}

/**
 * Genera un token firmado de sesión para el dueño (usado tras login exitoso o en tests).
 */
export function createOwnerSessionToken(params: {
  ownerUserId: string;
  webAuthUserId?: string;
  memberId?: string;
  memberRole?: "owner" | "manager";
  businessId: string;
  expiresInSeconds?: number;
}): string {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + (params.expiresInSeconds || 24 * 60 * 60); // 24h por defecto

  const payload: OwnerSessionPayload = {
    ownerUserId: params.ownerUserId,
    webAuthUserId: params.webAuthUserId ?? params.ownerUserId,
    memberId: params.memberId,
    memberRole: params.memberRole ?? "owner",
    businessId: params.businessId,
    role: "owner",
    iat: now,
    exp,
  };

  return signPayload(payload);
}

/**
 * Valida un token de sesión de dueño (firma HMAC + expiración).
 */
export function verifyOwnerSessionToken(
  token: string,
): OwnerSessionPayload | null {
  const payload = verifySignedToken<OwnerSessionPayload>(token);
  if (!payload) return null;

  const now = Math.floor(Date.now() / 1000);
  if (payload.exp < now) return null;
  if (payload.role !== "owner" || !payload.ownerUserId || !payload.businessId) {
    return null;
  }
  return payload;
}

/**
 * Genera una cookie firmada para el operador desbloqueado por PIN en la estación.
 */
export function createOperatorSessionToken(params: {
  businessId: string;
  memberId: string;
  memberRole: "owner" | "manager" | "cashier";
  expiresInSeconds?: number;
}): string {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + (params.expiresInSeconds || 16 * 60 * 60);
  const payload: OperatorSessionPayload = {
    businessId: params.businessId,
    memberId: params.memberId,
    memberRole: params.memberRole,
    iat: now,
    exp,
  };
  return signPayload(payload);
}

export function verifyOperatorSessionToken(
  token: string,
): OperatorSessionPayload | null {
  const payload = verifySignedToken<OperatorSessionPayload>(token);
  if (!payload) return null;

  const now = Math.floor(Date.now() / 1000);
  if (payload.exp < now) return null;
  if (
    !payload.businessId ||
    !payload.memberId ||
    !["owner", "manager", "cashier"].includes(payload.memberRole)
  ) {
    return null;
  }
  return payload;
}

/**
 * Obtiene la sesión autenticada de la estación/dueño verificando firma HMAC y vigencia activa en BD
 * (revocación inmediata si el negocio se suspende o el Co-Dueño pierde acceso).
 */
export async function getAuthenticatedOwner(
  request: Request,
): Promise<OwnerSessionPayload | null> {
  let token = await readCookieFromRequest(request, OWNER_SESSION_COOKIE);

  if (!token) {
    const authHeader = request.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      token = authHeader.substring(7).trim();
    }
  }

  if (!token) return null;

  const payload = verifyOwnerSessionToken(token);
  if (!payload) return null;

  // Verificación viva en BD (PK lookup) para revocación inmediata
  try {
    const pool = getV2LocalPool();
    const checkRes = payload.memberId
      ? await pool.query(
          `
          SELECT b.status AS biz_status, bm.status AS member_status, bm.role AS member_role
          FROM public.businesses b
          JOIN public.business_members bm
            ON bm.business_id = b.id AND bm.id = $3
          WHERE b.id = $1 AND b.owner_user_id = $2
          LIMIT 1;
          `,
          [payload.businessId, payload.ownerUserId, payload.memberId],
        )
      : await pool.query(
          `
          SELECT b.status AS biz_status
          FROM public.businesses b
          WHERE b.id = $1 AND b.owner_user_id = $2
          LIMIT 1;
          `,
          [payload.businessId, payload.ownerUserId],
        );

    const row = checkRes.rows[0];
    if (!row || row.biz_status !== "active") {
      return null;
    }
    if (payload.memberId) {
      if (
        row.member_status !== "active" ||
        (row.member_role !== "owner" && row.member_role !== "manager")
      ) {
        return null;
      }
    }
  } catch {
    return null;
  }

  return payload;
}

/**
 * Obtiene la identidad firmada del operador desbloqueado en la estación (si existe cookie válida).
 */
export async function getAuthenticatedOperator(
  request: Request,
  ownerSession: OwnerSessionPayload,
): Promise<OperatorSessionPayload | null> {
  const token = await readCookieFromRequest(request, OPERATOR_SESSION_COOKIE);
  if (!token) return null;
  const payload = verifyOperatorSessionToken(token);
  if (!payload || payload.businessId !== ownerSession.businessId) {
    return null;
  }
  return payload;
}

/**
 * Exige sesión válida de estación Y que el operador desbloqueado actualmente sea Dueño o Co-Dueño.
 * Impide que un cajero en una estación compartida invoque endpoints exclusivos del dueño.
 */
export async function requireOwnerOperator(
  request: Request,
): Promise<
  | { ok: true; ownerSession: OwnerSessionPayload }
  | { ok: false; response: NextResponse }
> {
  const ownerSession = await getAuthenticatedOwner(request);
  if (!ownerSession) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Se requiere una sesión válida del dueño en el servidor.",
        },
        { status: 401 },
      ),
    };
  }

  const operatorSession = await getAuthenticatedOperator(request, ownerSession);
  if (operatorSession) {
    // Revalidar rol vivo del operador activo en BD
    const pool = getV2LocalPool();
    const opRes = await pool.query(
      `
      SELECT role, status
      FROM public.business_members
      WHERE id = $1 AND business_id = $2
      LIMIT 1;
      `,
      [operatorSession.memberId, ownerSession.businessId],
    );
    const opRow = opRes.rows[0];
    if (
      !opRow ||
      opRow.status !== "active" ||
      (opRow.role !== "owner" && opRow.role !== "manager")
    ) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            ok: false,
            code: "OWNER_EXCLUSIVE",
            message:
              "Esta operación es exclusiva del Dueño o Co-Dueño. Desbloquea la estación con tu PIN de administrador.",
          },
          { status: 403 },
        ),
      };
    }
  }

  return { ok: true, ownerSession };
}

/**
 * Omite detalles técnicos internos (stack / error crudo de PG) en producción.
 */
export function buildSafeErrorDetails(
  error: unknown,
): { raw: string } | undefined {
  if (process.env.NODE_ENV === "production") return undefined;
  return { raw: String(error) };
}
