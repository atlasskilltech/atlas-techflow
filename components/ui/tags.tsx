import { cn } from "@/lib/utils";
import { statusLabel } from "@/lib/log/status-label";
import { colorFor, initials, priorityColor, sourceColor, statusColor, yesNoColor, type TagColor } from "@/lib/ui/tag-colors";

const pillBase = "inline-flex max-w-full items-center gap-1 whitespace-nowrap border px-2 py-0.5 text-xs font-medium";

/** A status, coloured by meaning and shown by its on-screen name (Done → Completed). */
export function StatusTag({ status, doneOn = [], className }: { status: string; doneOn?: string[]; className?: string }) {
  return (
    <span className={cn(pillBase, "rounded-full", statusColor(status, doneOn).pill, className)}>
      <span className="truncate">{statusLabel(status)}</span>
    </span>
  );
}

const SOURCE_NAMES: Record<string, string> = { sync: "⟳ Portal sync", claude: "✦ Claude", manual: "Manual" };

export function SourceTag({ source, className }: { source: string; className?: string }) {
  return (
    <span className={cn(pillBase, "rounded-full font-semibold", sourceColor(source).pill, className)}>
      {SOURCE_NAMES[source] ?? source}
    </span>
  );
}

/** How a column's values are coloured. */
export type TagKind = "person" | "value" | "status" | "priority" | "yes" | "yesBad";

function colorOf(kind: TagKind, value: string): TagColor {
  if (kind === "status") return statusColor(value);
  if (kind === "priority") return priorityColor(value);
  if (kind === "yes" || kind === "yesBad") return yesNoColor(value, kind === "yesBad") ?? colorFor(value);
  return colorFor(value);
}

/** Any other value (Platform, Work type, department, priority…), coloured by its text or meaning. */
export function ValueTag({ value, kind = "value", className }: { value: string; kind?: TagKind; className?: string }) {
  const round = kind === "status" || kind === "yes" || kind === "yesBad";
  return (
    <span className={cn(pillBase, round ? "rounded-full" : "rounded-md", colorOf(kind, value).pill, className)} title={value}>
      <span className="truncate">{value}</span>
    </span>
  );
}

/** A person: a coloured initials dot and their name. */
export function PersonTag({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn("inline-flex min-w-0 max-w-full items-center gap-1.5 whitespace-nowrap", className)} title={name}>
      <span
        aria-hidden
        className={cn(
          "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold tracking-tight text-white",
          colorFor(name).solid,
        )}
      >
        {initials(name)}
      </span>
      <span className="truncate text-foreground">{name}</span>
    </span>
  );
}

/**
 * Several values in one cell: the first `max` as tags, then "+N" (all of them
 * on hover).
 */
export function TagList({
  values,
  kind,
  max = 2,
  wrap = false,
}: {
  values: string[];
  kind: TagKind;
  max?: number;
  /** Wrap onto more lines instead of "+N" (detail view). */
  wrap?: boolean;
}) {
  if (wrap) max = values.length;
  const shown = values.slice(0, max);
  const more = values.length - shown.length;
  return (
    <span className={cn("flex min-w-0 max-w-full items-center gap-1", wrap && "flex-wrap gap-y-1.5")} title={values.join("; ")}>
      {shown.map((v) => (kind === "person" ? <PersonTag key={v} name={v} className="min-w-0" /> : <ValueTag key={v} value={kind === "status" ? statusLabel(v) : v} kind={kind} className="min-w-0" />))}
      {more > 0 && (
        <span className="inline-flex shrink-0 items-center rounded-full border border-border bg-surface-2 px-1.5 py-0.5 text-[11px] font-semibold text-muted">
          +{more}
        </span>
      )}
    </span>
  );
}
