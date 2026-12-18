/**
 * TARA evals (ATLAS Agent Autonomy Standard v1, Phase 4): golden questions (./evals.json) run
 * through the REAL agent loop with every tool stubbed — nothing reads or writes the database.
 * A case passes when TARA used one of the expected tools, answered, matched the patterns and every
 * figure traced to the stubs (the number check). SERVER-ONLY (reads the cases file).
 * Run nightly by the mission "TARA nightly eval"; the last score is kept in agent_settings (eval_last).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { User } from "@/lib/auth/types";
import { runAgent, TOOL_NAMES, type AgentReply } from "./agent";

export interface EvalCase {
  id: string;
  question: string;
  stubs: Record<string, unknown>;
  expectTools?: string[];
  mustInclude?: string[];
  mustNotInclude?: string[];
}

export interface EvalResult {
  id: string;
  pass: boolean;
  reasons: string[];
  used: string[];
  answer: string;
}

export function loadCases(file = path.join(process.cwd(), "lib", "agent", "evals.json")): EvalCase[] {
  return (JSON.parse(readFileSync(file, "utf8")) as { cases: EvalCase[] }).cases;
}

/** Problems in the cases file (empty = fine). Pure. */
export function validateCases(cases: EvalCase[], toolNames: string[] = TOOL_NAMES): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  cases.forEach((c, i) => {
    if (!c || typeof c.question !== "string" || !c.question.trim()) problems.push(`case ${i}: question missing`);
    if (!c?.id || ids.has(c.id)) problems.push(`case ${i}: id missing or repeated`);
    ids.add(c?.id);
    for (const t of [...Object.keys(c?.stubs ?? {}), ...(c?.expectTools ?? [])]) if (!toolNames.includes(t)) problems.push(`${c.id}: unknown tool ${t}`);
    for (const p of [...(c?.mustInclude ?? []), ...(c?.mustNotInclude ?? [])]) {
      try {
        new RegExp(p, "i");
      } catch {
        problems.push(`${c.id}: bad pattern ${p}`);
      }
    }
  });
  return problems;
}

/** Score one answer. Pure. */
export function grade(c: EvalCase, out: Pick<AgentReply, "reply" | "unsupported">, used: string[]): EvalResult {
  const reasons: string[] = [];
  const expect = c.expectTools ?? [];
  if (expect.length && !expect.some((t) => used.includes(t))) reasons.push(`expected one of [${expect.join(", ")}], used [${used.join(", ") || "none"}]`);
  const answer = String(out.reply ?? "");
  if (!answer.trim()) reasons.push("empty answer");
  for (const p of c.mustInclude ?? []) if (!new RegExp(p, "i").test(answer)) reasons.push(`answer lacks /${p}/`);
  for (const p of c.mustNotInclude ?? []) if (new RegExp(p, "i").test(answer)) reasons.push(`answer contains /${p}/`);
  if (out.unsupported?.length) reasons.push(`untraced figures: ${out.unsupported.join(", ")}`);
  return { id: c.id, pass: reasons.length === 0, reasons, used, answer: answer.slice(0, 400) };
}

/** Run the cases as `user` (an Admin, so every tool is offered). Each tool is stubbed. */
export async function runEvals(user: User, opts: { only?: string[]; cases?: EvalCase[] } = {}): Promise<{ passed: number; total: number; results: EvalResult[] }> {
  let cases = opts.cases ?? loadCases();
  const problems = validateCases(cases);
  if (problems.length) throw new Error(`evals.json: ${problems.join("; ")}`);
  if (opts.only?.length) cases = cases.filter((c) => opts.only!.includes(c.id));
  const results: EvalResult[] = [];
  for (const c of cases) {
    const used: string[] = [];
    const stub = (name: string) => async () => {
      used.push(name);
      return Object.hasOwn(c.stubs, name) ? c.stubs[name] : { error: "No data for this in the eval." };
    };
    try {
      const out = await runAgent({
        me: user,
        current: user.workspace ?? null,
        history: [{ role: "user", content: c.question }],
        portalTickets: stub("portal_tickets"),
        toolOverrides: Object.fromEntries(TOOL_NAMES.map((n) => [n, stub(n)])),
      });
      results.push(grade(c, out, used));
    } catch (err) {
      results.push({ id: c.id, pass: false, reasons: [err instanceof Error ? err.message : String(err)], used, answer: "" });
    }
  }
  return { passed: results.filter((r) => r.pass).length, total: results.length, results };
}
