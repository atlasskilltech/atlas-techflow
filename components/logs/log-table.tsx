"use client";

import { pageNumbers } from "@/lib/ui/page-numbers";
import { useEffect, useRef, useState } from "react";
import { linksOf } from "@/lib/portalsync/map";
import { OPEN_RECORD_EVENT, type OpenRecordDetail } from "@/components/layout/right-rail";
import { ArrowUpDown, BarChart3, Copy, Download, Paperclip, Pencil, Plus, Trash2, Upload } from "lucide-react";
import type { LogDef, LogRecord, LogValue } from "@/lib/types";
import { useWorkspace } from "@/components/providers/workspace-store";
import { useAuth } from "@/components/providers/auth";
import { AttachmentList } from "./attachments";
import { PortalDetails } from "./portal-links";
import { can } from "@/lib/auth";
import { deriveFields, isRedRow, storyPointDefaults } from "@/lib/kpi/derive";
import { cn, fmtDate, fmtDateTime, fmtTime, today, toDate } from "@/lib/utils";
import { timeForDate } from "@/lib/log/created";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SourceTag, StatusTag, TagList, type TagKind } from "@/components/ui/tags";
import { statusLabel } from "@/lib/log/status-label";
import { EmptyState } from "@/components/ui/misc";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { LogEntryForm } from "./log-form";
import { Modal } from "@/components/ui/modal";
import { ActiveFilters, DateRangeFilter, MultiFilter, Segmented, ToggleChip, type ActiveChip } from "@/components/ui/filters";
import { FiltersButton, SearchFilter, pill, pillIdle, pillOn } from "@/components/ui/filter-pills";
import { hasValue, splitMulti } from "@/lib/log/multi";
import {
  BLANK,
  dateFields,
  emptyLogFilters,
  fieldOptions,
  filterableFields,
  filterLog,
  filtersFromQuery,
  hasLogFilterQuery,
  withoutLogFilterQuery,
  logActiveCount,
  matchesLogFilters,
  type LogFilters,
} from "@/lib/log/filter";
import { breakup, groupCounts, groupFieldOf, insights, rowFieldOf, sinceShort } from "@/lib/log/summary";
import { parseStatusLog } from "@/lib/log/status";
import { colorFor, priorityColor, statusColor, TONES, TOTAL_ACCENT, type TagColor } from "@/lib/ui/tag-colors";
import { BreakupTable, InsightTiles, SummaryTiles, type SummaryTile } from "./log-summary";
import { Section } from "@/components/ui/summary";
import { ownerFieldOf } from "@/lib/repo/ops";
import { CsvImport } from "./csv-import";
import { ColumnsMenu } from "./columns-menu";
import { parseColumnPrefs, visibleColumns, type ColumnPrefs } from "@/lib/ui/column-prefs";

const PAGE_SIZE = 15;

function savedLogFilters(log: LogDef, key: string): LogFilters {
  const base = emptyLogFilters(log);
  if (typeof window === "undefined") return base;
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...base, ...(JSON.parse(raw) as Partial<LogFilters>) } : base;
  } catch {
    return base;
  }
}

/** A small per-user, per-log display choice kept on this device (summary shown, rows / cards). */
function useSavedChoice<T extends string>(key: string, initial: T, allowed: readonly T[]): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    if (typeof window === "undefined") return initial;
    try {
      const raw = localStorage.getItem(key) as T | null;
      return raw && allowed.includes(raw) ? raw : initial;
    } catch {
      return initial;
    }
  });
  const set = (next: T) => {
    setV(next);
    try {
      localStorage.setItem(key, next);
    } catch {
      /* private mode: not remembered */
    }
  };
  return [v, set];
}

/** A date / date-time cell as two lines (date, then time), like the CRM's tables. */
function dateParts(field: LogDef["fields"][number], v: LogValue | undefined, rec: LogRecord): [string, string | null] | null {
  if (v === null || v === undefined || v === "") return null;
  const t = field.type === "datetime" ? v : field.type === "date" && field.timeKey ? timeForDate(v, rec[field.timeKey]) : null;
  if (!t || !toDate(t)) return [fmtDate(v), null];
  return [fmtDate(t), fmtTime(t)];
}

function savedColumnPrefs(key: string): ColumnPrefs {
  if (typeof window === "undefined") return parseColumnPrefs(null);
  try {
    return parseColumnPrefs(localStorage.getItem(key));
  } catch {
    return parseColumnPrefs(null);
  }
}

/**
 * How a field's values show as tags: people get an initials dot; status-like,
 * priority and Yes/No fields are coloured by meaning; other dropdowns by value.
 */
function tagKind(field: LogDef["fields"][number]): TagKind | null {
  if (field.type === "yesno") return field.yesIsBad ? "yesBad" : "yes";
  if (field.type !== "select") return null;
  if (field.listKey === "members" || field.hrSource === "people") return "person";
  const list = field.listKey ?? "";
  if (/priority|severity/i.test(list) || /priority|severity/i.test(field.key)) return "priority";
  if (/status|outcome/i.test(list) || field.key === "status" || field.key === "outcome") return "status";
  return "value";
}

function cellText(field: LogDef["fields"][number], v: LogValue | undefined, rec?: LogRecord): string {
  if (v === null || v === undefined || v === "") return "";
  if (field.type === "datetime") return fmtDateTime(v);
  if (field.type === "date") {
    // a date shown with its time (Date created → Created at), when the time is on that same day
    const t = field.timeKey && rec ? timeForDate(v, rec[field.timeKey]) : null;
    return t ? fmtDateTime(t) : fmtDate(v);
  }
  return String(v);
}

function FlagBadge({ v }: { v: LogValue }) {
  if (v === 1) return <Badge tone="green">✓</Badge>;
  if (v === 0) return <Badge tone="red">✗</Badge>;
  return <span className="text-muted">—</span>;
}

function sortValue(field: LogDef["fields"][number] | undefined, v: LogValue | undefined, rec?: LogRecord): number | string {
  if (v === null || v === undefined || v === "") return field?.type === "number" || field?.type === "rating" ? -Infinity : "";
  if (field?.type === "date" && field.timeKey && rec) {
    const t = timeForDate(v, rec[field.timeKey]);
    if (t) return toDate(t)?.getTime() ?? -Infinity;
  }
  if (field && (field.type === "date" || field.type === "datetime")) return toDate(v)?.getTime() ?? -Infinity;
  if (field && (field.type === "number" || field.type === "rating")) return typeof v === "number" ? v : Number(v);
  return String(v).toLowerCase();
}

export function LogTable({
  logKey,
  startAdding = false,
  onAddStarted,
}: {
  logKey: string;
  /** Open the "Add" form once mounted (the Work Item Log's "Add ticket" on All tickets). */
  startAdding?: boolean;
  onAddStarted?: () => void;
}) {
  const { config, state, now, myMember, addRecord, updateRecord, deleteRecord, importRecords } = useWorkspace();
  const { user } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();

  const log = config.logs.find((l) => l.key === logKey)!;
  const canEdit = can(user?.role, "editLogs");
  const canDelete = can(user?.role, "deleteLogs");
  // Employees add and edit only their own entries, and must be on the roster.
  const ownerField = ownerFieldOf(config, logKey);
  // Employees (Members) only see their own entries; Managers/Admins see the whole team.
  const onlyMine = !canEdit && !!ownerField;
  const allRecords = state.records[logKey] ?? [];
  const records = onlyMine
    ? myMember
      ? allRecords.filter((rec) => hasValue(rec[ownerField], myMember.name))
      : []
    : allRecords;
  const canAdd = canEdit || (can(user?.role, "addOwnEntries") && !!myMember);
  const canEditRow = (rec: LogRecord) =>
    canEdit || (!!myMember && !!ownerField && hasValue(rec[ownerField], myMember.name));
  const lockedOwner = !canEdit && myMember ? myMember.name : undefined;
  const showActions = canEdit || canDelete || canAdd;

  const env = {
    slaHours: state.config.slaHours,
    now,
    today: today(),
    storyPointDefaults: storyPointDefaults(config, state.config),
  };
  // Columns: Actions, then Status (second), then the rest in their usual order.
  const statusKey = log.statusFlow?.field;
  const tableFields = log.fields
    .filter((f) => !f.hideInTable)
    .sort((a, b) => Number(b.key === statusKey) - Number(a.key === statusKey));
  // Source then follows Status; without a Status column it stays first.
  const sourceAfterStatus = !!log.hasSource && !!statusKey && tableFields[0]?.key === statusKey;
  // Every column after Actions, in its default order; each viewer may hide and re-order them.
  type Col = { id: string; label: string } & (
    | { kind: "source" }
    | { kind: "field"; field: LogDef["fields"][number] }
    | { kind: "derived"; d: LogDef["derived"][number] }
  );
  const sourceCol: Col[] = log.hasSource ? [{ id: "source", label: "Source", kind: "source" }] : [];
  const fieldCols: Col[] = tableFields.map((field) => ({ id: `f:${field.key}`, label: field.label, kind: "field", field }));
  const allColumns: Col[] = [
    ...(sourceAfterStatus ? [] : sourceCol),
    ...fieldCols.flatMap((c, i) => (i === 0 && sourceAfterStatus ? [c, ...sourceCol] : [c])),
    ...log.derived.map((d): Col => ({ id: `d:${d.key}`, label: d.label, kind: "derived", d })),
  ];
  const colStoreKey = `tt:log-columns:${config.id}:${logKey}:${user?.id ?? "anon"}`;
  const [colPrefs, setColPrefs] = useState<ColumnPrefs>(() => savedColumnPrefs(colStoreKey));
  const saveColPrefs = (next: ColumnPrefs) => {
    setColPrefs(next);
    try {
      localStorage.setItem(colStoreKey, JSON.stringify(next));
    } catch {
      /* private mode: the layout just isn't remembered */
    }
  };
  const colById = new Map(allColumns.map((c) => [c.id, c]));
  const columns = visibleColumns(allColumns.map((c) => c.id), colPrefs).map((id) => colById.get(id)!);

  // A link may ask for filters (?from=&to=&date=&red=1, e.g. a Dashboard drill-down): those replace the saved ones.
  const [f, setF] = useState<LogFilters>(
    () =>
      (typeof window === "undefined" ? null : filtersFromQuery(new URLSearchParams(window.location.search), log)) ??
      savedLogFilters(log, `tt:log-filters:${config.id}:${logKey}:${user?.id ?? "anon"}`),
  );
  useEffect(() => {
    // drop the filter keys from the address once applied; the filters themselves are remembered below
    const url = new URL(window.location.href);
    if (!hasLogFilterQuery(url.searchParams)) return;
    url.search = withoutLogFilterQuery(url.searchParams).toString();
    window.history.replaceState(window.history.state, "", url);
  }, []);
  const [showFilters, setShowFilters] = useState(false);
  // how many files each entry has (refreshed whenever the log reloads)
  const [fileCounts, setFileCounts] = useState<Record<string, number>>({});
  const logRows = state.records[logKey];
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch(`/api/workspace/${encodeURIComponent(config.id)}/attachments?counts=1`, { cache: "no-store" });
        const data = (await res.json().catch(() => ({}))) as { counts?: Record<string, number> };
        if (live && res.ok) setFileCounts(data.counts ?? {});
      } catch {
        /* no counts: the paperclips just don't show */
      }
    })();
    return () => {
      live = false;
    };
  }, [config.id, logRows]);
  const titleKey = log.fields.find((x) => x.type === "text" && !x.multiline)?.key;
  const [sortKey, setSortKey] = useState(log.dateKey);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(0);
  const prefKey = `${config.id}:${logKey}:${user?.id ?? "anon"}`;
  const [summaryShown, setSummaryShown] = useSavedChoice(`tt:log-summary:${prefKey}`, "on", ["on", "off"] as const);
  const [viewMode, setViewMode] = useSavedChoice(`tt:log-view:${prefKey}`, "rows", ["rows", "cards"] as const);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<LogRecord | undefined>(undefined);
  const [importOpen, setImportOpen] = useState(false);
  const [viewing, setViewing] = useState<LogRecord | undefined>(undefined);
  const [copying, setCopying] = useState<LogRecord | undefined>(undefined);
  useEffect(() => {
    if (!startAdding) return;
    onAddStarted?.();
    if (!canAdd) return;
    // opened from outside (the All tickets tab), once
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEditing(undefined);
    setCopying(undefined);
    setFormOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAdding]);
  // A notification asks for one entry: ?open=<id> in the URL, or an event when this page is already open.
  const [openId, setOpenId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("open"),
  );
  useEffect(() => {
    // drop ?open= from the address, so a refresh doesn't open it again
    const clean = () => {
      const url = new URL(window.location.href);
      if (!url.searchParams.has("open")) return;
      url.searchParams.delete("open");
      window.history.replaceState(window.history.state, "", url);
    };
    clean();
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<OpenRecordDetail>).detail;
      if (d && d.workspace === config.id && d.logKey === logKey) {
        setOpenId(d.recordId);
        setTimeout(clean, 600); // after the navigation that added it
      }
    };
    window.addEventListener(OPEN_RECORD_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_RECORD_EVENT, onOpen);
  }, [config.id, logKey]);
  // once the entries are loaded, open it (adjusting state while rendering, not in an effect)
  if (openId && allRecords.length) {
    const rec = records.find((r) => r.id === openId);
    setOpenId(null);
    if (rec) setViewing(rec);
  }
  // Work Items linked to a portal ticket: only one side edits at a time (lock held on the portal).
  const portalLog = config.id === "internal" && logKey === "workItems";
  const lockedId = useRef<string | null>(null);
  const portalLock = async (recordId: string, release = false) => {
    const res = await fetch("/api/portal-sync/lock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workspace: config.id, recordId, release }),
      keepalive: release,
    }).catch(() => null);
    if (!res || res.ok) return { ok: true as const };
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false as const, error: data.error || "Someone is editing this ticket on its portal right now." };
  };
  const openEdit = async (rec: LogRecord) => {
    if (portalLog && Object.values(linksOf(rec)).some((l) => l?.id)) {
      const r = await portalLock(rec.id);
      if (!r.ok) {
        toast.error(r.error);
        return false;
      }
      lockedId.current = rec.id;
    }
    setEditing(rec);
    setFormOpen(true);
    return true;
  };
  const editingId = formOpen ? editing?.id : undefined;
  useEffect(() => {
    if (!editingId || lockedId.current !== editingId) return;
    const t = setInterval(() => void portalLock(editingId), 60_000);
    return () => {
      clearInterval(t);
      lockedId.current = null;
      void portalLock(editingId, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId]);

  const openDuplicate = (rec: LogRecord) => {
    setEditing(undefined);
    setCopying(rec);
    setFormOpen(true);
  };

  // The viewer's last filters for this log, on this device (the page re-mounts the table per log and person).
  const storeKey = `tt:log-filters:${config.id}:${logKey}:${user?.id ?? "anon"}`;
  useEffect(() => {
    try {
      localStorage.setItem(storeKey, JSON.stringify(f));
    } catch {
      /* private mode: filters just aren't remembered */
    }
  }, [f, storeKey]);
  const setFilter = (patch: Partial<LogFilters>) => {
    setF((prev) => ({ ...prev, ...patch }));
    setPage(0);
  };
  const setFieldValues = (key: string, values: string[]) => setFilter({ fields: { ...f.fields, [key]: values } });

  const filterEnv = {
    now,
    isRed: (rec: LogRecord) => isRedRow(logKey, rec, env),
    isMine: (rec: LogRecord) => !!myMember && !!ownerField && hasValue(rec[ownerField], myMember.name),
  };
  // Status and "Assigned to" first, then every other dropdown in form order.
  const fieldFilters = (() => {
    const list = filterableFields(log);
    const first = [statusKey, ownerField].filter(Boolean) as string[];
    return [...first.map((k) => list.find((x) => x.key === k)).filter((x): x is LogDef["fields"][number] => !!x), ...list.filter((x) => !first.includes(x.key))];
  })();
  const knownValues = (field: LogDef["fields"][number]): string[] => {
    if (field.type === "yesno") return ["Yes", "No"];
    if (field.listKey === "members") return state.roster.map((m) => m.name);
    return field.listKey ? (state.config.lists[field.listKey] ?? []) : [];
  };
  const scoped = f.scope === "mine" && !onlyMine && !!myMember;
  const filtered = filterLog(records, log, { ...f, scope: scoped ? "mine" : "all" }, filterEnv);
  const dates = dateFields(log);
  const sourceNames: Record<string, string> = { claude: "Claude", sync: "Portal sync", manual: "Manual" };

  const chips: ActiveChip[] = [];
  if (f.q.trim()) chips.push({ key: "q", label: `“${f.q.trim()}”`, onRemove: () => setFilter({ q: "" }) });
  for (const field of fieldFilters) {
    for (const v of f.fields[field.key] ?? []) {
      chips.push({
        key: `${field.key}:${v}`,
        label: `${field.label}: ${v === BLANK ? "(blank)" : field.key === statusKey ? statusLabel(v) : v}`,
        onRemove: () => setFieldValues(field.key, (f.fields[field.key] ?? []).filter((x) => x !== v)),
      });
    }
  }
  for (const v of f.sources) chips.push({ key: `src:${v}`, label: `Source: ${sourceNames[v] ?? v}`, onRemove: () => setFilter({ sources: f.sources.filter((x) => x !== v) }) });
  if (f.datePreset !== "any") {
    const label = dates.find((d) => d.key === f.dateField)?.label ?? "Date";
    const range = f.datePreset === "custom" ? `${f.from ? fmtDate(f.from) : "…"} – ${f.to ? fmtDate(f.to) : "…"}` : `last ${f.datePreset} days`;
    chips.push({ key: "date", label: `${label}: ${range}`, onRemove: () => setFilter({ datePreset: "any", from: "", to: "" }) });
  }
  if (f.redOnly) chips.push({ key: "red", label: "Needs attention only", onRemove: () => setFilter({ redOnly: false }) });
  const panelCount = logActiveCount(f) - (f.q.trim() ? 1 : 0);

  // ── Summary above the table (tiles, break-up, timing) — every count is a filter ──
  const fEff: LogFilters = { ...f, scope: scoped ? "mine" : "all" };
  const groupField = groupFieldOf(log);
  const groupKind = groupField ? tagKind(groupField) : null;
  const colorOfGroup = (v: string): TagColor =>
    !groupField || v === BLANK
      ? TONES.slate
      : groupField.key === statusKey
        ? statusColor(v, log.statusFlow?.doneOn)
        : groupKind === "priority"
          ? priorityColor(v)
          : groupKind === "status"
            ? statusColor(v)
            : colorFor(v);
  const groupLabelOf = (v: string) => (v === BLANK ? "(not set)" : groupField?.key === statusKey ? statusLabel(v) : v);
  const groupVals = groupField ? groupCounts(records, log, groupField.key, fEff, filterEnv, knownValues(groupField)) : [];
  const chosenGroup = groupField ? (f.fields[groupField.key] ?? []) : [];
  const onlyGroup = (v: string) => chosenGroup.length === 1 && chosenGroup[0] === v;
  const allCount = records.filter((r) => matchesLogFilters(r, log, { ...fEff, redOnly: false }, filterEnv, groupField?.key)).length;
  const redCount = records.filter((r) => filterEnv.isRed(r) && matchesLogFilters(r, log, { ...fEff, redOnly: false }, filterEnv)).length;
  const summaryTiles: SummaryTile[] = [
    ...groupVals.map((g) => ({
      key: `g:${g.value}`,
      label: groupLabelOf(g.value),
      count: g.count,
      color: colorOfGroup(g.value),
      on: onlyGroup(g.value),
      onClick: () => setFieldValues(groupField!.key, onlyGroup(g.value) ? [] : [g.value]),
      title: onlyGroup(g.value) ? "Clear this filter" : `Show only ${groupLabelOf(g.value)}`,
    })),
    {
      key: "all",
      label: "Entries",
      count: allCount,
      color: TOTAL_ACCENT,
      on: !chosenGroup.length && !f.redOnly,
      onClick: () => setFilter({ ...(groupField ? { fields: { ...f.fields, [groupField.key]: [] } } : {}), redOnly: false }),
      title: groupField ? `Every ${groupField.label.toLowerCase()}` : "Every entry",
    },
    {
      key: "red",
      label: "Needs attention",
      count: redCount,
      color: TONES.red,
      on: f.redOnly,
      onClick: () => setFilter({ redOnly: !f.redOnly }),
      title: "Overdue, finished late, reworked or failed a check (shown as red rows)",
    },
  ];
  const rowField = onlyMine ? null : rowFieldOf(log, ownerField, groupField?.key ?? null);
  const breakupCols = groupVals.filter((g) => g.value !== BLANK).map((g) => ({ value: g.value, label: groupLabelOf(g.value), color: colorOfGroup(g.value) }));
  const breakupData = rowField
    ? breakup(records, log, rowField.key, groupField?.key ?? null, breakupCols.map((c) => c.value), fEff, filterEnv)
    : null;
  const rowSel = rowField ? (f.fields[rowField.key] ?? []) : [];
  const breakupIsOn = (row: string | null, col: string | null | "red") => {
    const rowMatch = row === null ? rowSel.length === 0 : rowSel.length === 1 && rowSel[0] === row;
    const colMatch =
      col === null ? !chosenGroup.length && !f.redOnly : col === "red" ? f.redOnly && !chosenGroup.length : onlyGroup(col) && !f.redOnly;
    return rowMatch && colMatch && (row !== null || col !== null);
  };
  const breakupClick = (row: string | null, col: string | null | "red") => {
    if (!rowField) return;
    const on = breakupIsOn(row, col);
    const fields = { ...f.fields, [rowField.key]: !on && row !== null ? [row] : [] };
    if (groupField) fields[groupField.key] = !on && col !== null && col !== "red" ? [col] : [];
    setFilter({ fields, redOnly: !on && col === "red" });
  };
  const topField =
    log.fields.find((x) => x.type === "select" && x.key !== groupField?.key && x.key !== rowField?.key && tagKind(x) === "value") ?? null;
  const insightList = insights(filtered, log, (rec) => deriveFields(logKey, rec, env), filterEnv.isRed, topField);
  // rows tinted by status (green completed, amber on hold…), as on the CRM's tracking page
  const tintOf = (rec: LogRecord): string => {
    if (!groupField || !(groupField.key === statusKey || groupKind === "status")) return "";
    const v = String(rec[groupField.key] ?? "");
    const c = v ? colorOfGroup(v) : TONES.slate;
    return c === TONES.slate ? "" : c.tint;
  };

  const sortField = log.fields.find((f) => f.key === sortKey);
  const sorted = [...filtered].sort((a, b) => {
    const av = sortValue(sortField, a[sortKey], a);
    const bv = sortValue(sortField, b[sortKey], b);
    if (av < bv) return sortDir === "asc" ? -1 : 1;
    if (av > bv) return sortDir === "asc" ? 1 : -1;
    return 0;
  });

  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = sorted.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  const toggleSort = (key: string) => {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const onDelete = async (rec: LogRecord) => {
    const ok = await confirm({
      title: `Delete ${log.singular}?`,
      message: "This permanently removes the entry.",
      danger: true,
      confirmLabel: "Delete",
    });
    if (ok) {
      deleteRecord(logKey, rec.id);
      toast.success(`${log.singular} deleted.`);
    }
  };

  const onSubmit = async (values: Record<string, LogValue>, attachmentIds: string[]) => {
    const files = attachmentIds.length ? ` with ${attachmentIds.length} ${attachmentIds.length === 1 ? "file" : "files"}` : "";
    // A new Work Item for a connected portal is raised there in my name: my account must exist there.
    if (!editing && portalLog && values.platform) {
      const res = await fetch("/api/portal-sync/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform: values.platform }),
      }).catch(() => null);
      const data = res ? ((await res.json().catch(() => ({}))) as { ok?: boolean; missing?: { message: string }[] }) : {};
      if (data.ok === false && data.missing?.length) {
        toast.error(data.missing.map((m) => m.message).join(" "));
        return;
      }
    }
    if (editing) {
      updateRecord(logKey, editing.id, values, attachmentIds);
      toast.success(`Changes saved${files}.`);
    } else {
      addRecord(logKey, values, attachmentIds);
      toast.success(`${log.singular} added${files}.`);
    }
    setFormOpen(false);
    setEditing(undefined);
    setCopying(undefined);
  };

  const actionButtons = (rec: LogRecord) => (
    <>
      {canEditRow(rec) && (
        <Button variant="ghost" size="icon" aria-label="Edit" onClick={() => void openEdit(rec)}>
          <Pencil className="h-4 w-4" />
        </Button>
      )}
      {canAdd && (
        <Button variant="ghost" size="icon" aria-label="Duplicate" title="Duplicate" onClick={() => openDuplicate(rec)}>
          <Copy className="h-4 w-4" />
        </Button>
      )}
      {canDelete && (
        <Button variant="ghost" size="icon" aria-label="Delete" onClick={() => onDelete(rec)}>
          <Trash2 className="h-4 w-4 text-red" />
        </Button>
      )}
    </>
  );

  /** One cell's content, shared by the rows and the cards. */
  const cellContent = (c: Col, rec: LogRecord, derived: Record<string, unknown>): React.ReactNode => {
    if (c.kind === "source") return <SourceTag source={rec.source} />;
    if (c.kind === "derived") {
      const d = c.d;
      const v = derived[d.key];
      return d.render === "flag" ? (
        <FlagBadge v={(v as LogValue) ?? null} />
      ) : d.render === "hours" ? (
        v === null || v === undefined ? "—" : `${v}h`
      ) : d.render === "date" ? (
        fmtDate(v as LogValue) || "—"
      ) : (
        String(v ?? "—")
      );
    }
    const fl = c.field;
    const v = rec[fl.key];
    if (fl.key === log.statusFlow?.field && v) {
      // the status, and how long it has been in it (from its change history)
      const last = parseStatusLog(rec[log.statusFlow.historyKey]).at(-1);
      const since = last && last.status === String(v) ? sinceShort(last.at, now) : null;
      return (
        <div className="min-w-0">
          <StatusTag status={String(v)} doneOn={log.statusFlow.doneOn} />
          {since && !log.statusFlow.doneOn.includes(String(v)) ? <div className="mt-0.5 text-[11px] text-muted">for {since}</div> : null}
        </div>
      );
    }
    if (tagKind(fl) && splitMulti(v).length > 0) return <TagList values={splitMulti(v)} kind={tagKind(fl)!} />;
    if (fl.type === "date" || fl.type === "datetime") {
      const parts = dateParts(fl, v, rec);
      if (!parts) return "";
      return (
        <div className="leading-tight">
          <div className="whitespace-nowrap">{parts[0]}</div>
          {parts[1] ? <div className="text-[11px] text-muted">{parts[1]}</div> : null}
        </div>
      );
    }
    if (fl.key === titleKey) {
      return (
        <span className="inline-flex max-w-full items-center gap-1.5 font-medium">
          <span className="truncate">{cellText(fl, v, rec)}</span>
          {fileCounts[rec.id] ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setViewing(rec);
              }}
              className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border px-1.5 py-0.5 text-[11px] font-normal text-muted hover:border-primary/40 hover:text-primary"
              title={`${fileCounts[rec.id]} attached ${fileCounts[rec.id] === 1 ? "file" : "files"} — open`}
              aria-label={`${fileCounts[rec.id]} attached files`}
            >
              <Paperclip className="h-3 w-3" />
              {fileCounts[rec.id]}
            </button>
          ) : null}
        </span>
      );
    }
    return cellText(fl, v, rec);
  };

  return (
    <div>
      {/* Toolbar */}
      <Card className="mb-3 p-3.5">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            {canEdit && myMember && ownerField && (
              <Segmented
                aria-label="Whose entries"
                value={f.scope}
                onChange={(v) => setFilter({ scope: v })}
                options={[
                  { value: "all", label: "All entries" },
                  { value: "mine", label: "Assigned to me" },
                ]}
              />
            )}
            <SearchFilter
              value={f.q}
              onChange={(v) => setFilter({ q: v })}
              placeholder={`Search ${log.label.toLowerCase()}…`}
              aria-label={`Search ${log.label}`}
            />
            <FiltersButton open={showFilters} onToggle={() => setShowFilters((v) => !v)} count={panelCount} />
            <ColumnsMenu columns={allColumns.map(({ id, label }) => ({ id, label }))} prefs={colPrefs} onChange={saveColPrefs} />
            <button
              type="button"
              onClick={() => setSummaryShown(summaryShown === "on" ? "off" : "on")}
              aria-pressed={summaryShown === "on"}
              className={cn(pill, summaryShown === "on" ? pillOn : pillIdle, "shrink-0")}
              title={summaryShown === "on" ? "Hide the summary above the table" : "Show the summary: counts, break-up and timing"}
            >
              <BarChart3 className="h-4 w-4" />
              {summaryShown === "on" ? "Hide summary" : "Summary"}
            </button>
          </div>
          <div className="flex gap-2">
            {canEdit && (
              <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                <Upload className="h-4 w-4" /> Import CSV
              </Button>
            )}
            {canAdd && (
              <Button
                size="sm"
                onClick={() => {
                  setEditing(undefined);
                  setCopying(undefined);
                  setFormOpen(true);
                }}
              >
                <Plus className="h-4 w-4" /> Add {log.singular}
              </Button>
            )}
          </div>
        </div>

        {showFilters && (
          <div className="mt-3.5 flex flex-wrap items-center gap-2.5 border-t border-border pt-3.5">
            {fieldFilters.map((field) => (
              <MultiFilter
                key={field.key}
                label={field.label}
                values={f.fields[field.key] ?? []}
                onChange={(v) => setFieldValues(field.key, v)}
                options={fieldOptions(records, log, field.key, { ...f, scope: scoped ? "mine" : "all" }, filterEnv, knownValues(field)).map((o) =>
                  field.key === statusKey ? { ...o, label: statusLabel(o.value) } : o,
                )}
                placeholder="All"
              />
            ))}
            {log.hasSource && (
              <MultiFilter
                label="Source"
                values={f.sources}
                onChange={(v) => setFilter({ sources: v })}
                options={["sync", "manual", "claude"].map((v) => ({ value: v, label: sourceNames[v], count: records.filter((r) => r.source === v).length }))}
                placeholder="All sources"
              />
            )}
            {dates.length > 0 && (
                <DateRangeFilter
                  label="Date"
                  preset={f.datePreset}
                  from={f.from}
                  to={f.to}
                  onChange={(n) => setFilter({ datePreset: n.preset, from: n.from, to: n.to })}
                  fields={dates.map((d) => ({ value: d.key, label: d.label }))}
                  field={f.dateField}
                  onFieldChange={(v) => setFilter({ dateField: v })}
                />
            )}
            <ToggleChip on={f.redOnly} onChange={(v) => setFilter({ redOnly: v })} tone="red">
              Needs attention only
            </ToggleChip>
          </div>
        )}

        <div className="mt-3 border-t border-border pt-2.5">
          <ActiveFilters
            chips={chips}
            onClearAll={() => setFilter({ ...emptyLogFilters(log), scope: f.scope })}
            summary={
              <>
                <b className="text-foreground tabular-nums">{filtered.length}</b> of <b className="text-foreground tabular-nums">{records.length}</b>{" "}
                {records.length === 1 ? "entry" : "entries"}
              </>
            }
          />
        </div>
      </Card>

      {!canEdit && !myMember && (
        <p className="mb-3 rounded-lg border border-amber/40 bg-amber-soft px-3 py-2 text-xs text-foreground">
          You&rsquo;re not on the roster yet, so you can&rsquo;t add entries here. Ask an admin to add you
          on the Roster page.
        </p>
      )}
      {onlyMine && myMember && (
        <p className="mb-3 text-xs text-muted">
          Showing only your entries ({myMember.name}).
        </p>
      )}

      {summaryShown === "on" && records.length > 0 && (
        <div className="mb-4">
          <SummaryTiles tiles={summaryTiles} />
          {rowField && breakupData && breakupData.rows.length > 0 && (
            <Section
              id={`log-breakup:${prefKey}`}
              className="mt-4"
              title={`${rowField.label} break-up`}
              note={
                <>
                  {groupField ? `${groupField.label} per ${rowField.label.toLowerCase()}` : `Entries per ${rowField.label.toLowerCase()}`}
                  {rowField.multiple ? " · an entry with two people counts for each" : ""} · click any number to list those entries
                </>
              }
            >
              <BreakupTable
                rowLabel={rowField.label}
                colLabel={groupField?.label ?? null}
                rowKind={tagKind(rowField) === "person" ? "person" : "value"}
                cols={breakupCols}
                data={breakupData}
                isOn={breakupIsOn}
                onCell={breakupClick}
              />
            </Section>
          )}
          {insightList.length > 0 && (
            <Section
              id={`log-timing:${prefKey}`}
              className="mt-4"
              title="Timing & quality"
              note={`for the ${filtered.length === 1 ? "entry" : `${filtered.length} entries`} listed below`}
            >
              <InsightTiles items={insightList} />
            </Section>
          )}
        </div>
      )}

      {/* Count line + Rows | Cards */}
      <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="text-sm text-foreground">
            <b className="tabular-nums">{sorted.length.toLocaleString("en-IN")}</b> {sorted.length === 1 ? "entry" : "entries"}
            {records.length !== sorted.length ? <span className="text-muted"> of {records.length.toLocaleString("en-IN")}</span> : null}
          </div>
          <div className="text-[11px] text-muted">
            one {viewMode === "cards" ? "card" : "row"} per {log.singular} · red ones need attention · click one to open it
          </div>
        </div>
        <Segmented
          aria-label="Show as"
          value={viewMode}
          onChange={(v) => setViewMode(v)}
          options={[
            { value: "rows", label: "Rows" },
            { value: "cards", label: "Cards" },
          ]}
        />
      </div>

      {sorted.length === 0 ? (
        <Card className="overflow-hidden">
          <EmptyState
            icon={<Download className="h-6 w-6" />}
            title="No entries match"
            message={records.length === 0 ? `Add your first ${log.singular} to get started.` : "Try clearing search or filters."}
          />
        </Card>
      ) : viewMode === "cards" ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {pageRows.map((rec) => {
            const red = isRedRow(logKey, rec, env);
            const derived = deriveFields(logKey, rec, env);
            const titleCol = columns.find((c) => c.kind === "field" && c.field.key === titleKey);
            const statusCol = columns.find((c) => c.kind === "field" && c.field.key === groupField?.key);
            // the first 10 other columns, in the viewer's order; the rest are one click away (open the entry)
            const others = columns.filter((c) => c !== titleCol && c !== statusCol);
            const rest = others.slice(0, 10);
            return (
              <div
                key={rec.id}
                onClick={() => {
                  if (window.getSelection()?.toString()) return;
                  setViewing(rec);
                }}
                className={cn(
                  "flex cursor-pointer flex-col rounded-xl border bg-surface p-3.5 shadow-card transition-colors hover:border-primary/40",
                  red ? "border-red/40 bg-red-row" : cn("border-border", tintOf(rec)),
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 text-sm font-semibold text-foreground">
                    {titleCol ? cellContent(titleCol, rec, derived) : log.singular}
                  </div>
                  {statusCol ? <div className="shrink-0 text-right">{cellContent(statusCol, rec, derived)}</div> : null}
                </div>
                <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                  {rest.map((c) => (
                    <div key={c.id} className="min-w-0">
                      <dt className="truncate text-[10px] font-semibold uppercase tracking-wide text-muted">{c.label}</dt>
                      <dd className="mt-0.5 min-w-0 truncate text-foreground">{cellContent(c, rec, derived) || <span className="text-muted">—</span>}</dd>
                    </div>
                  ))}
                </dl>
                {others.length > rest.length ? (
                  <div className="mt-2 text-[11px] text-muted">+{others.length - rest.length} more · open to see all</div>
                ) : null}
                {showActions && (
                  <div className="mt-2 flex justify-end border-t border-border pt-1.5" onClick={(e) => e.stopPropagation()}>
                    {actionButtons(rec)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <Card className="overflow-hidden">
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-border bg-surface-2 text-[11px] uppercase tracking-wide">
                  {showActions && <th className="px-3 py-2.5 text-left font-semibold text-muted">Actions</th>}
                  {columns.map((c) =>
                    c.kind === "field" ? (
                      <th key={c.id} className="whitespace-nowrap px-3 py-2.5 text-left font-semibold text-muted">
                        <button className="inline-flex items-center gap-1 uppercase hover:text-foreground" onClick={() => toggleSort(c.field.key)}>
                          {c.label}
                          <ArrowUpDown className={`h-3 w-3 ${sortKey === c.field.key ? "text-primary" : "opacity-40"}`} />
                        </button>
                      </th>
                    ) : (
                      <th key={c.id} className={cn("whitespace-nowrap px-3 py-2.5 text-left font-semibold text-muted", c.kind === "derived" && "italic text-muted/70")}>
                        {c.label}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((rec) => {
                  const red = isRedRow(logKey, rec, env);
                  const derived = deriveFields(logKey, rec, env);
                  return (
                    <tr
                      key={rec.id}
                      onClick={() => {
                        // Selecting text in a row is not a click to open it.
                        if (window.getSelection()?.toString()) return;
                        setViewing(rec);
                      }}
                      className={cn("cursor-pointer border-b border-border last:border-0", red ? "bg-red-row" : cn(tintOf(rec), "hover:bg-surface-2/60"))}
                    >
                      {showActions && (
                        <td className="whitespace-nowrap px-3 py-2" onClick={(e) => e.stopPropagation()}>
                          {actionButtons(rec)}
                        </td>
                      )}
                      {columns.map((c) => (
                        <td
                          key={c.id}
                          className={cn(
                            "px-3 py-2 align-middle",
                            c.kind === "derived" ? "whitespace-nowrap text-muted" : "max-w-[220px] truncate text-foreground",
                          )}
                          title={c.kind === "field" && c.field.multiline ? cellText(c.field, rec[c.field.key], rec) : undefined}
                        >
                          {cellContent(c, rec, derived)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Pagination */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>
          {sorted.length === 0 ? (
            "0 entries"
          ) : (
            <>
              Showing{" "}
              <span className="font-semibold text-foreground">
                {safePage * PAGE_SIZE + 1}–{Math.min(sorted.length, (safePage + 1) * PAGE_SIZE)}
              </span>{" "}
              of <span className="font-semibold text-foreground">{sorted.length}</span>{" "}
              {sorted.length === 1 ? "entry" : "entries"}
            </>
          )}
          {records.length !== sorted.length ? ` (filtered from ${records.length})` : ""}
        </span>
        {pageCount > 1 && (
          <div className="flex items-center gap-1">
            <Button variant="outline" size="sm" disabled={safePage === 0} onClick={() => setPage(0)} aria-label="First page" title="First page">
              «
            </Button>
            <Button variant="outline" size="sm" disabled={safePage === 0} onClick={() => setPage(safePage - 1)} aria-label="Previous page" title="Previous page">
              ‹ Prev
            </Button>
            {pageNumbers(safePage, pageCount).map((n, i) =>
              n === null ? (
                <span key={`gap${i}`} className="px-1">
                  …
                </span>
              ) : (
                <Button
                  key={n}
                  variant={n === safePage ? "primary" : "outline"}
                  size="sm"
                  onClick={() => setPage(n)}
                  aria-label={`Page ${n + 1}`}
                  aria-current={n === safePage ? "page" : undefined}
                >
                  {n + 1}
                </Button>
              ),
            )}
            <Button variant="outline" size="sm" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)} aria-label="Next page" title="Next page">
              Next ›
            </Button>
            <Button variant="outline" size="sm" disabled={safePage >= pageCount - 1} onClick={() => setPage(pageCount - 1)} aria-label="Last page" title="Last page">
              »
            </Button>
          </div>
        )}
      </div>

      {viewing && (
        <LogDetail
          log={log}
          rec={viewing}
          derived={deriveFields(logKey, viewing, env)}
          red={isRedRow(logKey, viewing, env)}
          workspace={config.id}
          onClose={() => setViewing(undefined)}
          onDuplicate={
            canAdd
              ? () => {
                  const rec = viewing;
                  setViewing(undefined);
                  openDuplicate(rec);
                }
              : undefined
          }
          onEdit={
            canEditRow(viewing)
              ? () => {
                  const rec = viewing;
                  void openEdit(rec).then((ok) => {
                    if (ok) setViewing(undefined);
                  });
                }
              : undefined
          }
        />
      )}
      {formOpen && (
        <LogEntryForm
          open={formOpen}
          onClose={() => {
            setFormOpen(false);
            setEditing(undefined);
            setCopying(undefined);
          }}
          onSubmit={onSubmit}
          log={log}
          config={config}
          roster={state.roster}
          lists={state.config.lists}
          record={editing}
          copyOf={editing ? undefined : copying}
          lockedOwner={lockedOwner}
          actor={myMember?.name ?? user?.name ?? undefined}
          userId={user?.id}
          isManager={canEdit}
        />
      )}
      <CsvImport
        open={importOpen}
        onClose={() => setImportOpen(false)}
        log={log}
        onImport={(recs) => {
          const n = importRecords(logKey, recs);
          setImportOpen(false);
          toast.success(`Imported ${n} ${n === 1 ? "row" : "rows"}.`);
        }}
      />
    </div>
  );
}

/** Every field of one entry — the hidden-in-table ones and the full text of long ones too. */
function LogDetail({
  log,
  rec,
  derived,
  red,
  onClose,
  onEdit,
  onDuplicate,
  workspace,
}: {
  log: LogDef;
  rec: LogRecord;
  derived: Record<string, unknown>;
  red: boolean;
  workspace: string;
  onClose: () => void;
  onEdit?: () => void;
  onDuplicate?: () => void;
}) {
  const title = log.fields.map((f) => cellText(f, rec[f.key], rec)).find((t) => t && t.length > 3) ?? log.singular;
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={title.length > 90 ? `${title.slice(0, 90)}…` : title}
      subtitle={
        <>
          {log.label}
          {red ? <span className="ml-2 font-medium text-red">· Overdue, late or reworked</span> : null}
        </>
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {onDuplicate && (
            <Button variant="outline" onClick={onDuplicate}>
              <Copy className="h-4 w-4" /> Duplicate
            </Button>
          )}
          {onEdit && (
            <Button onClick={onEdit}>
              <Pencil className="h-4 w-4" /> Edit
            </Button>
          )}
        </>
      }
    >
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        {log.hasSource && (
          <div>
            <dt className="text-xs text-muted">Source</dt>
            <dd className="mt-0.5">
              <SourceTag source={rec.source} />
            </dd>
          </div>
        )}
        {log.fields.map((f) => {
          const text = cellText(f, rec[f.key], rec);
          return (
            <div key={f.key} className={f.multiline ? "sm:col-span-2" : undefined}>
              <dt className="text-xs text-muted">{f.label}</dt>
              <dd className="mt-0.5 whitespace-pre-wrap break-words text-foreground">
                {f.key === log.statusFlow?.field && text ? (
                  <StatusTag status={text} doneOn={log.statusFlow.doneOn} />
                ) : tagKind(f) && text ? (
                  <TagList values={splitMulti(rec[f.key])} kind={tagKind(f)!} wrap />
                ) : (
                  text || <span className="text-muted">—</span>
                )}
              </dd>
            </div>
          );
        })}
        {log.derived.map((d) => {
          const v = derived[d.key];
          return (
            <div key={d.key}>
              <dt className="text-xs italic text-muted">{d.label}</dt>
              <dd className="mt-0.5 text-foreground">
                {d.render === "flag" ? (
                  <FlagBadge v={(v as LogValue) ?? null} />
                ) : d.render === "hours" ? (
                  v === null || v === undefined ? "—" : `${v}h`
                ) : d.render === "date" ? (
                  fmtDate(v as LogValue) || "—"
                ) : (
                  String(v ?? "—")
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      <AttachmentList workspace={workspace} recordId={rec.id} />
      <PortalDetails record={rec} />
    </Modal>
  );
}
