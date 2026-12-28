import { describe, expect, it } from "vitest";
import { normalizeValues } from "@/lib/agent/record";
import { internalConfig } from "@/lib/config/internal";
import { mapCsvToRecords } from "./csv";

const log = internalConfig.logs.find((l) => l.key === "workItems")!;

describe("Work points, once called Story points", () => {
  it.each(["Work points", "Story points"])("imports a CSV column headed %s", (head) => {
    const out = mapCsvToRecords(`${head}\n8`, log);
    expect(out.unmatchedColumns).toEqual([]);
    expect(out.records[0].storyPoints).toBe(8);
  });
  it.each(["Work points", "story points"])("the assistant understands %s", (name) => {
    expect(normalizeValues(log, { [name]: 3 }, {} as never, { isNew: false }).values).toEqual({ storyPoints: 3 });
  });
});
