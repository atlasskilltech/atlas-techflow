import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES, fitMailBudget, mimeFor, refusal, safeFileName, servesInline, stageFor } from "./rules";

describe("attachment rules", () => {
  it("decides the type from the file name, never the browser", () => {
    expect(mimeFor("fix.PNG")).toBe("image/png");
    expect(mimeFor("spec.pdf")).toBe("application/pdf");
    expect(mimeFor("report.xlsx")).toContain("spreadsheetml");
    expect(mimeFor("run.exe")).toBeNull();
    expect(mimeFor("page.html")).toBeNull();
    expect(mimeFor("logo.svg")).toBeNull();
    expect(mimeFor("noext")).toBeNull();
  });

  it("refuses an unknown type, an empty file and one over the limit", () => {
    expect(refusal("a.png", 100)).toBeNull();
    expect(refusal("a.exe", 100)).toMatch(/not a file type/);
    expect(refusal("a.png", 0)).toMatch(/empty/);
    expect(refusal("a.png", MAX_FILE_BYTES + 1)).toMatch(/limit/);
  });

  it("only images, PDF and text open in the tab", () => {
    expect(servesInline("image/png")).toBe(true);
    expect(servesInline("application/pdf")).toBe(true);
    expect(servesInline("application/zip")).toBe(false);
  });

  it("cleans a file name: no path, no header-breaking characters", () => {
    expect(safeFileName("C:\\Users\\a\\shot.png")).toBe("shot.png");
    expect(safeFileName('../../x"\n.png')).toBe("x.png");
    expect(safeFileName("")).toBe("file.png");
    const long = safeFileName(`${"a".repeat(300)}.pdf`);
    expect(long.length).toBeLessThanOrEqual(180);
    expect(long.endsWith(".pdf")).toBe(true);
  });

  it("fits files into the mail budget in order, naming the rest", () => {
    const files = [{ size: 5 }, { size: 4 }, { size: 3 }];
    const r = fitMailBudget(files, 9);
    expect(r.attached).toEqual([{ size: 5 }, { size: 4 }]);
    expect(r.skipped).toEqual([{ size: 3 }]);
  });

  it("labels the stage: raised, resolved on the move to Done, else an update", () => {
    expect(stageFor(true, "To do", "")).toBe("raised");
    expect(stageFor(false, "Done", "In progress")).toBe("done");
    expect(stageFor(false, "Done", "Done")).toBe("update");
    expect(stageFor(false, "In progress", "To do")).toBe("update");
  });
});
