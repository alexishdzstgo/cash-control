import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getAuthenticatedOwner } from "@/lib/api-v2/server/auth";
import { getV2LocalPool } from "@/lib/api-v2/server/db";

export async function POST(request: Request) {
  try {
    const cookieStore = await cookies();
    cookieStore.delete("cash_control_operator");

    const ownerSession = await getAuthenticatedOwner(request);
    const terminalToken = request.headers.get("x-terminal-session")?.trim();

    if (ownerSession && terminalToken) {
      const pool = getV2LocalPool();
      await pool.query(
        `
        UPDATE public.terminal_operator_sessions
        SET revoked_at = clock_timestamp(), revoked_reason = 'MANUAL_LOCK'
        WHERE business_id = $1
          AND session_token_hash = encode(sha256($2::bytea), 'hex')
          AND revoked_at IS NULL;
        `,
        [ownerSession.businessId, terminalToken],
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Error al bloquear sesión V2:", error);
    return NextResponse.json(
      { ok: false, error: "No se pudo bloquear la sesión local." },
      { status: 500 },
    );
  }
}
