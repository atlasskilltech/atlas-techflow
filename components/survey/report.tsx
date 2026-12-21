"use client";

import { useMemo, useState } from "react";
import { BadgeIndianRupee, Clock, Download, Gauge, MessageSquareText, Smile, Sparkles, Users, Building2 } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/misc";
import { FilterBar, FilterSelect } from "@/components/ui/filter-pills";
import { Section, StatGrid, StatTile, TABLE_HEAD } from "@/components/ui/summary";
import { TILE_ACCENTS } from "@/lib/ui/tag-colors";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import type { SurveyDef, SurveyResponse } from "@/lib/survey/def";
import { analyseSurvey, type GroupStat } from "@/lib/survey/analysis";
import type { AiSurveyInsights, Level } from "@/lib/survey/insights";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const inrShort = (n: number) =>
  n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(2)} L` : inr(n);
const num = (n: number | null, d = 1) => (n === null ? "—" : n.toLocaleString("en-IN", { maximumFractionDigits: d }));
const LEVEL_TONE: Record<Level, "red" | "amber" | "slate"> = { high: "red", medium: "amber", low: "slate" };
const SENTIMENT_TONE = { positive: "green", mixed: "amber", negative: "red" } as const;

/** A thin magnitude bar in a table cell (one hue; the number is always shown beside it). */
function Bar({ value, max, label }: { value: number; max: number; label: string }) {
  const w = max > 0 ? Math.max(2, (value / max) * 100) : 0;
  return (
    <div className="flex min-w-[140px] items-center gap-2" title={label}>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-primary" style={{ width: `${w}%` }} />
      </div>
      <span className="w-16 shrink-0 text-right text-xs tabular-nums text-foreground">{label}</span>
    </div>
  );
}

/** Impact index 0–100 as a teal cell: darker = more impact (sequential, one hue); the number is printed in it. */
function ImpactCell({ v, n, title }: { v: number | null; n: number; title: string }) {
  if (v === null) return <td className="px-2 py-1.5 text-center text-[11px] text-muted/60" title={`${title}: no answers`}>·</td>;
  const steps = ["#e6f4f1", "#c2e6de", "#8fd0c2", "#4fb3a0", "#0f766e"];
  const i = Math.min(4, Math.floor(v / 20));
  return (
    <td className="px-1 py-1" title={`${title}: impact ${v} / 100 (${n} respondent${n === 1 ? "" : "s"})`}>
      <div className={cn("rounded-md py-1 text-center text-xs font-semibold tabular-nums", i >= 3 ? "text-white" : "text-foreground")} style={{ background: steps[i] }}>
        {v}
      </div>
    </td>
  );
}

function GroupTable({ title, subtitle, rows, label }: { title: string; subtitle: string; rows: GroupStat[]; label: string }) {
  const maxH = Math.max(0, ...rows.map((r) => r.hoursPerMonth));
  return (
    <Card className="overflow-hidden">
      <CardHeader title={title} subtitle={subtitle} />
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className={cn(TABLE_HEAD, "text-left")}>
              <th className="px-3 py-2 font-semibold">{label}</th>
              <th className="px-3 py-2 text-right font-semibold">Respondents</th>
              <th className="px-3 py-2 font-semibold">Man-hours saved / month</th>
              <th className="px-3 py-2 text-right font-semibold">Saving / month</th>
              <th className="px-3 py-2 text-right font-semibold">Impact</th>
              <th className="px-3 py-2 text-right font-semibold">Satisfaction</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className="border-t border-border">
                <td className="px-3 py-2 font-medium text-foreground">{r.name}</td>
                <td className="px-3 py-2 text-right tabular-nums text-muted">{r.respondents}</td>
                <td className="px-3 py-2">
                  <Bar value={r.hoursPerMonth} max={maxH} label={`${num(r.hoursPerMonth, 0)} h`} />
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-foreground">{inr(r.costPerMonth)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-foreground">{r.impact ?? "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums text-muted">{r.satisfaction === null ? "—" : `${num(r.satisfaction, 1)} / 5`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/**
 * The survey report: the cost and efficiency parameters for the organisation,
 * each portal, department and function, the department × portal grid, the AI
 * reading of the remarks, and the remarks themselves.
 */
export function SurveyReport({
  survey,
  responses,
  insights,
  analysedAt,
  analysing,
  onAnalyse,
  sec,
}: {
  survey: SurveyDef;
  responses: SurveyResponse[];
  insights: AiSurveyInsights | null;
  analysedAt: string | null;
  analysing: boolean;
  onAnalyse: () => void;
  sec: (name: string) => string;
}) {
  const a = useMemo(() => analyseSurvey(survey, responses), [survey, responses]);
  const [remarkPortal, setRemarkPortal] = useState("");
  const [remarkLimit, setRemarkLimit] = useState(40);
  const [exportingAi, setExportingAi] = useState(false);
  const toast = useToast();
  const exportAi = async () => {
    if (!insights) return;
    setExportingAi(true);
    try {
      const { downloadAiExcel } = await import("@/lib/export/survey");
      await downloadAiExcel(survey, responses, insights, analysedAt);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export the AI analysis.");
    } finally {
      setExportingAi(false);
    }
  };
  const used = a.portals.filter((p) => p.respondents > 0);
  const maxH = Math.max(0, ...used.map((p) => p.hoursPerMonth));
  const stale = !!insights && !!analysedAt && responses.some((r) => r.submittedAt > analysedAt);

  if (!responses.length) {
    return (
      <Card>
        <EmptyState
          title="No answers yet"
          message="Open the survey and share the link (Share tab). The report fills in as answers arrive. Export report already gives the survey's questions, portals and owners."
        />
      </Card>
    );
  }

  const remarks = a.remarks.filter((r) => !remarkPortal || (remarkPortal === "__overall" ? r.portal === null : r.portal === remarkPortal));

  return (
    <div>
      <StatGrid count={6} className="mb-2">
        <StatTile icon={<Users />} label="Responses" value={String(a.responses)} color={TILE_ACCENTS[0]} />
        <StatTile icon={<Building2 />} label="Departments" value={String(a.departments)} sub={`${a.portalsUsed} portals used`} color={TILE_ACCENTS[1]} />
        <StatTile icon={<Clock />} label="Man-hours saved" value={num(a.hoursPerMonth, 0)} sub="per month" color={TILE_ACCENTS[2]} />
        <StatTile icon={<BadgeIndianRupee />} label="Est. saving / month" value={inrShort(a.costPerMonth)} sub={`${inrShort(a.costPerYear)} a year`} color={TILE_ACCENTS[3]} />
        <StatTile icon={<Gauge />} label="Impact index" value={a.impact === null ? "—" : `${a.impact}`} sub="out of 100" color={TILE_ACCENTS[5]} />
        <StatTile icon={<Smile />} label="Satisfaction" value={a.satisfaction === null ? "—" : num(a.satisfaction, 1)} sub="out of 5" color={TILE_ACCENTS[4]} />
      </StatGrid>
      <p className="mb-6 text-[11px] text-muted">
        Man-hours = the hours a week each person says a portal saves them × 52 / 12. Saving = man-hours × {inr(survey.hourlyCost)} a man-hour (set in Build).
        Impact = the average of the efficiency, cost, time and insight ratings, from 0 (all 1s) to 100 (all 5s). Estimates from the people who answered, not the whole organisation.
      </p>

      {/* AI */}
      <Section id={sec("ai")} title="AI analysis" note="the written remarks read with the numbers">
        <Card>
          <CardBody>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted">
                {insights
                  ? `Analysed ${new Date(analysedAt ?? "").toLocaleString("en-GB")} from ${insights.remarksRead} remark${insights.remarksRead === 1 ? "" : "s"}.${stale ? " New answers have come in since: run it again to include them." : ""}`
                  : `${a.remarks.length} written remark${a.remarks.length === 1 ? "" : "s"} so far. The AI reads them (without names or e-mails) with the numbers above.`}
              </p>
              <div className="flex flex-wrap gap-2">
                {insights && (
                  <Button variant="outline" onClick={() => void exportAi()} disabled={exportingAi || analysing} title="The AI analysis on its own, as an Excel file">
                    <Download className="h-4 w-4" /> {exportingAi ? "Exporting…" : "Export"}
                  </Button>
                )}
                <Button onClick={onAnalyse} disabled={analysing}>
                  <Sparkles className="h-4 w-4" /> {analysing ? "Analysing… (up to a minute)" : insights ? "Analyse again" : "Analyse with AI"}
                </Button>
              </div>
            </div>
            {insights && <Insights i={insights} />}
          </CardBody>
        </Card>
      </Section>

      <Section id={sec("portals")} title="By portal" note="what each portal saves, most hours first">
        <Card className="overflow-hidden">
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={cn(TABLE_HEAD, "text-left")}>
                  <th className="px-3 py-2 font-semibold">Portal</th>
                  <th className="px-3 py-2 text-right font-semibold">Users</th>
                  <th className="px-3 py-2 font-semibold">Man-hours saved / month</th>
                  <th className="px-3 py-2 text-right font-semibold">Saving / month</th>
                  <th className="px-3 py-2 text-right font-semibold">Per user / week</th>
                  <th className="px-3 py-2 text-right font-semibold">Impact</th>
                  <th className="px-3 py-2 text-right font-semibold">Satisfaction</th>
                  <th className="px-3 py-2 font-semibold">Most reduced</th>
                </tr>
              </thead>
              <tbody>
                {a.portals.map((p) => (
                  <tr key={p.name} className={cn("border-t border-border", !p.respondents && "text-muted")}>
                    <td className="px-3 py-2 font-medium text-foreground">{p.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{p.respondents}</td>
                    <td className="px-3 py-2">{p.respondents ? <Bar value={p.hoursPerMonth} max={maxH} label={`${num(p.hoursPerMonth, 0)} h`} /> : <span className="text-xs">No answers</span>}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-foreground">{p.respondents ? inr(p.costPerMonth) : "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{p.avgHours === null ? "—" : `${num(p.avgHours)} h`}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-foreground">{p.impact ?? "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{p.satisfaction === null ? "—" : `${num(p.satisfaction, 1)} / 5`}</td>
                    <td className="px-3 py-2 text-xs text-muted">
                      {p.reduced.slice(0, 3).map((r) => `${r.option} (${Math.round(r.share * 100)}%)`).join(", ") || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </Section>

      <Section id={sec("dims")} title="By measure" note="average rating per question type, across every portal (1–5)">
        <Card>
          <CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {a.dimensions.map((d) => (
              <div key={d.key} title={`${d.label}: ${num(d.avg.avg, 2)} / 5 from ${d.avg.n} answers`}>
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-foreground">{d.label}</span>
                  <span className="tabular-nums text-foreground">{num(d.avg.avg, 1)} / 5</span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${((d.avg.avg ?? 0) / 5) * 100}%` }} />
                </div>
                <p className="mt-0.5 text-[11px] text-muted">{d.avg.n} answers</p>
              </div>
            ))}
            {a.overallRatings.map((o) => (
              <div key={o.question} className="sm:col-span-2 lg:col-span-3 rounded-lg bg-surface-2 px-3 py-2 text-sm">
                <span className="text-muted">{o.question}</span> <strong className="tabular-nums text-foreground">{num(o.avg.avg, 1)} / 5</strong>
                <span className="text-xs text-muted"> ({o.avg.n})</span>
              </div>
            ))}
          </CardBody>
        </Card>
      </Section>

      <Section id={sec("depts")} title="By department and function" note="the overall picture across the organisation">
        <div className="grid gap-4">
          <GroupTable title="Departments" subtitle="Hours saved and impact across the portals each department uses." rows={a.departmentStats} label="Department" />
          <GroupTable title="Functions" subtitle="The same, by function / area of work." rows={a.functionStats} label="Function" />
          {a.grid.portals.length > 0 && (
            <Card className="overflow-hidden">
              <CardHeader title="Impact: department × portal" subtitle="Impact index 0–100; darker = the portal helps that department more. · = no answers." />
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className={TABLE_HEAD}>
                      <th className="sticky left-0 z-10 min-w-[180px] bg-surface-2 px-3 py-2 text-left font-semibold">Department</th>
                      {a.grid.portals.map((p) => (
                        <th key={p} className="min-w-[80px] px-2 py-2 text-center font-semibold">
                          {p}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {a.grid.departments.map((d) => (
                      <tr key={d} className="border-t border-border">
                        <td className="sticky left-0 z-10 bg-surface px-3 py-1.5 font-medium text-foreground">{d}</td>
                        {a.grid.portals.map((p) => (
                          <ImpactCell key={p} v={a.grid.cells[d]?.[p]?.impact ?? null} n={a.grid.cells[d]?.[p]?.n ?? 0} title={`${d} · ${p}`} />
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      </Section>

      <Section id={sec("remarks")} title={`Written remarks (${a.remarks.length})`} note="what people wrote, by portal">
        <Card className="overflow-hidden">
          <div className="border-b border-border px-4 py-3">
            <FilterBar>
              <FilterSelect
                label="Portal"
                icon={<MessageSquareText className="h-4 w-4" />}
                value={remarkPortal}
                onChange={(v: string) => { setRemarkPortal(v); setRemarkLimit(40); }}
                options={[{ value: "", label: "All" }, ...used.map((p) => ({ value: p.name, label: `${p.name} (${p.remarks})` })), { value: "__overall", label: "Overall" }]}
              />
            </FilterBar>
          </div>
          {remarks.length === 0 ? (
            <EmptyState title="No remarks" message="Nothing written for this choice yet." />
          ) : (
            <ul className="divide-y divide-border">
              {remarks.slice(0, remarkLimit).map((r, i) => (
                <li key={i} className="px-4 py-3">
                  <p className="text-sm text-foreground">“{r.text}”</p>
                  <p className="mt-1 text-[11px] text-muted">
                    {r.portal ?? "Overall"} · {r.department}
                    {r.function && r.function !== "Not given" ? ` · ${r.function}` : ""} · {r.question}
                  </p>
                </li>
              ))}
              {remarks.length > remarkLimit && (
                <li className="px-4 py-3 text-center">
                  <Button variant="outline" onClick={() => setRemarkLimit((n) => n + 40)}>
                    Show more ({remarks.length - remarkLimit} left)
                  </Button>
                </li>
              )}
            </ul>
          )}
        </Card>
      </Section>
    </div>
  );
}

function Insights({ i }: { i: AiSurveyInsights }) {
  const list = "mt-2 space-y-2";
  return (
    <div className="mt-4 grid gap-5">
      {i.summary && <p className="rounded-lg bg-accent px-4 py-3 text-sm leading-relaxed text-foreground">{i.summary}</p>}
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <h4 className="text-sm font-semibold text-foreground">What is reducing cost</h4>
          <ul className={list}>
            {i.costDrivers.map((c, k) => (
              <li key={k} className="rounded-lg border border-border p-3">
                <p className="text-sm font-medium text-foreground">{c.parameter}</p>
                <p className="text-xs text-muted">{c.detail}</p>
                {c.portals.length > 0 && <p className="mt-1 text-[11px] text-primary">{c.portals.join(" · ")}</p>}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h4 className="text-sm font-semibold text-foreground">Where efficiency improved</h4>
          <ul className={list}>
            {i.efficiencyGains.map((c, k) => (
              <li key={k} className="rounded-lg border border-border p-3">
                <p className="text-sm font-medium text-foreground">{c.area}</p>
                <p className="text-xs text-muted">{c.detail}</p>
                {c.portals.length > 0 && <p className="mt-1 text-[11px] text-primary">{c.portals.join(" · ")}</p>}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div>
        <h4 className="text-sm font-semibold text-foreground">Recommendations</h4>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className={cn(TABLE_HEAD, "text-left")}>
                <th className="px-3 py-2 font-semibold">Priority</th>
                <th className="px-3 py-2 font-semibold">Action</th>
                <th className="px-3 py-2 font-semibold">Portal</th>
                <th className="px-3 py-2 font-semibold">Expected impact</th>
              </tr>
            </thead>
            <tbody>
              {i.recommendations.map((r, k) => (
                <tr key={k} className="border-t border-border">
                  <td className="px-3 py-2">
                    <Badge tone={LEVEL_TONE[r.priority]}>{r.priority}</Badge>
                  </td>
                  <td className="px-3 py-2 text-foreground">{r.action}</td>
                  <td className="px-3 py-2 text-muted">{r.portal || "—"}</td>
                  <td className="px-3 py-2 text-muted">{r.impact}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <h4 className="text-sm font-semibold text-foreground">Pain points</h4>
          <ul className={list}>
            {i.painPoints.map((p, k) => (
              <li key={k} className="flex items-start gap-2 text-sm">
                <Badge tone={LEVEL_TONE[p.severity]}>{p.severity}</Badge>
                <span className="text-foreground">
                  {p.issue}
                  <span className="text-xs text-muted">
                    {p.portals.length ? ` · ${p.portals.join(", ")}` : ""}
                    {p.mentions ? ` · ${p.mentions} mention${p.mentions === 1 ? "" : "s"}` : ""}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h4 className="text-sm font-semibold text-foreground">Move into a portal next</h4>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-foreground">
            {i.nextToDigitise.map((x, k) => (
              <li key={k}>{x}</li>
            ))}
          </ul>
        </div>
      </div>

      <div>
        <h4 className="text-sm font-semibold text-foreground">Portal by portal</h4>
        <div className="mt-2 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {i.portals.map((p) => (
            <div key={p.portal} className="rounded-lg border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-foreground">{p.portal}</p>
                <Badge tone={SENTIMENT_TONE[p.sentiment]}>{p.sentiment}</Badge>
              </div>
              {p.strengths.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-xs text-foreground">
                  {p.strengths.map((s, k) => (
                    <li key={k}>+ {s}</li>
                  ))}
                </ul>
              )}
              {p.issues.length > 0 && (
                <ul className="mt-1.5 space-y-0.5 text-xs text-muted">
                  {p.issues.map((s, k) => (
                    <li key={k}>− {s}</li>
                  ))}
                </ul>
              )}
              {p.quote && <p className="mt-2 border-l-2 border-primary/40 pl-2 text-xs italic text-muted">“{p.quote}”</p>}
            </div>
          ))}
        </div>
      </div>

      {i.departments.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-foreground">By department</h4>
          <ul className="mt-2 grid gap-2 md:grid-cols-2">
            {i.departments.map((d, k) => (
              <li key={k} className="rounded-lg bg-surface-2 px-3 py-2 text-sm">
                <span className="font-medium text-foreground">{d.department}:</span> <span className="text-muted">{d.insight}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
