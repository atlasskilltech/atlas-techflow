/**
 * Excel export verification.
 *
 * Drives the real `buildWorkbook` pipeline with the on-disk templates and the
 * demo seed data, writes the workbook to a buffer, reopens it, and checks that:
 *   - every sheet in the template survives the round-trip (nothing dropped);
 *   - the yellow example rows (Remarks = "EXAMPLE - delete") are gone;
 *   - formula / auto columns are preserved (we only touch input cells);
 *   - real seeded data (roster + first log row) lands in the input cells.
 *
 * This is the automated stand-in for opening the file in Excel by hand.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { WORKSPACE_IDS, getWorkspaceConfig } from "@/lib/config";
import { buildSeedState } from "@/lib/seed/seed";
import { buildWorkbook } from "@/lib/export/excel";
import type { LogRecord, Member } from "@/lib/types";

const ROOT = process.cwd();
const TEMPLATE_FILE: Record<string, string> = {
  it: "IT_Team_Productivity_Scorecard.xlsx",
  internal: "Internal_Tech_Team_Productivity_Scorecard.xlsx",
};

async function loadTemplate(file: string): Promise<ArrayBuffer> {
  const buf = await readFile(path.join(ROOT, "public", "templates", file));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

async function readSeed(id: string): Promise<{ roster: Member[]; [k: string]: unknown }> {
  const raw = await readFile(path.join(ROOT, "public", "seed", `${id}.json`), "utf8");
  return JSON.parse(raw);
}

function sheetNames(wb: ExcelJS.Workbook): string[] {
  const names: string[] = [];
  wb.eachSheet((ws) => names.push(ws.name));
  return names.sort();
}

function countFormulas(ws: ExcelJS.Worksheet): number {
  let n = 0;
  ws.eachRow((row) => row.eachCell((c) => { if (c.type === ExcelJS.ValueType.Formula) n++; }));
  return n;
}

function hasExampleMarker(ws: ExcelJS.Worksheet): boolean {
  let found = false;
  ws.eachRow((row) =>
    row.eachCell((c) => {
      const v = c.value && typeof c.value === "object" && "result" in c.value ? c.value.result : c.value;
      if (typeof v === "string" && v.includes("EXAMPLE - delete")) found = true;
    }),
  );
  return found;
}

describe.each(WORKSPACE_IDS)("Excel export: %s workspace", (id) => {
  it("round-trips through a valid workbook with data written and template preserved", async () => {
    const config = getWorkspaceConfig(id)!;
    const raw = await readSeed(id);
    const state = buildSeedState(config, raw);

    // Template as loaded (reference) and the filled workbook.
    const template = new ExcelJS.Workbook();
    await template.xlsx.load(await loadTemplate(TEMPLATE_FILE[id]));

    const built = await buildWorkbook(config, state, loadTemplate);

    // Re-open what we would actually hand the user.
    const out = new ExcelJS.Workbook();
    await out.xlsx.load((await built.xlsx.writeBuffer()) as ArrayBuffer);

    // 1. No sheets lost or renamed.
    expect(sheetNames(out)).toEqual(sheetNames(template));

    for (const log of config.logs) {
      const srcWs = template.getWorksheet(log.sheet)!;
      const outWs = out.getWorksheet(log.sheet)!;

      // 2. Example rows removed from every log.
      expect(hasExampleMarker(srcWs)).toBe(true); // sanity: template had them
      expect(hasExampleMarker(outWs)).toBe(false);

      // 3. Formula/auto columns preserved (we only clear/write input cells).
      expect(countFormulas(outWs)).toBe(countFormulas(srcWs));

      // 4. First seeded record's first field landed on data row 6.
      const records = (raw[log.key] as LogRecord[]) ?? [];
      if (records.length > 0) {
        const firstField = log.fields[0];
        const cell = outWs.getCell(6, 1).value;
        const expected = records[0][firstField.key];
        if (firstField.type === "text" || firstField.type === "select") {
          expect(String(cell ?? "")).toBe(String(expected ?? ""));
        } else {
          expect(cell).not.toBeNull();
        }
      }
    }

    // 5. Roster written (Team Roster, name column, first data row 8).
    const roster = out.getWorksheet("Team Roster")!;
    expect(String(roster.getCell(8, 1).value ?? "")).toBe(state.roster[0].name);

    // 6. KPI Targets whole-team target for the first KPI matches state.
    const targets = out.getWorksheet("KPI Targets")!;
    const firstKpi = config.kpis[0];
    expect(Number(targets.getCell(4, 3).value)).toBe(state.config.targets[firstKpi.id].wholeTeam);
  });
});
