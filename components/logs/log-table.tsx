"use client";

import { pageNumbers } from "@/lib/ui/page-numbers";
import { Fragment, useState } from "react";
import { ArrowUpDown, Copy, Download, Pencil, Plus, Search, Trash2, Upload } from "lucide-react";
import type { LogDef, LogRecord, LogValue } from "@/lib/types";
import { useWorkspace } from "@/components/providers/workspace-store";
import { useAuth } from "@/components/providers/auth";
import { can } from "@/lib/auth";
import { deriveFields, isRedRow, storyPointDefaults } from "@/lib/kpi/derive";
import { fmtDate, fmtDateTime, today, toDate } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { Badge, SourceBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/misc";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { LogEntryForm } from "./log-form";
import { Modal } from "@/components/ui/modal";
import { Combobox } from "@/components/ui/combobox";
import { hasValue, splitMulti } from "@/lib/log/multi";
import { ownerFieldOf } from "@/lib/repo/ops";
import { CsvImport } from "./csv-import";

const PAGE_SIZE = 15;

function StatusPill({ status, done }: { status: string; done: string[] }) {
  const tone = done.includes(status)
    ? "bg-green-soft text-green"
    : status === "In progress" || status === "In review"
      ? "bg-info-soft text-info"
      : status === "On hold"
        ? "bg-amber-soft text-amber"
        : "bg-surface-2 text-muted";
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${tone}`}>{status}</span>;
}

function cellText(field: LogDef["fields"][number], v: LogValue | undefined): string {
  if (v === null || v === undefined || v === "") return "";
  if (field.type === "datetime") return fmtDateTime(v);
  if (field.type === "date") return fmtDate(v);
  return String(v);
}

function FlagBadge({ v }: { v: LogValue }) {
  if (v === 1) return <Badge tone="green">✓</Badge>;
  if (v === 0) return <Badge tone="red">✗</Badge>;
  return <span className="text-muted">—</span>;
}

function sortValue(field: LogDef["fields"][number] | undefined, v: LogValue | undefined): number | string {
  if (v === null || v === undefined || v === "") return field?.type === "number" || field?.type === "rating" ? -Infinity : "";
  if (field && (field.type === "date" || field.type === "datetime")) return toDate(v)?.getTime() ?? -Infinity;
  if (field && (field.type === "number" || field.type === "rating")) return typeof v === "number" ? v : Number(v);
  return String(v).toLowerCase();
}

export function LogTable({ logKey }: { logKey: string }) {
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

  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [redOnly, setRedOnly] = useState(false);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [sortKey, setSortKey] = useState(log.dateKey);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(0);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<LogRecord | undefined>(undefined);
  const [importOpen, setImportOpen] = useState(false);
  const [viewing, setViewing] = useState<LogRecord | undefined>(undefined);
  const [copying, setCopying] = useState<LogRecord | undefined>(undefined);
  const openDuplicate = (rec: LogRecord) => {
    setEditing(undefined);
    setCopying(rec);
    setFormOpen(true);
  };

  // choose up to two select fields as quick filters
  const filterFields = log.fields.filter((f) => f.type === "select" && f.listKey !== "members").slice(0, 2);

  const q = query.trim().toLowerCase();
  const filtered = records.filter((rec) => {
    if (sourceFilter !== "all" && rec.source !== sourceFilter) return false;
    if (redOnly && !isRedRow(logKey, rec, env)) return false;
    for (const [k, val] of Object.entries(filters)) {
      if (val && !hasValue(rec[k], val)) return false;
    }
    if (q) {
      const hay = log.fields.map((f) => String(rec[f.key] ?? "")).join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sortField = log.fields.find((f) => f.key === sortKey);
  const sorted = [...filtered].sort((a, b) => {
    const av = sortValue(sortField, a[sortKey]);
    const bv = sortValue(sortField, b[sortKey]);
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

  const onSubmit = (values: Record<string, LogValue>) => {
    if (editing) {
      updateRecord(logKey, editing.id, values);
      toast.success("Changes saved.");
    } else {
      addRecord(logKey, values);
      toast.success(`${log.singular} added.`);
    }
    setFormOpen(false);
    setEditing(undefined);
    setCopying(undefined);
  };

  return (
    <div>
      {/* Toolbar */}
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              placeholder={`Search ${log.label.toLowerCase()}…`}
              className="h-9 pl-8"
            />
          </div>
          {filterFields.map((f) => (
            <div key={f.key} className="w-52">
              <Combobox
                size="sm"
                value={filters[f.key] ?? ""}
                onChange={(v) => {
                  setFilters((prev) => ({ ...prev, [f.key]: v }));
                  setPage(0);
                }}
                placeholder={`All ${f.label.toLowerCase()}`}
                aria-label={`Filter by ${f.label}`}
                options={[
                  ...new Set([...(state.config.lists[f.listKey!] ?? []), ...records.flatMap((r) => splitMulti(r[f.key]))]),
                ].map((o) => ({ value: o, label: o }))}
              />
            </div>
          ))}
          {log.hasSource && (
            <Select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="h-9 w-auto" aria-label="Filter by source">
              <option value="all">All sources</option>
              <option value="claude">Claude</option>
              <option value="sync">Portal sync</option>
              <option value="manual">Manual</option>
            </Select>
          )}
          <label className="flex h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs text-muted">
            <input type="checkbox" checked={redOnly} onChange={(e) => setRedOnly(e.target.checked)} className="accent-[var(--red)]" />
            Red rows only
          </label>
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

      <Card className="overflow-hidden">
        {sorted.length === 0 ? (
          <EmptyState
            icon={<Download className="h-6 w-6" />}
            title="No entries match"
            message={records.length === 0 ? `Add your first ${log.singular} to get started.` : "Try clearing search or filters."}
          />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-2">
                  {showActions && <th className="px-3 py-2.5 text-left font-medium text-muted">Actions</th>}
                  {log.hasSource && !sourceAfterStatus && <th className="px-3 py-2.5 text-left font-medium text-muted">Source</th>}
                  {tableFields.map((f, i) => (
                    <Fragment key={f.key}>
                      <th className="whitespace-nowrap px-3 py-2.5 text-left font-medium text-muted">
                        <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => toggleSort(f.key)}>
                          {f.label}
                          <ArrowUpDown className={`h-3 w-3 ${sortKey === f.key ? "text-primary" : "opacity-40"}`} />
                        </button>
                      </th>
                      {i === 0 && sourceAfterStatus && <th className="px-3 py-2.5 text-left font-medium text-muted">Source</th>}
                    </Fragment>
                  ))}
                  {log.derived.map((d) => (
                    <th key={d.key} className="whitespace-nowrap px-3 py-2.5 text-left font-medium text-muted/70 italic">
                      {d.label}
                    </th>
                  ))}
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
                      className={`cursor-pointer border-b border-border last:border-0 ${red ? "bg-red-row" : "hover:bg-surface-2/40"}`}
                    >
                      {showActions && (
                        <td className="whitespace-nowrap px-3 py-2" onClick={(e) => e.stopPropagation()}>
                          {canEditRow(rec) && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Edit"
                              onClick={() => {
                                setEditing(rec);
                                setFormOpen(true);
                              }}
                            >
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
                        </td>
                      )}
                      {log.hasSource && !sourceAfterStatus && (
                        <td className="px-3 py-2">
                          <SourceBadge source={rec.source} />
                        </td>
                      )}
                      {tableFields.map((f, i) => (
                        <Fragment key={f.key}>
                          <td
                            className="max-w-[220px] truncate px-3 py-2 text-foreground"
                            title={f.multiline ? cellText(f, rec[f.key]) : undefined}
                          >
                            {f.key === log.statusFlow?.field && rec[f.key] ? (
                              <StatusPill status={String(rec[f.key])} done={log.statusFlow.doneOn} />
                            ) : (
                              cellText(f, rec[f.key])
                            )}
                          </td>
                          {i === 0 && sourceAfterStatus && (
                            <td className="px-3 py-2">
                              <SourceBadge source={rec.source} />
                            </td>
                          )}
                        </Fragment>
                      ))}
                      {log.derived.map((d) => (
                        <td key={d.key} className="whitespace-nowrap px-3 py-2 text-muted">
                          {d.render === "flag" ? (
                            <FlagBadge v={(derived[d.key] as LogValue) ?? null} />
                          ) : d.render === "hours" ? (
                            derived[d.key] === null || derived[d.key] === undefined ? "—" : `${derived[d.key]}h`
                          ) : d.render === "date" ? (
                            fmtDate(derived[d.key] as LogValue) || "—"
                          ) : (
                            String(derived[d.key] ?? "—")
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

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
                  setEditing(viewing);
                  setViewing(undefined);
                  setFormOpen(true);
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
}: {
  log: LogDef;
  rec: LogRecord;
  derived: Record<string, unknown>;
  red: boolean;
  onClose: () => void;
  onEdit?: () => void;
  onDuplicate?: () => void;
}) {
  const title = log.fields.map((f) => cellText(f, rec[f.key])).find((t) => t && t.length > 3) ?? log.singular;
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
              <SourceBadge source={rec.source} />
            </dd>
          </div>
        )}
        {log.fields.map((f) => {
          const text = cellText(f, rec[f.key]);
          return (
            <div key={f.key} className={f.multiline ? "sm:col-span-2" : undefined}>
              <dt className="text-xs text-muted">{f.label}</dt>
              <dd className="mt-0.5 whitespace-pre-wrap break-words text-foreground">
                {f.key === log.statusFlow?.field && text ? (
                  <StatusPill status={text} done={log.statusFlow.doneOn} />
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
    </Modal>
  );
}
