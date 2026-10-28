import { NextResponse } from "next/server";
import { getAuthenticatedOwner } from "@/lib/api-v2/server/auth";
import { getV2LocalPool } from "@/lib/api-v2/server/db";
import type { TreasuryResourceItem, V2ApiResponse } from "@/lib/api-v2/types";

export async function GET(
  request: Request,
): Promise<NextResponse<V2ApiResponse<TreasuryResourceItem[]>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Se requiere una sesión válida del dueño en el servidor.",
        },
        { status: 401 },
      );
    }

    const pool = getV2LocalPool();
    const query = `
      SELECT 
        id,
        business_id,
        code,
        name,
        type,
        currency,
        current_balance_cents,
        is_under_cut_audit,
        is_active
      FROM public.treasury_resources
      WHERE business_id = $1 AND is_active = true
      ORDER BY type ASC, name ASC;
    `;

    const res = await pool.query(query, [ownerSession.businessId]);

    const resources: TreasuryResourceItem[] = res.rows.map((row) => ({
      id: row.id,
      businessId: row.business_id,
      code: row.code,
      name: row.name,
      type: row.type,
      currency: row.currency,
      currentBalanceCents: Number(row.current_balance_cents),
      currentBalancePesos: Number(row.current_balance_cents) / 100,
      isUnderCutAudit: Boolean(row.is_under_cut_audit),
      isActive: Boolean(row.is_active),
    }));

    return NextResponse.json(
      {
        ok: true as const,
        data: resources,
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Error consultando recursos de tesorería.";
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
