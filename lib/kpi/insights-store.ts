/**
 * TARA's brief on the Productivity Matrix: computed from the database, written by the AI,
 * kept per team type and period (agent_settings_techtrack). SERVER-ONLY.
 *
 * One AI call covers the team and every member, for a manager. A Standard User gets their own
 * entry only: from that brief, or from a call that carries only their own numbers.
 */
import { AiError, aiKey, aiModel, completeJson } from "@/lib/agent/openai";
import { getSetting, putSetting } from "@/lib/agent/settings-store";
import { shortHash } from "@/lib/agent/proposal-wire";
import { loadWorkspace } from "@/lib/db/workspace";
import { defaultConfigState } from "@/lib/seed/defaults";
import type { WorkspaceConfig } from "@/lib/types";
import { istClock } from "@/lib/utils";
import { periodFromState } from "./engine";
import { briefPrompt, buildFacts, normalizeBrief, type BuiltFacts, type MatrixBrief } from "./insights";
import { withKpiSettings } from "./settings";

export interface SavedBrief extends MatrixBrief {
  at: string;
  by: string;
  /** Hash of the facts it was written from: a different one now = the numbers moved. */
  fingerprint: string;
}

export interface BriefView {
  brief: SavedBrief | null;
  /** The numbers changed since it was written. */
  stale: boolean;
  /** An AI key is set on the server. */
  ai: boolean;
}

export interface PeriodKey {
  start: string;
  end: string;
}

/** Every saved brief of a team type starts with this (cleared with the workspace). */
export const briefPrefix = (workspace: string) => `matrix_ai:${shortHash(workspace)}:`;
const keyOf = (workspace: string, p: PeriodKey, memberId?: string) =>
  `${briefPrefix(workspace)}${p.start}:${p.end}${memberId ? `:${shortHash(memberId)}` : ""}`;

const fingerprintOf = (b: BuiltFacts) => shortHash(JSON.stringify([b.facts, [...b.people.values()].map((p) => p.id)]));

async function factsFor(base: WorkspaceConfig, p: PeriodKey, memberId?: string): Promise<BuiltFacts | null> {
  const state = await loadWorkspace(base.id);
  if (!state) return null;
  const d = defaultConfigState(base); // the same defaults the pages apply
  state.config = {
    ...d,
    ...state.config,
    targets: { ...d.targets, ...state.config?.targets },
    weights: { ...d.weights, ...state.config?.weights },
  };
  return buildFacts(withKpiSettings(base, state.config), state, periodFromState(p.start, p.end), p, istClock(), memberId);
}

/** One person's part only: what a Standard User may see. */
function onlyMember(b: SavedBrief, memberId: string): SavedBrief | null {
  const mine = b.members[memberId];
  return mine ? { ...b, team: null, members: { [memberId]: mine } } : null;
}

/** The saved brief. `memberId` set = this person's part only. */
export async function readBrief(base: WorkspaceConfig, p: PeriodKey, memberId?: string): Promise<BriefView> {
  const ai = !!aiKey();
  const shared = await getSetting<SavedBrief>(keyOf(base.id, p));
  let brief = shared && memberId ? onlyMember(shared, memberId) : shared;
  let scope: string | undefined;
  if (memberId) {
    const own = await getSetting<SavedBrief>(keyOf(base.id, p, memberId));
    if (own && (!brief || own.at > brief.at)) {
      brief = own;
      scope = memberId;
    }
  }
  if (!brief) return { brief: null, stale: false, ai };
  const now = await factsFor(base, p, scope);
  return { brief, stale: !!now && fingerprintOf(now) !== brief.fingerprint, ai };
}

/** Write a new brief. Returns the saved one when the numbers have not changed, unless `force`. */
export async function writeBrief(base: WorkspaceConfig, p: PeriodKey, by: string, opts: { memberId?: string; force?: boolean } = {}): Promise<BriefView> {
  const { memberId, force } = opts;
  if (!force) {
    const saved = await readBrief(base, p, memberId);
    if (saved.brief && !saved.stale) return saved;
  }
  const built = await factsFor(base, p, memberId);
  if (!built || !built.facts.members.length) return { brief: null, stale: false, ai: !!aiKey() };
  const { system, user } = briefPrompt(built.facts);
  const raw = await completeJson(
    [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    55_000,
  );
  const brief: SavedBrief = { ...normalizeBrief(raw, built), at: new Date().toISOString(), by, fingerprint: fingerprintOf(built) };
  if (!brief.team && !Object.keys(brief.members).length) throw new AiError("The AI's answer could not be checked against the numbers. Try again.", 502);
  await putSetting(keyOf(base.id, p, memberId), brief, by);
  console.log(`[matrix:brief:${base.id}] ${built.facts.members.length} member(s), ${aiModel()}`);
  return { brief, stale: false, ai: true };
}
