import { NextResponse } from "next/server";
import { getAuthenticatedOwner } from "@/lib/api-v2/server/auth";
import { getV2LocalPool } from "@/lib/api-v2/server/db";
import {
  consumeRateLimit,
  getClientIp,
  resetRateLimit,
} from "@/lib/api-v2/server/rateLimit";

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

    const body = (await request.json().catch(() => null)) as {
      newResponsibleMemberId?: unknown;
      receiverPin?: unknown;
      endPreviousParticipation?: unknown;
    } | null;

    const memberId = body?.newResponsibleMemberId;
    const receiverPin = body?.receiverPin;
    const endPreviousParticipation = body?.endPreviousParticipation === true;

    if (typeof memberId !== "string" || !UUID_REGEX.test(memberId)) {
      return NextResponse.json(
        { ok: false, error: "Selecciona un participante válido." },
        { status: 400 },
      );
    }

    if (typeof receiverPin !== "string" || !/^\d{4}$/.test(receiverPin)) {
      return NextResponse.json(
        { ok: false, error: "El PIN debe tener exactamente 4 dígitos." },
        { status: 400 },
      );
    }

    const businessId = ownerSession.businessId;
    const rateKey = `pin:${businessId}:${memberId}:${getClientIp(request)}`;
    const rate = consumeRateLimit(rateKey, {
      maxAttempts: 8,
      windowMs: 5 * 60 * 1000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        {
          ok: false,
          code: "RATE_LIMITED",
          error: `Demasiados intentos de PIN. Intenta nuevamente en ${rate.retryAfterSeconds} segundos.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const pool = getV2LocalPool();

    const shiftRes = await pool.query(
      `
      SELECT id, workstation_id, folio
      FROM public.shifts
      WHERE business_id = $1 AND status = 'open'
      ORDER BY opened_at DESC
      LIMIT 1;
      `,
      [businessId],
    );
    const openShift = shiftRes.rows[0];
    if (!openShift) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "No hay un turno abierto en esta empresa para transferir la responsabilidad.",
        },
        { status: 400 },
      );
    }

    const pinRes = await pool.query(
      "SELECT public.fn_verify_member_pin($1, $2, $3) AS valid;",
      [businessId, memberId, receiverPin],
    );
    if (pinRes.rows[0]?.valid !== true) {
      return NextResponse.json(
        { ok: false, error: "El PIN del nuevo responsable es incorrecto." },
        { status: 400 },
      );
    }

    resetRateLimit(rateKey);

    const memberInfoRes = await pool.query(
      "SELECT id, full_name, role FROM public.business_members WHERE id = $1 AND business_id = $2 AND status = 'active' LIMIT 1;",
      [memberId, businessId],
    );
    const newResponsibleMember = memberInfoRes.rows[0];
    if (!newResponsibleMember) {
      return NextResponse.json(
        {
          ok: false,
          error: "El miembro seleccionado no está activo en esta empresa.",
        },
        { status: 404 },
      );
    }

    // Regla 16.7: el receptor debe tener una participación activa en el turno
    const receiverActiveRes = await pool.query(
      `
      SELECT id, role_in_shift
      FROM public.shift_participants
      WHERE shift_id = $1 AND member_id = $2 AND status = 'active'
      LIMIT 1;
      `,
      [openShift.id, memberId],
    );
    if (!receiverActiveRes.rows[0]) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "El usuario seleccionado debe tener una participación activa en el turno para recibir la responsabilidad.",
        },
        { status: 400 },
      );
    }
    if (receiverActiveRes.rows[0].role_in_shift === "responsible") {
      return NextResponse.json(
        {
          ok: false,
          error:
            "El usuario seleccionado ya es el responsable actual del turno.",
        },
        { status: 400 },
      );
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      if (endPreviousParticipation) {
        await client.query(
          `
          UPDATE public.shift_participants
          SET status = 'left', left_at = clock_timestamp()
          WHERE shift_id = $1 AND role_in_shift = 'responsible' AND status = 'active' AND member_id != $2;
          `,
          [openShift.id, memberId],
        );

        await client.query(
          `
          UPDATE public.terminal_operator_sessions
          SET revoked_at = clock_timestamp(), revoked_reason = 'TRANSFER_AND_LEAVE'
          WHERE shift_id = $1 AND revoked_at IS NULL AND operator_member_id != $2;
          `,
          [openShift.id, memberId],
        );
      } else {
        await client.query(
          `
          UPDATE public.shift_participants
          SET role_in_shift = 'participant'
          WHERE shift_id = $1 AND role_in_shift = 'responsible' AND status = 'active' AND member_id != $2;
          `,
          [openShift.id, memberId],
        );
      }

      await client.query(
        `
        UPDATE public.shift_participants
        SET status = 'left', left_at = clock_timestamp()
        WHERE shift_id = $1 AND member_id = $2 AND status = 'active';
        `,
        [openShift.id, memberId],
      );

      await client.query(
        `
        INSERT INTO public.shift_participants (
          business_id, shift_id, member_id, role_in_shift, joined_at, status
        ) VALUES (
          $1, $2, $3, 'responsible', clock_timestamp(), 'active'
        );
        `,
        [businessId, openShift.id, memberId],
      );

      await client.query("COMMIT");
    } catch (txError) {
      await client.query("ROLLBACK");
      throw txError;
    } finally {
      client.release();
    }

    return NextResponse.json({
      ok: true,
      message: endPreviousParticipation
        ? "Responsabilidad transferida y participación finalizada con éxito."
        : "Responsabilidad transferida con éxito.",
      endedPreviousParticipation: endPreviousParticipation,
      newResponsible: {
        memberId: newResponsibleMember.id,
        userName: newResponsibleMember.full_name,
        role: "responsible",
      },
    });
  } catch (error) {
    console.error("Error procesando transferencia V2:", error);
    return NextResponse.json(
      {
        ok: false,
        error: "Ocurrió un error al transferir la responsabilidad.",
      },
      { status: 500 },
    );
  }
}
