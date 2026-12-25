import { NextResponse } from "next/server";
import { getAuthenticatedOwner } from "@/lib/api-v2/server/auth";
import { getV2LocalPool } from "@/lib/api-v2/server/db";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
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

    const body = (await request.json().catch(() => ({}))) as {
      memberId?: unknown;
      resetAll?: unknown;
    };

    const businessId = ownerSession.businessId;
    const requestedMemberId =
      typeof body.memberId === "string" && UUID_REGEX.test(body.memberId)
        ? body.memberId
        : undefined;
    const resetAll = body.resetAll === true;

    const pool = getV2LocalPool();

    const shiftRes = await pool.query(
      `
      SELECT id, workstation_id
      FROM public.shifts
      WHERE business_id = $1 AND status = 'open'
      ORDER BY opened_at DESC
      LIMIT 1;
      `,
      [businessId],
    );
    const openShift = shiftRes.rows[0] ?? null;

    if (!openShift) {
      return NextResponse.json({
        ok: true,
        ended: true,
        message: "No hay turno abierto activo.",
      });
    }

    let targetMemberId = requestedMemberId;
    if (!targetMemberId) {
      if (ownerSession.memberId) {
        targetMemberId = ownerSession.memberId;
      } else {
        const memberRes = await pool.query(
          `
          SELECT id
          FROM public.business_members
          WHERE business_id = $1 AND (auth_user_id = $2 OR role = 'owner')
          LIMIT 1;
          `,
          [businessId, ownerSession.ownerUserId],
        );
        targetMemberId = memberRes.rows[0]?.id;
      }
    }

    if (resetAll) {
      await pool.query(
        `
        UPDATE public.shift_participants
        SET status = 'left', left_at = clock_timestamp()
        WHERE business_id = $1 AND shift_id = $2 AND status = 'active';
        `,
        [businessId, openShift.id],
      );
    } else if (targetMemberId) {
      // Garantizar que el miembro pertenezca a la misma empresa
      await pool.query(
        `
        UPDATE public.shift_participants
        SET status = 'left', left_at = clock_timestamp()
        WHERE business_id = $1 AND shift_id = $2 AND member_id = $3 AND status = 'active';
        `,
        [businessId, openShift.id, targetMemberId],
      );
    }

    return NextResponse.json({
      ok: true,
      ended: true,
      participation: {
        shiftId: openShift.id,
        memberId: targetMemberId ?? null,
        status: "ended",
      },
    });
  } catch (error) {
    console.error("Error finalizando participación V2:", error);
    return NextResponse.json(
      { ok: false, error: "No se pudo finalizar la participación." },
      { status: 500 },
    );
  }
}
