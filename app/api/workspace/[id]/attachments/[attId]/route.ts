import type { NextRequest } from "next/server";
import { canOpenWorkspace, currentUser } from "@/lib/auth/guard";
import { can } from "@/lib/auth/permissions";
import { resolveConfig } from "@/lib/db/team-types";
import { deleteAttachment, getAttachment } from "@/lib/attachments/store";
import { servesInline } from "@/lib/attachments/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

type Ctx = { params: Promise<{ id: string; attId: string }> };

async function load(ctx: Ctx) {
  const { id, attId } = await ctx.params;
  if (!(await resolveConfig(id))) return { error: json({ error: "Unknown team type" }, 404) };
  const me = await currentUser();
  if (!me) return { error: json({ error: "Unauthorized" }, 401) };
  if (!canOpenWorkspace(me, id)) return { error: json({ error: "You can only open your own team's data." }, 403) };
  const att = await getAttachment(id, attId);
  // a file not yet saved with an entry is its uploader's alone
  if (!att || (!att.recordId && att.uploadedBy !== me.id)) return { error: json({ error: "File not found" }, 404) };
  return { id, me, att };
}

/** GET — the file. Images, PDFs and text open in the tab; everything else downloads. */
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const r = await load(ctx);
    if (r.error) return r.error;
    const { att } = r;
    const inline = servesInline(att.type) && !req.nextUrl.searchParams.get("download");
    const ascii = att.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    return new Response(new Uint8Array(att.data), {
      headers: {
        "Content-Type": att.type,
        "Content-Length": String(att.data.length),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(att.name)}`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (err) {
    console.error("[attachments:file:GET]", err);
    return json({ error: "Could not open the file." }, 500);
  }
}

/** DELETE — the uploader, or a manager / admin, removes a file. */
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  try {
    const r = await load(ctx);
    if (r.error) return r.error;
    const { id, me, att } = r;
    if (att.uploadedBy !== me.id && !(att.recordId && can(me.role, "editLogs"))) {
      return json({ error: "Only the person who attached this file, or a manager, can remove it." }, 403);
    }
    await deleteAttachment(id, att.id);
    return json({ ok: true });
  } catch (err) {
    console.error("[attachments:file:DELETE]", err);
    return json({ error: "Could not remove the file." }, 500);
  }
}
