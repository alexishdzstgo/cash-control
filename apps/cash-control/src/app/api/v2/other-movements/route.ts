import { NextResponse } from "next/server";
import { getAuthenticatedOwner } from "@/lib/api-v2/server/auth";
import { executeV2Rpc, getV2LocalPool } from "@/lib/api-v2/server/db";
import type {
  OtherMovementDirection,
  OtherMovementItem,
  RegisterOtherMovementParams,
  RegisterOtherMovementResult,
  V2ApiResponse,
} from "@/lib/api-v2/types";
import { isValidOtherMovementDirection } from "@/lib/otherMovements";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
): Promise<NextResponse<V2ApiResponse<OtherMovementItem[]>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Inicia sesión para consultar los movimientos de Otros.",
        },
        { status: 401 },
      );
    }

    const url = new URL(request.url);
    const limitParam = Number.parseInt(
      url.searchParams.get("limit") || "300",
      10,
    );
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(limitParam, 1), 1000)
      : 300;
    const includeReplaced = url.searchParams.get("includeReplaced") === "true";

    const pool = getV2LocalPool();
    const { rows } = await pool.query(
      `
        SELECT
          om.id,
          om.business_id,
          om.shift_id,
          om.folio,
          om.direction,
          om.resource_id,
          tr.name AS resource_name,
          tr.code AS resource_code,
          tr.type AS resource_type,
          om.counterpart_resource_id,
          cp.name AS counterpart_resource_name,
          om.amount_cents,
          om.reason,
          om.reference,
          om.status,
          om.created_by_member_id,
          COALESCE(creator.full_name, 'Operador') AS created_by_name,
          om.replaces_movement_id,
          om.replaced_by_movement_id,
          om.edit_reason,
          om.edited_at,
          om.edited_by_member_id,
          editor.full_name AS edited_by_name,
          om.reversed_at,
          om.reversed_by_member_id,
          reverser.full_name AS reversed_by_name,
          om.reversal_reason,
          om.created_at,
          prev.folio AS prev_folio,
          prev.direction AS prev_direction,
          prev.resource_id AS prev_resource_id,
          prev_tr.name AS prev_resource_name,
          prev.counterpart_resource_id AS prev_counterpart_resource_id,
          prev_cp.name AS prev_counterpart_resource_name,
          prev.amount_cents AS prev_amount_cents,
          prev.reason AS prev_reason,
          prev.reference AS prev_reference
        FROM public.other_movements om
        JOIN public.treasury_resources tr
          ON tr.id = om.resource_id AND tr.business_id = om.business_id
        LEFT JOIN public.treasury_resources cp
          ON cp.id = om.counterpart_resource_id AND cp.business_id = om.business_id
        LEFT JOIN public.business_members creator
          ON creator.id = om.created_by_member_id AND creator.business_id = om.business_id
        LEFT JOIN public.business_members editor
          ON editor.id = om.edited_by_member_id AND editor.business_id = om.business_id
        LEFT JOIN public.business_members reverser
          ON reverser.id = om.reversed_by_member_id AND reverser.business_id = om.business_id
        LEFT JOIN public.other_movements prev
          ON prev.id = om.replaces_movement_id AND prev.business_id = om.business_id
        LEFT JOIN public.treasury_resources prev_tr
          ON prev_tr.id = prev.resource_id AND prev_tr.business_id = prev.business_id
        LEFT JOIN public.treasury_resources prev_cp
          ON prev_cp.id = prev.counterpart_resource_id AND prev_cp.business_id = prev.business_id
        WHERE om.business_id = $1
          AND ($2::boolean = true OR om.status != 'edited')
        ORDER BY om.created_at DESC
        LIMIT $3;
      `,
      [ownerSession.businessId, includeReplaced, limit],
    );

    const parseDirection = (val: unknown): OtherMovementDirection =>
      isValidOtherMovementDirection(val) ? val : "income";

    const data: OtherMovementItem[] = rows.map((row) => ({
      id: row.id,
      shiftId: row.shift_id,
      folio: row.folio,
      direction: parseDirection(row.direction),
      resourceId: row.resource_id,
      resourceName: row.resource_name,
      resourceCode: row.resource_code,
      resourceType: row.resource_type === "bank_account" ? "bank" : "cash",
      counterpartResourceId: row.counterpart_resource_id ?? null,
      counterpartResourceName: row.counterpart_resource_name ?? null,
      amountCents: Number(row.amount_cents),
      amountPesos: Number(row.amount_cents) / 100,
      reason: row.reason,
      reference: row.reference ?? null,
      status: row.status,
      createdByMemberId: row.created_by_member_id,
      createdByName: row.created_by_name,
      createdAt: new Date(row.created_at).toISOString(),
      replacesMovementId: row.replaces_movement_id ?? null,
      replacedByMovementId: row.replaced_by_movement_id ?? null,
      isEdited: Boolean(row.replaces_movement_id || row.edited_at),
      editReason: row.edit_reason ?? null,
      editedAt: row.edited_at ? new Date(row.edited_at).toISOString() : null,
      editedByName: row.edited_by_name ?? null,
      reversedAt: row.reversed_at
        ? new Date(row.reversed_at).toISOString()
        : null,
      reversedByName: row.reversed_by_name ?? null,
      reversalReason: row.reversal_reason ?? null,
      previousSnapshot: row.replaces_movement_id
        ? {
            folio: row.prev_folio,
            direction: parseDirection(row.prev_direction),
            resourceId: row.prev_resource_id,
            resourceName: row.prev_resource_name ?? "Cuenta",
            counterpartResourceId: row.prev_counterpart_resource_id ?? null,
            counterpartResourceName: row.prev_counterpart_resource_name ?? null,
            amountCents: Number(row.prev_amount_cents ?? 0),
            amountPesos: Number(row.prev_amount_cents ?? 0) / 100,
            reason: row.prev_reason ?? "",
            reference: row.prev_reference ?? null,
          }
        : null,
    }));

    return NextResponse.json({ ok: true, data }, { status: 200 });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Error consultando los movimientos de Otros.",
      },
      { status: 500 },
    );
  }
}

export async function POST(
  request: Request,
): Promise<NextResponse<V2ApiResponse<RegisterOtherMovementResult>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Inicia sesión para registrar movimientos en Otros.",
        },
        { status: 401 },
      );
    }

    const body = (await request.json()) as Partial<RegisterOtherMovementParams>;
    const headerToken = request.headers.get("x-terminal-session");
    const sessionToken = headerToken || body.sessionToken || null;

    const businessId = body.businessId || ownerSession.businessId;
    if (businessId !== ownerSession.businessId) {
      return NextResponse.json(
        {
          ok: false,
          code: "FORBIDDEN_BUSINESS_ACCESS",
          message: "No tienes autorización sobre esta empresa.",
        },
        { status: 403 },
      );
    }

    let workstationId = body.workstationId || null;
    if (!workstationId || !UUID_REGEX.test(workstationId)) {
      const pool = getV2LocalPool();
      const wsRes = await pool.query(
        `SELECT id FROM public.workstations WHERE business_id = $1 AND is_active = true ORDER BY created_at ASC LIMIT 1;`,
        [businessId],
      );
      workstationId = wsRes.rows[0]?.id || null;
    }

    if (!workstationId) {
      return NextResponse.json(
        {
          ok: false,
          code: "WORKSTATION_INACTIVE",
          message: "No se encontró una estación de trabajo activa.",
        },
        { status: 400 },
      );
    }

    const direction = body.direction;
    if (!isValidOtherMovementDirection(direction)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "Selecciona una modalidad válida para Otros.",
        },
        { status: 400 },
      );
    }

    if (!body.resourceId || !UUID_REGEX.test(body.resourceId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "Selecciona una cuenta válida.",
        },
        { status: 400 },
      );
    }

    if (
      typeof body.amountCents !== "number" ||
      !Number.isInteger(body.amountCents) ||
      body.amountCents <= 0
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_AMOUNT",
          message: "El monto debe ser un importe mayor a $0.00.",
        },
        { status: 400 },
      );
    }

    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (reason.length < 3) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message:
            "Ingresa el motivo o concepto del movimiento (mínimo 3 caracteres).",
        },
        { status: 400 },
      );
    }

    const idempotencyKey =
      body.idempotencyKey?.trim() ||
      `otr-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

    const result = await executeV2Rpc<RegisterOtherMovementResult>(
      "rpc_register_other_movement",
      [
        businessId,
        workstationId,
        idempotencyKey,
        direction,
        body.resourceId,
        body.amountCents,
        reason,
        body.reference?.trim() || null,
        sessionToken,
        body.operatorMemberId || ownerSession.memberId || null,
        body.operatorPin || null,
      ],
      { authenticatedUserId: ownerSession.ownerUserId },
    );

    if (!result.ok) {
      const status =
        result.code === "OPERATIONAL_SESSION_EXPIRED" ||
        result.code === "OPERATIONAL_SESSION_REVOKED" ||
        result.code === "AUTH_REQUIRED"
          ? 401
          : result.code === "FORBIDDEN_BUSINESS_ACCESS" ||
              result.code === "OPERATOR_NOT_ACTIVE"
            ? 403
            : 400;
      return NextResponse.json(result, { status });
    }

    if (result.data?.id) {
      const pool = getV2LocalPool();
      const fRes = await pool.query(
        "SELECT folio FROM public.other_movements WHERE id = $1 LIMIT 1;",
        [result.data.id],
      );
      if (fRes.rows[0]?.folio) {
        result.data.folio = fRes.rows[0].folio;
      }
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
            : "Error registrando el movimiento en Otros.",
      },
      { status: 500 },
    );
  }
}
