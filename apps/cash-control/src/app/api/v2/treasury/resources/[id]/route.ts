import { NextResponse } from "next/server";
import { requireOwnerOperator } from "@/lib/api-v2/server/auth";
import { executeV2Rpc } from "@/lib/api-v2/server/db";
import type {
  TreasuryResourceItem,
  UpdateBankAccountParams,
  V2ApiResponse,
} from "@/lib/api-v2/types";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse<V2ApiResponse<TreasuryResourceItem>>> {
  try {
    const authCheck = await requireOwnerOperator(request);
    if (!authCheck.ok) {
      return authCheck.response as NextResponse<
        V2ApiResponse<TreasuryResourceItem>
      >;
    }
    const ownerSession = authCheck.ownerSession;

    const resourceId = (await params).id;
    if (!resourceId || !UUID_REGEX.test(resourceId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "ID de cuenta bancaria inválido.",
        },
        { status: 400 },
      );
    }

    const body = (await request.json()) as Partial<UpdateBankAccountParams>;
    const accountName =
      typeof body.accountName === "string" ? body.accountName.trim() : null;
    const accountLastDigits =
      typeof body.accountLastDigits === "string"
        ? body.accountLastDigits.trim()
        : null;
    const isActive = typeof body.isActive === "boolean" ? body.isActive : null;

    if (
      accountName === null &&
      accountLastDigits === null &&
      isActive === null
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "No se enviaron cambios para actualizar la cuenta bancaria.",
        },
        { status: 400 },
      );
    }

    if (accountName !== null && !accountName) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "El nombre de la cuenta bancaria es obligatorio.",
        },
        { status: 400 },
      );
    }

    if (accountLastDigits !== null && !/^\d{4}$/.test(accountLastDigits)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "Los últimos 4 dígitos deben ser exactamente 4 números.",
        },
        { status: 400 },
      );
    }

    const result = await executeV2Rpc<TreasuryResourceItem>(
      "rpc_update_bank_account",
      [
        ownerSession.businessId,
        resourceId,
        ownerSession.ownerUserId,
        accountName,
        accountLastDigits,
        isActive,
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
        : "Error actualizando cuenta bancaria.";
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

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse<V2ApiResponse<{ deleted: boolean; id: string }>>> {
  try {
    const authCheck = await requireOwnerOperator(request);
    if (!authCheck.ok) {
      return authCheck.response as NextResponse<
        V2ApiResponse<{ deleted: boolean; id: string }>
      >;
    }
    const ownerSession = authCheck.ownerSession;

    const resourceId = (await params).id;
    if (!resourceId || !UUID_REGEX.test(resourceId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "ID de cuenta bancaria inválido.",
        },
        { status: 400 },
      );
    }

    const result = await executeV2Rpc<{ deleted: boolean; id: string }>(
      "rpc_delete_bank_account",
      [ownerSession.businessId, resourceId, ownerSession.ownerUserId],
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
        : "Error eliminando cuenta bancaria.";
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
