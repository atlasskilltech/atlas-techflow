/**
 * Template sanitizer.
 *
 * The source workbooks in `/templates` contain dashboard charts. ExcelJS (the
 * library we use for client-side export) cannot read or round-trip charts — it
 * throws on load. This script makes an ExcelJS-safe copy of each template by
 * surgically removing ONLY the chart and drawing parts at the zip level, so
 * every other part (styles, data validations, conditional formatting, named
 * ranges and all formulas) is left byte-for-byte identical.
 *
 * Input:  /templates/*.xlsx              (pristine originals, keep charts)
 * Output: /public/templates/*.xlsx       (served to the app, charts removed)
 *
 * Run:    npm run templates:sanitize
 *
 * Re-run this whenever the originals in /templates change.
 */
import { createRequire } from "node:module";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const JSZip = require("jszip");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILES = [
  "IT_Team_Productivity_Scorecard.xlsx",
  "Internal_Tech_Team_Productivity_Scorecard.xlsx",
];

const stripWorksheetDrawing = (xml) =>
  xml
    .replace(/<(?:\w+:)?drawing\b[^>]*\/>/g, "")
    .replace(/<(?:\w+:)?drawing\b[^>]*>[\s\S]*?<\/(?:\w+:)?drawing>/g, "");

const stripRelsToDrawings = (xml) =>
  xml.replace(/<Relationship\b[^>]*\/>/g, (m) =>
    /Target="[^"]*\/drawings\//.test(m) || /\/chart\b/.test(m) ? "" : m,
  );

const stripContentTypes = (xml) =>
  xml.replace(/<Override\b[^>]*\/>/g, (m) =>
    /PartName="\/xl\/(charts|drawings)\//.test(m) ? "" : m,
  );

async function sanitize(buf) {
  const zip = await JSZip.loadAsync(buf);

  const toRemove = [];
  zip.forEach((p) => {
    if (p.startsWith("xl/charts/") || p.startsWith("xl/drawings/")) toRemove.push(p);
  });
  for (const p of toRemove) zip.remove(p);

  const edits = [];
  zip.forEach((p) => {
    if (/^xl\/worksheets\/sheet\d+\.xml$/.test(p)) edits.push([p, stripWorksheetDrawing]);
    else if (/^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/.test(p)) edits.push([p, stripRelsToDrawings]);
    else if (p === "[Content_Types].xml") edits.push([p, stripContentTypes]);
  });
  for (const [p, fn] of edits) {
    const xml = await zip.file(p).async("string");
    zip.file(p, fn(xml));
  }

  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

async function main() {
  await mkdir(path.join(ROOT, "public", "templates"), { recursive: true });
  for (const f of FILES) {
    const src = path.join(ROOT, "templates", f);
    const out = path.join(ROOT, "public", "templates", f);
    const buf = await readFile(src);
    const clean = await sanitize(buf);
    await writeFile(out, clean);
    console.log(`sanitized ${f}: ${buf.length} -> ${clean.length} bytes`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
