"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import type { WorkspaceConfig } from "@/lib/types";
import { Input } from "@/components/ui/field";

const KNOWN: Record<string, string> = {
  priority: "Ticket priority",
  ticketCategory: "Ticket category",
  channel: "Channel",
  lifecycleType: "Lifecycle type",
  assetType: "Asset type",
  assetStatus: "Asset status",
  yesNo: "Yes / No",
  platform: "Platform",
  department: "Department",
  workType: "Work type",
  workStatus: "Work status",
  releaseType: "Release type",
  releaseOutcome: "Release outcome",
  rootCause: "Root cause",
  severity: "Bug severity",
};
const humanize = (k: string) =>
  k.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());

/** Which log fields use each list, so the card can say where it shows up. */
function usage(config: WorkspaceConfig): Map<string, { label: string; logs: string[] }> {
  const out = new Map<string, { label: string; logs: string[] }>();
  for (const log of config.logs) {
    for (const f of log.fields) {
      if (!f.listKey || f.listKey === "members") continue;
      const u = out.get(f.listKey) ?? { label: f.label, logs: [] };
      if (!u.logs.includes(log.label)) u.logs.push(log.label);
      out.set(f.listKey, u);
    }
  }
  return out;
}

/** Master Configuration: each list as a card of chips (add with Enter, remove with ×).
 *  The SLA list (Bug severity / Ticket priority) also shows each level's maximum hours. */
export function ListsEditor({
  config,
  lists,
  canEdit,
  onChange,
  sla,
}: {
  config: WorkspaceConfig;
  lists: Record<string, string[]>;
  canEdit: boolean;
  onChange: (key: string, items: string[]) => void;
  sla?: { listKey: string; hours: Record<string, number>; fallback: number; onChange: (name: string, value: string) => void };
}) {
  const used = usage(config);
  const [adding, setAdding] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const keys = Object.keys(lists).sort((a, b) => (KNOWN[a] ?? used.get(a)?.label ?? a).localeCompare(KNOWN[b] ?? used.get(b)?.label ?? b));

  const add = (key: string) => {
    const v = (adding[key] ?? "").trim();
    if (!v) return;
    if ((lists[key] ?? []).some((x) => x.toLowerCase() === v.toLowerCase())) {
      setErrors({ ...errors, [key]: `“${v}” is already in the list.` });
      return;
    }
    onChange(key, [...(lists[key] ?? []), v]);
    setAdding({ ...adding, [key]: "" });
    setErrors({ ...errors, [key]: "" });
  };

  return (
    <div className="grid gap-3 p-4 md:grid-cols-2 2xl:grid-cols-3">
      {keys.map((key) => {
        const items = lists[key] ?? [];
        const u = used.get(key);
        return (
          <div key={key} className="flex flex-col rounded-xl border border-border bg-surface">
            <div className="flex items-start justify-between gap-2 border-b border-border px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{KNOWN[key] ?? u?.label ?? humanize(key)}</p>
                <p className="truncate text-[11px] text-muted">{u ? `Used in ${u.logs.join(" · ")}` : "Not used by a log field"}</p>
              </div>
              <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-primary">{items.length}</span>
            </div>
            {sla && sla.listKey === key ? (
              <div className="flex-1 px-3.5 py-3">
                {items.length === 0 && <span className="text-xs text-muted">No items yet.</span>}
                {items.length > 0 && (
                  <div className="mb-1.5 flex justify-between text-[10px] font-medium tracking-wide text-muted uppercase">
                    <span>Level</span>
                    <span>Max hours to resolve</span>
                  </div>
                )}
                <div className="space-y-1.5">
                  {items.map((item, i) => (
                    <div key={`${item}-${i}`} className="flex items-center gap-2 rounded-lg border border-border bg-surface-2 py-1 pr-1 pl-2.5 text-xs">
                      <span className="min-w-0 flex-1 truncate text-foreground">{item}</span>
                      <Input
                        type="number"
                        min={0}
                        disabled={!canEdit}
                        value={sla.hours[item] ?? ""}
                        placeholder={String(sla.fallback)}
                        onChange={(e) => sla.onChange(item, e.target.value)}
                        className="h-7 w-16 text-right text-xs"
                        aria-label={`Max hours for ${item}`}
                      />
                      <span className="w-14 shrink-0 text-[11px] text-muted">{fmtHours(sla.hours[item] ?? sla.fallback)}</span>
                      {canEdit && (
                        <button
                          onClick={() => onChange(key, items.filter((_, j) => j !== i))}
                          className="rounded-full p-0.5 text-muted hover:bg-red-soft hover:text-red"
                          aria-label={`Remove ${item}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {items.length > 0 && (
                  <p className="mt-2 text-[11px] text-muted">
                    From reported to resolved. Over the limit counts as outside SLA. Blank = {sla.fallback} h.
                  </p>
                )}
              </div>
            ) : (
            <div className="flex flex-1 flex-wrap content-start gap-1.5 px-3.5 py-3">
              {items.length === 0 && <span className="text-xs text-muted">No items yet.</span>}
              {items.map((item, i) => (
                <span
                  key={`${item}-${i}`}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 py-0.5 pl-2.5 pr-1 text-xs text-foreground"
                >
                  {item}
                  {canEdit && (
                    <button
                      onClick={() => onChange(key, items.filter((_, j) => j !== i))}
                      className="rounded-full p-0.5 text-muted hover:bg-red-soft hover:text-red"
                      aria-label={`Remove ${item}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
            )}
            {canEdit && (
              <div className="border-t border-border px-3.5 py-2.5">
                <div className="flex gap-1.5">
                  <Input
                    value={adding[key] ?? ""}
                    onChange={(e) => setAdding({ ...adding, [key]: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        add(key);
                      }
                    }}
                    placeholder="Add an item…"
                    className="h-8 text-xs"
                    aria-label={`Add to ${KNOWN[key] ?? key}`}
                  />
                  <button
                    onClick={() => add(key)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-white hover:bg-primary-hover"
                    aria-label="Add"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
                {errors[key] && <p className="mt-1 text-[11px] text-red">{errors[key]}</p>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** 4 → "4 h", 24 → "1 day", 168 → "7 days". */
function fmtHours(h: number): string {
  if (!Number.isFinite(h)) return "";
  if (h >= 24 && h % 24 === 0) return `${h / 24} day${h === 24 ? "" : "s"}`;
  return `${h} h`;
}
