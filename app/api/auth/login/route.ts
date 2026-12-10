import type { NextRequest } from "next/server";
import { ensureAdmin, findByEmail } from "@/lib/db/users";
import { verifyPassword } from "@/lib/auth/password";
import { setSessionCookie } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    await ensureAdmin(); // seed the bootstrap admin on first login attempt
    const body = (await req.json()) as { email?: string; password?: string };
    const email = String(body.email ?? "").trim();
    const password = String(body.password ?? "");
    if (!email || !password) {
      return Response.json({ error: "Email and password are required." }, { status: 400 });
    }
    const user = await findByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return Response.json({ error: "Invalid email or password." }, { status: 401 });
    }
    await setSessionCookie(user);
    return Response.json({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      managerId: user.managerId ?? null,
    });
  } catch (err) {
    console.error("[auth:login]", err);
    return Response.json({ error: "Sign-in failed. Please try again." }, { status: 500 });
  }
}
