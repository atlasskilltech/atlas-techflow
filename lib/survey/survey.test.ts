import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import {
  DEFAULT_PORTALS,
  SUGGESTED_QUESTIONS,
  cleanDef,
  cleanOwners,
  cleanResponse,
  functionForDepartment,
  levelFromDesignation,
  newSurvey,
  ownedPortals,
  ownerList,
  sectionsFor,
  surveyProblem,
  type SurveyResponse,
} from "./def";
import { WEEKS_PER_MONTH, analyseSurvey, responseHours, summarizeSurvey } from "./analysis";
import { answeredBy, inviteResponseId, responsesOf, surveyToken, verifySurveyToken } from "./token";
import { insightsPrompt, normalizeInsights } from "./insights";
import { renderOwnerInvite, renderSurveyInvite } from "./email";
import { personByEmail, type HrDirectory } from "@/lib/hr/directory";
import { recipientCount } from "@/components/survey/recipients";
import { buildAiWorkbook, buildOwnersWorkbook, buildPortalsWorkbook, buildQuestionsWorkbook, buildResponsesWorkbook, buildSetupWorkbook, buildShareWorkbook, buildSurveyListWorkbook, buildSurveyWorkbook, responsesFilename, surveyListFilename } from "@/lib/export/survey";

const def = newSurvey({ id: "sv_test", workspace: "internal", createdBy: "Lead", now: new Date("2026-12-01T00:00:00Z") });

function answer(p: { id: string; dept: string; fn?: string; portals: Record<string, { sat: number; eff: number; hours: number; cost: number; reduced?: string[]; example?: string }>; org?: number; name?: string }): SurveyResponse {
  const perPortal: SurveyResponse["perPortal"] = {};
  for (const [portal, a] of Object.entries(p.portals)) {
    perPortal[portal] = { q_satisfaction: a.sat, q_efficiency: a.eff, q_hours: a.hours, q_cost: a.cost, ...(a.reduced ? { q_reduced: a.reduced } : {}), ...(a.example ? { q_example: a.example } : {}) };
  }
  return {
    id: p.id,
    surveyId: def.id,
    submittedAt: "2026-12-05T10:00:00.000Z",
    respondent: { name: p.name ?? "", email: p.name ? `${p.name.toLowerCase()}@x.edu` : "", department: p.dept, function: p.fn ?? "Admissions & Outreach", level: "Manager / Lead", usage: "Every day" },
    portals: Object.keys(p.portals),
    perPortal,
    overall: p.org ? { q_org: p.org } : {},
  };
}

describe("survey definition", () => {
  it("starts with the organisation's portals and 12 suggested questions (10 per portal, 2 overall)", () => {
    expect(def.portals).toEqual(DEFAULT_PORTALS);
    expect(def.questions).toHaveLength(12);
    expect(def.questions.filter((q) => q.perPortal)).toHaveLength(10);
    expect(new Set(def.questions.map((q) => q.type))).toEqual(new Set(["rating", "hours", "choice", "text"]));
    expect(surveyProblem(def)).toBeNull();
    expect(SUGGESTED_QUESTIONS[0].options).toBeUndefined();
  });

  it("builds one section per ticked portal, in the survey's order, then Overall", () => {
    const s = sectionsFor(def, ["ATLAS HRMS", "ATLAS CRM", "Not a portal"]);
    expect(s.map((x) => x.title)).toEqual(["ATLAS CRM", "ATLAS HRMS", "Overall"]);
    expect(s[0].questions).toHaveLength(10);
  });

  it("cleans a saved definition: drops empty questions, dedups ids, keeps known types", () => {
    const out = cleanDef(
      {
        title: "  T ",
        hourlyCost: -5,
        questions: [
          { id: "a", text: "One", type: "rating", dimension: "cost", perPortal: true },
          { id: "a", text: "Two", type: "bogus" as never, dimension: "nope" as never, perPortal: false },
          { id: "c", text: "  ", type: "text", dimension: "time", perPortal: false },
        ],
      },
      def,
    );
    expect(out.title).toBe("T");
    expect(out.hourlyCost).toBe(def.hourlyCost);
    expect(out.questions.map((q) => q.id)).toEqual(["a", "a_2"]);
    expect(out.questions[1]).toMatchObject({ type: "rating", dimension: "satisfaction" });
  });
});

describe("answers", () => {
  it("needs a department, a portal and the required answers", () => {
    expect(cleanResponse(def, { respondent: {}, portals: [] })).toEqual({ error: "Choose your department." });
    expect(cleanResponse(def, { respondent: { department: "HR" }, portals: [] })).toEqual({ error: "Tick at least one portal you use." });
    const r = cleanResponse(def, { respondent: { department: "HR" }, portals: ["ATLAS HRMS"], perPortal: { "ATLAS HRMS": { q_satisfaction: 4 } } });
    expect("error" in r && r.error).toMatch(/ATLAS HRMS: please answer/);
  });

  it("keeps only valid values: ratings 1–5, hours capped, known options, unknown portals dropped", () => {
    const r = cleanResponse(def, {
      respondent: { department: "HR", name: "Asha", email: "ASHA@X.EDU" },
      portals: ["ATLAS HRMS", "Fake"],
      perPortal: { "ATLAS HRMS": { q_satisfaction: 4, q_efficiency: 5, q_hours: 500, q_cost: 3, q_reduced: ["Manual data entry", "hacked"], q_ease: 9 } },
      overall: { q_org: 4, q_overall: "  More portals " },
    });
    if ("error" in r) throw new Error(r.error);
    expect(r.response.portals).toEqual(["ATLAS HRMS"]);
    expect(r.response.perPortal["ATLAS HRMS"]).toEqual({ q_satisfaction: 4, q_efficiency: 5, q_hours: 60, q_cost: 3, q_reduced: ["Manual data entry"] });
    expect(r.response.overall).toEqual({ q_org: 4, q_overall: "More portals" });
    expect(r.response.respondent.email).toBe("asha@x.edu");
  });

  it("an anonymous survey drops name and e-mail", () => {
    const r = cleanResponse({ ...def, anonymous: true }, { respondent: { department: "HR", name: "Asha", email: "a@x.edu" }, portals: ["ATLAS HRMS"], perPortal: { "ATLAS HRMS": { q_satisfaction: 4, q_efficiency: 5, q_hours: 2, q_cost: 3 } }, overall: { q_org: 3 } });
    if ("error" in r) throw new Error(r.error);
    expect(r.response.respondent).toMatchObject({ name: "", email: "" });
  });
});

describe("analysis", () => {
  const responses = [
    answer({ id: "r1", dept: "Admissions", portals: { "ATLAS CRM": { sat: 5, eff: 5, hours: 6, cost: 4, reduced: ["Manual data entry", "Excel trackers"], example: "Leads are assigned automatically" } }, org: 5 }),
    answer({ id: "r2", dept: "Admissions", portals: { "ATLAS CRM": { sat: 3, eff: 3, hours: 2, cost: 2, reduced: ["Manual data entry"] }, "ATLAS HRMS": { sat: 4, eff: 4, hours: 1, cost: 3 } }, org: 3 }),
    answer({ id: "r3", dept: "Human Resources", fn: "Human Resources", portals: { "ATLAS HRMS": { sat: 5, eff: 5, hours: 4, cost: 5 } } }),
  ];
  const a = analyseSurvey({ ...def, hourlyCost: 500 }, responses);

  it("adds up man-hours and turns them into money", () => {
    expect(a.responses).toBe(3);
    expect(a.hoursPerWeek).toBe(13);
    expect(a.hoursPerMonth).toBeCloseTo(13 * WEEKS_PER_MONTH, 1);
    expect(a.costPerMonth).toBe(Math.round(13 * WEEKS_PER_MONTH * 500));
    expect(a.costPerYear).toBe(13 * 52 * 500);
  });

  it("ranks portals by hours saved with impact, satisfaction and what they reduced", () => {
    expect(a.portals[0].name).toBe("ATLAS CRM");
    const crm = a.portals[0];
    expect(crm).toMatchObject({ respondents: 2, hoursPerWeek: 8, avgHours: 4, satisfaction: 4 });
    // impact = average of efficiency + cost ratings (5,4,3,2 → 3.5) → (3.5-1)/4 = 62.5 → 63
    expect(crm.impact).toBe(63);
    expect(crm.reduced[0]).toEqual({ option: "Manual data entry", count: 2, share: 1 });
    expect(a.portals.find((p) => p.name === "ATLAS Fordge")!.respondents).toBe(0);
  });

  it("breaks down by department, function and department × portal", () => {
    expect(a.departmentStats.map((d) => d.name)).toEqual(["Admissions", "Human Resources"]);
    expect(a.departmentStats[0]).toMatchObject({ respondents: 2, hoursPerWeek: 9 });
    expect(a.grid.cells["Human Resources"]["ATLAS HRMS"]).toEqual({ impact: 100, n: 1 });
    expect(a.grid.cells["Human Resources"]["ATLAS CRM"]).toEqual({ impact: null, n: 0 });
    expect(a.functionStats.map((f) => f.name)).toContain("Human Resources");
    expect(a.overallRatings[0].avg).toEqual({ avg: 4, n: 2 });
  });

  it("collects the written remarks with their context", () => {
    expect(a.remarks).toHaveLength(1);
    expect(a.remarks[0]).toMatchObject({ portal: "ATLAS CRM", department: "Admissions", text: "Leads are assigned automatically" });
    expect(a.remarks[0].question).toContain("ATLAS CRM");
  });

  it("is empty but safe with no responses", () => {
    const e = analyseSurvey(def, []);
    expect(e).toMatchObject({ responses: 0, hoursPerWeek: 0, impact: null, satisfaction: null, remarks: [] });
  });
});

describe("links", () => {
  it("signs the open link and invitations, and rejects tampering", () => {
    const open = surveyToken("sv_1", "", "s3cret");
    expect(verifySurveyToken(open, "s3cret")).toEqual({ surveyId: "sv_1", email: "" });
    const inv = surveyToken("sv_1", "Asha@X.edu", "s3cret");
    expect(verifySurveyToken(inv, "s3cret")).toEqual({ surveyId: "sv_1", email: "asha@x.edu" });
    expect(verifySurveyToken(inv, "other")).toBeNull();
    expect(verifySurveyToken(`${inv.split(".")[0]}x.${inv.split(".")[1]}`, "s3cret")).toBeNull();
    expect(inviteResponseId("sv_1", "A@x.edu")).toBe(inviteResponseId("sv_1", "a@x.edu"));
  });
});

describe("AI insights", () => {
  const r = answer({ id: "r1", name: "Asha", dept: "Admissions", portals: { "ATLAS CRM": { sat: 5, eff: 5, hours: 6, cost: 4, example: "Saves a day a week" } } });
  it("sends numbers and remarks without names or e-mails", () => {
    const p = insightsPrompt(def, analyseSurvey(def, [r]));
    expect(p.user).toContain("Saves a day a week");
    expect(p.user).toContain("ATLAS CRM");
    expect(p.user).not.toContain("Asha");
    expect(p.user).not.toContain("asha@x.edu");
    expect(p.remarksRead).toBe(1);
    expect(p.system).toContain("JSON");
  });

  it("makes the AI's answer safe: bad parts dropped, levels defaulted", () => {
    const out = normalizeInsights(
      { summary: "ok", costDrivers: [{ parameter: "Paper", detail: "d", portals: ["ATLAS HRMS", 3] }, { detail: "no name" }], recommendations: [{ action: "Do X", priority: "urgent" }], portals: "nope" },
      4,
    );
    expect(out.summary).toBe("ok");
    expect(out.costDrivers).toEqual([{ parameter: "Paper", detail: "d", portals: ["ATLAS HRMS", "3"] }]);
    expect(out.recommendations[0].priority).toBe("medium");
    expect(out.portals).toEqual([]);
    expect(out.remarksRead).toBe(4);
    expect(normalizeInsights(null, 0).painPoints).toEqual([]);
  });
});

describe("invitation e-mail", () => {
  it("has the link, the portals and escapes names", () => {
    const m = renderSurveyInvite(def, { name: "<Asha> K", link: "https://app/survey/abc", from: "Lead" });
    expect(m.html).toContain("https://app/survey/abc");
    expect(m.html).toContain("ATLAS Fordge");
    expect(m.html).not.toContain("<Asha>");
    expect(m.text).toContain("Take the survey: https://app/survey/abc");
  });
});

describe("report export", () => {
  it("has the summary, breakdowns, remarks and one response row per portal", async () => {
    const rs = [
      answer({ id: "r1", name: "Asha", dept: "Admissions", portals: { "ATLAS CRM": { sat: 5, eff: 5, hours: 6, cost: 4, example: "Great" }, "ATLAS HRMS": { sat: 4, eff: 4, hours: 1, cost: 3 } }, org: 4 }),
    ];
    const ai = normalizeInsights({ summary: "Portals save time.", costDrivers: [{ parameter: "Less paper", detail: "x", portals: [] }] }, 1);
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await buildSurveyWorkbook(def, rs, ai).xlsx.writeBuffer());
    const names: string[] = [];
    back.eachSheet((ws) => names.push(ws.name));
    expect(names).toEqual(["Summary", "By portal", "By department", "By function", "Department x portal", "Remarks", "Responses", "Survey setup"]);
    const col = (ws: string, c: number) => {
      const out: string[] = [];
      back.getWorksheet(ws)!.eachRow((r) => out.push(String(r.getCell(c).value ?? "")));
      return out;
    };
    expect(col("Summary", 1)).toEqual(expect.arrayContaining(["Man-hours saved per month", "Portals save time.", "Less paper"]));
    expect(col("Responses", 8).filter((x) => x.startsWith("ATLAS"))).toEqual(["ATLAS CRM", "ATLAS HRMS"]);
    expect(col("Remarks", 6)).toContain("Great");
  });
});

describe("responses export", () => {
  const rs = [
    answer({ id: "r1", name: "Asha", dept: "Admissions", portals: { "ATLAS CRM": { sat: 5, eff: 5, hours: 6, cost: 4 }, "ATLAS HRMS": { sat: 4, eff: 4, hours: 1, cost: 3 } }, org: 4 }),
    answer({ id: "r2", name: "Ravi", dept: "Research", portals: { "Research Portal": { sat: 3, eff: 3, hours: 2.5, cost: 2 } } }),
  ];

  it("adds up hours saved a week across a person's portals", () => {
    expect(responseHours(def, rs[0])).toBe(7);
    expect(responseHours(def, rs[1])).toBe(2.5);
  });

  it("has one row per person with hours and rupees saved, a total, and every answer by portal", async () => {
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await buildResponsesWorkbook(def, rs, "Admissions", new Date("2026-12-21T00:00:00Z")).xlsx.writeBuffer());
    const names: string[] = [];
    back.eachSheet((ws) => names.push(ws.name));
    expect(names).toEqual(["Responses", "Answers by portal"]);
    const ws = back.getWorksheet("Responses")!;
    expect(String(ws.getCell("A2").value)).toContain("2 responses · Admissions");
    expect(ws.getRow(4).values).toEqual(expect.arrayContaining(["Name", "E-mail", "Portals", "Hours saved / week", "Saving / month"]));
    const asha = ws.getRow(5);
    expect(asha.getCell(2).value).toBe("Asha");
    expect(asha.getCell(8).value).toBe("ATLAS CRM, ATLAS HRMS");
    expect(asha.getCell(10).value).toBe(7);
    expect(asha.getCell(12).value).toBe(Math.round(7 * WEEKS_PER_MONTH * def.hourlyCost));
    expect(asha.getCell(13).value).toBe(7 * 52 * def.hourlyCost);
    const total = ws.getRow(7);
    expect(total.getCell(1).value).toBe("Total");
    expect(total.getCell(10).value).toMatchObject({ formula: "SUM(J5:J6)" });
    expect(ws.getColumn(13).numFmt).toBe('"₹"#,##0');
    const portals: string[] = [];
    back.getWorksheet("Answers by portal")!.eachRow((r) => portals.push(String(r.getCell(8).value ?? "")));
    expect(portals.filter((x) => x && x !== "Portal" && !x.startsWith("ATLAS Portals"))).toEqual(expect.arrayContaining(["ATLAS CRM", "ATLAS HRMS", "Research Portal"]));
  });

  it("leaves names and e-mails out of an anonymous survey", async () => {
    const anon = { ...def, anonymous: true };
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await buildResponsesWorkbook(anon, rs).xlsx.writeBuffer());
    const head = back.getWorksheet("Responses")!.getRow(4).values as unknown[];
    expect(head).not.toContain("Name");
    expect(head).not.toContain("E-mail");
  });

  it("names the file after the survey and the filter", () => {
    expect(responsesFilename(def, "Admissions · ATLAS CRM", new Date("2026-12-21T00:00:00Z"))).toBe(
      `ATLAS_TechFlow_${def.title.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "")}_Responses_Admissions_ATLAS_CRM_2026-12-21.xlsx`,
    );
  });
});

describe("portal owners", () => {
  const asha = { email: "asha@atlas.edu", name: "Asha Rao", department: "Admissions", designation: "Manager" };
  const ravi = { email: "ravi@atlas.edu", name: "Ravi K", department: "Tech Team", designation: "Lead Developer" };
  const owned = { ...def, owners: { "ATLAS CRM": [asha, ravi], "ATLAS Admissions": [asha] } };

  it("keeps owners of the survey's portals only, valid and distinct e-mails", () => {
    const out = cleanOwners(
      {
        "ATLAS CRM": [asha, { ...asha, email: "ASHA@atlas.edu " }, { email: "not-an-email" }],
        "Old portal": [ravi],
      },
      def.portals,
    );
    expect(out).toEqual({ "ATLAS CRM": [asha] });
    expect(cleanDef({ ...owned, portals: ["ATLAS CRM"] }, def).owners).toEqual({ "ATLAS CRM": [asha, ravi] });
    expect(cleanDef({ title: "x" }, owned).owners).toEqual(owned.owners);
  });

  it("knows the portals each e-mail owns, and lists every owner once", () => {
    expect(ownedPortals(owned, "ASHA@atlas.edu")).toEqual(["ATLAS CRM", "ATLAS Admissions"]);
    expect(ownedPortals(owned, "someone@atlas.edu")).toEqual([]);
    expect(ownerList(owned).map((o) => [o.email, o.portals])).toEqual([
      ["asha@atlas.edu", ["ATLAS CRM", "ATLAS Admissions"]],
      ["ravi@atlas.edu", ["ATLAS CRM"]],
    ]);
  });

  it("keeps an owner's answers to their own portal(s), whatever they ticked", () => {
    const ans = { q_satisfaction: 4, q_efficiency: 4, q_hours: 3, q_cost: 3 };
    const raw = {
      respondent: { department: "Tech Team" },
      portals: ["ATLAS CRM", "ATLAS HRMS"],
      perPortal: { "ATLAS CRM": ans, "ATLAS HRMS": ans },
      overall: { q_org: 4 },
    };
    const out = cleanResponse(owned, raw, "ravi@atlas.edu");
    expect("response" in out && out.response.portals).toEqual(["ATLAS CRM"]);
    expect("response" in out && Object.keys(out.response.perPortal)).toEqual(["ATLAS CRM"]);
    // an owner who didn't answer for their own portal is told so
    const missing = cleanResponse(owned, { ...raw, perPortal: { "ATLAS HRMS": ans } }, "ravi@atlas.edu");
    expect("error" in missing && missing.error).toMatch(/^ATLAS CRM:/);
    // not an owner: what they ticked
    const other = cleanResponse(owned, raw, "someone@atlas.edu");
    expect("response" in other && other.response.portals).toEqual(["ATLAS CRM", "ATLAS HRMS"]);
  });

  it("guesses the role level and function from HRMS", () => {
    expect(levelFromDesignation("Director - Admissions")).toBe("Leadership (Dean / Director / HoD)");
    expect(levelFromDesignation("Lead Developer")).toBe("Manager / Lead");
    expect(levelFromDesignation("Senior Executive")).toBe("Executive / Officer");
    expect(levelFromDesignation("Assistant Professor")).toBe("Faculty");
    expect(levelFromDesignation("Office Assistant")).toBe("Associate / Assistant");
    expect(levelFromDesignation("")).toBe("");
    expect(functionForDepartment(def.functions, "Human Resources")).toBe("Human Resources");
    expect(functionForDepartment(def.functions, "Admissions")).toBe("Admissions & Outreach");
    expect(functionForDepartment(def.functions, "Tech Team")).toBe("");
  });

  it("finds a person in HRMS by any of their e-mails", () => {
    const dir: HrDirectory = {
      departments: ["Admissions"],
      people: { Admissions: [{ name: "Asha Rao", designation: "Manager", email: "asha@atlas.edu", emails: ["asha.rao@gmail.com"] }] },
    };
    expect(personByEmail(dir, " Asha@Atlas.edu")).toEqual({ name: "Asha Rao", email: "asha@atlas.edu", department: "Admissions", designation: "Manager" });
    expect(personByEmail(dir, "asha.rao@gmail.com")?.name).toBe("Asha Rao");
    expect(personByEmail(dir, "nobody@atlas.edu")).toBeNull();
  });

  it("tells which owners have answered, by their link or the e-mail they gave", () => {
    const rs = [
      { id: inviteResponseId(def.id, "asha@atlas.edu"), respondent: { email: "" } },
      { id: "rs_open", respondent: { email: "ravi@atlas.edu" } },
    ];
    expect([...answeredBy(def.id, rs, ["asha@atlas.edu", "ravi@atlas.edu", "x@atlas.edu"])]).toEqual(["asha@atlas.edu", "ravi@atlas.edu"]);
  });

  it("e-mails an owner about their own portals", () => {
    const m = renderOwnerInvite(def, { name: "Asha Rao", portals: ["ATLAS CRM", "ATLAS Admissions"], link: "https://x/survey/t" });
    expect(m.subject).toContain("please rate ATLAS CRM and ATLAS Admissions");
    expect(m.html).toContain("Dear Asha");
    expect(m.html).toContain("https://x/survey/t");
    expect(m.text).toContain("You are listed as the owner of ATLAS CRM and ATLAS Admissions.");
  });
});

describe("invitation recipients", () => {
  it("counts everyone in a whole department once, plus the people picked elsewhere", () => {
    const dir = { departments: ["A", "B"], people: { A: [{ name: "x", designation: null }, { name: "y", designation: null }], B: [{ name: "z", designation: null }] } };
    expect(recipientCount(dir, { departments: ["A"], people: [{ department: "A", name: "x" }, { department: "B", name: "z" }] })).toBe(3);
    expect(recipientCount(null, { departments: [], people: [{ department: "B", name: "z" }] })).toBe(1);
  });
});

describe("portal owners export", () => {
  it("has a row per portal per owner with their own scores, gaps marked, and a summary", async () => {
    const asha = { email: "asha@atlas.edu", name: "Asha Rao", department: "Admissions", designation: "Manager" };
    const ravi = { email: "ravi@atlas.edu", name: "Ravi K", department: "Tech Team", designation: "Lead" };
    const d = { ...def, portals: ["ATLAS CRM", "ATLAS HRMS", "Procurement"], owners: { "ATLAS CRM": [asha, ravi], "ATLAS HRMS": [asha] } };
    const r = { ...answer({ id: inviteResponseId(d.id, asha.email), dept: "Admissions", portals: { "ATLAS CRM": { sat: 5, eff: 4, hours: 6, cost: 3 }, "ATLAS HRMS": { sat: 3, eff: 3, hours: 1, cost: 2 } } }), surveyId: d.id };
    const ownerResponses = responsesOf(d.id, [r], [asha.email, ravi.email]);
    expect(ownerResponses).toEqual({ "asha@atlas.edu": r.id });
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await buildOwnersWorkbook(d, [r], ownerResponses, new Date("2026-12-21T00:00:00Z")).xlsx.writeBuffer());
    const ws = back.getWorksheet("Portal owners")!;
    expect(String(ws.getCell("A2").value)).toContain("2 owners · 1 answered · 1 not yet");
    const head = (ws.getRow(4).values as unknown[]).slice(1);
    const col = (label: string) => head.indexOf(label) + 1;
    const rows = [5, 6, 7, 8].map((n) => ws.getRow(n));
    expect(rows.map((x) => [x.getCell(1).value, x.getCell(2).value, x.getCell(6).value])).toEqual([
      ["ATLAS CRM", "Asha Rao", "Answered"],
      ["ATLAS CRM", "Ravi K", "Not yet"],
      ["ATLAS HRMS", "Asha Rao", "Answered"],
      ["Procurement", "No owner yet", null],
    ]);
    const sat = head.findIndex((h) => String(h).startsWith("Overall, how satisfied")) + 1;
    expect(rows[0].getCell(sat).value).toBe(5);
    expect(rows[2].getCell(sat).value).toBe(3);
    expect(rows[1].getCell(sat).value).toBeNull();
    expect(rows[0].getCell(col("Saving / month")).value).toBe(Math.round(6 * WEEKS_PER_MONTH * d.hourlyCost));
    const sum = back.getWorksheet("By portal")!;
    expect((sum.getRow(5).values as unknown[]).slice(1)).toEqual(["ATLAS CRM", 2, 1, 1, "Asha Rao, Ravi K"]);
    expect(sum.getRow(7).getCell(5).value).toBe("No owner yet");
  });
});

describe("survey list export", () => {
  it("has one row per survey with its headline numbers and a total, then every survey's portals", async () => {
    const asha = { email: "asha@atlas.edu", name: "Asha Rao", department: "Admissions", designation: "Manager" };
    const a = { ...def, id: "sv_a", title: "Survey A", status: "open" as const, portals: ["ATLAS CRM", "ATLAS HRMS"], owners: { "ATLAS CRM": [asha] } };
    const b = { ...def, id: "sv_b", title: "Survey B", portals: ["Procurement"] };
    const rs = [answer({ id: "r1", dept: "Admissions", portals: { "ATLAS CRM": { sat: 5, eff: 4, hours: 6, cost: 3 } } })];
    const sa = summarizeSurvey(a, rs, 1);
    expect(sa).toMatchObject({ responses: 1, owners: 1, ownersAnswered: 1, costPerMonth: Math.round(6 * WEEKS_PER_MONTH * a.hourlyCost) });
    expect(sa.portals.map((p) => [p.name, p.owners, p.respondents])).toEqual([
      ["ATLAS CRM", 1, 1],
      ["ATLAS HRMS", 0, 0],
    ]);
    const rows = [
      { def: a, responses: 1, analysedAt: "2026-12-15T10:00:00.000Z", summary: sa },
      { def: b, responses: 0, analysedAt: null, summary: summarizeSurvey(b, [], 0) },
    ];
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await buildSurveyListWorkbook(rows, "Tech", new Date("2026-12-21T00:00:00Z")).xlsx.writeBuffer());
    const ws = back.getWorksheet("Surveys")!;
    const head = (ws.getRow(4).values as unknown[]).slice(1);
    const at = (row: number, label: string) => ws.getRow(row).getCell(head.indexOf(label) + 1).value;
    expect(at(5, "Survey")).toBe("Survey A");
    expect(at(5, "Status")).toBe("Open");
    expect(at(5, "Owners answered")).toBe(1);
    expect(at(5, "Saving / month")).toBe(sa.costPerMonth);
    expect(at(5, "Top portal (hours saved)")).toBe("ATLAS CRM");
    expect(at(5, "AI analysis")).toBe("2026-12-15");
    expect(at(6, "Status")).toBe("Draft");
    expect(at(6, "Top portal (hours saved)")).toBeNull();
    expect(at(7, "Survey")).toBe("Total");
    expect(at(7, "Responses")).toMatchObject({ formula: "SUM(I5:I6)" });
    const portals: unknown[][] = [];
    back.getWorksheet("By portal")!.eachRow((r, n) => n > 4 && portals.push((r.values as unknown[]).slice(1, 5)));
    expect(portals).toEqual([
      ["Survey A", "Open", "ATLAS CRM", 1],
      ["Survey A", "Open", "ATLAS HRMS", 0],
      ["Survey B", "Draft", "Procurement", 0],
    ]);
    expect(surveyListFilename("Tech Team", new Date("2026-12-21T00:00:00Z"))).toBe("ATLAS_TechFlow_Stakeholder_Surveys_Tech_Team_2026-12-21.xlsx");
  });
});

describe("report export before any answers", () => {
  it("still has the survey's setup: questions, portals and owners", async () => {
    const asha = { email: "asha@atlas.edu", name: "Asha Rao", department: "Admissions", designation: "Manager" };
    const d = { ...def, portals: ["ATLAS CRM", "Procurement"], owners: { "ATLAS CRM": [asha] } };
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await buildSurveyWorkbook(d, [], null).xlsx.writeBuffer());
    const ws = back.getWorksheet("Survey setup")!;
    const rows: unknown[][] = [];
    ws.eachRow((r) => rows.push((r.values as unknown[]).slice(1)));
    expect(rows.find((r) => r[0] === 1)?.slice(1, 6)).toEqual([def.questions[0].text, "Rating (1–5)", "Satisfaction", "For every portal", "Yes"]);
    expect(rows.filter((r) => r[1] === "ATLAS CRM" || r[1] === "Procurement").map((r) => r.slice(1, 3))).toEqual([
      ["ATLAS CRM", "Asha Rao"],
      ["Procurement", "No owner yet"],
    ]);
  });
});

describe("build tab export", () => {
  it("has the settings, then the questions, portals and owners", async () => {
    const asha = { email: "asha@atlas.edu", name: "Asha Rao", department: "Admissions", designation: "Manager" };
    const d = { ...def, portals: ["ATLAS CRM", "Procurement"], owners: { "ATLAS CRM": [asha] }, anonymous: true, hourlyCost: 500 };
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await buildSetupWorkbook(d, { unsaved: true }, new Date("2026-12-21T00:00:00Z")).xlsx.writeBuffer());
    const names: string[] = [];
    back.eachSheet((ws) => names.push(ws.name));
    expect(names).toEqual(["Settings", "Survey setup"]);
    const ws = back.getWorksheet("Settings")!;
    expect(String(ws.getCell("A2").value)).toContain("includes changes not saved yet");
    const kv: Record<string, unknown> = {};
    ws.eachRow((r, n) => n > 4 && (kv[String(r.getCell(1).value)] = r.getCell(2).value));
    expect(kv["Cost of one man-hour (₹)"]).toBe(500);
    expect(String(kv["Anonymous"])).toMatch(/^Yes/);
    expect(kv["Portal owners"]).toBe(1);
    expect(kv["Portals with no owner"]).toBe("Procurement");
    expect(kv["Questions asked for every portal"]).toBe(10);
  });
});

describe("share tab export", () => {
  it("has the survey link, then each owner's personal link and status, and the portals with no owner", async () => {
    const asha = { email: "asha@atlas.edu", name: "Asha Rao", department: "Admissions", designation: "Manager" };
    const d = { ...def, status: "open" as const, portals: ["ATLAS CRM", "Procurement"], owners: { "ATLAS CRM": [asha] } };
    const links = { link: "https://x/survey/open", owners: [{ ...asha, portals: ["ATLAS CRM"], answered: true, link: "https://x/survey/asha" }] };
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await buildShareWorkbook(d, links, 3, new Date("2026-12-21T00:00:00Z")).xlsx.writeBuffer());
    const kv: Record<string, unknown> = {};
    back.getWorksheet("Share")!.eachRow((r, n) => n > 4 && (kv[String(r.getCell(1).value)] = r.getCell(2).value));
    expect(kv["Status"]).toBe("Open");
    expect(kv["Survey link (anyone)"]).toMatchObject({ hyperlink: "https://x/survey/open" });
    expect(kv["Responses so far"]).toBe(3);
    expect(kv["Owners answered"]).toBe(1);
    expect(kv["Portals with no owner"]).toBe("Procurement");
    const o = back.getWorksheet("Owner links")!;
    const row = (o.getRow(5).values as unknown[]).slice(1);
    expect(row.slice(0, 6)).toEqual(["Asha Rao", "Manager", "Admissions", "asha@atlas.edu", "ATLAS CRM", "Answered"]);
    expect(row[6]).toMatchObject({ hyperlink: "https://x/survey/asha" });
    expect(o.getRow(7).getCell(1).value).toBe("No owner yet");
    expect(o.getRow(7).getCell(5).value).toBe("Procurement");
  });
});

describe("responses export before any answers", () => {
  it("still has both sheets with their column headings, and no total row", async () => {
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await buildResponsesWorkbook(def, [], "", new Date("2026-12-21T00:00:00Z")).xlsx.writeBuffer());
    const ws = back.getWorksheet("Responses")!;
    expect(String(ws.getCell("A2").value)).toContain("0 responses");
    expect(ws.getRow(4).values).toEqual(expect.arrayContaining(["Submitted", "Department", "Hours saved / week", "Saving / year"]));
    expect(ws.rowCount).toBe(4);
    expect(back.getWorksheet("Answers by portal")!.getRow(3).values).toEqual(expect.arrayContaining(["Portal"]));
  });
});

describe("AI analysis export", () => {
  it("has the summary with its numbers, then one sheet per part", async () => {
    const rs = [answer({ id: "r1", dept: "Admissions", portals: { "ATLAS CRM": { sat: 5, eff: 4, hours: 6, cost: 3, example: "Fast" } } })];
    const ai = normalizeInsights(
      {
        summary: "The portals save time.",
        costDrivers: [{ parameter: "Less paper", detail: "Letters are digital", portals: ["ATLAS CRM"] }],
        recommendations: [{ action: "Add bulk upload", portal: "ATLAS CRM", impact: "~40 h/month", priority: "high" }],
        portals: [{ portal: "ATLAS CRM", sentiment: "positive", strengths: ["Lead tracking", "Reports"], issues: ["No bulk edit"], quote: "Fast" }],
        nextToDigitise: ["Leave encashment"],
      },
      1,
    );
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await buildAiWorkbook(def, rs, ai, "2026-12-01T10:00:00.000Z", new Date("2026-12-21T00:00:00Z")).xlsx.writeBuffer());
    const names: string[] = [];
    back.eachSheet((ws) => names.push(ws.name));
    expect(names).toEqual(["Summary", "Cost drivers", "Efficiency gains", "Recommendations", "Pain points", "Portal by portal", "By department", "Move into a portal next"]);
    const s = back.getWorksheet("Summary")!;
    expect(String(s.getCell("A2").value)).toContain("from 1 written remark · new answers have come in since");
    expect(s.getCell("A4").value).toBe("The portals save time.");
    expect((back.getWorksheet("Recommendations")!.getRow(5).values as unknown[]).slice(1)).toEqual(["High", "Add bulk upload", "ATLAS CRM", "~40 h/month"]);
    expect(back.getWorksheet("Portal by portal")!.getRow(5).getCell(3).value).toBe("Lead tracking\nReports");
    expect(back.getWorksheet("Efficiency gains")!.getRow(5).getCell(1).value).toBe("None found");
    expect(back.getWorksheet("Move into a portal next")!.getRow(5).getCell(2).value).toBe("Leave encashment");
  });
});

describe("portals editor export", () => {
  it("lists every portal with one row per owner, and portals with no owner", async () => {
    const asha = { email: "asha@atlas.edu", name: "Asha Rao", department: "Admissions", designation: "Manager" };
    const ravi = { email: "ravi@atlas.edu", name: "Ravi K", department: "Tech Team", designation: "Lead" };
    const d = { ...def, portals: ["ATLAS CRM", "Procurement"], owners: { "ATLAS CRM": [asha, ravi] } };
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await buildPortalsWorkbook(d, { unsaved: true }, new Date("2026-12-21T00:00:00Z")).xlsx.writeBuffer());
    const ws = back.getWorksheet("Portals")!;
    expect(String(ws.getCell("A2").value)).toBe("2 portals · 1 with an owner · 1 without · 2 owners · exported 2026-12-21 · includes changes not saved yet");
    const rows: unknown[][] = [];
    ws.eachRow((r, n) => n > 4 && rows.push((r.values as unknown[]).slice(1, 5)));
    expect(rows).toEqual([
      [1, "ATLAS CRM", 2, "Asha Rao"],
      [1, "ATLAS CRM", 2, "Ravi K"],
      [2, "Procurement", 0, "No owner yet"],
    ]);
  });
});

describe("questions editor export", () => {
  it("lists every question with its settings, then the survey as respondents see it", async () => {
    const d = { ...def, portals: ["ATLAS CRM", "ATLAS HRMS"] };
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await buildQuestionsWorkbook(d, { unsaved: true }, new Date("2026-12-21T00:00:00Z")).xlsx.writeBuffer());
    const q = back.getWorksheet("Questions")!;
    expect(String(q.getCell("A2").value)).toBe("10 asked for every portal · 2 asked once (Overall) · exported 2026-12-21 · includes changes not saved yet");
    expect((q.getRow(5).values as unknown[]).slice(1, 7)).toEqual([1, "For every portal", def.questions[0].text, "Rating (1–5)", "Satisfaction", "Yes"]);
    expect(q.rowCount).toBe(4 + 12);
    const lines: string[] = [];
    back.getWorksheet("As respondents see it")!.eachRow((r) => lines.push(String(r.getCell(1).value ?? "") + "|" + String(r.getCell(2).value ?? "")));
    const sections = lines.slice(2).filter((l) => l.endsWith("|") && !l.startsWith("|")).map((l) => l.slice(0, -1));
    expect(sections).toEqual(["About you", "Portals you use", "ATLAS CRM", "ATLAS HRMS", "Overall"]);
    expect(lines).toContain("1|Overall, how satisfied are you with ATLAS HRMS? *");
  });
});
