import { NextResponse } from "next/server";
import { hashPassword } from "@/lib/api-v2/server/auth";
import { executeV2Rpc } from "@/lib/api-v2/server/db";
import { getAuthenticatedSuperadmin } from "@/lib/api-v2/server/superadminAuth";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await getAuthenticatedSuperadmin(request);
    if (!admin) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message: "Sesión de superadministrador requerida.",
        },
        { status: 401 },
      );
    }

    const { id: businessId } = await context.params;
    if (!businessId || !UUID_REGEX.test(businessId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "Identificador de negocio inválido.",
        },
        { status: 400 },
      );
    }

    const body = (await request.json()) as {
      status?: "active" | "suspended" | "inactive";
      commercialName?: string;
      ownerName?: string;
      ownerEmail?: string;
      ownerPassword?: string;
      ownerPin?: string;
    };

    if (body.status) {
      const statusResult = await executeV2Rpc(
        "rpc_superadmin_update_business_status",
        [businessId, body.status],
      );
      if (!statusResult.ok) {
        const statusCode =
          statusResult.code === "BUSINESS_NOT_FOUND" ? 404 : 400;
        return NextResponse.json(statusResult, { status: statusCode });
      }
      if (
        !body.commercialName &&
        !body.ownerName &&
        !body.ownerEmail &&
        !body.ownerPassword &&
        !body.ownerPin
      ) {
        return NextResponse.json(statusResult, { status: 200 });
      }
    }

    const commercialName =
      typeof body.commercialName === "string" && body.commercialName.trim()
        ? body.commercialName.trim()
        : null;
    const ownerName =
      typeof body.ownerName === "string" && body.ownerName.trim()
        ? body.ownerName.trim()
        : null;
    const ownerEmail =
      typeof body.ownerEmail === "string" && body.ownerEmail.trim()
        ? body.ownerEmail.trim().toLowerCase()
        : null;
    const rawPassword =
      typeof body.ownerPassword === "string" && body.ownerPassword.length > 0
        ? body.ownerPassword
        : null;
    const ownerPin =
      typeof body.ownerPin === "string" && body.ownerPin.trim()
        ? body.ownerPin.trim()
        : null;

    if (rawPassword && rawPassword.length < 6) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "La nueva contraseña debe tener al menos 6 caracteres.",
        },
        { status: 400 },
      );
    }

    if (ownerPin && !/^\d{4}$/.test(ownerPin)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "El nuevo PIN debe ser de exactamente 4 dígitos.",
        },
        { status: 400 },
      );
    }

    const passwordHash = rawPassword ? hashPassword(rawPassword) : null;

    const resetResult = await executeV2Rpc(
      "rpc_superadmin_reset_owner_credentials",
      [
        businessId,
        commercialName,
        ownerName,
        ownerEmail,
        passwordHash,
        ownerPin,
      ],
    );

    if (!resetResult.ok) {
      const code = String(resetResult.code);
      const statusCode =
        code === "BUSINESS_NOT_FOUND"
          ? 404
          : code === "EMAIL_ALREADY_EXISTS"
            ? 409
            : 400;
      return NextResponse.json(resetResult, { status: statusCode });
    }

    return NextResponse.json(resetResult, { status: 200 });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Error actualizando el negocio.",
      },
      { status: 500 },
    );
  }
}
