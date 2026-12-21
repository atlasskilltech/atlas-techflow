import { describe, expect, it } from "vitest";
import { internalConfig } from "@/lib/config/internal";
import type { LogRecord } from "@/lib/types";
import {
  BLANK,
  emptyLogFilters,
  fieldOptions,
  filterableFields,
  filterLog,
  filtersFromQuery,
  logActiveCount,
  logFilterQuery,
  withoutLogFilterQuery,
} from "./filter";

const log = internalConfig.logs.find((l) => l.key === "workItems")!;
const now = new Date("2026-12-16T10:00:00");
const env = { now, isRed: (r: LogRecord) => r.id === "w3", isMine: (r: LogRecord) => String(r.assignedTo ?? "").includes("Asha") };

const recs: LogRecord[] = [
  { id: "w1", source: "manual", dateCreated: "2026-12-15", workItem: "CRM login bug", platform: "CRM", workType: "Bug fix", assignedTo: "Asha Rao", status: "Done" },
  { id: "w2", source: "sync", dateCreated: "2026-12-01", workItem: "HR leave report", platform: "HRMS; CRM", workType: "Feature", assignedTo: "Ravi Kumar", status: "In progress" },
  { id: "w3", source: "manual", dateCreated: "2026-08-01", workItem: "Old cleanup", platform: null, workType: "Support", assignedTo: "Asha Rao; Ravi Kumar", status: "To do" },
];
const ids = (l: LogRecord[]) => l.map((r) => r.id);

describe("log filters", () => {
  it("offers every dropdown on the Work Item Log", () => {
    const keys = filterableFields(log).map((f) => f.key);
    expect(keys).toEqual(expect.arrayContaining(["platform", "workType", "assignedTo", "status", "department"]));
  });

  it("ORs values in a field and ANDs fields; multi-value fields match any value", () => {
    const f = emptyLogFilters(log);
    expect(ids(filterLog(recs, log, { ...f, fields: { platform: ["CRM"] } }, env))).toEqual(["w1", "w2"]);
    expect(ids(filterLog(recs, log, { ...f, fields: { platform: ["CRM"], assignedTo: ["Ravi Kumar"] } }, env))).toEqual(["w2"]);
    expect(ids(filterLog(recs, log, { ...f, fields: { platform: [BLANK] } }, env))).toEqual(["w3"]);
  });

  it("filters by source, date, red rows, scope and search", () => {
    const f = emptyLogFilters(log);
    expect(ids(filterLog(recs, log, { ...f, sources: ["sync"] }, env))).toEqual(["w2"]);
    expect(ids(filterLog(recs, log, { ...f, datePreset: "30" }, env))).toEqual(["w1", "w2"]);
    expect(ids(filterLog(recs, log, { ...f, datePreset: "custom", from: "2026-08-01", to: "2026-08-31" }, env))).toEqual(["w3"]);
    expect(ids(filterLog(recs, log, { ...f, redOnly: true }, env))).toEqual(["w3"]);
    expect(ids(filterLog(recs, log, { ...f, scope: "mine" }, env))).toEqual(["w1", "w3"]);
    expect(ids(filterLog(recs, log, { ...f, q: "leave report" }, env))).toEqual(["w2"]);
  });

  it("counts options against the other filters", () => {
    const f = { ...emptyLogFilters(log), fields: { workType: ["Feature"] } };
    const opts = fieldOptions(recs, log, "platform", f, env);
    expect(opts.find((o) => o.value === "CRM")?.count).toBe(1);
    expect(opts.find((o) => o.value === "HRMS")?.count).toBe(1);
    expect(logActiveCount({ ...f, redOnly: true })).toBe(2);
  });
});

describe("filters carried in a link", () => {
  const log = internalConfig.logs.find((l) => l.key === "bugs")!;

  it("round-trips a period on a date field and red rows", () => {
    const q = logFilterQuery({ date: "resolvedAt", from: "2026-11-22", to: "2026-12-21", red: true });
    const f = filtersFromQuery(new URLSearchParams(q), log)!;
    expect(f.dateField).toBe("resolvedAt");
    expect(f).toMatchObject({ datePreset: "custom", from: "2026-11-22", to: "2026-12-21", redOnly: true, q: "" });
  });

  it("asks for nothing without filter keys, and ignores an unknown date field", () => {
    expect(filtersFromQuery(new URLSearchParams("open=abc"), log)).toBeNull();
    const f = filtersFromQuery(new URLSearchParams("date=nope&from=bad"), log)!;
    expect(f.dateField).toBe(log.dateKey);
    expect(f.datePreset).toBe("any");
  });

  it("carries one person on a field, and ignores an unknown field", () => {
    const f = filtersFromQuery(new URLSearchParams(logFilterQuery({ by: { field: "assignedTo", name: "Asha Rao" } })), log)!;
    expect(f.fields).toEqual({ assignedTo: ["Asha Rao"] });
    expect(filtersFromQuery(new URLSearchParams("by=nope:Asha"), log)!.fields).toEqual({});
  });

  it("drops only the filter keys from a query", () => {
    expect(withoutLogFilterQuery(new URLSearchParams("red=1&open=x&from=2026-01-01")).toString()).toBe("open=x");
  });
});
