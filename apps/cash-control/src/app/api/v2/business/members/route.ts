import { NextResponse } from "next/server";
import {
  getAuthenticatedOwner,
  hashPassword,
  requireOwnerOperator,
} from "@/lib/api-v2/server/auth";
import { executeV2Rpc, getV2LocalPool } from "@/lib/api-v2/server/db";
import type {
  BusinessMemberItem,
  CreateBusinessMemberParams,
  V2ApiResponse,
} from "@/lib/api-v2/types";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
): Promise<NextResponse<V2ApiResponse<BusinessMemberItem[]>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Se requiere una sesión válida del dueño en el servidor.",
        },
        { status: 401 },
      );
    }

    const url = new URL(request.url);
    const includeInactive = url.searchParams.get("includeInactive") === "true";

    const pool = getV2LocalPool();

    const query = includeInactive
      ? `
        SELECT
          bm.id,
          bm.full_name AS "fullName",
          bm.role,
          bm.status,
          COALESCE(bm.internal_notes, '') AS "internalNotes",
          (bm.pin_hash IS NOT NULL) AS "hasPin",
          COALESCE(u_owner.email, u_web.email) AS email,
          bm.created_at AS "createdAt"
        FROM public.business_members bm
        LEFT JOIN auth.users u_owner ON u_owner.id = bm.auth_user_id
        LEFT JOIN public.business_member_web_credentials wc ON wc.member_id = bm.id
        LEFT JOIN auth.users u_web ON u_web.id = wc.auth_user_id
        WHERE bm.business_id = $1
        ORDER BY
          CASE bm.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END ASC,
          (bm.status = 'active') DESC,
          bm.full_name ASC;
      `
      : `
        SELECT
          bm.id,
          bm.full_name AS "fullName",
          bm.role,
          bm.status,
          COALESCE(bm.internal_notes, '') AS "internalNotes",
          (bm.pin_hash IS NOT NULL) AS "hasPin",
          COALESCE(u_owner.email, u_web.email) AS email,
          bm.created_at AS "createdAt"
        FROM public.business_members bm
        LEFT JOIN auth.users u_owner ON u_owner.id = bm.auth_user_id
        LEFT JOIN public.business_member_web_credentials wc ON wc.member_id = bm.id
        LEFT JOIN auth.users u_web ON u_web.id = wc.auth_user_id
        WHERE bm.business_id = $1 AND bm.status = 'active'
        ORDER BY
          CASE bm.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END ASC,
          bm.full_name ASC;
      `;

    const res = await pool.query(query, [ownerSession.businessId]);

    const members: BusinessMemberItem[] = res.rows.map((row) => ({
      id: row.id,
      fullName: row.fullName,
      role: row.role,
      status: row.status,
      internalNotes: row.internalNotes ?? "",
      hasPin: Boolean(row.hasPin),
      email: row.email ?? null,
      createdAt: row.createdAt
        ? new Date(row.createdAt).toISOString()
        : undefined,
    }));

    return NextResponse.json(
      {
        ok: true as const,
        data: members,
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Error consultando miembros de la empresa.";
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

export async function POST(
  request: Request,
): Promise<NextResponse<V2ApiResponse<BusinessMemberItem>>> {
  try {
    const authCheck = await requireOwnerOperator(request);
    if (!authCheck.ok) {
      return authCheck.response as NextResponse<
        V2ApiResponse<BusinessMemberItem>
      >;
    }
    const ownerSession = authCheck.ownerSession;

    const body = (await request.json()) as Partial<CreateBusinessMemberParams>;
    const fullName =
      typeof body.fullName === "string" ? body.fullName.trim() : "";
    const role = body.role === "manager" ? "manager" : "cashier";
    const pin = typeof body.pin === "string" ? body.pin.trim() : "";
    const internalNotes =
      typeof body.internalNotes === "string" ? body.internalNotes.trim() : "";
    const webEmail =
      typeof body.webEmail === "string" ? body.webEmail.trim() : "";
    const webPassword =
      typeof body.webPassword === "string" ? body.webPassword : "";

    if (!fullName) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "El nombre completo es obligatorio.",
        },
        { status: 400 },
      );
    }

    if (!/^\d{4}$/.test(pin)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "El PIN debe tener exactamente 4 dígitos numéricos.",
        },
        { status: 400 },
      );
    }

    if (role === "manager" && (webEmail || webPassword)) {
      if (!webEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(webEmail)) {
        return NextResponse.json(
          {
            ok: false,
            code: "VALIDATION_ERROR",
            message: "Ingresa un correo electrónico válido para el acceso web.",
          },
          { status: 400 },
        );
      }
      if (!webPassword || webPassword.length < 6) {
        return NextResponse.json(
          {
            ok: false,
            code: "VALIDATION_ERROR",
            message:
              "La contraseña de acceso web debe tener al menos 6 caracteres.",
          },
          { status: 400 },
        );
      }
    }

    let callerMemberId = ownerSession.memberId ?? null;
    if (!callerMemberId) {
      const mRes = await getV2LocalPool().query(
        `SELECT id FROM public.business_members WHERE business_id = $1 AND role = 'owner' LIMIT 1;`,
        [ownerSession.businessId],
      );
      callerMemberId = mRes.rows[0]?.id ?? null;
    }

    const webPasswordHash =
      role === "manager" && webEmail && webPassword
        ? hashPassword(webPassword)
        : null;

    const result = await executeV2Rpc<BusinessMemberItem>(
      "rpc_create_business_member",
      [
        ownerSession.businessId,
        fullName,
        role,
        pin,
        internalNotes || null,
        role === "manager" && webEmail ? webEmail : null,
        webPasswordHash,
        callerMemberId,
      ],
      { authenticatedUserId: ownerSession.ownerUserId },
    );

    if (!result.ok) {
      const statusCode =
        result.code === "FORBIDDEN_BUSINESS_ACCESS" ? 403 : 400;
      return NextResponse.json(result, { status: statusCode });
    }

    return NextResponse.json(result, { status: 201 });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Error creando usuario en V2.";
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
