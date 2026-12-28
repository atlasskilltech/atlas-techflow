"use client";

import { statusLabel } from "@/lib/log/status-label";
import { statusColor } from "@/lib/ui/tag-colors";
import { StatusTag } from "@/components/ui/tags";
import { useState } from "react";
import { Clock } from "lucide-react";
import type { LogDef, LogField, LogRecord, LogValue, WorkspaceConfig, Member } from "@/lib/types";
import { fmtDateTime, istClock, istDay, toDateInput, toDateTimeInput } from "@/lib/utils";
import { parseStatusLog, stampStatus } from "@/lib/log/status";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { departmentFromPeople, departmentLine, dependentValue, hrOptions } from "@/lib/log/hr-options";
import { hasValue, joinMulti, splitMulti } from "@/lib/log/multi";
import { useOwnerSource } from "@/components/kpi/owner-picker";
import { ownerOptions } from "@/lib/hr/owner-options";
import { HEALTH_LOG } from "@/lib/kpi/infra";
import { REMARKS_KEY, REMARKS_LOG } from "@/lib/log/remarks-ai";
import { AiRemarks } from "./ai-remarks";
import { useHrDirectory } from "./use-hr-directory";
import { useMyOptions } from "./use-my-options";
import { cleanOther, matchExisting, mergeChoices } from "@/lib/log/other";
import type { ComboManage } from "@/components/ui/combobox";
import { AttachmentField, fileUrl, readyIds, stillUploading, type PendingFile } from "./attachments";
import { CommentThread } from "./comments";

function optionsFor(field: LogField, config: WorkspaceConfig, roster: Member[], lists: Record<string, string[]>): string[] {
  if (field.listKey === "members") return roster.map((m) => m.name);
  if (field.listKey) {
    // Lists added after a team was created fall back to the built-in defaults.
    const saved = lists[field.listKey];
    return saved && saved.length ? saved : (config.defaultLists[field.listKey] ?? []);
  }
  if (field.type === "yesno") return config.defaultLists.yesNo ?? ["Yes", "No"];
  return [];
}

function initialForm(
  log: LogDef,
  record?: LogRecord,
  lockedOwner?: string,
  me?: string,
  roster: Member[] = [],
  copyOf?: LogRecord,
): Record<string, string> {
  // A duplicate starts from the copied entry, without what belongs to that entry alone:
  // its auto-filled times, its status and its date (a new entry starts as new).
  let seed: Record<string, LogValue> | undefined;
  if (!record && copyOf) {
    const skip = new Set([log.dateKey, log.statusFlow?.field].filter(Boolean) as string[]);
    seed = {};
    for (const f of log.fields) if (!f.auto && !skip.has(f.key)) seed[f.key] = copyOf[f.key] ?? null;
  }
  return initialFormFrom(log, record, lockedOwner, me, roster, seed);
}

function initialFormFrom(
  log: LogDef,
  record: LogRecord | undefined,
  lockedOwner: string | undefined,
  me: string | undefined,
  roster: Member[],
  seed: Record<string, LogValue> | undefined,
): Record<string, string> {
  // only the entry's owner field (the first team-member field) is locked to an employee
  const ownerKey = log.fields.find((f) => f.listKey === "members")?.key;
  const out: Record<string, string> = {};
  for (const f of log.fields) {
    const v = record ? record[f.key] : seed?.[f.key];
    if (v === null || v === undefined) {
      out[f.key] = "";
    } else if (f.type === "date") {
      out[f.key] = toDateInput(v);
    } else if (f.type === "datetime") {
      out[f.key] = toDateTimeInput(v);
    } else {
      out[f.key] = String(v);
    }
    // an employee's own entry: the owner is them (a shared entry keeps everyone on it)
    if (lockedOwner && f.key === ownerKey && !hasValue(out[f.key], lockedOwner)) out[f.key] = lockedOwner;
  }
  if (!record) {
    // New entry: today's date and the starting status are filled in for you.
    const dateField = log.fields.find((f) => f.key === log.dateKey);
    if (dateField?.type === "date" && !out[dateField.key]) out[dateField.key] = istDay();
    if (log.statusFlow && !out[log.statusFlow.field]) out[log.statusFlow.field] = log.statusFlow.initial;
    // "Released by", "Assigned to" etc. start with the person adding the entry, when they're on the team
    for (const f of log.fields) {
      if ((f.defaultToMe || f.key === ownerKey) && !out[f.key] && me && roster.some((m) => m.name === me)) out[f.key] = me;
    }
  }
  return out;
}

export function LogEntryForm({
  open,
  onClose,
  onSubmit,
  log,
  config,
  roster,
  lists,
  record,
  lockedOwner,
  actor,
  copyOf,
  userId,
  isManager = false,
}: {
  open: boolean;
  onClose: () => void;
  /** `attachmentIds`: files uploaded in the form, saved with the entry. */
  onSubmit: (values: Record<string, LogValue>, attachmentIds: string[]) => void;
  log: LogDef;
  config: WorkspaceConfig;
  roster: Member[];
  lists: Record<string, string[]>;
  record?: LogRecord;
  /** Employee view: the "Assigned to"-style field is fixed to this name. */
  lockedOwner?: string;
  /** who is saving: recorded against each status change. */
  actor?: string;
  /** Duplicate: a new entry pre-filled from this one. */
  copyOf?: LogRecord;
  /** The signed-in user (who may remove the files they attached). */
  userId?: string;
  /** Managers may remove anyone's files. */
  isManager?: boolean;
}) {
  const ownerKey = log.fields.find((f) => f.listKey === "members")?.key;
  const [form, setForm] = useState<Record<string, string>>(() => initialForm(log, record, lockedOwner, actor, roster, copyOf));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<PendingFile[]>([]);
  // re-init when the record identity changes
  const key = record?.id ?? (copyOf ? `copy:${copyOf.id}` : "new");
  const [formKey, setFormKey] = useState(key);
  if (formKey !== key) {
    setFormKey(key);
    setForm(initialForm(log, record, lockedOwner, actor, roster, copyOf));
    setErrors({});
    setPending([]);
  }
  const uploading = stillUploading(pending);
  /** Closing without saving: the files uploaded here are not kept. */
  const cancel = () => {
    for (const id of readyIds(pending)) void fetch(fileUrl(config.id, id), { method: "DELETE" }).catch(() => undefined);
    onClose();
  };

  const hrDir = useHrDirectory(open && log.fields.some((f) => f.hrSource));
  // platform owners are picked from HRMS, stored under their roster name
  const isHealth = log.key === HEALTH_LOG;
  const ownerSource = useOwnerSource(config.id, open && isHealth);
  const mine = useMyOptions(config.id, open && log.fields.some((f) => f.allowOther));
  const dir = hrDir?.source === "hr" ? hrDir : null;
  // department fields filled in from the people picked (not shown in the form)
  const derivedDept = new Map(log.fields.filter((f) => f.hrSource === "people" && f.departmentFromPeople && f.dependsOn).map((f) => [f.key, f.dependsOn!]));
  const hiddenKeys = new Set(derivedDept.values());
  const set = (k: string, v: string) =>
    setForm((f) => {
      const next = { ...f, [k]: v };
      // a person picked for another department no longer applies
      for (const d of log.fields) {
        if (d.dependsOn === k) next[d.key] = dependentValue(d, dir, next);
      }
      // the department follows the people picked (an old value is kept when HRMS doesn't know them)
      const deptKey = derivedDept.get(k);
      if (deptKey) {
        const found = departmentFromPeople(dir, v);
        if (found || !v) next[deptKey] = found;
      }
      return next;
    });

  /** Add / edit / delete the user's own choices, right inside the dropdown. */
  const manageFor = (f: LogField, base: string[]): ComboManage | undefined => {
    if (!f.allowOther || !f.listKey) return undefined;
    const listKey = f.listKey;
    const replaceIn = (from: string, to: string | null) => {
      if (f.multiple) {
        const cur = splitMulti(form[f.key]);
        const next = cur.flatMap((c) => (c === from ? (to ? [to] : []) : [c]));
        set(f.key, joinMulti([...new Set(next)]));
      } else if (form[f.key] === from) set(f.key, to ?? "");
    };
    return {
      own: mine.lists[listKey] ?? [],
      noun: f.label.toLowerCase(),
      onCreate: async (raw) => {
        const typed = cleanOther(raw);
        if (!typed) return { error: "Type a name first." };
        const existing = matchExisting(typed, [...base, ...(mine.lists[listKey] ?? [])]);
        if (existing !== typed) return { value: existing };
        return mine.add(listKey, typed);
      },
      onRename: async (from, raw) => {
        const to = cleanOther(raw);
        if (!to) return { error: "Type the new name." };
        if (base.some((b) => b.toLowerCase() === to.toLowerCase())) return { error: `“${to}” is already in the list.` };
        const r = await mine.rename(listKey, from, to);
        if (!r.error) replaceIn(from, r.value ?? to);
        return r;
      },
      onDelete: async (value) => {
        const r = await mine.remove(listKey, value);
        if (!r.error) replaceIn(value, null);
        return r;
      },
    };
  };

  const submit = () => {
    const errs: Record<string, string> = {};
    for (const f of log.fields) {
      if ((f.required || (f.requiredOnAdd && !record)) && !form[f.key]) {
        // a hidden department: say it on the people field it comes from
        const from = [...derivedDept].find(([, d]) => d === f.key)?.[0];
        if (from) {
          if (form[from]) errs[from] = "Couldn't find this person's department in HRMS. Pick someone else or try again.";
        } else errs[f.key] = "Required";
      }
      if ((f.type === "number" || f.type === "rating") && form[f.key]) {
        const n = Number(form[f.key]);
        if (Number.isNaN(n)) errs[f.key] = "Must be a number";
        else if (f.min !== undefined && n < f.min) errs[f.key] = `Min ${f.min}`;
        else if (f.max !== undefined && n > f.max) errs[f.key] = `Max ${f.max}`;
      }
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const values: Record<string, LogValue> = {};
    for (const f of log.fields) {
      const raw = form[f.key];
      if (raw === "") values[f.key] = null;
      else if (f.type === "number" || f.type === "rating") values[f.key] = Number(raw);
      else values[f.key] = raw;
    }
    if (log.statusFlow) Object.assign(values, stampStatus(log.statusFlow, record, values, istClock(), actor));
    onSubmit(values, readyIds(pending));
  };

  return (
    <Modal
      open={open}
      onClose={cancel}
      size="lg"
      title={record ? `Edit ${log.singular}` : copyOf ? `Duplicate ${log.singular}` : `Add ${log.singular}`}
      subtitle={log.label}
      footer={
        <>
          <Button variant="outline" onClick={cancel}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={uploading} title={uploading ? "Wait for the files to finish uploading" : undefined}>
            {uploading ? "Uploading files…" : record ? "Save changes" : `Add ${log.singular}`}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {log.fields.filter((f) => !f.auto && !hiddenKeys.has(f.key)).map((f) => {
          const hr =
            isHealth && f.key === "owner" && ownerSource.from !== "loading"
              ? ownerOptions(ownerSource.people, ownerSource.onTeam, splitMulti(form[f.key]))
              : hrOptions(f, dir, form);
          const base = f.type === "select" || f.type === "yesno" ? optionsFor(f, config, roster, lists) : [];
          const choices = f.allowOther
            ? mergeChoices(base, f.listKey ? (mine.lists[f.listKey] ?? []) : [], f.multiple ? splitMulti(form[f.key]) : form[f.key] ? [form[f.key]] : [])
            : base;
          const ownSet = new Set(f.allowOther && f.listKey ? (mine.lists[f.listKey] ?? []) : []);
          const isStatus = f.key === log.statusFlow?.field || f.key === "status";
          const opts =
            hr ??
            choices.map((o) => ({
              value: o,
              label: isStatus ? statusLabel(o) : o,
              // statuses show in their table colours (Open grey, In progress blue … Completed green)
              ...(isStatus ? { pill: statusColor(o, log.statusFlow?.doneOn).pill } : {}),
              ...(ownSet.has(o) ? { hint: "Only you see this" } : {}),
            }));
          const waitingFor = f.hrSource === "people" && f.dependsOn && !f.departmentFromPeople && !form[f.dependsOn] ? f.dependsOn : null;
          const deptLine = f.departmentFromPeople ? departmentLine(dir, form[f.key] ?? "") : "";
          const help = deptLine
            ? deptLine
            : waitingFor
            ? `Choose the ${(log.fields.find((x) => x.key === waitingFor)?.label ?? "department").toLowerCase()} first.`
            : f.hrSource === "people" && opts.length === 0
              ? hrDir === undefined
                ? "Loading people from HRMS…"
                : hrDir?.source === "hr"
                  ? f.departmentFromPeople
                    ? "No one found in HRMS."
                    : "No one found in this department in HRMS."
                  : "Could not load people from HRMS right now. Pick an HRMS department once it loads, or try again later."
              : lockedOwner && f.key === ownerKey
                ? f.multiple
                  ? "You are always on it. Add teammates who worked on it too."
                  : f.help
                : f.help;
          return (
            <Field
              key={f.key}
              label={f.label}
              required={f.required || (f.requiredOnAdd && !record)}
              error={errors[f.key]}
              help={help}
              className={f.multiline ? "sm:col-span-2" : undefined}
            >
              {(id) =>
                f.multiline && log.key === REMARKS_LOG && f.key === REMARKS_KEY ? (
                  <AiRemarks key={formKey} id={id} workspace={config.id} form={form} onChange={(v) => set(f.key, v)} placeholder="What was done, blockers, links…" />
                ) : f.multiline ? (
                  <Textarea
                    id={id}
                    rows={4}
                    value={form[f.key]}
                    onChange={(e) => set(f.key, e.target.value)}
                    placeholder="What was done, blockers, links…"
                  />
                ) : f.type === "select" || f.type === "yesno" ? (
                  <Combobox
                    id={id}
                    multiple={f.multiple}
                    value={form[f.key]}
                    onChange={(v) => set(f.key, v)}
                    values={splitMulti(form[f.key])}
                    onChangeMulti={(vs) =>
                      // an employee is always on their own entry
                      set(f.key, joinMulti(lockedOwner && f.key === ownerKey ? [lockedOwner, ...vs.filter((v) => v !== lockedOwner)] : vs))
                    }
                    options={opts}
                    manage={manageFor(f, base)}
                    searchThreshold={f.allowOther ? 0 : undefined}
                    placeholder={waitingFor ? "Choose the department first" : f.multiple ? "Select one or more" : "—"}
                    disabled={(!!lockedOwner && f.key === ownerKey && !f.multiple) || (f.hrSource === "people" && opts.length === 0)}
                  />
                ) : f.type === "rating" ? (
                  <Combobox
                    id={id}
                    value={form[f.key]}
                    onChange={(v) => set(f.key, v)}
                    options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }))}
                    placeholder="—"
                  />
                ) : (
                  <Input
                    id={id}
                    type={f.type === "date" ? "date" : f.type === "datetime" ? "datetime-local" : f.type === "number" ? "number" : "text"}
                    step={f.type === "number" ? "any" : undefined}
                    value={form[f.key]}
                    onChange={(e) => set(f.key, e.target.value)}
                  />
                )
              }
            </Field>
          );
        })}
      </div>
      <AttachmentField
        workspace={config.id}
        recordId={record?.id}
        pending={pending}
        onPendingChange={setPending}
        userId={userId}
        isManager={isManager}
      />
      {log.statusFlow && record ? <StatusTimeline value={record[log.statusFlow.historyKey]} /> : null}
      {log.key === "workItems" && record ? <CommentThread workspace={config.id} record={record} me={actor} /> : null}
    </Modal>
  );
}

/** Read-only list of every status change with its time. */
function StatusTimeline({ value }: { value: LogValue | undefined }) {
  const history = parseStatusLog(value);
  if (history.length === 0) return null;
  return (
    <div className="mt-5 rounded-lg border border-border bg-surface-2/40 p-3">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted">
        <Clock className="h-3.5 w-3.5" /> Status history
      </div>
      <ol className="space-y-1.5">
        {history.map((h, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-2 text-xs">
            <StatusTag status={h.status} />
            <span className="text-muted">{fmtDateTime(h.at)}</span>
            {h.by ? <span className="text-muted">· {h.by}</span> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
