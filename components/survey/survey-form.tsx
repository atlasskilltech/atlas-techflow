"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import {
  LEVELS,
  MAX_HOURS,
  USAGE,
  questionText,
  sectionsFor,
  type AnswerValue,
  type Respondent,
  type SurveyDef,
  type SurveyQuestion,
} from "@/lib/survey/def";

const SCORE = ["", "Very poor", "Poor", "Okay", "Good", "Excellent"];

interface Draft {
  respondent: Respondent;
  portals: string[];
  perPortal: Record<string, Record<string, AnswerValue>>;
  overall: Record<string, AnswerValue>;
}

/** About you as HRMS has it, for a personal link (name / e-mail empty in an anonymous survey). */
export interface SurveyPrefill {
  name: string;
  email: string;
  department: string;
  designation: string;
  function: string;
  level: string;
  usage: string;
}

const blankDraft = (email: string, pre: SurveyPrefill | null, ownerPortals: string[]): Draft => ({
  respondent: {
    name: pre?.name ?? "",
    email: pre?.email || email,
    department: pre?.department ?? "",
    function: pre?.function ?? "",
    level: pre?.level ?? "",
    usage: pre?.usage ?? "",
  },
  portals: [...ownerPortals],
  perPortal: {},
  overall: {},
});

/** HRMS decides who you are; an owner's portals are fixed. The rest of a saved draft is kept. */
function withFixed(d: Draft, email: string, pre: SurveyPrefill | null, ownerPortals: string[]): Draft {
  const r = { ...d.respondent, email: email || d.respondent.email };
  if (pre) Object.assign(r, { name: pre.name || r.name, email: pre.email || r.email, department: pre.department || r.department });
  return { ...d, respondent: r, portals: ownerPortals.length ? [...ownerPortals] : d.portals };
}

const missing = (q: SurveyQuestion, v: AnswerValue | undefined) =>
  q.required && (v === undefined || v === "" || (Array.isArray(v) && v.length === 0));

/**
 * The survey, one section at a time: About you → the portals you use →
 * one section per portal ticked → Overall. Answers are kept in this browser
 * until sent, so closing the tab loses nothing.
 */
export function SurveyForm({
  token,
  survey,
  departments,
  invitedEmail,
  prefill = null,
  ownerPortals = [],
}: {
  token: string;
  survey: SurveyDef;
  departments: string[];
  invitedEmail: string;
  /** About you from HRMS, for a personal link. */
  prefill?: SurveyPrefill | null;
  /** The portals this person owns: they rate these only, and skip "Portals you use". */
  ownerPortals?: string[];
}) {
  const key = `atlas-survey:${token}`;
  const [draft, setDraft] = useState<Draft>(() => blankDraft(invitedEmail, prefill, ownerPortals));
  const owner = ownerPortals.length > 0;
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");

  // pick up an unfinished draft from this browser
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(key) ?? "null") as Draft | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved?.respondent) setDraft(withFixed(saved, invitedEmail, prefill, ownerPortals));
    } catch {
      /* no draft */
    }
    // prefill / ownerPortals come from the server once; a new identity means a new link (new key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, invitedEmail]);
  useEffect(() => {
    if (state === "done") return;
    try {
      window.localStorage.setItem(key, JSON.stringify(draft));
    } catch {
      /* storage full / off */
    }
  }, [key, draft, state]);

  const sections = useMemo(() => sectionsFor(survey, draft.portals), [survey, draft.portals]);
  const hasPerPortal = survey.questions.some((q) => q.perPortal);
  // steps: 0 about you, 1 portals (if any per-portal questions, and not a portal owner), then the sections
  const steps = [{ key: "about", title: "About you" }, ...(hasPerPortal && !owner ? [{ key: "portals", title: "Portals you use" }] : []), ...sections];
  const current = steps[Math.min(step, steps.length - 1)];
  const last = step >= steps.length - 1;

  const setRespondent = (p: Partial<Respondent>) => setDraft((d) => ({ ...d, respondent: { ...d.respondent, ...p } }));
  const setAnswer = (portal: string | undefined, q: SurveyQuestion, v: AnswerValue | undefined) =>
    setDraft((d) => {
      if (portal) {
        const mine = { ...(d.perPortal[portal] ?? {}) };
        if (v === undefined) delete mine[q.id];
        else mine[q.id] = v;
        return { ...d, perPortal: { ...d.perPortal, [portal]: mine } };
      }
      const overall = { ...d.overall };
      if (v === undefined) delete overall[q.id];
      else overall[q.id] = v;
      return { ...d, overall };
    });

  const check = (): string => {
    if (current.key === "about") return draft.respondent.department ? "" : "Choose your department.";
    if (current.key === "portals") return draft.portals.length ? "" : "Tick at least one portal you use.";
    const sec = sections.find((s) => s.key === current.key);
    if (!sec) return "";
    const answers = sec.portal ? (draft.perPortal[sec.portal] ?? {}) : draft.overall;
    const q = sec.questions.find((x) => missing(x, answers[x.id]));
    return q ? `Please answer “${questionText(q, sec.portal).slice(0, 90)}”.` : "";
  };

  const next = async () => {
    const problem = check();
    if (problem) return setError(problem);
    setError("");
    if (!last) {
      setStep((s) => s + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setState("sending");
    const res = await fetch("/api/survey", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, ...draft }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) {
      setState("idle");
      return setError(data.error ?? "Could not send your answers. Check your connection and try again.");
    }
    window.localStorage.removeItem(key);
    setState("done");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (state === "done") {
    return (
      <div className="mt-6 rounded-2xl border border-border bg-surface p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-primary" />
          <div>
            <h1 className="text-lg font-semibold text-foreground">Thank you!</h1>
            <p className="mt-1 text-sm text-muted">
              Your answers are saved. They help the Tech Team measure the time and money the portals save, and decide what to improve next.
              {invitedEmail ? " You can open the link again to change your answers." : ""}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const pct = Math.round(((step + 1) / steps.length) * 100);

  return (
    <div className="mt-6">
      <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6">
        {step === 0 && (
          <>
            <h1 className="text-xl font-semibold text-foreground">{survey.title}</h1>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted">{survey.intro}</p>
          </>
        )}
        <div className={cn(step === 0 && "mt-5")}>
          <div className="flex items-center justify-between text-xs text-muted">
            <span>
              Section {step + 1} of {steps.length}
            </span>
            <span>{pct}%</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {steps.map((s, i) => (
              <span
                key={s.key}
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px]",
                  i === step ? "bg-primary text-white" : i < step ? "bg-accent text-primary" : "bg-surface-2 text-muted",
                )}
              >
                {s.title}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6">
        {current.key === "about" ? (
          <About
            survey={survey}
            departments={departments}
            r={draft.respondent}
            invited={!!invitedEmail}
            fromHr={prefill}
            ownerPortals={hasPerPortal ? ownerPortals : []}
            onChange={setRespondent}
          />
        ) : current.key === "portals" ? (
          <div>
            <h2 className="text-base font-semibold text-foreground">Which portals / platforms do you use?</h2>
            <p className="mt-1 text-sm text-muted">Tick every one you use for work. You&apos;ll get a short section for each.</p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {survey.portals.map((p) => {
                const on = draft.portals.includes(p);
                return (
                  <label
                    key={p}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm",
                      on ? "border-primary bg-accent font-medium text-primary" : "border-border text-foreground hover:border-primary/40",
                    )}
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--primary)]"
                      checked={on}
                      onChange={() => setDraft((d) => ({ ...d, portals: on ? d.portals.filter((x) => x !== p) : [...d.portals, p] }))}
                    />
                    {p}
                  </label>
                );
              })}
            </div>
          </div>
        ) : (
          (() => {
            const sec = sections.find((s) => s.key === current.key)!;
            const answers = sec.portal ? (draft.perPortal[sec.portal] ?? {}) : draft.overall;
            return (
              <div>
                <h2 className="text-base font-semibold text-foreground">{sec.portal ? sec.portal : "The portals overall"}</h2>
                <p className="mt-1 text-sm text-muted">
                  {sec.portal ? `Questions about ${sec.portal}.` : "A last few questions about the ATLAS portals as a whole."}
                </p>
                <div className="mt-5 space-y-6">
                  {sec.questions.map((q, i) => (
                    <QuestionField key={q.id} n={i + 1} q={q} portal={sec.portal} value={answers[q.id]} onChange={(v) => setAnswer(sec.portal, q, v)} />
                  ))}
                </div>
              </div>
            );
          })()
        )}

        {error && <p className="mt-5 rounded-lg bg-red-soft px-3 py-2 text-sm text-red">{error}</p>}
        <div className="mt-6 flex items-center justify-between gap-3">
          <Button variant="outline" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0 || state === "sending"}>
            <ArrowLeft className="h-4 w-4" /> Back
          </Button>
          <Button onClick={() => void next()} disabled={state === "sending"}>
            {last ? (
              <>
                <Send className="h-4 w-4" /> {state === "sending" ? "Sending…" : "Send answers"}
              </>
            ) : (
              <>
                Next <ArrowRight className="h-4 w-4" />
              </>
            )}
          </Button>
        </div>
      </div>
      <p className="mt-3 text-center text-[11px] text-muted">
        {survey.anonymous ? "Anonymous: your name and e-mail are not asked for. " : ""}Your answers are kept in this browser until you send them.
      </p>
    </div>
  );
}

function About({
  survey,
  departments,
  r,
  invited,
  fromHr,
  ownerPortals,
  onChange,
}: {
  survey: SurveyDef;
  departments: string[];
  r: Respondent;
  invited: boolean;
  fromHr: SurveyPrefill | null;
  ownerPortals: string[];
  onChange: (p: Partial<Respondent>) => void;
}) {
  const label = "mb-1 block text-xs font-medium text-muted";
  const hrDept = !!fromHr?.department;
  const deptChoices = hrDept && !departments.includes(fromHr.department) ? [fromHr.department, ...departments] : departments;
  const many = ownerPortals.length > 1;
  return (
    <div>
      <h2 className="text-base font-semibold text-foreground">About you</h2>
      <p className="mt-1 text-sm text-muted">
        {fromHr ? "Filled in from HRMS. Check the rest and carry on." : "So the results can be shown by department and function."}
      </p>
      {ownerPortals.length > 0 && (
        <div className="mt-4 rounded-lg border border-primary/30 bg-accent px-3 py-2.5 text-sm">
          <p className="font-medium text-primary">
            You are the owner of {many ? "these portals" : "this portal"}, so you rate {many ? "them" : "it"} only:
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {ownerPortals.map((p) => (
              <span key={p} className="rounded-full border border-primary/30 bg-surface px-2.5 py-0.5 text-xs font-medium text-foreground">
                {p}
              </span>
            ))}
          </div>
        </div>
      )}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {!survey.anonymous && (
          <>
            <label>
              <span className={label}>Your name</span>
              <Input value={r.name} maxLength={120} disabled={!!fromHr?.name} onChange={(e) => onChange({ name: e.target.value })} />
              {fromHr?.designation && <span className="mt-1 block text-[11px] text-muted">{fromHr.designation}</span>}
            </label>
            <label>
              <span className={label}>E-mail</span>
              <Input type="email" value={r.email} disabled={invited} maxLength={200} onChange={(e) => onChange({ email: e.target.value })} />
            </label>
          </>
        )}
        <label>
          <span className={label}>
            Department <span className="text-red">*</span>
          </span>
          {deptChoices.length ? (
            <Select value={r.department} disabled={hrDept} onChange={(e) => onChange({ department: e.target.value })}>
              <option value="">Choose…</option>
              {deptChoices.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </Select>
          ) : (
            <Input value={r.department} maxLength={120} disabled={hrDept} onChange={(e) => onChange({ department: e.target.value })} />
          )}
        </label>
        <label>
          <span className={label}>Function / area of work</span>
          <Select value={r.function} onChange={(e) => onChange({ function: e.target.value })}>
            <option value="">Choose…</option>
            {survey.functions.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </Select>
        </label>
        <label>
          <span className={label}>Your role level</span>
          <Select value={r.level} onChange={(e) => onChange({ level: e.target.value })}>
            <option value="">Choose…</option>
            {LEVELS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </Select>
        </label>
        <label>
          <span className={label}>How often do you use the portals?</span>
          <Select value={r.usage} onChange={(e) => onChange({ usage: e.target.value })}>
            <option value="">Choose…</option>
            {USAGE.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </Select>
        </label>
      </div>
    </div>
  );
}

function QuestionField({
  n,
  q,
  portal,
  value,
  onChange,
}: {
  n: number;
  q: SurveyQuestion;
  portal?: string;
  value: AnswerValue | undefined;
  onChange: (v: AnswerValue | undefined) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-foreground">
        <span className="mr-1 text-muted">{n}.</span>
        {questionText(q, portal)}
        {q.required && <span className="text-red"> *</span>}
      </legend>
      {q.help && <p className="mt-0.5 text-xs text-muted">{q.help}</p>}
      <div className="mt-2">
        {q.type === "rating" ? (
          <div className="flex flex-wrap gap-1.5">
            {[1, 2, 3, 4, 5].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onChange(value === s ? undefined : s)}
                aria-pressed={value === s}
                className={cn(
                  "flex w-[4.5rem] flex-col items-center rounded-lg border py-1.5 text-base font-bold",
                  value === s ? "border-primary bg-primary text-white" : "border-border text-foreground hover:border-primary/40",
                )}
              >
                {s}
                <span className={cn("text-[10px] font-medium", value === s ? "text-white/90" : "text-muted")}>{SCORE[s]}</span>
              </button>
            ))}
          </div>
        ) : q.type === "hours" ? (
          <div className="flex items-center gap-2">
            <Input
              type="number"
              min={0}
              max={MAX_HOURS}
              step={0.5}
              value={typeof value === "number" ? value : ""}
              onChange={(e) => onChange(e.target.value === "" ? undefined : Math.max(0, Math.min(MAX_HOURS, Number(e.target.value))))}
              className="w-28 text-right"
              aria-label="Hours per week"
            />
            <span className="text-sm text-muted">hours a week</span>
          </div>
        ) : q.type === "choice" ? (
          <div className="flex flex-wrap gap-1.5">
            {(q.options ?? []).map((o) => {
              const list = Array.isArray(value) ? value : [];
              const on = list.includes(o);
              return (
                <button
                  key={o}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    const next = on ? list.filter((x) => x !== o) : [...list, o];
                    onChange(next.length ? next : undefined);
                  }}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs",
                    on ? "border-primary bg-accent font-medium text-primary" : "border-border text-muted hover:border-primary/40",
                  )}
                >
                  {o}
                </button>
              );
            })}
          </div>
        ) : (
          <Textarea rows={3} maxLength={2000} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || undefined)} />
        )}
      </div>
    </fieldset>
  );
}
