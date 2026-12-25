import { NextResponse } from "next/server";
import { getAuthenticatedOwner } from "@/lib/api-v2/server/auth";
import { getV2LocalPool } from "@/lib/api-v2/server/db";
import type { OwnerSessionInfo, V2ApiResponse } from "@/lib/api-v2/types";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
): Promise<NextResponse<V2ApiResponse<OwnerSessionInfo | null>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: true as const,
          data: null,
        },
        { status: 200 },
      );
    }

    const pool = getV2LocalPool();
    const webAuthUid = ownerSession.webAuthUserId ?? ownerSession.ownerUserId;

    const bizRes = await pool.query(
      `
      SELECT
        u.email,
        b.id AS business_id,
        b.commercial_name,
        b.legal_name
      FROM public.businesses b
      JOIN auth.users u ON u.id = $3
      WHERE b.id = $1 AND b.owner_user_id = $2 AND b.status = 'active'
      LIMIT 1;
      `,
      [ownerSession.businessId, ownerSession.ownerUserId, webAuthUid],
    );
    const row = bizRes.rows[0];

    if (!row) {
      return NextResponse.json(
        {
          ok: true as const,
          data: null,
        },
        { status: 200 },
      );
    }

    const memberRes = ownerSession.memberId
      ? await pool.query(
          `SELECT id, full_name, role FROM public.business_members WHERE id = $1 AND business_id = $2 AND status = 'active' AND role IN ('owner', 'manager') LIMIT 1;`,
          [ownerSession.memberId, ownerSession.businessId],
        )
      : await pool.query(
          `SELECT id, full_name, role FROM public.business_members WHERE business_id = $1 AND role = 'owner' AND status = 'active' ORDER BY created_at ASC LIMIT 1;`,
          [ownerSession.businessId],
        );
    const memberRow = memberRes.rows[0];
    if (!memberRow) {
      return NextResponse.json(
        {
          ok: true as const,
          data: null,
        },
        { status: 200 },
      );
    }

    const wsRes = await pool.query(
      `
      SELECT id, name, code
      FROM public.workstations
      WHERE business_id = $1 AND is_active = true
      ORDER BY created_at ASC
      LIMIT 1;
      `,
      [ownerSession.businessId],
    );
    const wsRow = wsRes.rows[0];

    return NextResponse.json(
      {
        ok: true as const,
        data: {
          ownerUserId: ownerSession.ownerUserId,
          webAuthUserId: webAuthUid,
          memberId: memberRow?.id,
          memberName: memberRow?.full_name,
          memberRole: memberRow?.role === "manager" ? "manager" : "owner",
          email: row.email,
          businessId: ownerSession.businessId,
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
          expiresAt: new Date(ownerSession.exp * 1000).toISOString(),
        },
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Error consultando sesión del dueño.";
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
