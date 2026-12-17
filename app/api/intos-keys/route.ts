/**
 * IntelligenceOS keys for TechTrack's Agent API. SUPER ADMIN ONLY — a key may
 * name any user, so handing one out is a Super Admin's decision.
 *   GET  — the keys (never the key itself: name, last 4, scopes, dates)
 *   POST — { name, scopes: ["read","ask"], expiresAt? } → { key, plain } (shown once)
 */
import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { isSuperAdmin } from "@/lib/auth/roles";
import { createKey, keyUsable, listKeys, SCOPE_INFO, SCOPES } from "@/lib/intos/keys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function superAdmin() {
  const me = await currentUser();
  if (!me) return { response: json({ error: "Unauthorized" }, 401) };
  if (!isSuperAdmin(me.role)) return { response: json({ error: "Only a Super Admin manages IntelligenceOS keys." }, 403) };
  return { me };
}

export async function GET(req: NextRequest) {
  const g = await superAdmin();
  if ("response" in g) return g.response;
  const base = (process.env.APP_URL || new URL(req.url).origin).replace(/\/+$/, "");
  return json({ keys: (await listKeys()).map((k) => ({ ...k, usable: keyUsable(k) })), scopes: SCOPES.map((s) => ({ id: s, label: SCOPE_INFO[s] })), agentApiUrl: `${base}/agent-api` });
}

export async function POST(req: NextRequest) {
  const g = await superAdmin();
  if ("response" in g) return g.response;
  const body = (await req.json().catch(() => ({}))) as { name?: unknown; scopes?: unknown; expiresAt?: unknown };
  const out = await createKey({
    name: String(body.name ?? ""),
    scopes: body.scopes,
    expiresAt: typeof body.expiresAt === "string" && body.expiresAt ? body.expiresAt : null,
    createdBy: g.me.email,
  });
  return json(out, 201);
}
