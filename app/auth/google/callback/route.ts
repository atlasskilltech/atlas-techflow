import { NextResponse, type NextRequest } from "next/server";
import { STATE_COOKIE, appBaseUrl, exchangeCode } from "@/lib/auth/google";
import { ensureAdmin, findByEmail, updateUser } from "@/lib/db/users";
import { setSessionCookie } from "@/lib/auth/session";
import { defaultTypeId } from "@/lib/db/team-types";
import { bootstrapSuperAdmins, isAdmin } from "@/lib/auth/roles";
import { releaseMember, teamOfManager } from "@/lib/db/teams";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /auth/google/callback — Google redirects here after the user picks an
 * account. Signs in ONLY users that already exist in users_techtrack.
 */
export async function GET(req: NextRequest) {
  const base = appBaseUrl(req);
  const fail = (error: string) => {
    const res = NextResponse.redirect(`${base}/login?error=${error}`);
    res.cookies.set(STATE_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  };

  const url = new URL(req.url);
  if (url.searchParams.get("error")) return fail("cancelled");

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expected = req.cookies.get(STATE_COOKIE)?.value;
  if (!code || !state || !expected || state !== expected) return fail("state");

  try {
    await ensureAdmin(); // seed the bootstrap admin (ADMIN_EMAIL) on first use
    const profile = await exchangeCode(req, code);
    const user = await findByEmail(profile.email);
    if (!user) return fail("not_registered");

    // SUPER_ADMIN_EMAILS (and the bootstrap ADMIN_EMAIL) are always Super Admin. A team they
    // manage stays theirs; a Standard User leaves their team (Super Admins aren't team members).
    if (user.role !== "Super Admin" && bootstrapSuperAdmins().includes(user.email.toLowerCase())) {
      if (user.role === "Member") await releaseMember(user.id);
      await updateUser(user.id, { role: "Super Admin" });
      user.role = "Super Admin";
    }

    // Fill in the name from Google if the admin left it blank, and keep the
    // Google profile photo up to date so it shows as the user's avatar.
    const patch: { name?: string; picture?: string } = {};
    if (!user.name && profile.name) patch.name = profile.name;
    if (profile.picture && profile.picture !== user.picture) patch.picture = profile.picture;
    if (!profile.picture) console.warn("[auth:google] no profile photo returned for", profile.email);
    if (patch.name || patch.picture) {
      await updateUser(user.id, patch);
      Object.assign(user, patch);
    }

    await setSessionCookie(user);
    // Admins land on the team they lead, if any; everyone else on their own team.
    const led = isAdmin(user.role) ? await teamOfManager(user.id) : null;
    const home = led?.workspace ?? (!isAdmin(user.role) && user.workspace ? user.workspace : await defaultTypeId());
    const res = NextResponse.redirect(`${base}/${home}/start`);
    res.cookies.set(STATE_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  } catch (err) {
    console.error("[auth:google]", err);
    return fail("google");
  }
}
