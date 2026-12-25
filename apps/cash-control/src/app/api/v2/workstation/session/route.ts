import { NextResponse } from "next/server";
import {
  getAuthenticatedOperator,
  getAuthenticatedOwner,
} from "@/lib/api-v2/server/auth";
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

    const businessId = ownerSession.businessId;
    const pool = getV2LocalPool();

    // La identidad del operador activo proviene ÚNICAMENTE de la cookie HttpOnly firmada
    // (nunca de query params ni sessionStorage), impidiendo escalamiento Cajero → Dueño.
    const operatorSession = await getAuthenticatedOperator(
      request,
      ownerSession,
    );

    let member: { id: string; full_name: string; role: string } | null = null;

    if (operatorSession) {
      const memberRes = await pool.query(
        "SELECT id, full_name, role FROM public.business_members WHERE business_id = $1 AND id = $2 AND status = 'active' LIMIT 1;",
        [businessId, operatorSession.memberId],
      );
      member = memberRes.rows[0] ?? null;
    }

    if (!member && ownerSession.memberId) {
      const memberRes = await pool.query(
        "SELECT id, full_name, role FROM public.business_members WHERE business_id = $1 AND id = $2 AND status = 'active' LIMIT 1;",
        [businessId, ownerSession.memberId],
      );
      member = memberRes.rows[0] ?? null;
    }

    if (!member) {
      const memberRes = await pool.query(
        "SELECT id, full_name, role FROM public.business_members WHERE business_id = $1 AND (auth_user_id = $2 OR role = 'owner') AND status = 'active' ORDER BY created_at ASC LIMIT 1;",
        [businessId, ownerSession.ownerUserId],
      );
      member = memberRes.rows[0] ?? null;
    }

    if (!member) {
      return NextResponse.json({ ok: true, session: null }, { status: 200 });
    }

    const partRes = await pool.query(
      `
      SELECT EXISTS (
        SELECT 1 FROM public.shift_participants sp
        JOIN public.shifts s ON s.id = sp.shift_id
        WHERE s.business_id = $1
          AND s.status = 'open'
          AND sp.member_id = $2
          AND sp.status = 'active'
      ) AS "hasActiveParticipation";
      `,
      [businessId, member.id],
    );

    const hasActive = Boolean(partRes.rows[0]?.hasActiveParticipation);

    return NextResponse.json({
      ok: true,
      session: {
        userId: member.id,
        userName: member.full_name,
        systemRole:
          member.role === "owner" || member.role === "manager"
            ? "owner"
            : "employee",
        hasActiveParticipation: hasActive,
      },
    });
  } catch (error) {
    console.error("Error al obtener sesión de operador V2:", error);
    return NextResponse.json(
      { ok: false, error: "No se pudo obtener la sesión de operador." },
      { status: 500 },
    );
  }
}
