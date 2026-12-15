import Link from "next/link";
import { ArrowRight, CalendarDays, ClipboardList, Sigma, UserRound } from "lucide-react";
import type { KpiDef, WorkspaceConfig } from "@/lib/types";
import { Badge } from "@/components/ui/badge";

const UNIT_LABEL: Record<KpiDef["unit"], string> = {
  count: "Count per month",
  ratio: "Percentage",
  rating: "Average rating (1–5)",
};
const FALLBACK_FIELD: Record<string, string> = { date: "Date", by: "Done by" };

/**
 * One card per KPI: what it measures, which log entries (tasks) feed it, the date
 * that places an entry in a period, who it is credited to and the fields it reads —
 * so a target can be set knowing exactly what has to be logged to meet it.
 */
export function KpiGuide({ config }: { config: WorkspaceConfig }) {
  const logOf = new Map(config.logs.map((l) => [l.key, l]));
  const areaLabel = new Map(config.areas.map((a) => [a.key, a.label]));
  const fieldLabel = (logKey: string, key: string) =>
    logOf.get(logKey)?.fields.find((f) => f.key === key)?.label ?? FALLBACK_FIELD[key] ?? key;

  return (
    <div className="grid gap-3 p-4 md:grid-cols-2 2xl:grid-cols-3">
      {config.kpis.map((k, i) => {
        const src = k.source;
        const log = src ? logOf.get(src.log) : undefined;
        const uses = (src?.uses ?? []).filter((u) => u !== src?.date && u !== src?.credit);
        return (
          <div
            key={k.id}
            id={`kpi-${k.id}`}
            className="scroll-mt-24 rounded-xl border border-border bg-surface p-4 target:border-primary target:ring-2 target:ring-primary/20"
          >
            <div className="flex items-start gap-3">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">
                {i + 1}
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-foreground">{k.shortName}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  <Badge tone="primary">{areaLabel.get(k.area) ?? k.area}</Badge>
                  <Badge tone="slate">{UNIT_LABEL[k.unit]}</Badge>
                </div>
              </div>
            </div>
            <p className="mt-3 text-[13px] leading-relaxed text-foreground">{k.measure}</p>
            {src && (
              <dl className="mt-3 space-y-1.5 rounded-lg bg-surface-2 p-3 text-xs">
                <div className="flex items-start gap-2">
                  <ClipboardList className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  <dt className="w-24 shrink-0 text-muted">Comes from</dt>
                  <dd className="text-foreground">
                    {log ? (
                      <Link href={`/${config.id}/logs/${log.key}`} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                        {log.label} <ArrowRight className="h-3 w-3" />
                      </Link>
                    ) : (
                      src.log
                    )}
                  </dd>
                </div>
                <div className="flex items-start gap-2">
                  <CalendarDays className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  <dt className="w-24 shrink-0 text-muted">In the period by</dt>
                  <dd className="text-foreground">{fieldLabel(src.log, src.date)}</dd>
                </div>
                <div className="flex items-start gap-2">
                  <UserRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  <dt className="w-24 shrink-0 text-muted">Credited to</dt>
                  <dd className="text-foreground">
                    The person in <span className="font-medium">{fieldLabel(src.log, src.credit)}</span> (each one, if several)
                  </dd>
                </div>
                {uses.length > 0 && (
                  <div className="flex items-start gap-2">
                    <Sigma className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                    <dt className="w-24 shrink-0 text-muted">Reads</dt>
                    <dd className="text-foreground">{uses.map((u) => fieldLabel(src.log, u)).join(", ")}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        );
      })}
    </div>
  );
}
