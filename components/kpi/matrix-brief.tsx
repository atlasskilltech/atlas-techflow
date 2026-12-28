"use client";

/**
 * TARA's brief on the KPI numbers: the team card on the Productivity Matrix, and one person's
 * card on their Scorecard and in the matrix drill-down. Without an AI answer the rule-based
 * next step (lib/kpi/insights.ts) is shown, so the advice is never blank.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import type { BriefView } from "@/lib/kpi/insights-store";
import type { MemberBrief, NextStep } from "@/lib/kpi/insights";
import { AGENT_AVATAR, AGENT_NAME } from "@/lib/agent/persona";
import { fmtDateTime, istDay } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";

export interface BriefState {
  view: BriefView | null;
  busy: boolean;
  error: string;
  /** Write it again from the current numbers. */
  refresh: () => void;
}

interface Loaded {
  key: string;
  view: BriefView | null;
  error: string;
}

async function call(url: string, init?: RequestInit): Promise<BriefView> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const data = (await res.json().catch(() => ({}))) as BriefView & { error?: string };
  if (!res.ok) throw new Error(data.error || "Could not load the brief.");
  return data;
}

/**
 * The saved brief of a period. With `auto` it is written by itself, at most once per visit,
 * when there is none yet or the numbers moved since an earlier day.
 */
export function useBrief(workspace: string, start: string, end: string, auto: boolean): BriefState {
  const key = `${workspace}|${start}|${end}`;
  const url = `/api/workspace/${encodeURIComponent(workspace)}/insights`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const autoDone = useRef(false);
  const current = useRef(key);
  useEffect(() => {
    current.current = key;
  }, [key]);

  const write = useCallback(
    async (force: boolean) => {
      setWriting(key);
      try {
        const view = await call(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ start, end, force }),
        });
        if (current.current === key) setLoaded({ key, view, error: "" });
      } catch (err) {
        const error = err instanceof Error ? err.message : "Could not prepare the brief.";
        if (current.current === key) setLoaded((prev) => ({ key, view: prev?.key === key ? prev.view : null, error }));
      } finally {
        setWriting((w) => (w === key ? null : w));
      }
    },
    [key, url, start, end],
  );

  useEffect(() => {
    let live = true;
    call(`${url}?start=${start}&end=${end}`)
      .then((view) => {
        if (!live) return;
        setLoaded({ key, view, error: "" });
        const old = !view.brief || (view.stale && istDay(view.brief.at) < istDay());
        if (auto && view.ai && old && !autoDone.current) {
          autoDone.current = true;
          void write(false);
        }
      })
      .catch((err: unknown) => {
        if (live) setLoaded({ key, view: null, error: err instanceof Error ? err.message : "Could not load the brief." });
      });
    return () => {
      live = false;
    };
  }, [key, url, start, end, auto, write]);

  const mine = loaded?.key === key ? loaded : null;
  return { view: mine?.view ?? null, busy: writing === key, error: mine?.error ?? "", refresh: () => void write(true) };
}

function Shell({ title, state, canRefresh, children }: { title: string; state: BriefState; canRefresh: boolean; children: ReactNode }) {
  const { view, busy, error } = state;
  const brief = view?.brief;
  return (
    <Card className="mb-4 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={AGENT_AVATAR} alt="" className="h-7 w-7 shrink-0 rounded-full" />
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-foreground">{title}</h3>
            <p className="text-[11px] text-muted">
              {brief
                ? `Written ${fmtDateTime(brief.at)}${view?.stale ? " · the numbers have changed since" : ""}`
                : view && !view.ai
                  ? "From the numbers only: the AI key is not set on the server"
                  : "From the numbers in this period"}
            </p>
          </div>
        </div>
        {busy ? (
          <span className="inline-flex items-center gap-2 text-xs text-muted" role="status">
            <Spinner className="h-4 w-4" /> Reading the numbers…
          </span>
        ) : canRefresh && view?.ai ? (
          <Button variant="outline" size="sm" onClick={state.refresh}>
            <RefreshCw className="h-3.5 w-3.5" /> {brief ? "Update" : `Ask ${AGENT_NAME}`}
          </Button>
        ) : null}
      </div>
      <div className="px-4 py-3 text-sm">
        {children}
        {error ? <p className="mt-2 text-xs text-red">{error}</p> : null}
      </div>
    </Card>
  );
}

function Points({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="mb-1 text-xs font-semibold text-muted">{title}</p>
      <ul className="list-disc space-y-1 pl-4 text-foreground marker:text-muted">
        {items.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

/** The whole team. `fallback` = what the numbers alone say. */
export function TeamBriefCard({ state, fallback }: { state: BriefState; fallback: string[] }) {
  const team = state.view?.brief?.team;
  return (
    <Shell title={`${AGENT_NAME}'s brief on the team`} state={state} canRefresh>
      {team ? (
        <>
          {team.headline ? <p className="mb-3 max-w-4xl font-medium text-foreground">{team.headline}</p> : null}
          <div className="grid gap-4 lg:grid-cols-3">
            <Points title="Do next" items={team.actions} />
            <Points title="Watch" items={team.risks} />
            <Points title="Going well" items={team.strengths} />
          </div>
        </>
      ) : (
        <Points title="What the numbers say" items={fallback} />
      )}
    </Shell>
  );
}

/** One person's advice, without a frame (the drill-down pop-up). */
export function MemberAdvice({ brief, step }: { brief: MemberBrief | undefined; step: NextStep }) {
  return (
    <div className="space-y-2">
      {brief?.summary ? <p className="text-foreground">{brief.summary}</p> : null}
      <p className="font-medium text-foreground">{brief?.nextStep || step.text}</p>
      {brief?.actions.length ? <Points title="Also" items={brief.actions} /> : null}
    </div>
  );
}

export function MemberBriefCard({ name, state, memberId, step, canRefresh }: { name: string; state: BriefState; memberId: string; step: NextStep; canRefresh: boolean }) {
  return (
    <Shell title={`${AGENT_NAME}'s advice for ${name}`} state={state} canRefresh={canRefresh}>
      <MemberAdvice brief={state.view?.brief?.members[memberId]} step={step} />
    </Shell>
  );
}
