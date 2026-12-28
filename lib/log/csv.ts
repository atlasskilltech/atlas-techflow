import type { LogDef, LogValue } from "@/lib/types";

/** Minimal RFC-4180-ish CSV parser (handles quotes, commas, newlines). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const s = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

export interface CsvMapResult {
  records: Record<string, LogValue>[];
  matchedColumns: string[];
  unmatchedColumns: string[];
}

/** Map CSV rows (with a header row) onto a log's input fields. */
export function mapCsvToRecords(text: string, log: LogDef): CsvMapResult {
  const rows = parseCsv(text);
  if (rows.length < 2) return { records: [], matchedColumns: [], unmatchedColumns: [] };
  const header = rows[0].map((h) => h.trim());

  const colToField = new Map<number, LogDef["fields"][number]>();
  const matched: string[] = [];
  const unmatched: string[] = [];
  header.forEach((h, idx) => {
    const norm = h.toLowerCase().replace(/\s*\(auto\)\s*/g, "").trim();
    const field = log.fields.find(
      (f) => f.label.toLowerCase() === norm || f.key.toLowerCase() === norm || f.formerLabel?.toLowerCase() === norm,
    );
    if (field) {
      colToField.set(idx, field);
      matched.push(h);
    } else if (h) {
      unmatched.push(h);
    }
  });

  const records: Record<string, LogValue>[] = [];
  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r];
    const rec: Record<string, LogValue> = {};
    let any = false;
    colToField.forEach((field, idx) => {
      const raw = (cols[idx] ?? "").trim();
      if (raw === "") {
        rec[field.key] = null;
        return;
      }
      any = true;
      if (field.type === "number" || field.type === "rating") {
        const n = Number(raw);
        rec[field.key] = Number.isNaN(n) ? null : n;
      } else {
        rec[field.key] = raw;
      }
    });
    if (any) records.push(rec);
  }
  return { records, matchedColumns: matched, unmatchedColumns: unmatched };
}
