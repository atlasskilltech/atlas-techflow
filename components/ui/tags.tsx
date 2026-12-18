import { cn } from "@/lib/utils";
import { statusLabel } from "@/lib/log/status-label";
import { colorFor, initials, sourceColor, statusColor } from "@/lib/ui/tag-colors";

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

/** Any other value (Platform, Work type, department), coloured by its text. */
export function ValueTag({ value, className }: { value: string; className?: string }) {
  return (
    <span className={cn(pillBase, "rounded-md", colorFor(value).pill, className)} title={value}>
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
  kind: "value" | "person";
  max?: number;
  /** Wrap onto more lines instead of "+N" (detail view). */
  wrap?: boolean;
}) {
  if (wrap) max = values.length;
  const shown = values.slice(0, max);
  const more = values.length - shown.length;
  return (
    <span className={cn("flex min-w-0 max-w-full items-center gap-1", wrap && "flex-wrap gap-y-1.5")} title={values.join("; ")}>
      {shown.map((v) => (kind === "person" ? <PersonTag key={v} name={v} className="min-w-0" /> : <ValueTag key={v} value={v} className="min-w-0" />))}
      {more > 0 && (
        <span className="inline-flex shrink-0 items-center rounded-full border border-border bg-surface-2 px-1.5 py-0.5 text-[11px] font-semibold text-muted">
          +{more}
        </span>
      )}
    </span>
  );
}
