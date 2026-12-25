import { NextResponse } from "next/server";
import { getAuthenticatedOwner } from "@/lib/api-v2/server/auth";
import { executeV2Rpc } from "@/lib/api-v2/server/db";
import type {
  AddOperationClarificationParams,
  AddOperationClarificationResult,
  V2ApiResponse,
} from "@/lib/api-v2/types";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
): Promise<NextResponse<V2ApiResponse<AddOperationClarificationResult>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message: "No autenticado. Inicia sesión para registrar aclaraciones.",
        },
        { status: 401 },
      );
    }

    const body =
      (await request.json()) as Partial<AddOperationClarificationParams>;

    if (!body.operationId || !UUID_REGEX.test(body.operationId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "operationId debe ser un UUID válido.",
        },
        { status: 400 },
      );
    }

    if (!body.reason?.trim() || !body.note?.trim()) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "El motivo y el detalle de la aclaración son obligatorios.",
        },
        { status: 400 },
      );
    }

    const shiftId =
      body.shiftId && UUID_REGEX.test(body.shiftId) ? body.shiftId : null;
    const operatorMemberId =
      body.operatorMemberId && UUID_REGEX.test(body.operatorMemberId)
        ? body.operatorMemberId
        : ownerSession.memberId;

    const result = await executeV2Rpc<AddOperationClarificationResult>(
      "rpc_add_operation_clarification",
      [
        ownerSession.businessId,
        body.operationId,
        body.reason.trim(),
        body.note.trim(),
        body.reference?.trim() || null,
        operatorMemberId,
        shiftId,
      ],
      { authenticatedUserId: ownerSession.ownerUserId },
    );

    if (!result.ok) {
      return NextResponse.json(result, { status: 400 });
    }

    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Error interno registrando aclaración.",
      },
      { status: 500 },
    );
  }
}
