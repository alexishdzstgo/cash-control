import { NextResponse } from "next/server";
import {
  getAuthenticatedOwner,
  requireOwnerOperator,
} from "@/lib/api-v2/server/auth";
import { withAuthenticatedDbClient } from "@/lib/api-v2/server/db";
import type { AlertSettingsData, V2ApiResponse } from "@/lib/api-v2/types";
import {
  type AlertResourceConfig,
  DEFAULT_CRITICAL_BALANCE_THRESHOLD,
  DEFAULT_HEALTHY_BALANCE_THRESHOLD,
  DEFAULT_MOVEMENT_WARNING_REMAINING,
  DEFAULT_VISIBLE_MOVEMENT_LIMIT,
  type FinancialAlertConfig,
} from "@/lib/financialAlerts";

function sanitizeNumber(
  value: unknown,
  fallback: number,
  min = 0,
  max = 100_000_000,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function sanitizeResourceConfig(
  raw: unknown,
  includeMovementTracking: boolean,
): AlertResourceConfig {
  const input =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  const critical = sanitizeNumber(
    input.criticalBalanceThreshold,
    DEFAULT_CRITICAL_BALANCE_THRESHOLD,
  );
  const low = Math.max(
    critical,
    sanitizeNumber(
      input.lowBalanceThreshold,
      DEFAULT_HEALTHY_BALANCE_THRESHOLD,
    ),
  );

  if (!includeMovementTracking) {
    return {
      criticalBalanceThreshold: critical,
      lowBalanceThreshold: low,
    };
  }

  const trackingEnabled = input.visibleMovementTrackingEnabled === true;

  return {
    criticalBalanceThreshold: critical,
    lowBalanceThreshold: low,
    visibleMovementTrackingEnabled: trackingEnabled,
    ...(trackingEnabled
      ? {
          visibleMovementLimit: Math.round(
            sanitizeNumber(
              input.visibleMovementLimit,
              DEFAULT_VISIBLE_MOVEMENT_LIMIT,
              1,
              10000,
            ),
          ),
          visibleMovementsUsed: Math.round(
            sanitizeNumber(input.visibleMovementsUsed, 0, 0, 10000),
          ),
          movementWarningRemaining: Math.round(
            sanitizeNumber(
              input.movementWarningRemaining,
              DEFAULT_MOVEMENT_WARNING_REMAINING,
              1,
              1000,
            ),
          ),
        }
      : {}),
  };
}

function sanitizeAlertConfig(raw: unknown): FinancialAlertConfig {
  const input =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawBanks =
    input.banks && typeof input.banks === "object"
      ? (input.banks as Record<string, unknown>)
      : {};

  const banks: Record<string, AlertResourceConfig> = {};
  for (const [bankId, bankCfg] of Object.entries(rawBanks)) {
    if (typeof bankId === "string" && bankId.trim()) {
      banks[bankId] = sanitizeResourceConfig(bankCfg, true);
    }
  }

  return {
    cash: sanitizeResourceConfig(input.cash, false),
    banks,
  };
}

export async function GET(
  request: Request,
): Promise<NextResponse<V2ApiResponse<AlertSettingsData>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message: "No autenticado. Inicia sesión para consultar alertas.",
        },
        { status: 401 },
      );
    }

    const row = await withAuthenticatedDbClient(
      ownerSession.ownerUserId,
      async (client) => {
        const res = await client.query(
          `
          SELECT cash_config, bank_configs, updated_at
          FROM public.business_alert_settings
          WHERE business_id = $1
          LIMIT 1;
          `,
          [ownerSession.businessId],
        );
        return res.rows[0] ?? null;
      },
    );
    if (!row) {
      return NextResponse.json({
        ok: true,
        data: {
          config: null,
          updatedAt: null,
        },
      });
    }

    const config = sanitizeAlertConfig({
      cash: row.cash_config,
      banks: row.bank_configs,
    });

    return NextResponse.json({
      ok: true,
      data: {
        config,
        updatedAt:
          row.updated_at instanceof Date
            ? row.updated_at.toISOString()
            : String(row.updated_at),
      },
    });
  } catch (error: unknown) {
    console.error("Error consultando configuración de alertas V2:", error);
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message: "No se pudo consultar la configuración de alertas.",
      },
      { status: 500 },
    );
  }
}

export async function PUT(
  request: Request,
): Promise<NextResponse<V2ApiResponse<AlertSettingsData>>> {
  try {
    const authCheck = await requireOwnerOperator(request);
    if (!authCheck.ok) {
      return authCheck.response as NextResponse<
        V2ApiResponse<AlertSettingsData>
      >;
    }
    const ownerSession = authCheck.ownerSession;

    const body = (await request.json().catch(() => null)) as {
      config?: unknown;
    } | null;

    if (!body?.config || typeof body.config !== "object") {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "Se requiere un objeto de configuración de alertas válido.",
        },
        { status: 400 },
      );
    }

    const sanitized = sanitizeAlertConfig(body.config);

    const updatedAt = await withAuthenticatedDbClient(
      ownerSession.ownerUserId,
      async (client) => {
        const res = await client.query(
          `
          INSERT INTO public.business_alert_settings (
            business_id,
            cash_config,
            bank_configs,
            updated_by_member_id,
            updated_at
          ) VALUES (
            $1,
            $2::jsonb,
            $3::jsonb,
            $4,
            clock_timestamp()
          )
          ON CONFLICT (business_id) DO UPDATE SET
            cash_config = EXCLUDED.cash_config,
            bank_configs = EXCLUDED.bank_configs,
            updated_by_member_id = EXCLUDED.updated_by_member_id,
            updated_at = clock_timestamp()
          RETURNING updated_at;
          `,
          [
            ownerSession.businessId,
            JSON.stringify(sanitized.cash),
            JSON.stringify(sanitized.banks),
            ownerSession.memberId ?? null,
          ],
        );
        return res.rows[0]?.updated_at;
      },
    );

    return NextResponse.json({
      ok: true,
      data: {
        config: sanitized,
        updatedAt:
          updatedAt instanceof Date
            ? updatedAt.toISOString()
            : updatedAt
              ? String(updatedAt)
              : null,
      },
    });
  } catch (error: unknown) {
    console.error("Error guardando configuración de alertas V2:", error);
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message: "No se pudo guardar la configuración de alertas.",
      },
      { status: 500 },
    );
  }
}
