import type { NextRequest } from "next/server";
import type { WorkspaceState } from "@/lib/types";
import { clearWorkspace, loadWorkspace, saveWorkspace } from "@/lib/db/workspace";

// mysql2 needs the Node.js runtime, and this data must never be cached.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED = new Set(["it", "internal"]);

function badWorkspace(id: string): Response | null {
  return ALLOWED.has(id) ? null : Response.json({ error: "Unknown workspace" }, { status: 404 });
}

/** GET /api/workspace/[id] — returns the stored WorkspaceState, or null if none. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = badWorkspace(id);
  if (bad) return bad;
  try {
    const state = await loadWorkspace(id);
    return Response.json(state);
  } catch (err) {
    console.error(`[workspace:GET:${id}]`, err);
    return Response.json({ error: "Failed to load workspace" }, { status: 500 });
  }
}

/** PUT /api/workspace/[id] — persists the full WorkspaceState. */
export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = badWorkspace(id);
  if (bad) return bad;
  try {
    const state = (await req.json()) as WorkspaceState;
    await saveWorkspace(id, state);
    return Response.json({ ok: true });
  } catch (err) {
    console.error(`[workspace:PUT:${id}]`, err);
    return Response.json({ error: "Failed to save workspace" }, { status: 500 });
  }
}

/** DELETE /api/workspace/[id] — clears the stored state (used by "Reset demo data"). */
export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = badWorkspace(id);
  if (bad) return bad;
  try {
    await clearWorkspace(id);
    return Response.json({ ok: true });
  } catch (err) {
    console.error(`[workspace:DELETE:${id}]`, err);
    return Response.json({ error: "Failed to clear workspace" }, { status: 500 });
  }
}
