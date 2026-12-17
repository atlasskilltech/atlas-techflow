/**
 * Vincenzo Cassano (the TechTrack agent): turns the values the model proposes
 * into a log entry exactly the way the Add / Edit form would. Pure — no DB,
 * unit tested. The server route still enforces every permission when the entry
 * is saved; this only checks the shape so the person sees a clean card first.
 *
 *   - only fields of that log are kept; "auto" fields (status times) are the app's
 *   - a dropdown value must be one of its choices, matched forgivingly (case,
 *     spelling mistakes, short forms: lib/agent/fuzzy.ts); when it could be
 *     several, the error names them so the person can pick; a field that
 *     allows "Other" keeps a value that matches nothing
 *   - several values join with "; " like the form
 *   - dates become YYYY-MM-DD, date-times YYYY-MM-DDTHH:mm
 *   - a new entry gets today's date and the starting status, and its status
 *     change is stamped (lib/log/status.ts), all in IST
 */
import type { LogDef, LogField, LogRecord, LogValue } from "@/lib/types";
import { joinMulti, splitMulti } from "@/lib/log/multi";
import { stampStatus } from "@/lib/log/status";
import { fuzzyPick } from "./fuzzy";

/** A Date whose LOCAL getters read IST wall-clock time, whatever the server's timezone. */
export function istClock(now: Date = new Date()): Date {
  return new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60_000);
}

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ymdhm = (d: Date) => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Choices offered for each field: list key → values (members, HR people… resolved by the caller). */
export type Choices = Record<string, string[]>;

export interface Normalized {
  values: Record<string, LogValue>;
  /** field label → what is wrong with it */
  errors: Record<string, string>;
}

function parseDate(v: string, withTime: boolean): string | null {
  const s = v.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2}))?/.exec(s);
  if (m) {
    const d = `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
    return withTime ? `${d}T${pad(m[4] ? +m[4] : 9)}:${m[5] ?? "00"}` : d;
  }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[ T](\d{1,2}):(\d{2}))?/.exec(s); // day-first, the Indian way
  if (m) {
    const d = `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
    return withTime ? `${d}T${pad(m[4] ? +m[4] : 9)}:${m[5] ?? "00"}` : d;
  }
  return null;
}

/** The choices a field offers, or null when it is free text / a date / a number. */
export function choicesFor(field: LogField, choices: Choices): string[] | null {
  if (field.type === "yesno") return ["Yes", "No"];
  if (field.type !== "select") return null;
  if (field.hrSource) return choices[`hr:${field.hrSource}:${field.key}`] ?? [];
  return field.listKey ? (choices[field.listKey] ?? []) : [];
}

/**
 * Clean the proposed values for `log`. `isNew` applies the Add-form defaults
 * and the required-on-add checks; an edit only checks the fields it changes.
 */
export function normalizeValues(
  log: LogDef,
  raw: Record<string, unknown>,
  choices: Choices,
  opts: { isNew: boolean; now?: Date },
): Normalized {
  const values: Record<string, LogValue> = {};
  const errors: Record<string, string> = {};
  const byKey = new Map(log.fields.map((f) => [f.key, f]));
  const byLabel = new Map(log.fields.map((f) => [f.label.toLowerCase(), f]));

  for (const [k, v] of Object.entries(raw ?? {})) {
    const field = byKey.get(k) ?? byLabel.get(String(k).toLowerCase());
    if (!field || field.auto) continue;
    if (v === null || v === undefined || (typeof v === "string" && !v.trim())) {
      values[field.key] = null;
      continue;
    }
    const text = Array.isArray(v) ? v.map(String).join("; ") : String(v);
    if (field.type === "number" || field.type === "rating") {
      const n = Number(text);
      if (!Number.isFinite(n)) errors[field.label] = "must be a number";
      else if (field.min !== undefined && n < field.min) errors[field.label] = `must be at least ${field.min}`;
      else if (field.max !== undefined && n > field.max) errors[field.label] = `must be at most ${field.max}`;
      else values[field.key] = n;
      continue;
    }
    if (field.type === "date" || field.type === "datetime") {
      const d = parseDate(text, field.type === "datetime");
      if (d) values[field.key] = d;
      else errors[field.label] = "is not a date (use YYYY-MM-DD)";
      continue;
    }
    const offered = choicesFor(field, choices);
    if (offered) {
      const byLower = new Map(offered.map((o) => [o.toLowerCase(), o]));
      const picked = field.multiple ? splitMulti(text) : [text.trim()];
      const out: string[] = [];
      const bad: string[] = [];
      const unsure: string[] = [];
      for (const p of picked) {
        const hit = byLower.get(p.toLowerCase());
        if (hit) {
          out.push(hit);
          continue;
        }
        const f = offered.length ? fuzzyPick(p, offered) : ({ none: true } as const);
        if ("match" in f) out.push(f.match);
        else if ("candidates" in f) unsure.push(`"${p}" could be: ${f.candidates.join(" / ")}`);
        else if (field.allowOther || offered.length === 0) out.push(p);
        else bad.push(p);
      }
      if (unsure.length) errors[field.label] = `${unsure.join("; ")}. Ask which one.`;
      else if (bad.length) errors[field.label] = `"${bad.join(", ")}" is not one of the choices`;
      else values[field.key] = field.multiple ? joinMulti([...new Set(out)]) : out[0];
      continue;
    }
    values[field.key] = text.trim().slice(0, 5000);
  }

  if (opts.isNew) {
    const clock = istClock(opts.now);
    const dateField = log.fields.find((f) => f.key === log.dateKey);
    if (dateField && values[dateField.key] == null) {
      if (dateField.type === "date") values[dateField.key] = ymd(clock);
      else if (dateField.type === "datetime") values[dateField.key] = ymdhm(clock);
    }
    if (log.statusFlow && values[log.statusFlow.field] == null) values[log.statusFlow.field] = log.statusFlow.initial;
    for (const f of log.fields) {
      if (f.auto) continue;
      if ((f.required || f.requiredOnAdd) && (values[f.key] === null || values[f.key] === undefined)) {
        errors[f.label] = errors[f.label] ?? "is required";
      }
    }
  } else {
    for (const f of log.fields) {
      if (f.required && Object.hasOwn(values, f.key) && values[f.key] === null) errors[f.label] = "can't be blank";
    }
  }
  return { values, errors };
}

/** Status history / start / done times for a save, stamped in IST like the form does. */
export function stampFor(
  log: LogDef,
  previous: LogRecord | undefined,
  values: Record<string, LogValue>,
  by: string,
  now: Date = new Date(),
): Record<string, LogValue> {
  if (!log.statusFlow) return {};
  const merged = previous ? { ...previous, ...values } : values;
  return stampStatus(log.statusFlow, previous, merged as Record<string, LogValue>, istClock(now), by);
}

/** The log a team type uses for tickets / work items (the one with a status workflow, else one named like it). */
export function ticketLogOf(logs: LogDef[]): LogDef | null {
  return (
    logs.find((l) => l.key === "workItems" || l.key === "tickets") ??
    logs.find((l) => /ticket|work item/i.test(l.label)) ??
    logs.find((l) => l.statusFlow) ??
    null
  );
}
