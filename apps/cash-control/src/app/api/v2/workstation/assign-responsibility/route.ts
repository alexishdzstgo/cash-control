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
      pin?: unknown;
      userId?: unknown;
    } | null;

    const pin = body?.pin;
    const memberId = body?.userId;

    if (typeof memberId !== "string" || !UUID_REGEX.test(memberId)) {
      return NextResponse.json(
        { ok: false, error: "El ID de usuario es inválido." },
        { status: 400 },
      );
    }

    if (typeof pin !== "string" || !/^\d{4}$/.test(pin)) {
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
      SELECT id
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
          error: "No hay un turno abierto para asumir la responsabilidad.",
        },
        { status: 400 },
      );
    }

    const pinRes = await pool.query(
      "SELECT public.fn_verify_member_pin($1, $2, $3) AS valid;",
      [businessId, memberId, pin],
    );
    if (pinRes.rows[0]?.valid !== true) {
      return NextResponse.json(
        { ok: false, error: "PIN incorrecto." },
        { status: 400 },
      );
    }

    resetRateLimit(rateKey);

    const memberRes = await pool.query(
      "SELECT id, full_name FROM public.business_members WHERE id = $1 AND business_id = $2 AND status = 'active' LIMIT 1;",
      [memberId, businessId],
    );
    if (!memberRes.rows[0]) {
      return NextResponse.json(
        { ok: false, error: "El usuario no está activo en esta empresa." },
        { status: 404 },
      );
    }

    const existingResponsibleRes = await pool.query(
      `
      SELECT id, member_id
      FROM public.shift_participants
      WHERE shift_id = $1 AND role_in_shift = 'responsible' AND status = 'active'
      LIMIT 1;
      `,
      [openShift.id],
    );

    if (
      existingResponsibleRes.rows[0] &&
      existingResponsibleRes.rows[0].member_id !== memberId
    ) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Ya existe un responsable activo en el turno. Usa la transferencia de responsabilidad.",
        },
        { status: 409 },
      );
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
        [openShift.id, memberId],
      );

      const inserted = await client.query(
        `
        INSERT INTO public.shift_participants (
          business_id, shift_id, member_id, role_in_shift, joined_at, status
        ) VALUES (
          $1, $2, $3, 'responsible', clock_timestamp(), 'active'
        )
        RETURNING id, shift_id, member_id, role_in_shift, joined_at, status;
        `,
        [businessId, openShift.id, memberId],
      );

      await client.query("COMMIT");

      return NextResponse.json({
        ok: true,
        participation: inserted.rows[0],
      });
    } catch (txError) {
      await client.query("ROLLBACK");
      throw txError;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("Error asumiendo responsabilidad V2:", error);
    return NextResponse.json(
      { ok: false, error: "No se pudo asumir la responsabilidad del turno." },
      { status: 500 },
    );
  }
}
