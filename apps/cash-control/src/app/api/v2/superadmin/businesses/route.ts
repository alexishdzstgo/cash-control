import { NextResponse } from "next/server";
import { hashPassword } from "@/lib/api-v2/server/auth";
import { executeV2Rpc, getV2LocalPool } from "@/lib/api-v2/server/db";
import { getAuthenticatedSuperadmin } from "@/lib/api-v2/server/superadminAuth";

export const dynamic = "force-dynamic";

export interface SuperadminBusinessItem {
  id: string;
  commercialName: string;
  legalName: string;
  status: "active" | "suspended" | "inactive";
  ownerUserId: string;
  ownerMemberId: string | null;
  ownerName: string;
  ownerEmail: string;
  activeMembersCount: number;
  totalMembersCount: number;
  activeBanksCount: number;
  operationsCount: number;
  hasOpenShift: boolean;
  lastShiftAt: string | null;
  createdAt: string;
}

export async function GET(request: Request) {
  try {
    const admin = await getAuthenticatedSuperadmin(request);
    if (!admin) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message: "Sesión de superadministrador requerida.",
        },
        { status: 401 },
      );
    }

    const pool = getV2LocalPool();
    const res = await pool.query(`
      SELECT
        b.id,
        b.commercial_name,
        b.legal_name,
        b.status,
        b.owner_user_id,
        b.created_at,
        u.email AS owner_email,
        owner_bm.id AS owner_member_id,
        COALESCE(owner_bm.full_name, 'Dueño titular') AS owner_name,
        COALESCE(mc.active_count, 0)::int AS active_members_count,
        COALESCE(mc.total_count, 0)::int AS total_members_count,
        COALESCE(bc.banks_count, 0)::int AS active_banks_count,
        COALESCE(oc.ops_count, 0)::int AS operations_count,
        COALESCE(sc.has_open_shift, false) AS has_open_shift,
        sc.last_shift_at
      FROM public.businesses b
      LEFT JOIN auth.users u ON u.id = b.owner_user_id
      LEFT JOIN LATERAL (
        SELECT bm.id, bm.full_name
        FROM public.business_members bm
        WHERE bm.business_id = b.id AND bm.role = 'owner'
        ORDER BY bm.created_at ASC
        LIMIT 1
      ) owner_bm ON true
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*) FILTER (WHERE bm.status = 'active') AS active_count,
          COUNT(*) AS total_count
        FROM public.business_members bm
        WHERE bm.business_id = b.id
      ) mc ON true
      LEFT JOIN LATERAL (
        SELECT COUNT(*) AS banks_count
        FROM public.treasury_resources tr
        WHERE tr.business_id = b.id
          AND tr.type = 'bank_account'
          AND tr.is_active = true
      ) bc ON true
      LEFT JOIN LATERAL (
        SELECT COUNT(*) AS ops_count
        FROM public.operations op
        WHERE op.business_id = b.id
      ) oc ON true
      LEFT JOIN LATERAL (
        SELECT
          BOOL_OR(s.status = 'open') AS has_open_shift,
          MAX(s.opened_at) AS last_shift_at
        FROM public.shifts s
        WHERE s.business_id = b.id
      ) sc ON true
      ORDER BY b.created_at DESC;
    `);

    const businesses: SuperadminBusinessItem[] = res.rows.map((row) => ({
      id: row.id,
      commercialName: row.commercial_name,
      legalName: row.legal_name,
      status: row.status,
      ownerUserId: row.owner_user_id,
      ownerMemberId: row.owner_member_id ?? null,
      ownerName: row.owner_name,
      ownerEmail: row.owner_email ?? "Sin correo",
      activeMembersCount: Number(row.active_members_count ?? 0),
      totalMembersCount: Number(row.total_members_count ?? 0),
      activeBanksCount: Number(row.active_banks_count ?? 0),
      operationsCount: Number(row.operations_count ?? 0),
      hasOpenShift: Boolean(row.has_open_shift),
      lastShiftAt: row.last_shift_at
        ? new Date(row.last_shift_at).toISOString()
        : null,
      createdAt: new Date(row.created_at).toISOString(),
    }));

    return NextResponse.json({ ok: true, data: businesses }, { status: 200 });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Error consultando negocios de la plataforma.",
      },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const admin = await getAuthenticatedSuperadmin(request);
    if (!admin) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message: "Sesión de superadministrador requerida.",
        },
        { status: 401 },
      );
    }

    const body = (await request.json()) as {
      commercialName?: string;
      legalName?: string;
      ownerFullName?: string;
      ownerEmail?: string;
      ownerPassword?: string;
      ownerPin?: string;
      workstationName?: string;
      cashBoxName?: string;
      seedDefaultCommissions?: boolean;
    };

    const commercialName =
      typeof body.commercialName === "string" ? body.commercialName.trim() : "";
    const legalName =
      typeof body.legalName === "string" && body.legalName.trim()
        ? body.legalName.trim()
        : commercialName;
    const ownerFullName =
      typeof body.ownerFullName === "string" ? body.ownerFullName.trim() : "";
    const ownerEmail =
      typeof body.ownerEmail === "string"
        ? body.ownerEmail.trim().toLowerCase()
        : "";
    const ownerPassword =
      typeof body.ownerPassword === "string" ? body.ownerPassword : "";
    const ownerPin =
      typeof body.ownerPin === "string" ? body.ownerPin.trim() : "";
    const workstationName =
      typeof body.workstationName === "string" && body.workstationName.trim()
        ? body.workstationName.trim()
        : "Ventanilla Principal";
    const cashBoxName =
      typeof body.cashBoxName === "string" && body.cashBoxName.trim()
        ? body.cashBoxName.trim()
        : "Caja 1";
    const seedDefaultCommissions = body.seedDefaultCommissions !== false;

    if (!commercialName) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "El nombre comercial del negocio es obligatorio.",
        },
        { status: 400 },
      );
    }
    if (!ownerFullName) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "El nombre del dueño titular es obligatorio.",
        },
        { status: 400 },
      );
    }
    if (!ownerEmail || !ownerEmail.includes("@")) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "Ingresa un correo electrónico válido para el dueño.",
        },
        { status: 400 },
      );
    }
    if (ownerPassword.length < 6) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "La contraseña inicial debe tener al menos 6 caracteres.",
        },
        { status: 400 },
      );
    }
    if (!/^\d{4}$/.test(ownerPin)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "El PIN del dueño debe ser de exactamente 4 dígitos.",
        },
        { status: 400 },
      );
    }

    const passwordHash = hashPassword(ownerPassword);

    const result = await executeV2Rpc("rpc_provision_business", [
      commercialName,
      legalName,
      ownerFullName,
      ownerEmail,
      passwordHash,
      ownerPin,
      workstationName,
      cashBoxName,
      seedDefaultCommissions,
    ]);

    if (!result.ok) {
      const code = String(result.code);
      const statusCode = code === "EMAIL_ALREADY_EXISTS" ? 409 : 400;
      return NextResponse.json(result, { status: statusCode });
    }

    return NextResponse.json(result, { status: 201 });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Error creando el negocio en la plataforma.",
      },
      { status: 500 },
    );
  }
}
