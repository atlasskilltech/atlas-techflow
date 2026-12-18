/**
 * Colours for values shown as pills (Status, Source, Platform, Work type,
 * department, people). Status and Source have fixed meanings; every other value
 * gets a colour picked from its text, so "CRM" is the same colour on every row,
 * page and visit. Class names are written out in full so Tailwind keeps them.
 */

export interface TagColor {
  /** Background + text + border for a pill. */
  pill: string;
  /** Solid background for an avatar dot. */
  solid: string;
  /** Text colour for a big number (summary tiles). */
  accent: string;
  /** Top border of a summary tile. */
  bar: string;
  /** A light row background (rows tinted by status). */
  tint: string;
}

/** Written out in full (not built from the hue) so Tailwind keeps every class. */
const EXTRA: Record<string, { accent: string; bar: string; tint: string }> = {
  slate: { accent: "text-slate-600 dark:text-slate-400", bar: "border-t-slate-500", tint: "bg-slate-50/60 dark:bg-slate-950/20" },
  blue: { accent: "text-blue-600 dark:text-blue-400", bar: "border-t-blue-500", tint: "bg-blue-50/60 dark:bg-blue-950/20" },
  violet: { accent: "text-violet-600 dark:text-violet-400", bar: "border-t-violet-500", tint: "bg-violet-50/60 dark:bg-violet-950/20" },
  amber: { accent: "text-amber-600 dark:text-amber-400", bar: "border-t-amber-500", tint: "bg-amber-50/60 dark:bg-amber-950/20" },
  green: { accent: "text-green-600 dark:text-green-400", bar: "border-t-green-500", tint: "bg-green-50/60 dark:bg-green-950/20" },
  red: { accent: "text-red-600 dark:text-red-400", bar: "border-t-red-500", tint: "bg-red-50/60 dark:bg-red-950/20" },
  cyan: { accent: "text-cyan-600 dark:text-cyan-400", bar: "border-t-cyan-500", tint: "bg-cyan-50/60 dark:bg-cyan-950/20" },
  orange: { accent: "text-orange-600 dark:text-orange-400", bar: "border-t-orange-500", tint: "bg-orange-50/60 dark:bg-orange-950/20" },
  sky: { accent: "text-sky-600 dark:text-sky-400", bar: "border-t-sky-500", tint: "bg-sky-50/60 dark:bg-sky-950/20" },
  teal: { accent: "text-teal-600 dark:text-teal-400", bar: "border-t-teal-500", tint: "bg-teal-50/60 dark:bg-teal-950/20" },
  indigo: { accent: "text-indigo-600 dark:text-indigo-400", bar: "border-t-indigo-500", tint: "bg-indigo-50/60 dark:bg-indigo-950/20" },
  fuchsia: { accent: "text-fuchsia-600 dark:text-fuchsia-400", bar: "border-t-fuchsia-500", tint: "bg-fuchsia-50/60 dark:bg-fuchsia-950/20" },
  pink: { accent: "text-pink-600 dark:text-pink-400", bar: "border-t-pink-500", tint: "bg-pink-50/60 dark:bg-pink-950/20" },
  lime: { accent: "text-lime-600 dark:text-lime-400", bar: "border-t-lime-500", tint: "bg-lime-50/60 dark:bg-lime-950/20" },
  purple: { accent: "text-purple-600 dark:text-purple-400", bar: "border-t-purple-500", tint: "bg-purple-50/60 dark:bg-purple-950/20" },
  rose: { accent: "text-rose-600 dark:text-rose-400", bar: "border-t-rose-500", tint: "bg-rose-50/60 dark:bg-rose-950/20" },
  emerald: { accent: "text-emerald-600 dark:text-emerald-400", bar: "border-t-emerald-500", tint: "bg-emerald-50/60 dark:bg-emerald-950/20" },
};
const c = (pill: string, solid: string): TagColor => ({ pill, solid, ...EXTRA[pill.match(/^bg-([a-z]+)-/)![1]] });

/** Fixed colours by meaning. */
export const TONES = {
  slate: c("bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/60 dark:text-slate-300 dark:border-slate-700", "bg-slate-500"),
  blue: c("bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-900", "bg-blue-500"),
  violet: c("bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-900", "bg-violet-500"),
  amber: c("bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-900", "bg-amber-500"),
  green: c("bg-green-50 text-green-700 border-green-200 dark:bg-green-950/60 dark:text-green-300 dark:border-green-900", "bg-green-500"),
  red: c("bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-900", "bg-red-500"),
  cyan: c("bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-900", "bg-cyan-500"),
  orange: c("bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-900", "bg-orange-500"),
} as const;

/**
 * Colours for any other value. Green and red are left out: they mean
 * Completed and overdue/cancelled elsewhere in the table.
 */
export const PALETTE: TagColor[] = [
  c("bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-900", "bg-sky-500"),
  c("bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-900", "bg-violet-500"),
  c("bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-900", "bg-amber-500"),
  c("bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-900", "bg-teal-500"),
  c("bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-900", "bg-indigo-500"),
  c("bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-900", "bg-orange-500"),
  c("bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200 dark:bg-fuchsia-950/60 dark:text-fuchsia-300 dark:border-fuchsia-900", "bg-fuchsia-500"),
  c("bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-900", "bg-cyan-500"),
  c("bg-pink-50 text-pink-700 border-pink-200 dark:bg-pink-950/60 dark:text-pink-300 dark:border-pink-900", "bg-pink-500"),
  c("bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-900", "bg-blue-500"),
  c("bg-lime-50 text-lime-800 border-lime-200 dark:bg-lime-950/60 dark:text-lime-300 dark:border-lime-900", "bg-lime-600"),
  c("bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-900", "bg-purple-500"),
];

/** A stable small number for a text (case and spaces ignored). */
export function hashText(text: string): number {
  const s = text.trim().toLowerCase().replace(/\s+/g, " ");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function colorFor(value: string): TagColor {
  return PALETTE[hashText(value) % PALETTE.length];
}

/** Status colours: grey to do, blue in progress, violet in review, amber on hold, green completed, red cancelled. */
export function statusColor(status: string, doneOn: string[] = []): TagColor {
  const s = status.trim().toLowerCase();
  if (doneOn.some((d) => d.toLowerCase() === s) || ["done", "completed", "resolved", "closed"].includes(s)) return TONES.green;
  if (s === "in progress") return TONES.blue;
  if (s === "in review") return TONES.violet;
  if (s === "on hold" || s === "waiting") return TONES.amber;
  if (["cancelled", "canceled", "rejected", "reopened"].includes(s)) return TONES.red;
  // release outcome, asset status
  if (s === "successful" || s === "in use") return TONES.green;
  if (s === "rolled back") return TONES.red;
  if (s === "in stock") return TONES.blue;
  if (s === "under repair") return TONES.amber;
  return TONES.slate;
}

/** Priority / severity: red critical or urgent, orange high, blue medium or normal, grey low. */
export function priorityColor(value: string): TagColor {
  const s = value.trim().toLowerCase();
  if (/^p1\b|critical|urgent|blocker/.test(s)) return TONES.red;
  if (/^p2\b|high|major/.test(s)) return TONES.orange;
  if (/^p3\b|medium|normal|moderate/.test(s)) return TONES.blue;
  if (/^p4\b|low|minor|trivial/.test(s)) return TONES.slate;
  return colorFor(value);
}

/** Yes/No: green for the good answer, red for the bad one (`yesIsBad` flips it). */
export function yesNoColor(value: string, yesIsBad = false): TagColor | null {
  const s = value.trim().toLowerCase();
  if (s !== "yes" && s !== "no") return null;
  return (s === "yes") !== yesIsBad ? TONES.green : TONES.red;
}

/** Source colours: grey manual, cyan portal sync, orange Claude. */
export function sourceColor(source: string): TagColor {
  if (source === "sync") return TONES.cyan;
  if (source === "claude") return TONES.orange;
  return TONES.slate;
}

/** "Prasun Kanti Pakhira" → "PP". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] : (parts[0][1] ?? "");
  return (first + last).toUpperCase();
}

/** Accents for summary tiles that have no value of their own (totals, averages), in order. */
export const TILE_ACCENTS: TagColor[] = [
  c("bg-indigo-50 text-indigo-700", "bg-indigo-500"),
  c("bg-orange-50 text-orange-700", "bg-orange-500"),
  c("bg-sky-50 text-sky-700", "bg-sky-500"),
  c("bg-violet-50 text-violet-700", "bg-violet-500"),
  c("bg-rose-50 text-rose-700", "bg-rose-500"),
  c("bg-emerald-50 text-emerald-700", "bg-emerald-500"),
];
export const TOTAL_ACCENT = c("bg-emerald-50 text-emerald-700", "bg-emerald-500");
