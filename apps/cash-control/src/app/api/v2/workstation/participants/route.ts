import { NextResponse } from "next/server";
import { getAuthenticatedOwner } from "@/lib/api-v2/server/auth";
import { getV2LocalPool } from "@/lib/api-v2/server/db";

export async function GET(request: Request) {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          error: "Sesión no autenticada.",
        },
        { status: 401 },
      );
    }

    const pool = getV2LocalPool();
    const res = await pool.query(
      `
      SELECT sp.id,
             sp.member_id AS "memberId",
             bm.full_name AS "displayName",
             bm.role AS "systemRole",
             sp.role_in_shift AS role,
             sp.status,
             sp.joined_at AS "joinedAt",
             sp.left_at AS "leftAt"
      FROM public.shift_participants sp
      JOIN public.business_members bm ON bm.id = sp.member_id
      JOIN public.shifts s ON s.id = sp.shift_id
      WHERE s.business_id = $1
        AND s.status = 'open'
        AND sp.status = 'active'
      ORDER BY sp.joined_at ASC;
      `,
      [ownerSession.businessId],
    );

    const participants = res.rows.map((row) => ({
      memberId: row.memberId,
      username: row.displayName,
      displayName: row.displayName,
      role: row.role === "responsible" ? "shift_responsible" : "shift_support",
      status: row.status,
      joinedAt: row.joinedAt,
      leftAt: row.leftAt,
    }));

    return NextResponse.json({
      ok: true,
      participants,
    });
  } catch (error) {
    console.error("Error obteniendo participantes V2:", error);
    return NextResponse.json(
      { ok: false, error: "No se pudieron obtener los participantes." },
      { status: 500 },
    );
  }
}
