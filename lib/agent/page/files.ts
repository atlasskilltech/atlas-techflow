/**
 * Files attached on the agent page (📎, paste, drop) → what TARA can read. SERVER-ONLY.
 * Pictures become the data URLs TARA already takes (at most MAX_IMAGES, each under the size cap);
 * text, CSV, Markdown and JSON are read as text; Excel (.xlsx) is read sheet by sheet as CSV.
 * Anything else (Word, PDF, PowerPoint) is named back to the person as not readable yet.
 */
import { IMAGE_RE, MAX_IMAGE_CHARS, MAX_IMAGES } from "../types";

export const MAX_FILES = 5;
const MAX_TEXT = 20_000;
export const ACCEPT = "image/*,.txt,.csv,.md,.json,.xlsx";

export interface ReadFiles {
  images: string[];
  /** Text read from the files, for the question. */
  text: string;
  /** Files that could not be read, in plain words. */
  skipped: string[];
}

const TEXT_RE = /\.(txt|csv|md|json|log)$/i;

export async function readFiles(files: File[]): Promise<ReadFiles> {
  const out: ReadFiles = { images: [], text: "", skipped: [] };
  const parts: string[] = [];
  for (const f of files.slice(0, MAX_FILES)) {
    const name = f.name || "file";
    try {
      if (/^image\/(png|jpe?g|webp|gif)$/i.test(f.type)) {
        const url = `data:${f.type.toLowerCase().replace("jpg", "jpeg")};base64,${Buffer.from(await f.arrayBuffer()).toString("base64")}`;
        if (out.images.length >= MAX_IMAGES) out.skipped.push(`${name} (at most ${MAX_IMAGES} pictures)`);
        else if (url.length > MAX_IMAGE_CHARS || !IMAGE_RE.test(url)) out.skipped.push(`${name} (picture too large — under 2 MB please)`);
        else out.images.push(url);
      } else if (TEXT_RE.test(name) || /^text\//.test(f.type) || f.type === "application/json") {
        parts.push(`--- ${name} ---\n${(await f.text()).slice(0, MAX_TEXT)}`);
      } else if (/\.xlsx$/i.test(name)) {
        parts.push(`--- ${name} ---\n${await xlsxText(Buffer.from(await f.arrayBuffer()))}`);
      } else {
        out.skipped.push(`${name} (I can read pictures, text, CSV and Excel files for now)`);
      }
    } catch {
      out.skipped.push(`${name} (could not be read)`);
    }
  }
  if (files.length > MAX_FILES) out.skipped.push(`${files.length - MAX_FILES} more file(s) (at most ${MAX_FILES} at a time)`);
  out.text = parts.join("\n\n").slice(0, MAX_TEXT);
  return out;
}

async function xlsxText(buf: Buffer): Promise<string> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const lines: string[] = [];
  wb.eachSheet((ws) => {
    lines.push(`[Sheet ${ws.name}]`);
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      if (n > 300) return;
      const vals = (row.values as unknown[]).slice(1).map((v) => {
        const x = v && typeof v === "object" && "text" in (v as object) ? (v as { text: unknown }).text : v && typeof v === "object" && "result" in (v as object) ? (v as { result: unknown }).result : v;
        const s = x instanceof Date ? x.toISOString().slice(0, 10) : String(x ?? "");
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      });
      lines.push(vals.join(","));
    });
  });
  return lines.join("\n").slice(0, MAX_TEXT);
}
