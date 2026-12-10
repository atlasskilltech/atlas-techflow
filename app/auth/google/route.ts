import { NextResponse } from "next/server";
import { STATE_COOKIE, authorizationUrl, appBaseUrl, googleConfigured, newState } from "@/lib/auth/google";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /auth/google — start Google sign-in (redirects to Google). */
export async function GET(req: Request) {
  if (!googleConfigured()) {
    return NextResponse.redirect(`${appBaseUrl(req)}/login?error=not_configured`);
  }
  const state = newState();
  const res = NextResponse.redirect(authorizationUrl(req, state));
  res.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE === "true",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  return res;
}
