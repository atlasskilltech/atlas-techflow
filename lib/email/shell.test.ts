import { describe, expect, it } from "vitest";
import { htmlToText, markdownToEmailHtml, renderEmail } from "./shell";
import { renderInviteEmail, renderMissionEmail, renderWaitingEmail } from "./agent";
import { renderTicketEmail } from "./ticket";
import { renderRatingEmail } from "@/lib/rating/email";
import type { LogRecord } from "@/lib/types";

const APP = "https://techtrack.example";
const BRAND = "https://cdn.example/brand";
const on = { appUrl: APP, brandBase: BRAND };
const off = { appUrl: "", brandBase: "" };

const report = [
  "## Overdue items",
  "| Work item | Days late | Owner |",
  "|---|---:|---|",
  "| Fix <script>alert(1)</script> login | 4 | Priya |",
  "| Payroll export | 2 | **Arjun** |",
  "",
  "Done by itself:",
  "• Assigned WI-12 to Faizan",
  "- Moved WI-9 to In review",
  "",
  "See https://techtrack.example/internal/logs?x=1&y=2 and [the guide](javascript:alert(1)).",
].join("\n");

const kinds = (o: { appUrl: string; brandBase: string }) => {
  const rec = { id: "1", workItem: "WI-12 — Fix <login> bug", status: "To do", assignedTo: "Priya", dateCreated: "2026-12-19" } as unknown as LogRecord;
  return {
    mission: renderMissionEmail({ ...o, missionName: "TARA daily analysis", kind: "analysis", subject: "TARA daily analysis — 2026-12-19", body: report, dayLabel: "Sat, 19 Dec 2026", path: "/internal/intelligence-os" }),
    watcher: renderMissionEmail({ ...o, missionName: "TARA hourly watcher", kind: "watcher", subject: "TARA hourly watcher: 2 thing(s) need attention", body: "Needs attention:\n• IT: 3 entries are past the committed date.\n• 2 entries have nobody assigned." }),
    waiting: renderWaitingEmail({ ...o, item: "TARA daily analysis: assign <WI-7>" }),
    invite: renderInviteEmail({ ...o, to: "new@atlas.edu", name: "Asha <Rao>", role: "Member" }),
    ticket: renderTicketEmail({ event: "raised", record: rec, actor: "Ravi", recipient: { name: "Priya Shah", email: "p@x.edu", role: "assignee" }, link: `${APP}/internal/logs` }),
    rating: renderRatingEmail({ name: "Asha Rao", title: "Printer <down>", ref: "CRM-1", portal: "CRM", resolvedBy: "Ravi", link: (n) => `${APP}/rate/T?s=${n}` }),
  };
};

describe("email shell: every e-mail kind is branded", () => {
  const prevApp = process.env.APP_URL;
  const prevBrand = process.env.NEXT_PUBLIC_BRAND_BASE;
  it("header, footer, logo, escaping, no raw markdown, size", () => {
    process.env.APP_URL = APP;
    process.env.NEXT_PUBLIC_BRAND_BASE = BRAND;
    try {
      for (const [name, m] of Object.entries(kinds(on))) {
        expect(m.html, name).toContain("<strong>ATLAS</strong> SkillTech University");
        expect(m.html, name).toContain("TechTrack · Tech Team");
        expect(m.html, name).toContain(`src="${BRAND}/atlas-techtrack-dark.png"`);
        expect(m.html, name).toMatch(/<img [^>]*alt="ATLAS TechTrack"[^>]*border="0"/);
        expect(m.html, name).toContain("ATLAS TechTrack · Tech Team, ATLAS SkillTech University");
        expect(m.html, name).toContain("@media (max-width:640px)");
        expect(m.html, name).not.toMatch(/\|\s*-{3}/);
        expect(m.html, name).not.toMatch(/<script/i);
        expect(m.html.length, name).toBeLessThan(100_000);
        expect(m.text, name).not.toMatch(/<(table|td|div|p|a|img|span|strong)[\s>]/i);
        expect(m.text, name).toContain("ATLAS TechTrack");
      }
      const k = kinds(on);
      // agent-related mail: TARA's avatar PNG AND TARA's name in the header, plus the agent footer
      for (const [name, m] of Object.entries({ mission: k.mission, watcher: k.watcher, waiting: k.waiting })) {
        expect(m.html, name).toMatch(new RegExp(`<img src="${APP}/agents/tara-96\\.png" width="48" height="48" alt="TARA" border="0"`));
        expect(m.html, name).toContain("TARA · ATLAS TechTrack · Tech Team");
        expect(m.html, name).toContain("automatic email from <strong>TARA</strong>, the ATLAS TechTrack agent");
        expect(m.html, name).toContain("Please do not reply");
      }
      // system mail (tickets, ratings, invites): portal header only — no avatar, no agent name
      for (const [name, m] of Object.entries({ ticket: k.ticket, rating: k.rating, invite: k.invite })) {
        expect(m.html, name).not.toContain("tara-96.png");
        expect(m.html, name).not.toContain('alt="TARA"');
        expect(m.html, name).not.toContain("TARA · ATLAS TechTrack");
        expect(m.html, name).toContain("Sent by ATLAS TechTrack for the Tech Team");
        expect(m.html, name).not.toContain("automatic email from <strong>TARA</strong>");
      }
      expect(k.mission.html).toContain(`href="${APP}/internal/intelligence-os"`);
      expect(k.invite.html).toContain("Asha &lt;Rao&gt;");
      expect(k.waiting.html).toContain("assign &lt;WI-7&gt;");
    } finally {
      process.env.APP_URL = prevApp;
      process.env.NEXT_PUBLIC_BRAND_BASE = prevBrand;
    }
  });

  it("no https base URL: text-only header, never a broken image", () => {
    for (const [name, m] of Object.entries(kinds(off))) {
      if (name === "ticket" || name === "rating") continue; // these read the env defaults
      expect(m.html, name).not.toContain("<img");
      expect(m.html, name).toContain("<strong>ATLAS</strong> SkillTech University");
    }
    const r = renderEmail({ ...off, subject: "s", heading: "h", why: "w", agent: true, appUrl: "http://insecure.example" });
    expect(r.html).not.toContain("<img");
  });

  it("logo: false leaves the header without any image", () => {
    const r = renderEmail({ ...on, subject: "s", heading: "h", why: "w", agent: true, logo: false });
    expect(r.html).not.toContain("<img");
    expect(r.html).toContain("<strong>ATLAS</strong> SkillTech University");
  });

  it("agent header only on agent-related staff mail; external mail never gets it", () => {
    const agentMail = renderEmail({ ...on, subject: "s", heading: "h", why: "w", agent: true });
    expect(agentMail.html).toContain(`src="${APP}/agents/tara-96.png"`);
    expect(agentMail.html).toContain("TARA · ATLAS TechTrack");
    const system = renderEmail({ ...on, subject: "s", heading: "h", why: "w" });
    expect(system.html).not.toContain("tara-96.png");
    expect(system.html).not.toContain("TARA");
    // a student / applicant / requester outside the staff: never TARA, even if agent is passed
    const external = renderEmail({ ...on, subject: "s", heading: "h", why: "w", agent: true, audience: "external" });
    expect(external.html).not.toContain("tara-96.png");
    expect(external.html).not.toContain("TARA");
    expect(external.html).toContain(`src="${BRAND}/atlas-techtrack-dark.png"`);
  });

  it("markdown becomes real tables, lists and safe links", () => {
    const html = markdownToEmailHtml(report);
    expect(html).toContain("<table");
    expect(html).toContain(">Work item</th>");
    expect(html).toContain("Fix &lt;script&gt;alert(1)&lt;/script&gt; login");
    expect(html).toContain("<strong>Arjun</strong>");
    expect(html).toContain("<li");
    expect(html).toContain('href="https://techtrack.example/internal/logs?x=1&amp;y=2"');
    expect(html).not.toContain("javascript:");
    expect(html).not.toMatch(/\|---/);
    const text = htmlToText(html);
    expect(text).toContain("Work item | Days late | Owner");
    expect(text).not.toContain("|---");
  });
});
