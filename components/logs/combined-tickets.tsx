"use client";

/**
 * "All tickets" on the Work Item Log: Work Items and Bugs / incidents in one
 * list with one count. Read-only — a row opens the entry in its own log, and
 * "Add ticket" asks which kind before opening that log's form.
 */
import { useMemo, useState } from "react";
import { Bug, ChevronDown, ClipboardList, Plus, UserRound } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { useAuth } from "@/components/providers/auth";
import { can } from "@/lib/auth";
import { ownerFieldOf } from "@/lib/repo/ops";
import { hasValue } from "@/lib/log/multi";
import { combinedTickets, countCombined, filterCombined, type CombinedTicket, type TicketType } from "@/lib/log/combined";
import { cn, fmtDate, fmtDateTime } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/filters";
import { DateRangeFilter, FilterSelect, SearchFilter } from "@/components/ui/filter-pills";
import { StatGrid, StatTile, TABLE_HEAD } from "@/components/ui/summary";
import { PersonTag, SourceTag, StatusTag, TagList } from "@/components/ui/tags";
import { TONES } from "@/lib/ui/tag-colors";

const PAGE_SIZE = 25;

/** "2026-12-30T11:48" → "30 Dec 2026, 11:48"; a plain date stays a date. */
const when = (v: string | null) => (!v ? "—" : v.length > 10 ? fmtDateTime(v) : fmtDate(v));

/** The entries of a log the signed-in person may see (Members: only their own). */
export function useVisibleRecords(logKey: string) {
  const { config, state, myMember } = useWorkspace();
  const { user } = useAuth();
  const all = state.records[logKey] ?? [];
  const owner = ownerFieldOf(config, logKey);
  if (can(user?.role, "editLogs") || !owner) return all;
  return myMember ? all.filter((r) => hasValue(r[owner], myMember.name)) : [];
}

export function CombinedTickets({
  onOpen,
  onAdd,
}: {
  /** Open one entry in its own log. */
  onOpen: (t: CombinedTicket) => void;
  /** Start adding a work item or a bug. */
  onAdd: (logKey: "workItems" | "bugs") => void;
}) {
  const { myMember } = useWorkspace();
  const { user } = useAuth();
  const workItems = useVisibleRecords("workItems");
  const bugs = useVisibleRecords("bugs");
  const canAdd = can(user?.role, "editLogs") || (can(user?.role, "addOwnEntries") && !!myMember);

  const [q, setQ] = useState("");
  const [type, setType] = useState<"all" | TicketType>("all");
  const [status, setStatus] = useState<"all" | "open" | "done">("all");
  const [assignee, setAssignee] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);
  const [addMenu, setAddMenu] = useState(false);

  const all = useMemo(() => combinedTickets(workItems, bugs), [workItems, bugs]);
  const people = useMemo(() => [...new Set(all.flatMap((t) => t.assignedTo))].sort((a, b) => a.localeCompare(b)), [all]);
  // the tiles count everything but their own filter, so each tile shows what clicking it gives
  const base = useMemo(() => filterCombined(all, { q, assignee, from, to }), [all, q, assignee, from, to]);
  const counts = countCombined(base);
  const rows = useMemo(() => filterCombined(base, { type, status }), [base, type, status]);

  const filterKey = `${q}|${type}|${status}|${assignee}|${from}|${to}`;
  const [lastKey, setLastKey] = useState(filterKey);
  if (lastKey !== filterKey) {
    setLastKey(filterKey);
    setPage(0);
  }
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const shown = rows.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  const tile = (t: "all" | TicketType, s: "all" | "open" | "done") => ({
    on: type === t && status === s,
    onClick: () => {
      const on = type === t && status === s;
      setType(on ? "all" : t);
      setStatus(on ? "all" : s);
    },
  });

  return (
    <div>
      <Card className="mb-3 p-3.5">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <SearchFilter value={q} onChange={setQ} placeholder="Search tickets, ticket no, person…" aria-label="Search all tickets" />
            <Segmented
              aria-label="Ticket type"
              value={type}
              onChange={setType}
              options={[
                { value: "all", label: "All" },
                { value: "work", label: "Work items" },
                { value: "bug", label: "Bugs & incidents" },
              ]}
            />
            <FilterSelect
              label="Assigned to"
              icon={<UserRound className="h-4 w-4" />}
              allValue="all"
              allLabel="Everyone"
              value={assignee}
              onChange={setAssignee}
              options={people.map((p) => ({ value: p, label: p }))}
            />
            <DateRangeFilter
              label="Raised"
              start={from}
              end={to}
              clearable
              onChange={({ start, end }) => {
                setFrom(start);
                setTo(end);
              }}
            />
          </div>
          {canAdd && (
            <div className="relative">
              <Button size="sm" onClick={() => setAddMenu((v) => !v)} aria-haspopup="menu" aria-expanded={addMenu}>
                <Plus className="h-4 w-4" /> Add ticket <ChevronDown className="h-3.5 w-3.5" />
              </Button>
              {addMenu && (
                <div role="menu" className="absolute right-0 z-20 mt-1.5 w-56 overflow-hidden rounded-xl border border-border bg-surface p-1 shadow-lg">
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2"
                    onClick={() => {
                      setAddMenu(false);
                      onAdd("workItems");
                    }}
                  >
                    <ClipboardList className="h-4 w-4 text-muted" /> Work item
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2"
                    onClick={() => {
                      setAddMenu(false);
                      onAdd("bugs");
                    }}
                  >
                    <Bug className="h-4 w-4 text-muted" /> Bug / incident
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </Card>

      <StatGrid count={5} className="mb-3">
        <StatTile value={String(counts.total)} label="All tickets" sub="Work items + bugs" color={TONES.blue} {...tile("all", "all")} title="Show every ticket" />
        <StatTile value={String(counts.work)} label="Work items" color={TONES.violet} {...tile("work", "all")} title="Show only work items" />
        <StatTile value={String(counts.bugs)} label="Bugs & incidents" color={TONES.red} {...tile("bug", "all")} title="Show only bugs / incidents" />
        <StatTile value={String(counts.open)} label="Open" sub="not completed / resolved" color={TONES.amber} {...tile("all", "open")} title="Show open tickets" />
        <StatTile value={String(counts.done)} label="Completed / resolved" color={TONES.green} {...tile("all", "done")} title="Show completed tickets" />
      </StatGrid>

      <div className="mb-2 px-0.5">
        <div className="text-sm text-foreground">
          <span className="font-semibold">{rows.length}</span> tickets
          {rows.length !== all.length && <span className="text-muted"> of {all.length}</span>}
        </div>
        <div className="text-xs text-muted">
          Work Item Log + Bug & Incident Log in one list · each log keeps its own fields and KPIs · click a row to open it in its log
        </div>
      </div>

      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState title="No tickets" message={all.length === 0 ? "No work items or bugs yet." : "Try clearing search or filters."} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className={TABLE_HEAD}>
                <tr>
                  <th className="px-3 py-2 text-left font-semibold">Type</th>
                  <th className="px-3 py-2 text-left font-semibold">Status</th>
                  <th className="px-3 py-2 text-left font-semibold">Source</th>
                  <th className="px-3 py-2 text-left font-semibold">Raised</th>
                  <th className="px-3 py-2 text-left font-semibold">Ticket</th>
                  <th className="px-3 py-2 text-left font-semibold">Platform</th>
                  <th className="px-3 py-2 text-left font-semibold">Work type / severity</th>
                  <th className="px-3 py-2 text-left font-semibold">Assigned to</th>
                  <th className="px-3 py-2 text-left font-semibold">Completed / resolved</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((t) => (
                  <tr
                    key={t.key}
                    onClick={() => onOpen(t)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") onOpen(t);
                    }}
                    tabIndex={0}
                    className="cursor-pointer border-b border-border last:border-0 hover:bg-surface-2/60 focus:bg-surface-2/60 focus:outline-none"
                    title={`Open in the ${t.type === "bug" ? "Bug & Incident Log" : "Work Item Log"}`}
                  >
                    <td className="px-3 py-2.5">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold",
                          t.type === "bug" ? TONES.red.pill : TONES.violet.pill,
                        )}
                      >
                        {t.type === "bug" ? <Bug className="h-3 w-3" /> : <ClipboardList className="h-3 w-3" />}
                        {t.type === "bug" ? "Bug" : "Work item"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {t.type === "bug" ? (
                        <span className={cn("inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium", t.done ? TONES.green.pill : TONES.amber.pill)}>
                          {t.done ? "Resolved" : "Open"}
                        </span>
                      ) : (
                        <StatusTag status={t.status} doneOn={["Done"]} />
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <SourceTag source={t.source} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs text-foreground">{when(t.raisedAt)}</td>
                    <td className="max-w-[360px] px-3 py-2.5">
                      <div className="truncate font-medium text-foreground" title={t.title}>
                        {t.title}
                      </div>
                      {t.ref && !t.title.includes(t.ref) && <div className="truncate font-mono text-[11px] text-muted">{t.ref}</div>}
                    </td>
                    <td className="px-3 py-2.5">{t.platform.length ? <TagList values={t.platform} kind="value" /> : <span className="text-muted">—</span>}</td>
                    <td className="px-3 py-2.5">
                      {t.kind.length ? <TagList values={t.kind} kind={t.type === "bug" ? "priority" : "value"} /> : <span className="text-muted">—</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      {t.assignedTo.length ? (
                        <div className="flex max-w-[220px] flex-col gap-1">
                          {t.assignedTo.slice(0, 2).map((n) => (
                            <PersonTag key={n} name={n} />
                          ))}
                          {t.assignedTo.length > 2 && <span className="text-[11px] text-muted">+{t.assignedTo.length - 2} more</span>}
                        </div>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs text-foreground">{when(t.doneAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > PAGE_SIZE && (
          <div className="flex items-center justify-between border-t border-border px-3 py-2.5 text-xs text-muted">
            <span>
              Showing {safePage * PAGE_SIZE + 1}–{Math.min(rows.length, (safePage + 1) * PAGE_SIZE)} of {rows.length}
            </span>
            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="sm" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>
                Prev
              </Button>
              <span>
                Page {safePage + 1} / {pageCount}
              </span>
              <Button variant="outline" size="sm" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
