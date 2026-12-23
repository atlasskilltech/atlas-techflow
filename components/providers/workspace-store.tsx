"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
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
import { repository, type WorkspaceOp } from "@/lib/repo";
import { ownerFieldOf } from "@/lib/repo/ops";
import { employeeAssignees } from "@/lib/log/owners";
import { emptyState } from "@/lib/seed/seed";
import { can } from "@/lib/auth";
import { istClock, uid } from "@/lib/utils";
import { withKpiSettings } from "@/lib/kpi/settings";
import { useAuth } from "@/components/providers/auth";
import { useToast } from "@/components/ui/toast";

interface Store {
  /** The team type with the KPIs renamed / added on KPI Targets & Settings (what every view shows). */
  config: WorkspaceConfig;
  /** The team type as defined, before those KPI changes. */
  baseConfig: WorkspaceConfig;
  state: WorkspaceState;
  now: Date;
  /** The roster entry linked to the signed-in user's email (null if not on the roster). */
  myMember: Member | null;
  /** `attachmentIds`: files uploaded with the form, joined to the entry when it is saved. */
  addRecord: (logKey: string, rec: Partial<LogRecord>, attachmentIds?: string[]) => LogRecord;
  updateRecord: (logKey: string, id: string, patch: Partial<LogRecord>, attachmentIds?: string[]) => void;
  deleteRecord: (logKey: string, id: string) => void;
  importRecords: (logKey: string, recs: Partial<LogRecord>[]) => number;
  addMember: (m: Omit<Member, "id">) => void;
  updateMember: (id: string, patch: Partial<Member>) => Promise<boolean> | void;
  deleteMember: (id: string) => void;
  /** Set the roster sequence (KPI views list members in this order). */
  reorderMembers: (ids: string[]) => void;
  /** Saves a config change; resolves true once the server has it (false + an error toast if not). */
  updateConfig: (patch: Partial<ConfigState>) => Promise<boolean>;
  setPeriod: (p: PeriodState) => void;
  setScorecard: (patch: Partial<ScorecardState>) => void;
  setTrendFirstMonth: (m: string) => void;
  saveReview: (r: Omit<Review, "id" | "updatedAt"> & { id?: string }) => void;
  getReview: (memberId: string, start: string, end: string) => Review | undefined;
  /** Admin: delete every entry, roster member and review in this workspace. */
  resetDemo: () => Promise<void>;
  /** Re-read the workspace from the server (picks up other people's entries). */
  reload: () => Promise<void>;
}

const WorkspaceStoreContext = createContext<Store | null>(null);

/** Changes still on their way to the server, per workspace. */
const pendingOps: Record<string, number> = {};

function LoadingScreen({ error, onRetry }: { error?: string; onRetry?: () => void }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-3 text-center">
        {error ? (
          <>
            <p className="text-sm text-foreground">{error}</p>
            <button onClick={onRetry} className="text-sm font-medium text-primary hover:underline">
              Try again
            </button>
          </>
        ) : (
          <>
            <span className="inline-block h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            <p className="text-sm text-muted">Loading…</p>
          </>
        )}
      </div>
    </div>
  );
}

/** Period / scorecard / trend pickers are per person, so they live in this browser only. */
type ViewState = Pick<WorkspaceState, "period" | "scorecard" | "trendFirstMonth">;
const viewKey = (ws: string) => `atlas-techflow:view:${ws}`;

function readView(ws: string): Partial<ViewState> {
  try {
    return JSON.parse(window.localStorage.getItem(viewKey(ws)) ?? "{}") as Partial<ViewState>;
  } catch {
    return {};
  }
}

function writeView(ws: string, s: WorkspaceState) {
  try {
    const v: ViewState = { period: s.period, scorecard: s.scorecard, trendFirstMonth: s.trendFirstMonth };
    window.localStorage.setItem(viewKey(ws), JSON.stringify(v));
  } catch {
    /* storage full / disabled: the pickers just won't be remembered */
  }
}

export function WorkspaceStoreProvider({
  config,
  children,
}: {
  config: WorkspaceConfig;
  children: ReactNode;
}) {
  const { user } = useAuth();
  const toast = useToast();
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [loadError, setLoadError] = useState("");
  const [now] = useState(() => istClock());

  /** Fetch from the server, keeping this person's own pickers. */
  const fetchState = useCallback(async (): Promise<WorkspaceState> => {
    let server = await repository.load(config.id);
    if (!server) {
      server = emptyState(config);
      await repository.apply(config.id, { op: "init", state: server });
    }
    const base = emptyState(config);
    return {
      ...server,
      records: { ...base.records, ...server.records },
      // Defaults first, so KPIs / dropdowns added later (Team Type Builder) still have values.
      config: {
        ...base.config,
        ...server.config,
        targets: { ...base.config.targets, ...server.config?.targets },
        weights: { ...base.config.weights, ...server.config?.weights },
        lists: { ...base.config.lists, ...server.config?.lists },
      },
      period: server.period?.start ? server.period : base.period,
      scorecard: server.scorecard ?? base.scorecard,
      trendFirstMonth: server.trendFirstMonth || base.trendFirstMonth,
      ...readView(config.id),
    };
  }, [config]);

  const reload = useCallback(async () => {
    try {
      const next = await fetchState();
      setLoadError("");
      // Don't overwrite optimistic changes that are still on their way.
      if (!pendingOps[config.id]) setState(next);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load data.");
    }
  }, [fetchState, config.id]);

  useEffect(() => {
    // Initial load; setState runs only after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload]);

  // Pick up other people's entries when the tab comes back into focus.
  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState === "visible") void reload();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [reload]);

  /** Apply a change locally right away, then send it; on failure, show why and resync. */
  const commit = useCallback(
    (producer: (prev: WorkspaceState) => WorkspaceState, op: WorkspaceOp) => {
      setState((prev) => (prev ? producer(prev) : prev));
      pendingOps[config.id] = (pendingOps[config.id] ?? 0) + 1;
      return repository
        .apply(config.id, op)
        .then(() => true)
        .catch((err: unknown) => {
          toast.error(err instanceof Error ? err.message : "Could not save your change.");
          return false;
        })
        .finally(() => {
          pendingOps[config.id] -= 1;
          if (!pendingOps[config.id]) void reload();
        });
    },
    [config.id, reload, toast],
  );

  /** View-only changes (period pickers etc.): local to this browser. */
  const setView = useCallback(
    (producer: (prev: WorkspaceState) => WorkspaceState) => {
      setState((prev) => {
        if (!prev) return prev;
        const next = producer(prev);
        writeView(config.id, next);
        return next;
      });
    },
    [config.id],
  );

  const myMember = useMemo(() => {
    const email = user?.email?.toLowerCase();
    if (!email || !state) return null;
    return state.roster.find((m) => (m.email ?? "").toLowerCase() === email) ?? null;
  }, [state, user?.email]);

  const api = useMemo<Store | null>(() => {
    if (!state) return null;
    const isManager = can(user?.role, "editLogs");

    /** Employees log their own work: always on it, may add teammates (server checks the same). */
    const asMine = (logKey: string, rec: Partial<LogRecord>): Partial<LogRecord> => {
      const field = ownerFieldOf(config, logKey);
      if (isManager || !field || !myMember) return rec;
      const multiple = !!config.logs.find((l) => l.key === logKey)?.fields.find((f) => f.key === field)?.multiple;
      return { ...rec, [field]: employeeAssignees(rec[field], myMember.name, state.roster.map((m) => m.name), multiple) };
    };

    const addRecord: Store["addRecord"] = (logKey, rec, attachmentIds) => {
      const created = { source: "manual", ...asMine(logKey, rec), id: uid(logKey) } as LogRecord;
      commit(
        (prev) => ({ ...prev, records: { ...prev.records, [logKey]: [created, ...(prev.records[logKey] ?? [])] } }),
        { op: "record.add", logKey, record: created, ...(attachmentIds?.length ? { attachmentIds } : {}) },
      );
      return created;
    };

    const updateRecord: Store["updateRecord"] = (logKey, id, patch, attachmentIds) => {
      // employees may change who an entry is assigned to, but stay on it (the server checks the same)
      const field = ownerFieldOf(config, logKey);
      const clean = field && field in patch ? asMine(logKey, patch) : { ...patch };
      commit(
        (prev) => ({
          ...prev,
          records: {
            ...prev.records,
            [logKey]: (prev.records[logKey] ?? []).map((r) => (r.id === id ? ({ ...r, ...clean } as LogRecord) : r)),
          },
        }),
        { op: "record.update", id, patch: clean, ...(attachmentIds?.length ? { attachmentIds } : {}) },
      );
    };

    const deleteRecord: Store["deleteRecord"] = (logKey, id) =>
      commit(
        (prev) => ({
          ...prev,
          records: { ...prev.records, [logKey]: (prev.records[logKey] ?? []).filter((r) => r.id !== id) },
        }),
        { op: "record.delete", id },
      );

    const importRecords: Store["importRecords"] = (logKey, recs) => {
      const created = recs.map((rec) => ({ source: "manual", ...rec, id: uid(logKey) }) as LogRecord);
      commit(
        (prev) => ({ ...prev, records: { ...prev.records, [logKey]: [...created, ...(prev.records[logKey] ?? [])] } }),
        { op: "record.import", logKey, records: created },
      );
      return created.length;
    };

    const addMember: Store["addMember"] = (m) => {
      const member: Member = { ...m, id: uid("m") };
      commit((prev) => ({ ...prev, roster: [...prev.roster, member] }), { op: "member.add", member });
    };

    const updateMember: Store["updateMember"] = (id, patch) =>
      commit(
        (prev) => ({ ...prev, roster: prev.roster.map((m) => (m.id === id ? { ...m, ...patch } : m)) }),
        { op: "member.update", id, patch },
      );

    const deleteMember: Store["deleteMember"] = (id) =>
      commit((prev) => ({ ...prev, roster: prev.roster.filter((m) => m.id !== id) }), { op: "member.delete", id });

    const reorderMembers: Store["reorderMembers"] = (ids) =>
      commit(
        (prev) => {
          const pos = new Map(ids.map((x, i) => [x, i]));
          const roster = prev.roster
            .map((m) => (pos.has(m.id) ? { ...m, sortOrder: pos.get(m.id) } : m))
            .sort((a, b) => (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER));
          return { ...prev, roster };
        },
        { op: "member.reorder", ids },
      );

    const updateConfig: Store["updateConfig"] = (patch) =>
      commit((prev) => ({ ...prev, config: { ...prev.config, ...patch } }), { op: "config.patch", patch });

    const setPeriod: Store["setPeriod"] = (p) => setView((prev) => ({ ...prev, period: p }));

    const setScorecard: Store["setScorecard"] = (patch) =>
      setView((prev) => ({ ...prev, scorecard: { ...prev.scorecard, ...patch } }));

    const setTrendFirstMonth: Store["setTrendFirstMonth"] = (m) => setView((prev) => ({ ...prev, trendFirstMonth: m }));

    const saveReview: Store["saveReview"] = (r) => {
      const existing = state.reviews.find(
        (x) => x.memberId === r.memberId && x.periodStart === r.periodStart && x.periodEnd === r.periodEnd,
      );
      const review: Review = {
        id: r.id ?? existing?.id ?? uid("rev"),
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
      commit(
        (prev) => {
          const reviews = prev.reviews.filter((x) => x.id !== review.id);
          reviews.push(review);
          return { ...prev, reviews };
        },
        { op: "review.save", review },
      );
    };

    const getReview: Store["getReview"] = (memberId, start, end) =>
      state.reviews.find((x) => x.memberId === memberId && x.periodStart === start && x.periodEnd === end);

    const resetDemo: Store["resetDemo"] = async () => {
      try {
        await repository.clear(config.id);
        window.localStorage.removeItem(viewKey(config.id));
        const fresh = emptyState(config);
        await repository.apply(config.id, { op: "init", state: fresh });
        setState(fresh);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not clear the data.");
      }
    };

    return {
      config: withKpiSettings(config, state.config),
      baseConfig: config,
      state,
      now,
      myMember,
      addRecord,
      updateRecord,
      deleteRecord,
      importRecords,
      addMember,
      updateMember,
      deleteMember,
      reorderMembers,
      updateConfig,
      setPeriod,
      setScorecard,
      setTrendFirstMonth,
      saveReview,
      getReview,
      resetDemo,
      reload,
    };
  }, [state, config, now, myMember, user?.role, commit, setView, toast, reload]);

  if (!api) return <LoadingScreen error={loadError || undefined} onRetry={() => void reload()} />;

  return <WorkspaceStoreContext.Provider value={api}>{children}</WorkspaceStoreContext.Provider>;
}

export function useWorkspace(): Store {
  const ctx = useContext(WorkspaceStoreContext);
  if (!ctx) throw new Error("useWorkspace must be used within WorkspaceStoreProvider");
  return ctx;
}
