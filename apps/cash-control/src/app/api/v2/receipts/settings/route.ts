import { NextResponse } from "next/server";
import {
  initialBusinessIdentity,
  initialReceiptPreferences,
} from "@/components/receipts/receiptMockData";
import {
  getAuthenticatedOwner,
  requireOwnerOperator,
} from "@/lib/api-v2/server/auth";
import { getV2LocalPool } from "@/lib/api-v2/server/db";
import type { ReceiptSettingsData, V2ApiResponse } from "@/lib/api-v2/types";
import type { ReceiptFieldVisibility, ReceiptPaperSize } from "@/types/receipt";

export const dynamic = "force-dynamic";

const VALID_PAPER_SIZES: ReceiptPaperSize[] = ["58mm", "80mm", "digital"];

function normalizeVisibility(raw: unknown): ReceiptFieldVisibility {
  const defaults = { ...initialReceiptPreferences.fieldVisibility };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return defaults;
  }
  const source = raw as Record<string, unknown>;
  for (const key of Object.keys(defaults) as Array<
    keyof ReceiptFieldVisibility
  >) {
    if (typeof source[key] === "boolean") {
      defaults[key] = source[key];
    }
  }
  return defaults;
}

export async function GET(
  request: Request,
): Promise<NextResponse<V2ApiResponse<ReceiptSettingsData>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Inicia sesión para consultar la configuración de comprobantes.",
        },
        { status: 401 },
      );
    }

    const pool = getV2LocalPool();
    const client = await pool.connect();

    try {
      await client.query("BEGIN;");
      await client.query("SET LOCAL role = 'authenticated';");
      await client.query(
        "SELECT set_config('request.jwt.claim.sub', $1, true);",
        [ownerSession.ownerUserId],
      );

      const { rows } = await client.query(
        `
        SELECT
          b.commercial_name AS default_business_name,
          rs.business_name,
          rs.phone,
          rs.address,
          rs.paper_size,
          rs.copies,
          rs.auto_open_after_register,
          rs.field_visibility,
          rs.header_message,
          rs.footer_message,
          rs.clarification_message,
          rs.updated_at
        FROM public.businesses b
        LEFT JOIN public.business_receipt_settings rs
          ON rs.business_id = b.id
        WHERE b.id = $1
        LIMIT 1;
        `,
        [ownerSession.businessId],
      );

      await client.query("COMMIT;");

      const row = rows[0];
      const paperSize: ReceiptPaperSize = VALID_PAPER_SIZES.includes(
        row?.paper_size,
      )
        ? row.paper_size
        : initialReceiptPreferences.paperSize;

      const copiesNum = Number(row?.copies);
      const copies =
        Number.isInteger(copiesNum) && copiesNum >= 1 && copiesNum <= 5
          ? copiesNum
          : initialReceiptPreferences.copies;

      const resolvedBusinessName =
        typeof row?.business_name === "string" && row.business_name.trim()
          ? row.business_name
          : typeof row?.default_business_name === "string" &&
              row.default_business_name.trim()
            ? row.default_business_name
            : initialBusinessIdentity.businessName;

      const data: ReceiptSettingsData = {
        businessIdentity: {
          businessName: resolvedBusinessName,
          phone: typeof row?.phone === "string" ? row.phone : "",
          address: typeof row?.address === "string" ? row.address : "",
        },
        preferences: {
          paperSize,
          copies,
          autoOpenAfterRegister:
            typeof row?.auto_open_after_register === "boolean"
              ? row.auto_open_after_register
              : initialReceiptPreferences.autoOpenAfterRegister,
          fieldVisibility: normalizeVisibility(row?.field_visibility),
          headerMessage:
            typeof row?.header_message === "string" ? row.header_message : "",
          footerMessage:
            typeof row?.footer_message === "string" ? row.footer_message : "",
          clarificationMessage:
            typeof row?.clarification_message === "string"
              ? row.clarification_message
              : "",
        },
        updatedAt: row?.updated_at
          ? new Date(row.updated_at).toISOString()
          : null,
      };

      return NextResponse.json({ ok: true, data }, { status: 200 });
    } catch (err) {
      try {
        await client.query("ROLLBACK;");
      } catch {}
      throw err;
    } finally {
      client.release();
    }
  } catch (error: unknown) {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Error consultando la configuración de comprobantes.",
      },
      { status: 500 },
    );
  }
}

export async function PUT(
  request: Request,
): Promise<NextResponse<V2ApiResponse<ReceiptSettingsData>>> {
  try {
    const authCheck = await requireOwnerOperator(request);
    if (!authCheck.ok) {
      return authCheck.response as NextResponse<
        V2ApiResponse<ReceiptSettingsData>
      >;
    }
    const ownerSession = authCheck.ownerSession;

    const body = (await request.json()) as Partial<ReceiptSettingsData>;
    const identity = body.businessIdentity;
    const prefs = body.preferences;

    if (!identity || !prefs) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message:
            "Faltan los bloques de identidad del negocio o preferencias del comprobante.",
        },
        { status: 400 },
      );
    }

    const paperSize: ReceiptPaperSize = VALID_PAPER_SIZES.includes(
      prefs.paperSize,
    )
      ? prefs.paperSize
      : "80mm";
    const copies = Math.min(
      5,
      Math.max(1, Math.round(Number(prefs.copies) || 1)),
    );
    const businessName = (identity.businessName ?? "").trim().slice(0, 140);
    const phone = (identity.phone ?? "").trim().slice(0, 60);
    const address = (identity.address ?? "").trim().slice(0, 240);
    const headerMessage = (prefs.headerMessage ?? "").trim().slice(0, 240);
    const footerMessage = (prefs.footerMessage ?? "").trim().slice(0, 240);
    const clarificationMessage = (prefs.clarificationMessage ?? "")
      .trim()
      .slice(0, 320);
    const autoOpenAfterRegister = Boolean(prefs.autoOpenAfterRegister);
    const fieldVisibility = normalizeVisibility(prefs.fieldVisibility);

    const pool = getV2LocalPool();
    const client = await pool.connect();

    try {
      await client.query("BEGIN;");
      await client.query("SET LOCAL role = 'authenticated';");
      await client.query(
        "SELECT set_config('request.jwt.claim.sub', $1, true);",
        [ownerSession.ownerUserId],
      );

      const { rows } = await client.query(
        `
        INSERT INTO public.business_receipt_settings (
          business_id,
          business_name,
          phone,
          address,
          paper_size,
          copies,
          auto_open_after_register,
          field_visibility,
          header_message,
          footer_message,
          clarification_message,
          updated_by_member_id,
          created_at,
          updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12,
          clock_timestamp(), clock_timestamp()
        )
        ON CONFLICT (business_id) DO UPDATE SET
          business_name = EXCLUDED.business_name,
          phone = EXCLUDED.phone,
          address = EXCLUDED.address,
          paper_size = EXCLUDED.paper_size,
          copies = EXCLUDED.copies,
          auto_open_after_register = EXCLUDED.auto_open_after_register,
          field_visibility = EXCLUDED.field_visibility,
          header_message = EXCLUDED.header_message,
          footer_message = EXCLUDED.footer_message,
          clarification_message = EXCLUDED.clarification_message,
          updated_by_member_id = EXCLUDED.updated_by_member_id,
          updated_at = clock_timestamp()
        RETURNING updated_at;
        `,
        [
          ownerSession.businessId,
          businessName,
          phone,
          address,
          paperSize,
          copies,
          autoOpenAfterRegister,
          JSON.stringify(fieldVisibility),
          headerMessage,
          footerMessage,
          clarificationMessage,
          ownerSession.memberId ?? null,
        ],
      );

      await client.query("COMMIT;");

      const data: ReceiptSettingsData = {
        businessIdentity: {
          businessName,
          phone,
          address,
        },
        preferences: {
          paperSize,
          copies,
          autoOpenAfterRegister,
          fieldVisibility,
          headerMessage,
          footerMessage,
          clarificationMessage,
        },
        updatedAt: rows[0]?.updated_at
          ? new Date(rows[0].updated_at).toISOString()
          : new Date().toISOString(),
      };

      return NextResponse.json({ ok: true, data }, { status: 200 });
    } catch (err) {
      try {
        await client.query("ROLLBACK;");
      } catch {}
      throw err;
    } finally {
      client.release();
    }
  } catch (error: unknown) {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Error guardando la configuración de comprobantes.",
      },
      { status: 500 },
    );
  }
}
