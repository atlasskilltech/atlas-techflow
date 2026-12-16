"use client";

/**
 * Portal Tickets — every support ticket from every connected ATLAS portal,
 * narrowed by the server to what the signed-in person may see
 * (GET /api/tickets, rule in lib/tickets/visibility.ts), with a filter bar
 * that makes any ticket quick to find. Filtering logic: lib/tickets/filter.ts.
 */
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowUpDown, CheckCircle2, CircleDot, Download, ExternalLink, Inbox, Loader2, RefreshCw, Search, SlidersHorizontal, Timer } from "lucide-react";
import { useAuth } from "@/components/providers/auth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/field";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Modal } from "@/components/ui/modal";
import { ActiveFilters, DateRangeFilter, MultiFilter, Segmented, ToggleChip, type ActiveChip } from "@/components/ui/filters";
import { pageNumbers } from "@/lib/ui/page-numbers";
import { fmtDate, fmtDateTime, cn } from "@/lib/utils";
import { portalLabel } from "@/lib/sync/display";
import {
  activeCount,
  applyFilters,
  assigneeOf,
  EMPTY_FILTERS,
  isOverdue,
  matchesExceptView,
  optionsOf,
  priorityLabel,
  requesterOf,
  sortTickets,
  STATUS_GROUPS,
  statusGroup,
  summarize,
  typeName,
  type SortKey,
  type TicketFilters,
  type TicketView,
} from "@/lib/tickets/filter";
import type { TicketScope, VisibleTicket } from "@/lib/tickets/visibility";

const PAGE_SIZE = 25;

interface Payload {
  scope: TicketScope;
  teamSize: number;
  capped: boolean;
  portals: { id: string; label: string }[];
  tickets: VisibleTicket[];
}

const SCOPE_TEXT: Record<TicketScope, string> = {
  all: "Every ticket from every connected portal.",
  team: "Your team's tickets — whoever assigned them — and your own.",
  mine: "Tickets assigned to you and the tickets you raised, from every connected portal.",
};

const TONE_CLS: Record<string, string> = {
  info: "bg-info-soft text-info",
  primary: "bg-accent text-primary",
  amber: "bg-amber-soft text-amber",
  green: "bg-green-soft text-green",
  slate: "bg-surface-2 text-muted",
  red: "bg-red-soft text-red",
};

function StatusPill({ status }: { status: string }) {
  const g = STATUS_GROUPS.find((x) => x.id === statusGroup(status))!;
  const raw = status.replace(/_/g, " ");
  const label = g.id === "resolved" ? (status === "closed" ? "Closed" : "Resolved") : g.id === "invalid" ? (raw === "invalid" ? "Invalid" : raw) : g.label;
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap capitalize", TONE_CLS[g.tone])}>{label}</span>;
}

function PriorityBadge({ p }: { p: string | null }) {
  const l = priorityLabel(p);
  const tone = l === "Critical" ? "red" : l === "High" ? "amber" : l === "Low" ? "slate" : l === "Not set" ? "slate" : "neutral";
  return <Badge tone={tone}>{l}</Badge>;
}

const storeKey = (uid: string) => `tt:portal-tickets:${uid}`;

function loadSaved(uid: string): TicketFilters {
  try {
    const raw = localStorage.getItem(storeKey(uid));
    return raw ? { ...EMPTY_FILTERS, ...(JSON.parse(raw) as Partial<TicketFilters>) } : EMPTY_FILTERS;
  } catch {
    return EMPTY_FILTERS;
  }
}

function csvOf(list: VisibleTicket[]): string {
  const cols = ["Ticket", "Title", "Portal", "Status", "Priority", "Type", "Category", "Assigned to", "Raised by", "Department", "Raised on", "Due", "Resolved on", "Link"];
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = list.map((t) => [
    t.ref,
    t.title,
    portalLabel(t.source),
    t.status.replace(/_/g, " "),
    priorityLabel(t.priority),
    typeName(t.type),
    t.category ?? "",
    assigneeOf(t),
    requesterOf(t),
    t.requesterDept ?? "",
    fmtDateTime(t.createdAt),
    fmtDateTime(t.dueAt),
    fmtDateTime(t.resolvedAt),
    t.url ?? "",
  ]);
  return "﻿" + [cols, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
}

export function PortalTickets() {
  const { user } = useAuth();
  const uid = user?.id ?? "anon";
  // re-mounted per person, so their own saved filters are read on first render
  return <TicketsView key={uid} uid={uid} />;
}

function TicketsView({ uid }: { uid: string }) {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reloads, setReloads] = useState(0);
  const [f, setF] = useState<TicketFilters>(() => (typeof window === "undefined" ? EMPTY_FILTERS : loadSaved(uid)));
  const [sortKey, setSortKey] = useState<SortKey>("updated");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(0);
  const [viewing, setViewing] = useState<VisibleTicket | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [now] = useState(() => new Date());

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch("/api/tickets", { cache: "no-store" });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || `Could not load tickets (HTTP ${res.status}).`);
        if (live) {
          setData(body as Payload);
          setError("");
        }
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [reloads]);
  const load = () => {
    setLoading(true);
    setReloads((n) => n + 1);
  };

  // the person's last filters, on this device
  useEffect(() => {
    try {
      localStorage.setItem(storeKey(uid), JSON.stringify(f));
    } catch {
      /* private mode: filters just aren't remembered */
    }
  }, [f, uid]);

  const set = (patch: Partial<TicketFilters>) => {
    setF((prev) => ({ ...prev, ...patch }));
    setPage(0);
  };

  const all = useMemo(() => data?.tickets ?? [], [data]);
  const scope = data?.scope ?? "mine";
  const view: TicketView = scope === "mine" && f.view === "team" ? "all" : f.view;
  const filtered = useMemo(() => applyFilters(all, { ...f, view }, now), [all, f, view, now]);
  const sorted = useMemo(() => sortTickets(filtered, sortKey, sortDir), [filtered, sortKey, sortDir]);
  const sum = useMemo(() => summarize(filtered, now), [filtered, now]);
  const base = useMemo(() => all.filter((t) => matchesExceptView(t, f, now)), [all, f, now]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const rows = sorted.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  const opts = useMemo(
    () => ({
      portals: optionsOf(all, (t) => t.source).map((o) => ({ ...o, label: portalLabel(o.value) })),
      statuses: STATUS_GROUPS.map((g) => ({ value: g.id, label: g.label, count: all.filter((t) => statusGroup(t.status) === g.id).length })),
      priorities: ["Critical", "High", "Medium", "Low", "Not set"].map((p) => ({ value: p, count: all.filter((t) => priorityLabel(t.priority) === p).length })).filter((o) => o.count > 0),
      types: optionsOf(all, (t) => typeName(t.type)),
      assignees: optionsOf(all, assigneeOf),
      requesters: optionsOf(all, requesterOf),
    }),
    [all],
  );

  const toggleSort = (k: SortKey) => {
    if (k === sortKey) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(k);
      setSortDir(k === "ref" || k === "portal" || k === "assignee" || k === "requester" || k === "status" || k === "priority" ? "asc" : "desc");
    }
  };

  const chips: ActiveChip[] = [];
  const many = (key: keyof TicketFilters, label: string, list: string[], name: (v: string) => string = (v) => v) =>
    list.forEach((v) => chips.push({ key: `${key}:${v}`, label: `${label}: ${name(v)}`, onRemove: () => set({ [key]: list.filter((x) => x !== v) } as Partial<TicketFilters>) }));
  if (f.q.trim()) chips.push({ key: "q", label: `“${f.q.trim()}”`, onRemove: () => set({ q: "" }) });
  many("portals", "Portal", f.portals, portalLabel);
  many("statuses", "Status", f.statuses, (v) => STATUS_GROUPS.find((g) => g.id === v)?.label ?? v);
  many("priorities", "Priority", f.priorities);
  many("types", "Type", f.types);
  many("assignees", "Assigned to", f.assignees);
  many("requesters", "Raised by", f.requesters);
  if (f.datePreset !== "any") {
    const what = f.dateField === "resolved" ? "Resolved" : f.dateField === "updated" ? "Updated" : "Raised";
    const range = f.datePreset === "custom" ? `${f.from ? fmtDate(f.from) : "…"} – ${f.to ? fmtDate(f.to) : "…"}` : `last ${f.datePreset} days`;
    chips.push({ key: "date", label: `${what}: ${range}`, onRemove: () => set({ datePreset: "any", from: "", to: "" }) });
  }
  if (f.overdue) chips.push({ key: "overdue", label: "Overdue", onRemove: () => set({ overdue: false }) });
  if (f.unassigned) chips.push({ key: "unassigned", label: "Unassigned", onRemove: () => set({ unassigned: false }) });

  const viewTabs: { value: TicketView; label: string; count: number; hint: string }[] = [
    { value: "all", label: scope === "all" ? "All tickets" : "Everything I can see", count: base.length, hint: "Every ticket you can see" },
    { value: "mine", label: "Assigned to me", count: base.filter((t) => t.relation.mine).length, hint: "Assigned to, resolved or replied by you" },
    { value: "raised", label: "Raised by me", count: base.filter((t) => t.relation.raisedByMe).length, hint: "Tickets you raised" },
    ...(scope !== "mine" ? [{ value: "team" as TicketView, label: "My team", count: base.filter((t) => t.relation.team).length, hint: "Worked on or raised by someone in your team" }] : []),
  ];

  const tile = (label: string, value: number, icon: React.ReactNode, tone: string, onClick: () => void, active: boolean) => (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-3 rounded-xl border bg-surface p-3.5 text-left shadow-sm transition-colors",
        active ? "border-primary ring-2 ring-ring/30" : "border-border hover:border-primary/40",
      )}
    >
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", tone)}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-xl font-bold tabular-nums text-foreground">{value}</span>
        <span className="block truncate text-xs text-muted">{label}</span>
      </span>
    </button>
  );
  const onlyStatus = (ids: string[]) => set({ statuses: f.statuses.join() === ids.join() ? [] : ids, overdue: false });

  const th = { sortKey, sortDir, onSort: toggleSort };

  return (
    <div>
      <PageHeader
        title="Portal Tickets"
        description={SCOPE_TEXT[scope]}
        action={
          <>
            <Button variant="outline" size="sm" onClick={() => load()} disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!sorted.length}
              onClick={() => {
                const blob = new Blob([csvOf(sorted)], { type: "text/csv;charset=utf-8" });
                const a = document.createElement("a");
                a.href = URL.createObjectURL(blob);
                a.download = `portal-tickets-${new Date().toISOString().slice(0, 10)}.csv`;
                a.click();
                URL.revokeObjectURL(a.href);
              }}
            >
              <Download className="h-4 w-4" /> Export CSV
            </Button>
          </>
        }
      />

      {error && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red/30 bg-red-soft px-3 py-2 text-sm text-red">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={() => load()}>
            Try again
          </Button>
        </div>
      )}

      {/* Summary tiles — each one is also a quick filter */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {tile("Tickets", sum.total, <Inbox className="h-4.5 w-4.5" />, "bg-surface-2 text-foreground", () => set({ statuses: [], overdue: false }), !f.statuses.length && !f.overdue)}
        {tile("Open", sum.open, <CircleDot className="h-4.5 w-4.5" />, "bg-info-soft text-info", () => onlyStatus(["open", "reopened"]), f.statuses.join() === "open,reopened")}
        {tile("In progress / on hold", sum.inProgress, <Timer className="h-4.5 w-4.5" />, "bg-accent text-primary", () => onlyStatus(["in_progress", "on_hold"]), f.statuses.join() === "in_progress,on_hold")}
        {tile("Resolved / closed", sum.done, <CheckCircle2 className="h-4.5 w-4.5" />, "bg-green-soft text-green", () => onlyStatus(["resolved"]), f.statuses.join() === "resolved")}
        {tile("Overdue", sum.overdue, <AlertTriangle className="h-4.5 w-4.5" />, "bg-red-soft text-red", () => set({ overdue: !f.overdue }), f.overdue)}
      </div>

      {/* Filter bar */}
      <Card className="mb-4 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <Segmented aria-label="Which tickets" value={view} onChange={(v) => set({ view: v })} options={viewTabs} />
          <div className="flex flex-1 items-center gap-2 lg:max-w-md">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted" />
              <Input value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="Search ticket no., title, person, department…" className="h-9 pl-8" aria-label="Search tickets" />
            </div>
            <Button variant={showMore ? "secondary" : "outline"} size="sm" onClick={() => setShowMore((v) => !v)} aria-expanded={showMore}>
              <SlidersHorizontal className="h-4 w-4" /> Filters
              {activeCount(f) - (f.q.trim() ? 1 : 0) > 0 && (
                <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">{activeCount(f) - (f.q.trim() ? 1 : 0)}</span>
              )}
            </Button>
          </div>
        </div>

        {showMore && (
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <MultiFilter label="Portal" values={f.portals} onChange={(v) => set({ portals: v })} options={opts.portals} placeholder="All portals" />
            <MultiFilter label="Status" values={f.statuses} onChange={(v) => set({ statuses: v })} options={opts.statuses} placeholder="Any status" />
            <MultiFilter label="Priority" values={f.priorities} onChange={(v) => set({ priorities: v })} options={opts.priorities} placeholder="Any priority" />
            <MultiFilter label="Type" values={f.types} onChange={(v) => set({ types: v })} options={opts.types} placeholder="Any type" />
            <MultiFilter label="Assigned to" values={f.assignees} onChange={(v) => set({ assignees: v })} options={opts.assignees} placeholder="Anyone" />
            <MultiFilter label="Raised by" values={f.requesters} onChange={(v) => set({ requesters: v })} options={opts.requesters} placeholder="Anyone" />
            <div className="sm:col-span-2 lg:col-span-3 xl:col-span-4">
              <DateRangeFilter
                label="Date"
                preset={f.datePreset}
                from={f.from}
                to={f.to}
                onChange={(n) => set({ datePreset: n.preset, from: n.from, to: n.to })}
                fields={[
                  { value: "created", label: "Raised on" },
                  { value: "updated", label: "Last updated" },
                  { value: "resolved", label: "Resolved on" },
                ]}
                field={f.dateField}
                onFieldChange={(v) => set({ dateField: v as TicketFilters["dateField"] })}
              />
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2 lg:col-span-3 xl:col-span-2">
              <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">Quick</span>
              <div className="flex flex-wrap gap-1.5">
                <ToggleChip on={f.overdue} onChange={(v) => set({ overdue: v })} tone="red">
                  Overdue only
                </ToggleChip>
                <ToggleChip on={f.unassigned} onChange={(v) => set({ unassigned: v })} tone="amber">
                  Unassigned only
                </ToggleChip>
              </div>
            </div>
          </div>
        )}

        <div className="mt-3 border-t border-border pt-3">
          <ActiveFilters
            chips={chips}
            onClearAll={() => set({ ...EMPTY_FILTERS, view: f.view })}
            summary={
              <>
                Showing <b className="text-foreground tabular-nums">{sorted.length}</b> of{" "}
                <b className="text-foreground tabular-nums">{all.length}</b> tickets
                {data?.capped ? " (newest 20,000)" : ""}
              </>
            }
          />
        </div>
      </Card>

      <Card className="overflow-hidden">
        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm text-muted">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading tickets…
          </div>
        ) : sorted.length === 0 ? (
          <EmptyState
            icon={<Inbox className="h-6 w-6" />}
            title={all.length === 0 ? "No portal tickets yet" : "No tickets match these filters"}
            message={
              all.length === 0
                ? "Tickets appear here once a connected portal is synced (Portal Activity → Connections)."
                : "Try removing a filter or clearing the search."
            }
          />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-2">
                  <Th {...th} k="ref">Ticket</Th>
                  <Th {...th} k="portal">Portal</Th>
                  <Th {...th} k="status">Status</Th>
                  <Th {...th} k="priority">Priority</Th>
                  <Th {...th} k="assignee">Assigned to</Th>
                  <Th {...th} k="requester">Raised by</Th>
                  <Th {...th} k="created">Raised on</Th>
                  <Th {...th} k="due">Due / resolved</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => {
                  const late = isOverdue(t, now);
                  return (
                    <tr
                      key={t.id}
                      onClick={() => {
                        if (window.getSelection()?.toString()) return;
                        setViewing(t);
                      }}
                      className={cn("cursor-pointer border-b border-border align-top last:border-0", late ? "bg-red-row" : "hover:bg-surface-2/50")}
                    >
                      <td className="max-w-[360px] px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-primary">{t.ref}</span>
                          {t.relation.mine && <Badge tone="primary" className="px-1.5 py-0 text-[10px]">Mine</Badge>}
                          {t.relation.raisedByMe && <Badge tone="slate" className="px-1.5 py-0 text-[10px]">Raised by me</Badge>}
                        </div>
                        <div className="mt-0.5 truncate text-foreground" title={t.title}>
                          {t.title || <span className="text-muted">(no title)</span>}
                        </div>
                        {(t.category || t.type) && <div className="mt-0.5 truncate text-xs text-muted">{[t.category, t.type ? typeName(t.type) : null].filter(Boolean).join(" · ")}</div>}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <Badge tone="neutral">{portalLabel(t.source)}</Badge>
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusPill status={t.status} />
                      </td>
                      <td className="px-3 py-2.5">
                        <PriorityBadge p={t.priority} />
                      </td>
                      <td className="max-w-[180px] truncate px-3 py-2.5 text-foreground" title={assigneeOf(t)}>
                        {assigneeOf(t) === "Unassigned" ? <span className="text-amber">Unassigned</span> : assigneeOf(t)}
                      </td>
                      <td className="max-w-[200px] px-3 py-2.5">
                        <div className="truncate text-foreground" title={requesterOf(t)}>
                          {requesterOf(t)}
                        </div>
                        {t.requesterDept && <div className="truncate text-xs text-muted">{t.requesterDept}</div>}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-muted">{fmtDate(t.createdAt) || "—"}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {t.resolvedAt ? (
                          <span className="text-green">{fmtDate(t.resolvedAt)}</span>
                        ) : t.dueAt ? (
                          <span className={late ? "font-semibold text-red" : "text-muted"}>
                            {late ? "Overdue · " : "Due "}
                            {fmtDate(t.dueAt)}
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {sorted.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span>
            Showing <b className="text-foreground">{safePage * PAGE_SIZE + 1}–{Math.min(sorted.length, (safePage + 1) * PAGE_SIZE)}</b> of{" "}
            <b className="text-foreground">{sorted.length}</b>
          </span>
          {pageCount > 1 && (
            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>
                ‹ Prev
              </Button>
              {pageNumbers(safePage, pageCount).map((n, i) =>
                n === null ? (
                  <span key={`g${i}`} className="px-1">
                    …
                  </span>
                ) : (
                  <Button key={n} variant={n === safePage ? "primary" : "outline"} size="sm" onClick={() => setPage(n)} aria-current={n === safePage ? "page" : undefined}>
                    {n + 1}
                  </Button>
                ),
              )}
              <Button variant="outline" size="sm" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>
                Next ›
              </Button>
            </div>
          )}
        </div>
      )}

      {viewing && <TicketDetail t={viewing} now={now} onClose={() => setViewing(null)} />}
    </div>
  );
}

function Th({
  k,
  children,
  sortKey,
  sortDir,
  onSort,
}: {
  k?: SortKey;
  children: React.ReactNode;
  sortKey: SortKey;
  sortDir: "asc" | "desc";
  onSort: (k: SortKey) => void;
}) {
  const on = !!k && sortKey === k;
  return (
    <th className="px-3 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted" aria-sort={on ? (sortDir === "asc" ? "ascending" : "descending") : undefined}>
      {k ? (
        <button type="button" onClick={() => onSort(k)} className="inline-flex items-center gap-1 hover:text-foreground">
          {children}
          <ArrowUpDown className={cn("h-3 w-3", on ? "text-primary" : "opacity-40")} />
        </button>
      ) : (
        children
      )}
    </th>
  );
}

const ROLE_LABEL: Record<string, string> = { assignee: "Assigned", resolved: "Resolved", replied: "Replied" };

function TicketDetail({ t, now, onClose }: { t: VisibleTicket; now: Date; onClose: () => void }) {
  const late = isOverdue(t, now);
  const item = (label: string, value: React.ReactNode) => (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-foreground">{value || <span className="text-muted">—</span>}</dd>
    </div>
  );
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`${t.ref} — ${t.title || "(no title)"}`.slice(0, 120)}
      subtitle={
        <span className="inline-flex flex-wrap items-center gap-1.5">
          {portalLabel(t.source)} <StatusPill status={t.status} /> <PriorityBadge p={t.priority} />
          {late && <Badge tone="red">Overdue</Badge>}
        </span>
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {t.url && (
            <a href={t.url} target="_blank" rel="noopener noreferrer">
              <Button>
                <ExternalLink className="h-4 w-4" /> Open in {portalLabel(t.source)}
              </Button>
            </a>
          )}
        </>
      }
    >
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        {item("Assigned to", assigneeOf(t))}
        {item("Raised by", [requesterOf(t), t.requesterDept].filter(Boolean).join(" · "))}
        {item("Type", t.type ? typeName(t.type) : null)}
        {item("Category", t.category)}
        {item("Raised on", fmtDateTime(t.createdAt))}
        {item("Last updated", fmtDateTime(t.updatedAt))}
        {item("Due", t.dueAt ? <span className={late ? "font-semibold text-red" : undefined}>{fmtDateTime(t.dueAt)}</span> : null)}
        {item("Resolved on", fmtDateTime(t.resolvedAt))}
        {item("Reopened", t.reopenCount ? `${t.reopenCount} time${t.reopenCount === 1 ? "" : "s"}` : "No")}
        {item("Rating", t.csat ? `${t.csat} / 5` : null)}
      </dl>
      {t.people.length > 0 && (
        <div className="mt-5">
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Who worked on it</h3>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {t.people.map((p, i) => (
              <li key={i} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 truncate">
                  {p.name || p.email || "Unknown"}
                  {p.email && p.name && <span className="ml-1.5 text-xs text-muted">{p.email}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-muted">
                  <Badge tone={p.role === "resolved" ? "green" : p.role === "assignee" ? "primary" : "slate"}>{ROLE_LABEL[p.role] ?? p.role}</Badge>
                  {p.at ? fmtDateTime(p.at) : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
