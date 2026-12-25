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
    };

    const businessId = ownerSession.businessId;
    const targetMemberId =
      typeof body.memberId === "string" && UUID_REGEX.test(body.memberId)
        ? body.memberId
        : undefined;

    const pool = getV2LocalPool();

    const shiftRes = await pool.query(
      `
      SELECT id, workstation_id, opened_by_member_id
      FROM public.shifts
      WHERE business_id = $1 AND status = 'open'
      ORDER BY opened_at DESC
      LIMIT 1;
      `,
      [businessId],
    );

    const openShift = shiftRes.rows[0] ?? null;
    if (!openShift) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "No hay un turno abierto en la estación. Primero abre un turno desde el módulo Turno actual.",
        },
        { status: 400 },
      );
    }

    let member: { id: string; full_name: string; role: string } | null = null;
    if (targetMemberId) {
      const memberRes = await pool.query(
        `
        SELECT id, full_name, role
        FROM public.business_members
        WHERE business_id = $1 AND id = $2 AND status = 'active'
        LIMIT 1;
        `,
        [businessId, targetMemberId],
      );
      member = memberRes.rows[0] ?? null;
    } else if (ownerSession.memberId) {
      const memberRes = await pool.query(
        `
        SELECT id, full_name, role
        FROM public.business_members
        WHERE business_id = $1 AND id = $2 AND status = 'active'
        LIMIT 1;
        `,
        [businessId, ownerSession.memberId],
      );
      member = memberRes.rows[0] ?? null;
    } else {
      const memberRes = await pool.query(
        `
        SELECT id, full_name, role
        FROM public.business_members
        WHERE business_id = $1 AND (auth_user_id = $2 OR role = 'owner') AND status = 'active'
        LIMIT 1;
        `,
        [businessId, ownerSession.ownerUserId],
      );
      member = memberRes.rows[0] ?? null;
    }

    if (!member) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "No se encontró el registro activo del operador en la empresa.",
        },
        { status: 404 },
      );
    }

    // Regla normativa V2: incorporarse a un turno existente es siempre como 'participant',
    // salvo si el operador ya es el 'responsible' activo del turno.
    let roleInShift = "participant";
    const existingPartRes = await pool.query(
      `
      SELECT id, role_in_shift
      FROM public.shift_participants
      WHERE shift_id = $1 AND member_id = $2 AND status = 'active'
      LIMIT 1;
      `,
      [openShift.id, member.id],
    );
    if (existingPartRes.rows[0]?.role_in_shift === "responsible") {
      roleInShift = "responsible";
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      await client.query(
        `
        UPDATE public.shift_participants
        SET status = 'left', left_at = clock_timestamp()
        WHERE shift_id = $1 AND member_id = $2 AND status = 'active';
        `,
        [openShift.id, member.id],
      );

      const insertRes = await client.query(
        `
        INSERT INTO public.shift_participants (
          business_id, shift_id, member_id, role_in_shift, joined_at, status
        ) VALUES (
          $1, $2, $3, $4, clock_timestamp(), 'active'
        )
        RETURNING id, shift_id, member_id, role_in_shift, joined_at, status;
        `,
        [businessId, openShift.id, member.id, roleInShift],
      );

      await client.query("COMMIT");

      const part = insertRes.rows[0];
      return NextResponse.json({
        ok: true,
        activated: true,
        participation: {
          shiftId: part.shift_id,
          memberId: part.member_id,
          role: part.role_in_shift,
          status: part.status,
          joinedAt: part.joined_at,
          leftAt: null,
        },
      });
    } catch (txError) {
      await client.query("ROLLBACK");
      throw txError;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("Error procesando activación de participación V2:", error);
    return NextResponse.json(
      { ok: false, error: "No se pudo activar la participación." },
      { status: 500 },
    );
  }
}
