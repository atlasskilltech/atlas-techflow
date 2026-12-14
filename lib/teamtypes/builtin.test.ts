import { describe, expect, it } from "vitest";
import { WORKSPACES } from "@/lib/config";
import { buildCustomConfig, validateDef } from "./def";
import { applyOverride, builtinToDef, copyDef, copyName, normalizeBuiltinState } from "./builtin";

const IDS = Object.keys(WORKSPACES);

describe("built-in team type state", () => {
  it("keeps only known ids and trims overrides", () => {
    const s = normalizeBuiltinState(
      { hidden: ["it", "it", "nope"], overrides: { internal: { name: "  Dev  ", tagline: "" }, nope: { name: "x" } } },
      IDS,
    );
    expect(s.hidden).toEqual(["it"]);
    expect(s.overrides).toEqual({ internal: { name: "Dev" } });
    expect(normalizeBuiltinState(null, IDS)).toEqual({ hidden: [], overrides: {} });
  });

  it("applies a new name without touching logs or KPIs", () => {
    const cfg = applyOverride(WORKSPACES.internal, { hidden: [], overrides: { internal: { name: "Dev Team" } } });
    expect(cfg.name).toBe("Dev Team");
    expect(cfg.kpis).toBe(WORKSPACES.internal.kpis);
    expect(applyOverride(WORKSPACES.it, { hidden: [], overrides: {} })).toBe(WORKSPACES.it);
  });
});

describe("duplicate", () => {
  it.each(IDS)("turns built-in %s into a valid builder type", (id) => {
    const def = builtinToDef(WORKSPACES[id], "Copy");
    expect(validateDef({ ...def, id: "tx" })).toBeNull();
    expect(def.logs.map((l) => l.key)).toEqual(WORKSPACES[id].logs.map((l) => l.key));
    expect(() => buildCustomConfig({ ...def, id: "tx" })).not.toThrow();
  });

  it("copies a builder type deeply with a new name", () => {
    const def = builtinToDef(WORKSPACES.internal, "A");
    const c = copyDef({ ...def, id: "t1" }, "B");
    expect(c.id).toBe("");
    expect(c.name).toBe("B");
    c.logs[0].label = "changed";
    expect(def.logs[0].label).not.toBe("changed");
  });

  it("picks a free copy name", () => {
    expect(copyName("IT", ["IT"])).toBe("IT (copy)");
    expect(copyName("IT", ["IT", "it (copy)"])).toBe("IT (copy 2)");
  });
});

describe("home team type", () => {
  it("skips a deleted built-in", async () => {
    const { homeTypeId } = await import("./builtin");
    expect(homeTypeId(["it", "internal"], [], [])).toBe("it");
    expect(homeTypeId(["it", "internal"], ["it"], [])).toBe("internal");
    expect(homeTypeId(["it", "internal"], ["it", "internal"], ["t1"])).toBe("t1");
  });
});
