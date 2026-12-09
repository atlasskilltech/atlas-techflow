"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type {
  ConfigState,
  LogRecord,
  Member,
  PeriodState,
  Review,
  ScorecardState,
  WorkspaceConfig,
  WorkspaceState,
} from "@/lib/types";
import { repository } from "@/lib/repo/local";
import { buildSeedState, fetchSeed } from "@/lib/seed/seed";
import { uid } from "@/lib/utils";

interface Store {
  config: WorkspaceConfig;
  state: WorkspaceState;
  now: Date;
  addRecord: (logKey: string, rec: Partial<LogRecord>) => LogRecord;
  updateRecord: (logKey: string, id: string, patch: Partial<LogRecord>) => void;
  deleteRecord: (logKey: string, id: string) => void;
  importRecords: (logKey: string, recs: Partial<LogRecord>[]) => number;
  addMember: (m: Omit<Member, "id">) => void;
  updateMember: (id: string, patch: Partial<Member>) => void;
  deleteMember: (id: string) => void;
  updateConfig: (patch: Partial<ConfigState>) => void;
  setPeriod: (p: PeriodState) => void;
  setScorecard: (patch: Partial<ScorecardState>) => void;
  setTrendFirstMonth: (m: string) => void;
  saveReview: (r: Omit<Review, "id" | "updatedAt"> & { id?: string }) => void;
  getReview: (memberId: string, start: string, end: string) => Review | undefined;
  resetDemo: () => Promise<void>;
}

const WorkspaceStoreContext = createContext<Store | null>(null);

function LoadingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-3">
        <span className="inline-block h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        <p className="text-sm text-muted">Loading workspace…</p>
      </div>
    </div>
  );
}

export function WorkspaceStoreProvider({
  config,
  children,
}: {
  config: WorkspaceConfig;
  children: ReactNode;
}) {
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [now] = useState(() => new Date());

  useEffect(() => {
    let active = true;
    (async () => {
      const existing = await repository.load(config.id);
      if (existing) {
        if (active) setState(existing);
        return;
      }
      const raw = await fetchSeed(config.id);
      const seeded = buildSeedState(config, raw);
      await repository.save(config.id, seeded);
      if (active) setState(seeded);
    })();
    return () => {
      active = false;
    };
  }, [config]);

  const mutate = useCallback(
    (producer: (prev: WorkspaceState) => WorkspaceState) => {
      setState((prev) => {
        if (!prev) return prev;
        const next = producer(prev);
        void repository.save(config.id, next);
        return next;
      });
    },
    [config.id],
  );

  const api = useMemo<Store | null>(() => {
    if (!state) return null;

    const addRecord: Store["addRecord"] = (logKey, rec) => {
      const created: LogRecord = { id: uid(logKey), source: "manual", ...rec } as LogRecord;
      mutate((prev) => ({
        ...prev,
        records: { ...prev.records, [logKey]: [created, ...(prev.records[logKey] ?? [])] },
      }));
      return created;
    };

    const updateRecord: Store["updateRecord"] = (logKey, id, patch) =>
      mutate((prev) => ({
        ...prev,
        records: {
          ...prev.records,
          [logKey]: (prev.records[logKey] ?? []).map((r) => (r.id === id ? { ...r, ...patch } : r)),
        },
      }));

    const deleteRecord: Store["deleteRecord"] = (logKey, id) =>
      mutate((prev) => ({
        ...prev,
        records: { ...prev.records, [logKey]: (prev.records[logKey] ?? []).filter((r) => r.id !== id) },
      }));

    const importRecords: Store["importRecords"] = (logKey, recs) => {
      const created = recs.map((rec) => ({ id: uid(logKey), source: "manual", ...rec }) as LogRecord);
      mutate((prev) => ({
        ...prev,
        records: { ...prev.records, [logKey]: [...created, ...(prev.records[logKey] ?? [])] },
      }));
      return created.length;
    };

    const addMember: Store["addMember"] = (m) =>
      mutate((prev) => ({ ...prev, roster: [...prev.roster, { id: uid("m"), ...m }] }));

    const updateMember: Store["updateMember"] = (id, patch) =>
      mutate((prev) => ({ ...prev, roster: prev.roster.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));

    const deleteMember: Store["deleteMember"] = (id) =>
      mutate((prev) => ({ ...prev, roster: prev.roster.filter((m) => m.id !== id) }));

    const updateConfig: Store["updateConfig"] = (patch) =>
      mutate((prev) => ({ ...prev, config: { ...prev.config, ...patch } }));

    const setPeriod: Store["setPeriod"] = (p) => mutate((prev) => ({ ...prev, period: p }));

    const setScorecard: Store["setScorecard"] = (patch) =>
      mutate((prev) => ({ ...prev, scorecard: { ...prev.scorecard, ...patch } }));

    const setTrendFirstMonth: Store["setTrendFirstMonth"] = (m) =>
      mutate((prev) => ({ ...prev, trendFirstMonth: m }));

    const saveReview: Store["saveReview"] = (r) =>
      mutate((prev) => {
        const existingIdx = prev.reviews.findIndex(
          (x) => x.memberId === r.memberId && x.periodStart === r.periodStart && x.periodEnd === r.periodEnd,
        );
        const review: Review = {
          id: r.id ?? (existingIdx >= 0 ? prev.reviews[existingIdx].id : uid("rev")),
          memberId: r.memberId,
          periodStart: r.periodStart,
          periodEnd: r.periodEnd,
          strengths: r.strengths,
          improve: r.improve,
          actions: r.actions,
          focus: r.focus,
          comments: r.comments,
          reviewer: r.reviewer,
          updatedAt: new Date().toISOString(),
        };
        const reviews = [...prev.reviews];
        if (existingIdx >= 0) reviews[existingIdx] = review;
        else reviews.push(review);
        return { ...prev, reviews };
      });

    const getReview: Store["getReview"] = (memberId, start, end) =>
      state.reviews.find((x) => x.memberId === memberId && x.periodStart === start && x.periodEnd === end);

    const resetDemo: Store["resetDemo"] = async () => {
      await repository.clear(config.id);
      const raw = await fetchSeed(config.id);
      const seeded = buildSeedState(config, raw);
      await repository.save(config.id, seeded);
      setState(seeded);
    };

    return {
      config,
      state,
      now,
      addRecord,
      updateRecord,
      deleteRecord,
      importRecords,
      addMember,
      updateMember,
      deleteMember,
      updateConfig,
      setPeriod,
      setScorecard,
      setTrendFirstMonth,
      saveReview,
      getReview,
      resetDemo,
    };
  }, [state, config, now, mutate]);

  if (!api) return <LoadingScreen />;

  return <WorkspaceStoreContext.Provider value={api}>{children}</WorkspaceStoreContext.Provider>;
}

export function useWorkspace(): Store {
  const ctx = useContext(WorkspaceStoreContext);
  if (!ctx) throw new Error("useWorkspace must be used within WorkspaceStoreProvider");
  return ctx;
}
