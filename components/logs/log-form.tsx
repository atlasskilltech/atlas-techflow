"use client";

import { useState } from "react";
import { Clock } from "lucide-react";
import type { LogDef, LogField, LogRecord, LogValue, WorkspaceConfig, Member } from "@/lib/types";
import { fmtDateTime, toDateInput, toDateTimeInput } from "@/lib/utils";
import { parseStatusLog, stampStatus } from "@/lib/log/status";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { dependentValue, hrOptions } from "@/lib/log/hr-options";
import { hasValue, joinMulti, splitMulti } from "@/lib/log/multi";
import { useHrDirectory } from "./use-hr-directory";
import { useMyOptions } from "./use-my-options";
import { OTHER_VALUE, cleanOther, matchExisting, mergeChoices } from "@/lib/log/other";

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

function initialForm(log: LogDef, record?: LogRecord, lockedOwner?: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of log.fields) {
    const v = record?.[f.key];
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
    if (lockedOwner && f.listKey === "members" && !hasValue(out[f.key], lockedOwner)) out[f.key] = lockedOwner;
  }
  if (!record) {
    // New entry: today's date and the starting status are filled in for you.
    const dateField = log.fields.find((f) => f.key === log.dateKey);
    if (dateField?.type === "date" && !out[dateField.key]) out[dateField.key] = toDateInput(new Date());
    if (log.statusFlow && !out[log.statusFlow.field]) out[log.statusFlow.field] = log.statusFlow.initial;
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
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (values: Record<string, LogValue>) => void;
  log: LogDef;
  config: WorkspaceConfig;
  roster: Member[];
  lists: Record<string, string[]>;
  record?: LogRecord;
  /** Employee view: the "Assigned to"-style field is fixed to this name. */
  lockedOwner?: string;
  /** who is saving: recorded against each status change. */
  actor?: string;
}) {
  const [form, setForm] = useState<Record<string, string>>(() => initialForm(log, record, lockedOwner));
  const [errors, setErrors] = useState<Record<string, string>>({});
  // re-init when the record identity changes
  const key = record?.id ?? "new";
  const [formKey, setFormKey] = useState(key);
  if (formKey !== key) {
    setFormKey(key);
    setForm(initialForm(log, record, lockedOwner));
    setErrors({});
  }

  const hrDir = useHrDirectory(open && log.fields.some((f) => f.hrSource));
  const mine = useMyOptions(config.id, open && log.fields.some((f) => f.allowOther));
  // field key → the "Other" box is open, with what is typed so far
  const [other, setOther] = useState<Record<string, string>>({});
  const [otherBusy, setOtherBusy] = useState(false);

  /** Add the typed "Other" value: saved as my own choice and picked on this entry. */
  const addOther = async (f: LogField, base: string[]) => {
    const typed = cleanOther(other[f.key] ?? "");
    if (!typed) return setErrors((e) => ({ ...e, [f.key]: "Type a value" }));
    let value = matchExisting(typed, base);
    if (value === typed && f.listKey) {
      setOtherBusy(true);
      const res = await mine.add(f.listKey, typed);
      setOtherBusy(false);
      if (res.error) return setErrors((e) => ({ ...e, [f.key]: res.error! }));
      value = res.value ?? typed;
    }
    if (f.multiple) {
      const cur = splitMulti(form[f.key]);
      if (!cur.some((c) => c.toLowerCase() === value.toLowerCase())) set(f.key, joinMulti([...cur, value]));
    } else set(f.key, value);
    setOther((o) => {
      const n = { ...o };
      delete n[f.key];
      return n;
    });
    setErrors((e) => ({ ...e, [f.key]: "" }));
  };
  const set = (k: string, v: string) =>
    setForm((f) => {
      const next = { ...f, [k]: v };
      // a person picked for another department no longer applies
      for (const d of log.fields) {
        if (d.dependsOn === k) next[d.key] = dependentValue(d, hrDir?.source === "hr" ? hrDir : null, next);
      }
      return next;
    });

  const submit = () => {
    const errs: Record<string, string> = {};
    for (const f of log.fields) {
      if (f.required && !form[f.key]) errs[f.key] = "Required";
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
    if (log.statusFlow) Object.assign(values, stampStatus(log.statusFlow, record, values, new Date(), actor));
    onSubmit(values);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={record ? `Edit ${log.singular}` : `Add ${log.singular}`}
      subtitle={log.label}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>{record ? "Save changes" : `Add ${log.singular}`}</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {log.fields.map((f) => {
          const hr = hrOptions(f, hrDir?.source === "hr" ? hrDir : null, form);
          const base = f.type === "select" || f.type === "yesno" ? optionsFor(f, config, roster, lists) : [];
          const choices = f.allowOther
            ? mergeChoices(base, f.listKey ? (mine.lists[f.listKey] ?? []) : [], f.multiple ? splitMulti(form[f.key]) : form[f.key] ? [form[f.key]] : [])
            : base;
          const opts =
            hr ??
            [
              ...choices.map((o) => ({ value: o, label: o })),
              ...(f.allowOther ? [{ value: OTHER_VALUE, label: "Other… (type your own)" }] : []),
            ];
          const otherOpen = f.allowOther && other[f.key] !== undefined;
          const waitingFor = f.hrSource === "people" && f.dependsOn && !form[f.dependsOn] ? f.dependsOn : null;
          const help = waitingFor
            ? `Choose the ${(log.fields.find((x) => x.key === waitingFor)?.label ?? "department").toLowerCase()} first.`
            : f.hrSource === "people" && opts.length === 0
              ? hrDir === undefined
                ? "Loading people from HRMS…"
                : hrDir?.source === "hr"
                  ? "No one found in this department in HRMS."
                  : "Could not load people from HRMS right now. Pick an HRMS department once it loads, or try again later."
              : otherOpen
                ? "Your own value is saved for next time and only you see it in this list."
                : f.help;
          return (
            <Field
              key={f.key}
              label={f.label}
              required={f.required}
              error={errors[f.key]}
              help={help}
              className={f.multiline ? "sm:col-span-2" : undefined}
            >
              {(id) =>
                f.multiline ? (
                  <Textarea
                    id={id}
                    rows={4}
                    value={form[f.key]}
                    onChange={(e) => set(f.key, e.target.value)}
                    placeholder="What was done, blockers, links…"
                  />
                ) : f.type === "select" || f.type === "yesno" ? (
                  <div className="space-y-2">
                    <Combobox
                      id={id}
                      multiple={f.multiple}
                      value={form[f.key]}
                      onChange={(v) => (v === OTHER_VALUE ? setOther((o) => ({ ...o, [f.key]: "" })) : set(f.key, v))}
                      values={splitMulti(form[f.key])}
                      onChangeMulti={(vs) => {
                        if (vs.includes(OTHER_VALUE)) setOther((o) => ({ ...o, [f.key]: o[f.key] ?? "" }));
                        set(f.key, joinMulti(vs.filter((v) => v !== OTHER_VALUE)));
                      }}
                      options={opts}
                      placeholder={waitingFor ? "Choose the department first" : f.multiple ? "Select one or more" : "—"}
                      disabled={(!!lockedOwner && f.listKey === "members") || (f.hrSource === "people" && opts.length === 0)}
                    />
                    {otherOpen ? (
                      <div className="flex gap-2">
                        <Input
                          autoFocus
                          aria-label={`Other ${f.label.toLowerCase()}`}
                          value={other[f.key]}
                          maxLength={80}
                          placeholder={`Type the ${f.label.toLowerCase()}`}
                          onChange={(e) => setOther((o) => ({ ...o, [f.key]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void addOther(f, base);
                            } else if (e.key === "Escape") {
                              e.stopPropagation();
                              setOther((o) => {
                                const n = { ...o };
                                delete n[f.key];
                                return n;
                              });
                            }
                          }}
                        />
                        <Button variant="secondary" disabled={otherBusy} onClick={() => void addOther(f, base)}>
                          Add
                        </Button>
                      </div>
                    ) : null}
                  </div>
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
      {log.statusFlow && record ? <StatusTimeline value={record[log.statusFlow.historyKey]} /> : null}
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
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
            <span className="font-medium text-foreground">{h.status}</span>
            <span className="text-muted">{fmtDateTime(h.at)}</span>
            {h.by ? <span className="text-muted">· {h.by}</span> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
