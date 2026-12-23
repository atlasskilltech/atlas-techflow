import { describe, expect, it } from "vitest";
import { fallbackDraft, readDraft } from "@/lib/agent/workflow-draft";

describe("workflow draft (＋ New workflow)", () => {
  it("fallback: name from the start, hourly when only-when-new, daily 09:00 otherwise", () => {
    const a = fallbackDraft("When a new portal ticket arrives from the CRM and nobody picks it up within a day, tell the team lead", true);
    expect(a.name.length).toBeLessThanOrEqual(61);
    expect(a.name.endsWith("…")).toBe(true);
    expect(a).toMatchObject({ schedule: "hourly", source: "fallback" });
    expect(a.prompt).toMatch(/NOTHING_NEW/);
    expect(fallbackDraft("Daily digest", false)).toMatchObject({ name: "Daily digest", prompt: "Daily digest", schedule: "daily", atMinute: 540 });
  });
  it("reads a good answer, refuses a bad schedule or missing fields", () => {
    expect(readDraft({ name: "A", prompt: "B", schedule: "weekdays 08:30" }, false)).toMatchObject({ schedule: "weekdays", atMinute: 510, source: "ai" });
    expect(readDraft({ name: "A", prompt: "B", schedule: "weekly" }, false)).toBeNull();
    expect(readDraft({ name: "", prompt: "B", schedule: "hourly" }, false)).toBeNull();
    expect(readDraft("nope", false)).toBeNull();
    expect(readDraft({ name: "x".repeat(300), prompt: "B", schedule: "hourly" }, true)!.name.length).toBe(120);
  });
});
