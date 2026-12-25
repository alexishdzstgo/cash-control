import { NextResponse } from "next/server";
import {
  getAuthenticatedOwner,
  requireOwnerOperator,
} from "@/lib/api-v2/server/auth";
import { withAuthenticatedDbClient } from "@/lib/api-v2/server/db";
import type {
  BusinessGeneralSettingsData,
  V2ApiResponse,
} from "@/lib/api-v2/types";
import type { SettingsState } from "@/types/settings";

function buildFolioPreview(prefix: string, length: number, seed: number) {
  const cleanPrefix = prefix.trim().toUpperCase() || "OP";
  return `${cleanPrefix}-${String(seed).padStart(length, "0")}`;
}

function clampString(value: unknown, fallback: string, maxLen = 160): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed.slice(0, maxLen);
}

function sanitizeSettingsPayload(
  raw: unknown,
  currentCommercialName: string,
): SettingsState {
  const input =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawBiz =
    input.business && typeof input.business === "object"
      ? (input.business as Record<string, unknown>)
      : {};
  const rawSys =
    input.system && typeof input.system === "object"
      ? (input.system as Record<string, unknown>)
      : {};
  const rawOp =
    input.operation && typeof input.operation === "object"
      ? (input.operation as Record<string, unknown>)
      : {};

  const businessName =
    clampString(rawBiz.businessName, currentCommercialName, 120) ||
    currentCommercialName ||
    "Mi Negocio";

  const shortName =
    clampString(rawBiz.shortName, businessName.slice(0, 24), 40) ||
    businessName.slice(0, 24);

  const depositPrefix =
    clampString(rawOp.depositPrefix, "DEP", 10).toUpperCase() || "DEP";
  const withdrawalPrefix =
    clampString(rawOp.withdrawalPrefix, "RET", 10).toUpperCase() || "RET";
  const otherPrefix =
    clampString(rawOp.otherPrefix, "OTR", 10).toUpperCase() || "OTR";
  const rawLen = Number(rawOp.folioLength);
  const folioLength = Number.isFinite(rawLen)
    ? Math.min(12, Math.max(1, Math.round(rawLen)))
    : 6;

  return {
    business: {
      businessName,
      shortName,
      address: clampString(rawBiz.address, "", 220),
      phone: clampString(rawBiz.phone, "", 40),
      logoPlaceholder: shortName.slice(0, 2).toUpperCase() || "CE",
    },
    system: {
      language:
        clampString(rawSys.language, "Español (México)", 60) ||
        "Español (México)",
      currency: clampString(rawSys.currency, "MXN ($)", 30) || "MXN ($)",
      timezone:
        clampString(rawSys.timezone, "America/Mexico_City", 60) ||
        "America/Mexico_City",
      dateFormat:
        clampString(rawSys.dateFormat, "DD/MM/YYYY", 30) || "DD/MM/YYYY",
      timeFormat: clampString(rawSys.timeFormat, "12 horas", 30) || "12 horas",
    },
    operation: {
      carryFinalCashToNextShift:
        typeof rawOp.carryFinalCashToNextShift === "boolean"
          ? rawOp.carryFinalCashToNextShift
          : true,
      depositPrefix,
      withdrawalPrefix,
      otherPrefix,
      folioLength,
      depositPreview: buildFolioPreview(depositPrefix, folioLength, 125),
      withdrawalPreview: buildFolioPreview(withdrawalPrefix, folioLength, 231),
      otherPreview: buildFolioPreview(otherPrefix, folioLength, 42),
    },
  };
}

export async function GET(
  request: Request,
): Promise<NextResponse<V2ApiResponse<BusinessGeneralSettingsData>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Inicia sesión para consultar la configuración.",
        },
        { status: 401 },
      );
    }

    const { bizRow, row } = await withAuthenticatedDbClient(
      ownerSession.ownerUserId,
      async (client) => {
        const bizRes = await client.query(
          "SELECT commercial_name, legal_name FROM public.businesses WHERE id = $1 LIMIT 1;",
          [ownerSession.businessId],
        );
        const settingsRes = await client.query(
          `
          SELECT short_name, address, phone, language, currency, timezone,
                 date_format, time_format, carry_final_cash_to_next_shift,
                 deposit_prefix, withdrawal_prefix, other_prefix, folio_length, updated_at
          FROM public.business_general_settings
          WHERE business_id = $1
          LIMIT 1;
          `,
          [ownerSession.businessId],
        );
        return {
          bizRow: bizRes.rows[0] ?? null,
          row: settingsRes.rows[0] ?? null,
        };
      },
    );

    const commercialName =
      bizRow?.commercial_name || bizRow?.legal_name || "Control de Efectivo";

    const folioLength = row ? Number(row.folio_length) || 6 : 6;
    const depositPrefix = row?.deposit_prefix || "DEP";
    const withdrawalPrefix = row?.withdrawal_prefix || "RET";
    const otherPrefix = row?.other_prefix || "OTR";
    const shortName = row?.short_name || commercialName.slice(0, 24);

    const settings: SettingsState = {
      business: {
        businessName: commercialName,
        shortName,
        address: row?.address ?? "",
        phone: row?.phone ?? "",
        logoPlaceholder: shortName.slice(0, 2).toUpperCase() || "CE",
      },
      system: {
        language: row?.language ?? "Español (México)",
        currency: row?.currency ?? "MXN ($)",
        timezone: row?.timezone ?? "America/Mexico_City",
        dateFormat: row?.date_format ?? "DD/MM/YYYY",
        timeFormat: row?.time_format ?? "12 horas",
      },
      operation: {
        carryFinalCashToNextShift:
          typeof row?.carry_final_cash_to_next_shift === "boolean"
            ? row.carry_final_cash_to_next_shift
            : true,
        depositPrefix,
        withdrawalPrefix,
        otherPrefix,
        folioLength,
        depositPreview: buildFolioPreview(depositPrefix, folioLength, 125),
        withdrawalPreview: buildFolioPreview(
          withdrawalPrefix,
          folioLength,
          231,
        ),
        otherPreview: buildFolioPreview(otherPrefix, folioLength, 42),
      },
    };

    return NextResponse.json({
      ok: true,
      data: {
        settings,
        updatedAt:
          row?.updated_at instanceof Date
            ? row.updated_at.toISOString()
            : row?.updated_at
              ? String(row.updated_at)
              : null,
      },
    });
  } catch (error: unknown) {
    console.error("Error consultando configuración general V2:", error);
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message: "No se pudo consultar la configuración del sistema.",
      },
      { status: 500 },
    );
  }
}

export async function PUT(
  request: Request,
): Promise<NextResponse<V2ApiResponse<BusinessGeneralSettingsData>>> {
  try {
    const authCheck = await requireOwnerOperator(request);
    if (!authCheck.ok) {
      return authCheck.response as NextResponse<
        V2ApiResponse<BusinessGeneralSettingsData>
      >;
    }
    const ownerSession = authCheck.ownerSession;

    const body = (await request.json().catch(() => null)) as {
      settings?: unknown;
    } | null;

    if (!body?.settings || typeof body.settings !== "object") {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "Se requiere un objeto de configuración válido.",
        },
        { status: 400 },
      );
    }

    const { sanitized, updatedAt } = await withAuthenticatedDbClient(
      ownerSession.ownerUserId,
      async (client) => {
        const bizRes = await client.query(
          "SELECT commercial_name FROM public.businesses WHERE id = $1 LIMIT 1;",
          [ownerSession.businessId],
        );
        const currentCommercialName =
          bizRes.rows[0]?.commercial_name || "Control de Efectivo";

        const nextSanitized = sanitizeSettingsPayload(
          body.settings,
          currentCommercialName,
        );

        if (nextSanitized.business.businessName !== currentCommercialName) {
          await client.query(
            `
            UPDATE public.businesses
            SET commercial_name = $1, updated_at = clock_timestamp()
            WHERE id = $2;
            `,
            [nextSanitized.business.businessName, ownerSession.businessId],
          );
        }

        const upsertRes = await client.query(
          `
          INSERT INTO public.business_general_settings (
            business_id,
            short_name,
            address,
            phone,
            language,
            currency,
            timezone,
            date_format,
            time_format,
            carry_final_cash_to_next_shift,
            deposit_prefix,
            withdrawal_prefix,
            other_prefix,
            folio_length,
            updated_by_member_id,
            updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, clock_timestamp()
          )
          ON CONFLICT (business_id) DO UPDATE SET
            short_name = EXCLUDED.short_name,
            address = EXCLUDED.address,
            phone = EXCLUDED.phone,
            language = EXCLUDED.language,
            currency = EXCLUDED.currency,
            timezone = EXCLUDED.timezone,
            date_format = EXCLUDED.date_format,
            time_format = EXCLUDED.time_format,
            carry_final_cash_to_next_shift = EXCLUDED.carry_final_cash_to_next_shift,
            deposit_prefix = EXCLUDED.deposit_prefix,
            withdrawal_prefix = EXCLUDED.withdrawal_prefix,
            other_prefix = EXCLUDED.other_prefix,
            folio_length = EXCLUDED.folio_length,
            updated_by_member_id = EXCLUDED.updated_by_member_id,
            updated_at = clock_timestamp()
          RETURNING updated_at;
          `,
          [
            ownerSession.businessId,
            nextSanitized.business.shortName,
            nextSanitized.business.address,
            nextSanitized.business.phone,
            nextSanitized.system.language,
            nextSanitized.system.currency,
            nextSanitized.system.timezone,
            nextSanitized.system.dateFormat,
            nextSanitized.system.timeFormat,
            nextSanitized.operation.carryFinalCashToNextShift,
            nextSanitized.operation.depositPrefix,
            nextSanitized.operation.withdrawalPrefix,
            nextSanitized.operation.otherPrefix || "OTR",
            nextSanitized.operation.folioLength,
            ownerSession.memberId ?? null,
          ],
        );

        return {
          sanitized: nextSanitized,
          updatedAt: upsertRes.rows[0]?.updated_at,
        };
      },
    );

    return NextResponse.json({
      ok: true,
      data: {
        settings: sanitized,
        updatedAt:
          updatedAt instanceof Date
            ? updatedAt.toISOString()
            : updatedAt
              ? String(updatedAt)
              : null,
      },
    });
  } catch (error: unknown) {
    console.error("Error guardando configuración general V2:", error);
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message: "No se pudo guardar la configuración del sistema.",
      },
      { status: 500 },
    );
  }
}
