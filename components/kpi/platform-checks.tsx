"use client";

/**
 * Productivity Matrix → Platform uptime and Backup / patch / cost compliance.
 * A strip that says what the two columns still need, and the pop-up that fills it in: each
 * platform's owner (suggested from releases and work done) and the month's checks.
 * Saves through the workspace store, so the server's own permission checks apply.
 */
import { useMemo, useState } from "react";
import Link from "next/link";
import { ServerCog } from "lucide-react";
import type { LogRecord, WorkspaceConfig, WorkspaceState } from "@/lib/types";
import { HEALTH_LOG, ownerPatches, periodMonths, platformMonths, suggestOwners, type PlatformMonth } from "@/lib/kpi/infra";
import type { Period } from "@/lib/kpi/engine";
import { endOfMonth, fmtPct, today } from "@/lib/utils";
import { useWorkspace } from "@/components/providers/workspace-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/misc";
import { Modal } from "@/components/ui/modal";
import { TABLE_HEAD } from "@/components/ui/summary";

const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** The platforms of each month in the period, and the owners the work suggests. */
export function usePlatformChecks(state: WorkspaceState, period: Period) {
  return useMemo(() => {
    const months = periodMonths(period, today());
    const last = months.at(-1);
    const until = last ? endOfMonth(new Date(Number(last.slice(0, 4)), Number(last.slice(5)) - 1, 1)) : period.end;
    const { platforms, suggestions } = suggestOwners(state, until);
    return { months, suggestions, rowsOf: (m: string) => platformMonths(state, m, platforms) };
  }, [state, period]);
}

export type PlatformChecks = ReturnType<typeof usePlatformChecks>;

export function PlatformChecksStrip({ config, checks, canEdit, onOpen }: { config: WorkspaceConfig; checks: PlatformChecks; canEdit: boolean; onOpen: () => void }) {
  const month = checks.months.at(-1);
  if (!month) return null;
  const rows = checks.rowsOf(month);
  const owned = rows.filter((r) => r.owner).length;
  const read = rows.filter((r) => r.uptime !== null).length;
  const checked = rows.filter((r) => r.checked).length;
  if (rows.length && owned === rows.length && read === rows.length && checked === rows.length) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber/40 bg-amber-soft px-3 py-2 text-sm">
      <div className="flex min-w-0 flex-1 basis-80 items-start gap-2 text-foreground">
        <ServerCog className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
        <span>
          <strong>Platform uptime and Backup / patch / cost need setting up.</strong>{" "}
          {rows.length
            ? `${monthLabel(month)}: ${owned} of ${rows.length} platforms have an owner, ${read} have an uptime reading, ${checked} have their checks filled in.`
            : `No platforms are recorded for ${monthLabel(month)}.`}{" "}
          {read === 0 && canEdit ? (
            <>
              Uptime comes from Web Insights, from the month it is connected on{" "}
              <Link href={`/${config.id}/activity`} className="font-medium text-primary hover:underline">
                Portal Activity → Connections
              </Link>
              .
            </>
          ) : null}
        </span>
      </div>
      {canEdit ? (
        <Button size="sm" onClick={onOpen}>
          Set up platforms
        </Button>
      ) : null}
    </div>
  );
}

export function PlatformChecksModal({ checks, onClose }: { checks: PlatformChecks; onClose: () => void }) {
  const { config, state, updateConfig, updateRecord } = useWorkspace();
  const [month, setMonth] = useState(checks.months.at(-1) ?? "");
  const rows = checks.rowsOf(month);
  const owners = state.config.platformOwners ?? {};
  const open = rows.filter((r) => !r.owner && checks.suggestions.has(r.platform));

  const setOwners = async (next: Record<string, string>) => {
    const merged = { ...owners, ...next };
    for (const [p, o] of Object.entries(next)) if (!o) delete merged[p];
    if (!(await updateConfig({ platformOwners: merged }))) return;
    for (const [platform, owner] of Object.entries(next)) {
      for (const { id, patch } of ownerPatches(state.records[HEALTH_LOG] ?? [], platform, owner, month)) updateRecord(HEALTH_LOG, id, patch);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title="Platforms: owner and monthly checks"
      subtitle="The owner is credited with the platform's uptime and checks. Passing needs backups verified, patches on time and cost within budget."
      footer={
        <Link href={`/${config.id}/logs/${HEALTH_LOG}`} className="text-xs font-medium text-primary hover:underline" onClick={onClose}>
          Open the Platform Health Log
        </Link>
      }
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Select aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)} className="h-9 w-48 py-0">
          {[...checks.months].reverse().map((m) => (
            <option key={m} value={m}>
              {monthLabel(m)}
            </option>
          ))}
        </Select>
        {open.length ? (
          <Button size="sm" variant="outline" onClick={() => void setOwners(Object.fromEntries(open.map((r) => [r.platform, checks.suggestions.get(r.platform)!.owner])))}>
            Use {open.length === 1 ? "the suggested owner" : `all ${open.length} suggested owners`}
          </Button>
        ) : null}
      </div>
      {rows.length === 0 ? (
        <EmptyState title="No platforms yet" message="They appear here once a release is logged or Web Insights is connected. You can also add one in the Platform Health Log." />
      ) : (
        <div className="scroll-thin overflow-x-auto rounded-lg border border-border/70">
          <table className="w-full text-sm">
            <thead>
              <tr className={TABLE_HEAD}>
                <th className="px-2.5 py-2 text-left">Platform</th>
                <th className="px-2.5 py-2 text-left">Owner</th>
                <th className="px-2.5 py-2 text-right">Uptime</th>
                <th className="px-2.5 py-2 text-left">Backups verified</th>
                <th className="px-2.5 py-2 text-left">Patches on time</th>
                <th className="px-2.5 py-2 text-left">Cost / budget (₹)</th>
                <th className="px-2.5 py-2 text-left">Result</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <PlatformRow
                  key={`${r.platform}|${month}|${r.record?.id ?? ""}`}
                  row={r}
                  suggestion={checks.suggestions.get(r.platform)}
                  onOwner={(owner) => void setOwners({ [r.platform]: owner })}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const amount = (v: string) => (v.trim() === "" || !(Number(v) >= 0) ? null : Number(v));

function PlatformRow({ row, suggestion, onOwner }: { row: PlatformMonth; suggestion?: { owner: string; evidence: string }; onOwner: (owner: string) => void }) {
  const { state, addRecord, updateRecord } = useWorkspace();
  const rec = row.record;
  const saved = { backupsVerified: text(rec?.backupsVerified), patchesOnTime: text(rec?.patchesOnTime), cloudCost: text(rec?.cloudCost), budget: text(rec?.budget) };
  const [draft, setDraft] = useState(saved);
  const dirty = (Object.keys(saved) as (keyof typeof saved)[]).some((k) => saved[k] !== draft[k]);
  // both checks together: with one blank the row would count as failed
  const ready = dirty && !!row.owner && !!draft.backupsVerified && !!draft.patchesOnTime;
  const set = (k: keyof typeof saved) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  const save = () => {
    const patch: Partial<LogRecord> = {
      backupsVerified: draft.backupsVerified,
      patchesOnTime: draft.patchesOnTime,
      cloudCost: amount(draft.cloudCost),
      budget: amount(draft.budget),
    };
    if (rec) updateRecord(HEALTH_LOG, rec.id, text(rec.owner) ? patch : { ...patch, owner: row.owner });
    else addRecord(HEALTH_LOG, { month: `${row.month}-01`, platform: row.platform, owner: row.owner, ...patch });
  };
  const yesNo = (k: "backupsVerified" | "patchesOnTime", label: string) => (
    <Select aria-label={`${row.platform}: ${label}`} value={draft[k]} onChange={set(k)} className="h-8 w-[88px] py-0 pl-2 pr-6">
      <option value="">Pick</option>
      <option value="Yes">Yes</option>
      <option value="No">No</option>
    </Select>
  );
  return (
    <tr className="border-b border-border/60 align-top last:border-0">
      <td className="px-2.5 py-2 font-medium text-foreground">{row.platform}</td>
      <td className="px-2.5 py-2">
        <Select aria-label={`${row.platform}: owner`} value={row.owner} onChange={(e) => onOwner(e.target.value)} className="h-8 w-40 py-0 pl-2.5 pr-7">
          <option value="">No owner</option>
          {row.owner && !state.roster.some((m) => m.name === row.owner) ? <option value={row.owner}>{row.owner}</option> : null}
          {state.roster.map((m) => (
            <option key={m.id} value={m.name}>
              {m.name}
            </option>
          ))}
        </Select>
        {!row.owner && suggestion ? (
          <button type="button" onClick={() => onOwner(suggestion.owner)} className="mt-1 block max-w-40 text-left text-[11px] text-primary hover:underline">
            Use {suggestion.owner}: {suggestion.evidence}
          </button>
        ) : null}
      </td>
      <td className="px-2.5 py-2 text-right tabular-nums text-muted">{row.uptime === null ? "No reading" : fmtPct(row.uptime, 2)}</td>
      <td className="px-2.5 py-2">{yesNo("backupsVerified", "backups verified")}</td>
      <td className="px-2.5 py-2">{yesNo("patchesOnTime", "patches on time")}</td>
      <td className="px-2.5 py-2">
        <div className="flex gap-1">
          <Input type="number" min={0} aria-label={`${row.platform}: cloud cost`} placeholder="Cost" value={draft.cloudCost} onChange={set("cloudCost")} className="h-8 w-20 px-2" />
          <Input type="number" min={0} aria-label={`${row.platform}: budget`} placeholder="Budget" value={draft.budget} onChange={set("budget")} className="h-8 w-20 px-2" />
        </div>
      </td>
      <td className="px-2.5 py-2">
        {dirty ? (
          <Button size="sm" disabled={!ready} onClick={save} title={ready ? undefined : "Set the owner, backups and patches first"}>
            Save
          </Button>
        ) : row.allOk === null ? (
          <Badge>Not filled in</Badge>
        ) : (
          <Badge tone={row.allOk ? "green" : "red"}>{row.allOk ? "Passed" : "Failed"}</Badge>
        )}
      </td>
    </tr>
  );
}
