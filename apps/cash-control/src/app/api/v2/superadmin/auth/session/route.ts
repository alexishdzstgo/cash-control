import { NextResponse } from "next/server";
import {
  getAuthenticatedSuperadmin,
  getSuperadminConfig,
} from "@/lib/api-v2/server/superadminAuth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getAuthenticatedSuperadmin(request);
  const config = getSuperadminConfig();

  if (!session) {
    return NextResponse.json(
      {
        ok: true,
        data: null,
        meta: {
          configured: config.configured,
        },
      },
      { status: 200 },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      data: {
        email: session.email,
        role: session.role,
        expiresAt: new Date(session.exp * 1000).toISOString(),
      },
      meta: {
        configured: config.configured,
      },
    },
    { status: 200 },
  );
}
