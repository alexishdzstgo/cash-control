import { NextResponse } from "next/server";
import { SUPERADMIN_SESSION_COOKIE } from "@/lib/api-v2/server/superadminAuth";

export const dynamic = "force-dynamic";

export async function POST() {
  const response = NextResponse.json(
    { ok: true, data: { loggedOut: true } },
    { status: 200 },
  );

  response.cookies.set(SUPERADMIN_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });

  return response;
}
