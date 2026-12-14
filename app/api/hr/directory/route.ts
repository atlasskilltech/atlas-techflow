import { currentUser } from "@/lib/auth/guard";
import { getHrDirectory, publicDirectory } from "@/lib/hr/directory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/hr/directory — departments and the people in each, from HRMS.
 * Any signed-in user (it fills the Work Item Log form). Names + designation only.
 * `{ source: "hr", departments, people }`, or `{ source: "none" }` when HRMS can't be read.
 */
export async function GET() {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const dir = await getHrDirectory();
  if (!dir) return Response.json({ source: "none", departments: [], people: {} });
  return Response.json({ source: "hr", ...publicDirectory(dir) }, { headers: { "Cache-Control": "private, max-age=300" } });
}
