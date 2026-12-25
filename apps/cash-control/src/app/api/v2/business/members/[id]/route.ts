import { NextResponse } from "next/server";
import { hashPassword, requireOwnerOperator } from "@/lib/api-v2/server/auth";
import { executeV2Rpc, getV2LocalPool } from "@/lib/api-v2/server/db";
import type {
  BusinessMemberItem,
  UpdateBusinessMemberParams,
  V2ApiResponse,
} from "@/lib/api-v2/types";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse<V2ApiResponse<BusinessMemberItem>>> {
  try {
    const authCheck = await requireOwnerOperator(request);
    if (!authCheck.ok) {
      return authCheck.response as NextResponse<
        V2ApiResponse<BusinessMemberItem>
      >;
    }
    const ownerSession = authCheck.ownerSession;

    const memberId = (await params).id;
    if (!memberId || !UUID_REGEX.test(memberId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "ID de usuario inválido.",
        },
        { status: 400 },
      );
    }

    const body = (await request.json()) as Partial<UpdateBusinessMemberParams>;
    const fullName =
      typeof body.fullName === "string" ? body.fullName.trim() : null;
    const role =
      body.role === "manager" || body.role === "cashier" ? body.role : null;
    const status =
      body.status === "active" ||
      body.status === "suspended" ||
      body.status === "inactive"
        ? body.status
        : null;
    const pin = typeof body.pin === "string" ? body.pin.trim() : null;
    const internalNotes =
      typeof body.internalNotes === "string" ? body.internalNotes : null;
    const webEmail =
      typeof body.webEmail === "string" ? body.webEmail.trim() : null;
    const webPassword =
      typeof body.webPassword === "string" ? body.webPassword : "";
    const removeWebAccess = Boolean(body.removeWebAccess);

    if (pin !== null && pin !== "" && !/^\d{4}$/.test(pin)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "El PIN debe tener exactamente 4 dígitos numéricos.",
        },
        { status: 400 },
      );
    }

    if (webPassword && webPassword.length < 6) {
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

    let callerMemberId = ownerSession.memberId ?? null;
    if (!callerMemberId) {
      const mRes = await getV2LocalPool().query(
        `SELECT id FROM public.business_members WHERE business_id = $1 AND role = 'owner' LIMIT 1;`,
        [ownerSession.businessId],
      );
      callerMemberId = mRes.rows[0]?.id ?? null;
    }

    const webPasswordHash = webPassword ? hashPassword(webPassword) : null;

    const result = await executeV2Rpc<BusinessMemberItem>(
      "rpc_update_business_member",
      [
        ownerSession.businessId,
        memberId,
        callerMemberId,
        fullName,
        role,
        status,
        pin || null,
        internalNotes,
        webEmail || null,
        webPasswordHash,
        removeWebAccess,
      ],
      { authenticatedUserId: ownerSession.ownerUserId },
    );

    if (!result.ok) {
      const statusCode =
        result.code === "FORBIDDEN_BUSINESS_ACCESS" ? 403 : 400;
      return NextResponse.json(result, { status: statusCode });
    }

    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Error actualizando usuario en V2.";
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
