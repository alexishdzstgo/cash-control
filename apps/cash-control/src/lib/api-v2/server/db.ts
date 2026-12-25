import { Pool, type PoolClient, type PoolConfig, type QueryResult } from "pg";
import { normalizeV2Error } from "../errors";
import type { V2ApiResponse } from "../types";

/**
 * Adaptador de base de datos PostgreSQL para Cash-Control V2.
 *
 * Modos de operación:
 * 1. Desarrollo local (NODE_ENV !== "production" y V2_ALLOW_REMOTE_DB !== "true"):
 *    - Solo permite conexiones a PostgreSQL local (`localhost`, `127.0.0.1`, `::1` o interfaz WSL `172.16-31.x.x`)
 *      y base de datos `cash_control_test`.
 *    - Bloquea cualquier intento accidental de conectarse a Supabase Cloud o dominios remotos.
 * 2. Producción (NODE_ENV === "production"):
 *    - Requiere `V2_DATABASE_URL` o `DATABASE_URL` (compatible con Supabase Cloud Direct/Pooler,
 *      Neon, Railway, RDS o PostgreSQL propio) o parámetros explícitos `V2_PG_*`.
 *    - Nunca usa credenciales locales por defecto.
 *    - Activa SSL automáticamente en conexiones remotas (configurable con `V2_PG_SSL`).
 */

const DEFAULT_LOCAL_PG_HOST = "172.30.48.235";
const DEFAULT_LOCAL_PG_PORT = 5433;
const DEFAULT_LOCAL_PG_DATABASE = "cash_control_test";
const DEFAULT_LOCAL_PG_USER = "cash_control_app";
const DEFAULT_LOCAL_PG_PASSWORD = "v2_app_local_pass_2026";

function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === "production";
}

function isLocalGuardActive(): boolean {
  return !isProductionRuntime() && process.env.V2_ALLOW_REMOTE_DB !== "true";
}

function isLocalHostAddress(host: string): boolean {
  const normalizedHost = host.toLowerCase().trim();
  const isLoopback =
    normalizedHost === "localhost" ||
    normalizedHost === "127.0.0.1" ||
    normalizedHost === "::1";
  const isWslLocalInterface =
    /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(normalizedHost);
  return isLoopback || isWslLocalInterface;
}

export function assertLocalTarget(host: string, database: string): void {
  const normalizedHost = host.toLowerCase().trim();
  const normalizedDb = database.toLowerCase().trim();

  if (
    normalizedHost.includes("supabase.co") ||
    normalizedHost.includes("supabase.com") ||
    normalizedHost.includes("amazonaws.com") ||
    normalizedHost.includes(".com") ||
    normalizedHost.includes(".io") ||
    normalizedHost.includes(".net")
  ) {
    throw new Error(
      "FATAL SECURITY VIOLATION: Se detectó un intento de conexión a un dominio remoto en modo desarrollo local. Operación cancelada inmediatamente.",
    );
  }

  if (!isLocalHostAddress(normalizedHost)) {
    throw new Error(
      `FATAL SECURITY VIOLATION: El host configurado "${host}" no es una interfaz local ni WSL autorizada. Acceso abortado.`,
    );
  }

  if (normalizedDb !== DEFAULT_LOCAL_PG_DATABASE) {
    throw new Error(
      `FATAL SECURITY VIOLATION: La base de datos "${database}" no es ${DEFAULT_LOCAL_PG_DATABASE}. Operación cancelada.`,
    );
  }
}

function resolveSslConfig(
  connectionHost: string | undefined,
  connectionString?: string,
): PoolConfig["ssl"] {
  const sslMode = (process.env.V2_PG_SSL || "").toLowerCase().trim();

  if (sslMode === "disable" || sslMode === "false" || sslMode === "off") {
    return false;
  }

  if (sslMode === "verify-full" || sslMode === "strict") {
    return { rejectUnauthorized: true };
  }

  if (sslMode === "require" || sslMode === "true") {
    return { rejectUnauthorized: false };
  }

  if (connectionString?.toLowerCase().includes("sslmode=disable")) {
    return false;
  }

  // En conexiones remotas (ej. Supabase Cloud / Supavisor / RDS), activar SSL automáticamente
  if (connectionHost && !isLocalHostAddress(connectionHost)) {
    return { rejectUnauthorized: false };
  }

  return undefined;
}

function buildPoolConfig(): PoolConfig {
  const poolMax = Number.parseInt(process.env.V2_PG_POOL_MAX || "10", 10);
  const connectionTimeoutMillis = Number.parseInt(
    process.env.V2_PG_CONNECT_TIMEOUT_MS ||
      (isProductionRuntime() ? "10000" : "5000"),
    10,
  );

  const connectionString = (
    process.env.V2_DATABASE_URL ||
    process.env.DATABASE_URL ||
    ""
  ).trim();

  if (!isLocalGuardActive()) {
    if (connectionString) {
      let parsedHost: string | undefined;
      try {
        parsedHost = new URL(connectionString).hostname;
      } catch {
        throw new Error(
          "CONFIGURATION ERROR: V2_DATABASE_URL / DATABASE_URL no tiene un formato URI válido de PostgreSQL.",
        );
      }

      return {
        connectionString,
        ssl: resolveSslConfig(parsedHost, connectionString),
        max: Number.isFinite(poolMax) ? poolMax : 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: Number.isFinite(connectionTimeoutMillis)
          ? connectionTimeoutMillis
          : 10000,
      };
    }

    const host = (process.env.V2_PG_HOST || "").trim();
    const port = Number.parseInt(process.env.V2_PG_PORT || "5432", 10);
    const database = (process.env.V2_PG_DATABASE || "").trim();
    const user = (process.env.V2_PG_USER || "").trim();
    const password = process.env.V2_PG_PASSWORD || "";

    if (!host || !database || !user || !password) {
      throw new Error(
        "CRITICAL CONFIGURATION ERROR: En producción debes configurar V2_DATABASE_URL (o DATABASE_URL), o bien V2_PG_HOST, V2_PG_DATABASE, V2_PG_USER y V2_PG_PASSWORD.",
      );
    }

    return {
      host,
      port: Number.isFinite(port) ? port : 5432,
      database,
      user,
      password,
      ssl: resolveSslConfig(host),
      max: Number.isFinite(poolMax) ? poolMax : 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: Number.isFinite(connectionTimeoutMillis)
        ? connectionTimeoutMillis
        : 10000,
    };
  }

  // Modo desarrollo local: mantener guardia estricta contra conexiones remotas
  const localHost = process.env.V2_LOCAL_PG_HOST || DEFAULT_LOCAL_PG_HOST;
  const localPort = Number.parseInt(
    process.env.V2_LOCAL_PG_PORT || String(DEFAULT_LOCAL_PG_PORT),
    10,
  );
  const localDatabase =
    process.env.V2_LOCAL_PG_DATABASE || DEFAULT_LOCAL_PG_DATABASE;
  const localUser = process.env.V2_LOCAL_PG_USER || DEFAULT_LOCAL_PG_USER;
  const localPassword =
    process.env.V2_LOCAL_PG_PASSWORD ||
    process.env.V2_LOCAL_APP_PASSWORD ||
    DEFAULT_LOCAL_PG_PASSWORD;

  assertLocalTarget(localHost, localDatabase);

  return {
    host: localHost,
    port: Number.isFinite(localPort) ? localPort : DEFAULT_LOCAL_PG_PORT,
    database: localDatabase,
    user: localUser,
    password: localPassword,
    max: Number.isFinite(poolMax) ? poolMax : 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: Number.isFinite(connectionTimeoutMillis)
      ? connectionTimeoutMillis
      : 5000,
  };
}

let poolInstance: Pool | null = null;
let securityVerified = false;

/**
 * Valida en tiempo de ejecución las propiedades reales de la conexión en PostgreSQL.
 * En modo desarrollo local garantiza que la BD sea estrictamente `cash_control_test`
 * y que el rol sea `cash_control_app` o `postgres`.
 */
export async function assertRuntimeConnectionSecurity(
  pool: Pool,
): Promise<void> {
  if (securityVerified) return;

  if (!isLocalGuardActive()) {
    securityVerified = true;
    return;
  }

  const res = await pool.query(
    "SELECT current_database() as db, current_user as usr, inet_server_addr() as srv_addr;",
  );

  const row = res.rows[0];
  if (!row) {
    throw new Error(
      "FATAL: No se pudo verificar la identidad de conexión en PostgreSQL.",
    );
  }

  if (row.db !== DEFAULT_LOCAL_PG_DATABASE) {
    throw new Error(
      `FATAL SECURITY VIOLATION: Base de datos en tiempo de ejecución es "${row.db}", se requiere exclusivamente "${DEFAULT_LOCAL_PG_DATABASE}".`,
    );
  }

  if (row.usr !== DEFAULT_LOCAL_PG_USER && row.usr !== "postgres") {
    throw new Error(
      `FATAL SECURITY VIOLATION: Rol en tiempo de ejecución "${row.usr}" no autorizado.`,
    );
  }

  securityVerified = true;
}

export function getV2LocalPool(): Pool {
  if (!poolInstance) {
    const config = buildPoolConfig();
    poolInstance = new Pool(config);

    poolInstance.on("error", (err) => {
      console.error("V2 PostgreSQL Pool Error:", err.message);
    });
  }

  return poolInstance;
}

export const getV2Pool = getV2LocalPool;

/**
 * Ejecuta un bloque de consultas dentro de una transacción con rol `authenticated`
 * y `request.jwt.claim.sub = ownerUserId` para cumplir políticas RLS en PostgreSQL y Supabase.
 */
export async function withAuthenticatedDbClient<T>(
  ownerUserId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const pool = getV2LocalPool();
  await assertRuntimeConnectionSecurity(pool);
  const client = await pool.connect();

  try {
    await client.query("BEGIN;");
    await client.query("SET LOCAL role = 'authenticated';");
    await client.query(
      "SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true);",
      [
        ownerUserId,
        JSON.stringify({ sub: ownerUserId, role: "authenticated" }),
      ],
    );
    const result = await fn(client);
    await client.query("COMMIT;");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK;");
    } catch {
      // Ignorar error de rollback si la conexión se cerró
    }
    throw err;
  } finally {
    client.release();
  }
}

export interface ExecuteRpcOptions {
  authenticatedUserId?: string; // Para inyectar auth.uid() cuando la RPC lo valida (ej. dueño)
}

/**
 * Ejecuta una RPC de PostgreSQL de forma segura con parámetros tipados.
 *
 * Compatible con PostgreSQL local y Supabase Cloud (Direct y Supavisor Transaction/Session Pooler)
 * porque `SET LOCAL` vive estrictamente dentro de la transacción `BEGIN ... COMMIT`.
 */
export async function executeV2Rpc<T>(
  rpcName: string,
  params: unknown[] = [],
  options?: ExecuteRpcOptions,
): Promise<V2ApiResponse<T>> {
  const pool = getV2LocalPool();
  await assertRuntimeConnectionSecurity(pool);
  const client = await pool.connect();

  try {
    if (options?.authenticatedUserId) {
      await client.query("BEGIN;");
      await client.query("SET LOCAL role = 'authenticated';");
      await client.query(
        "SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true);",
        [
          options.authenticatedUserId,
          JSON.stringify({
            sub: options.authenticatedUserId,
            role: "authenticated",
          }),
        ],
      );
    }

    const placeholders = params.map((_, i) => `$${i + 1}`).join(", ");
    const sql = `SELECT public.${rpcName}(${placeholders}) AS result;`;

    const res: QueryResult<{ result: T }> = await client.query(sql, params);

    if (options?.authenticatedUserId) {
      await client.query("COMMIT;");
    }

    if (!res.rows || res.rows.length === 0) {
      throw new Error(`La función ${rpcName} no devolvió ningún resultado.`);
    }

    return {
      ok: true,
      data: res.rows[0].result,
    };
  } catch (err: unknown) {
    if (options?.authenticatedUserId) {
      try {
        await client.query("ROLLBACK;");
      } catch {
        // Ignorar error de rollback si la conexión falló
      }
    }

    const normalized = normalizeV2Error(err);
    console.warn(
      `[V2-RPC-FAIL] ${rpcName}:`,
      normalized.code,
      normalized.message,
      (err as Error)?.message || String(err),
    );
    return normalized;
  } finally {
    client.release();
  }
}
