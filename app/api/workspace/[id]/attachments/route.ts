import type { NextRequest } from "next/server";
import { canOpenWorkspace, currentUser } from "@/lib/auth/guard";
import { resolveConfig } from "@/lib/db/team-types";
import { countsByRecord, listForRecord, savePending } from "@/lib/attachments/store";
import { MAX_FILE_BYTES, mimeFor, refusal, safeFileName } from "@/lib/attachments/rules";

// mysql2 needs the Node.js runtime, and this data must never be cached.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

async function gate(id: string) {
  if (!(await resolveConfig(id))) return { error: json({ error: "Unknown team type" }, 404) };
  const me = await currentUser();
  if (!me) return { error: json({ error: "Unauthorized" }, 401) };
  if (!canOpenWorkspace(me, id)) return { error: json({ error: "You can only open your own team's data." }, 403) };
  return { me };
}

/**
 * GET /api/workspace/[id]/attachments?recordId=… — the files of one entry (no bytes).
 * GET /api/workspace/[id]/attachments?counts=1 — how many files each entry has.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const g = await gate(id);
  if (g.error) return g.error;
  try {
    const sp = req.nextUrl.searchParams;
    if (sp.get("counts")) return json({ counts: await countsByRecord(id) });
    const recordId = (sp.get("recordId") ?? "").trim();
    if (!recordId) return json({ error: "recordId is required" }, 400);
    return json({ attachments: await listForRecord(id, recordId) });
  } catch (err) {
    console.error(`[attachments:GET:${id}]`, err);
    return json({ error: "Could not load the attachments." }, 500);
  }
}

/**
 * POST /api/workspace/[id]/attachments — upload ONE file (multipart field "file").
 * It is held for the uploader until they save the entry it belongs to.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const g = await gate(id);
  if (g.error) return g.error;
  const me = g.me;
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_FILE_BYTES + 64 * 1024) return json({ error: `The file is larger than ${MAX_FILE_BYTES / (1024 * 1024)} MB.` }, 413);
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "Send the file as multipart form data." }, 400);
  }
  const file = form.get("file");
  if (!file || typeof file === "string") return json({ error: "No file was sent." }, 400);
  const name = safeFileName(file.name || "screenshot.png");
  const why = refusal(name, file.size);
  if (why) return json({ error: why }, file.size > MAX_FILE_BYTES ? 413 : 400);
  try {
    const data = Buffer.from(await file.arrayBuffer());
    const saved = await savePending({ workspace: id, name, type: mimeFor(name) as string, data, userId: me.id, userName: me.name });
    return json({ attachment: saved }, 201);
  } catch (err) {
    console.error(`[attachments:POST:${id}]`, err);
    return json({ error: "Could not save the file." }, 500);
  }
}
