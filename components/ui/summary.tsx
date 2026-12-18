"use client";

/**
 * The building blocks of the "tracking page" look shared by the log pages and
 * the Dashboard, Productivity Matrix, Team Actuals, Scorecard, Trends, Portal
 * Activity and Portal Tickets pages: number tiles with a coloured top edge,
 * uppercase section heads that fold away (each person's choice is
 * remembered), and one table-header style.
 */
import { useSyncExternalStore, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { TONES, TOTAL_ACCENT, type TagColor } from "@/lib/ui/tag-colors";
import type { Rating } from "@/lib/types";

/** Header row of a summary table: small uppercase labels on a tinted band. */
export const TABLE_HEAD = "border-b border-border bg-surface-2 text-[11px] uppercase tracking-wide text-muted";

/** One number tile with a coloured top edge; a button when it filters. */
export function StatTile({
  value,
  label,
  sub,
  color,
  on,
  onClick,
  title,
  icon,
}: {
  value: string;
  label: string;
  sub?: string;
  color: TagColor;
  on?: boolean;
  onClick?: () => void;
  title?: string;
  icon?: ReactNode;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className={cn("min-w-0 truncate font-bold leading-tight tabular-nums", value.length > 10 ? "py-0.5 text-base" : "text-xl", color.accent)} title={value}>
          {value}
        </div>
        {icon ? <span className={cn("mt-0.5 shrink-0 opacity-70 [&_svg]:h-4 [&_svg]:w-4", color.accent)}>{icon}</span> : null}
      </div>
      <div className="mt-0.5 truncate text-xs font-medium text-muted">{label}</div>
      {sub !== undefined && <div className="mt-0.5 truncate text-[11px] text-muted/80">{sub || "\u00a0"}</div>}
    </>
  );
  const cls = cn(
    "min-w-0 rounded-xl border border-t-[3px] border-border bg-surface px-3.5 py-2.5 text-left shadow-card",
    color.bar,
    on && "ring-2 ring-primary/50 border-primary/40",
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(cls, "transition-colors hover:bg-surface-2/60")} aria-pressed={on} title={title}>
      {body}
    </button>
  ) : (
    <div className={cls} title={title}>
      {body}
    </div>
  );
}

/** Many tiles stretch to fill the row; a few keep a tile's width instead of spreading thin. */
export function StatGrid({ count, className, children }: { count: number; className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        "grid gap-2.5",
        count >= 5 ? "[grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]" : "[grid-template-columns:repeat(auto-fill,minmax(190px,1fr))]",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** "Assigned to break-up" style section heading with a muted explanation. */
export function SectionHead({ title, children, className }: { title: string; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-1.5 mt-4 flex flex-wrap items-baseline gap-x-2 text-[11px]", className)}>
      <span className="font-bold uppercase tracking-wide text-foreground">{title}</span>
      {children ? <span className="text-muted">{children}</span> : null}
    </div>
  );
}

// ── Open / folded sections, remembered per browser ──────────────────────────

const FOLD_EVENT = "tt:section-fold";
const foldKey = (id: string) => `tt:section:${id}`;

function subscribe(cb: () => void) {
  window.addEventListener(FOLD_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(FOLD_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

function readFolded(id: string, defaultOpen: boolean): boolean {
  try {
    const v = localStorage.getItem(foldKey(id));
    return v === null ? !defaultOpen : v === "closed";
  } catch {
    return !defaultOpen;
  }
}

/** Whether section `id` is folded, and a setter; server render uses the default. */
export function useFolded(id: string, defaultOpen = true): [boolean, (folded: boolean) => void] {
  const folded = useSyncExternalStore(
    subscribe,
    () => readFolded(id, defaultOpen),
    () => !defaultOpen,
  );
  const set = (next: boolean) => {
    try {
      localStorage.setItem(foldKey(id), next ? "closed" : "open");
    } catch {
      /* private mode: not remembered */
    }
    window.dispatchEvent(new Event(FOLD_EVENT));
  };
  return [folded, set];
}

/**
 * A section with an uppercase head that folds its content away. `id` names the
 * remembered choice (put the workspace / user in it); `right` sits at the end
 * of the head (a link, a count) and stays visible when folded.
 */
export function Section({
  id,
  title,
  note,
  right,
  defaultOpen = true,
  className,
  children,
}: {
  id: string;
  title: string;
  note?: ReactNode;
  right?: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [folded, setFolded] = useFolded(id, defaultOpen);
  return (
    <section className={cn("mt-5 first:mt-0", className)}>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setFolded(!folded)}
          aria-expanded={!folded}
          className="group flex min-w-0 flex-wrap items-baseline gap-x-2 text-left text-[11px]"
          title={folded ? "Show this section" : "Hide this section"}
        >
          <span className="inline-flex items-center gap-1 font-bold uppercase tracking-wide text-foreground group-hover:text-primary">
            <ChevronDown className={cn("h-3.5 w-3.5 self-center transition-transform", folded && "-rotate-90")} aria-hidden />
            {title}
          </span>
          {note ? <span className="text-muted">{note}</span> : null}
          {folded ? <span className="font-medium text-primary">· show</span> : null}
        </button>
        {right ? <div className="text-[11px] text-muted">{right}</div> : null}
      </div>
      {!folded && children}
    </section>
  );
}

// ── Colours by meaning for the KPI pages ────────────────────────────────────

/** Rating → tile colour (Good is the brand's emerald, the rest by meaning). */
export const RATING_COLOR: Record<Rating, TagColor> = {
  Excellent: TONES.green,
  Good: TOTAL_ACCENT,
  "Needs improvement": TONES.amber,
  "Critical focus": TONES.red,
};

/** Attainment tone (on target / watch / below / no data) → tile colour. */
export const ATTAIN_COLOR: Record<"green" | "amber" | "red" | "muted", TagColor> = {
  green: TONES.green,
  amber: TONES.amber,
  red: TONES.red,
  muted: TONES.slate,
};
