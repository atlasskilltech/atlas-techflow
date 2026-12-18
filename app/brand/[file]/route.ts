/**
 * The logo files from brand-assets/, served by the app itself at /brand/<file>,
 * so the portal's logo never depends on the S3 upload having run. E-mails
 * still use the S3 copy (they need a public URL that isn't behind this app).
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

const TYPES: Record<string, string> = { ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };

export async function GET(_req: Request, ctx: { params: Promise<{ file: string }> }) {
  const { file } = await ctx.params;
  const type = TYPES[path.extname(file).toLowerCase()];
  // a plain file name only: no folders, no "..", no hidden files
  if (!type || !/^[a-z0-9][a-z0-9._-]*$/i.test(file) || file.includes("..")) return new Response("Not found", { status: 404 });
  try {
    const body = await readFile(path.join(process.cwd(), "brand-assets", file));
    return new Response(new Uint8Array(body), {
      headers: { "Content-Type": type, "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
