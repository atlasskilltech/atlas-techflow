"use client";

import Link from "next/link";
import { RefreshCw, Sparkles } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { describeRecord } from "@/lib/log/describe";
import { fmtDate } from "@/lib/utils";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge, SourceBadge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";

export default function ClaudeProjectsPage() {
  const { config, state } = useWorkspace();
  const toast = useToast();
  const log = config.logs.find((l) => l.key === config.projectLogKey)!;
  const all = state.records[config.projectLogKey] ?? [];

  const claudeItems = all.filter((r) => r.source === "claude");
  const manualCount = all.length - claudeItems.length;

  return (
    <div>
      <PageHeader
        title="Claude-managed projects"
        description={`Work tracked by Claude appears here with a badge. Items entered by hand in the ${log.label} are marked Manual.`}
        action={
          <Button onClick={() => toast.info("Coming soon: connects after the backend is added.")}>
            <RefreshCw className="h-4 w-4" /> Sync from Claude
          </Button>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatTile label="Claude-managed" value={claudeItems.length} tone="primary" />
        <StatTile label="Manual" value={manualCount} tone="slate" />
        <StatTile label={`Total ${log.label.toLowerCase()}`} value={all.length} tone="slate" />
      </div>

      <Card className="mb-5 border-dashed">
        <CardBody className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2">
            <Sparkles className="mt-0.5 h-4 w-4 text-primary" />
            <p className="text-sm text-muted">
              Every item carries a <code className="rounded bg-surface-2 px-1">source</code> of{" "}
              <strong className="text-foreground">claude</strong> or <strong className="text-foreground">manual</strong>.
              Once a backend is connected, “Sync from Claude” will pull Claude-run work automatically.
            </p>
          </div>
          <Link href={`/${config.id}/logs/${log.key}`}>
            <Button variant="outline" size="sm">
              Add manual item
            </Button>
          </Link>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Claude-managed items" subtitle={`${claudeItems.length} item${claudeItems.length === 1 ? "" : "s"}`} />
        {claudeItems.length === 0 ? (
          <EmptyState icon={<Sparkles className="h-6 w-6" />} title="No Claude-managed items yet" />
        ) : (
          <div className="divide-y divide-border">
            {claudeItems.slice(0, 50).map((rec) => {
              const d = describeRecord(config.projectLogKey, rec);
              return (
                <div key={rec.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">{d.title}</p>
                    <p className="text-[11px] text-muted">
                      {d.who ? `${d.who} · ` : ""}
                      {fmtDate(rec[d.dateKey])}
                    </p>
                  </div>
                  <SourceBadge source={rec.source} />
                </div>
              );
            })}
          </div>
        )}
        {claudeItems.length > 50 && (
          <div className="px-5 py-3 text-xs text-muted">Showing first 50. Use the {log.label} for the full list.</div>
        )}
      </Card>
    </div>
  );
}

function StatTile({ label, value, tone }: { label: string; value: number; tone: "primary" | "slate" }) {
  return (
    <Card>
      <CardBody className="p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted">{label}</span>
          <Badge tone={tone}>{tone === "primary" ? "✦" : "•"}</Badge>
        </div>
        <p className="mt-1 text-2xl font-bold text-foreground">{value}</p>
      </CardBody>
    </Card>
  );
}
