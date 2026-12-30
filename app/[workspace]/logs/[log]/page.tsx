"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { useWorkspace } from "@/components/providers/workspace-store";
import { PageHeader } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/filters";
import { LogTable } from "@/components/logs/log-table";
import { CombinedTickets, useVisibleRecords } from "@/components/logs/combined-tickets";
import { useAuth } from "@/components/providers/auth";

const DESCRIPTIONS: Record<string, string> = {
  tickets: "One row per ticket. Rows turn red if open past SLA, resolved late, or reopened.",
  onboarding: "One row per joiner / leaver. Rows turn red when overdue or completed late.",
  assets: "One row per asset. Rows turn red when antivirus is missing on an in-use device or dates are out of order.",
  workItems: "One row per work item. Rows turn red when overdue, late, or reworked.",
  releases: "One row per release. Rows turn red when rolled back or a critical defect appeared within 7 days.",
  bugs: "One row per bug / incident. Rows turn red if open past SLA, resolved late, or reopened.",
  platformHealth: "One row per platform per month. Rows turn red when a monthly check fails.",
};

type View = "workItems" | "bugs" | "all";

const VIEW_DESCRIPTIONS: Record<View, string> = {
  workItems: DESCRIPTIONS.workItems,
  bugs: DESCRIPTIONS.bugs,
  all: "Work items and bugs / incidents together, with one count. Each log keeps its own fields, SLA and KPIs.",
};

export default function LogPage() {
  const params = useParams();
  const { config } = useWorkspace();
  const { user } = useAuth();
  const logKey = String(params.log);
  const log = config.logs.find((l) => l.key === logKey);
  // The Work Item Log also shows the Bug & Incident Log, and both together, where the team has both;
  // the Bug & Incident Log's own address opens it on that tab (notifications and drill-downs link there).
  const workLog = config.logs.find((l) => l.key === "workItems");
  const combined = (logKey === "workItems" || logKey === "bugs") && !!workLog && config.logs.some((l) => l.key === "bugs");

  if (!log) {
    return (
      <Card>
        <div className="p-8 text-center text-sm text-muted">This log does not exist for {config.name}.</div>
      </Card>
    );
  }

  if (combined) return <WorkItemsWithBugs userId={user?.id ?? ""} label={workLog!.label} logKey={logKey} />;

  return (
    <div>
      <PageHeader title={log.label} description={DESCRIPTIONS[logKey]} />
      {/* re-mounted per log and person, so each starts from its own saved filters */}
      <LogTable key={`${logKey}:${user?.id ?? ""}`} logKey={logKey} />
    </div>
  );
}

function WorkItemsWithBugs({ userId, label, logKey }: { userId: string; label: string; logKey: string }) {
  const [view, setView] = useState<View>(() => {
    if (logKey === "bugs") return "bugs";
    if (typeof window === "undefined") return "workItems";
    const v = new URLSearchParams(window.location.search).get("view");
    return v === "bugs" || v === "all" ? v : "workItems";
  });
  // a link to the Bug & Incident Log while this page is open (e.g. a notification): show the Bugs tab
  const [seenLog, setSeenLog] = useState(logKey);
  if (seenLog !== logKey) {
    setSeenLog(logKey);
    if (logKey === "bugs") setView("bugs");
  }
  const [adding, setAdding] = useState<"workItems" | "bugs" | null>(null);
  const workCount = useVisibleRecords("workItems").length;
  const bugCount = useVisibleRecords("bugs").length;

  const show = (v: View) => {
    setView(v);
    const url = new URL(window.location.href);
    // reached on the Bug & Incident Log's address: changing tab moves to the Work Item Log's
    url.pathname = url.pathname.replace(/\/logs\/bugs$/, "/logs/workItems");
    if (v === "workItems") url.searchParams.delete("view");
    else url.searchParams.set("view", v);
    window.history.replaceState(window.history.state, "", url);
  };

  return (
    <div>
      <PageHeader title={label} description={VIEW_DESCRIPTIONS[view]} />
      <div className="mb-3">
        <Segmented
          aria-label="Which tickets"
          value={view}
          onChange={show}
          options={[
            { value: "workItems", label: "Work items", count: workCount },
            { value: "bugs", label: "Bugs & incidents", count: bugCount },
            { value: "all", label: "All tickets", count: workCount + bugCount, hint: "Work items + bugs / incidents" },
          ]}
        />
      </div>
      {view === "all" ? (
        <CombinedTickets
          onOpen={(t) => {
            // the log's table opens ?open=<id> when it mounts
            const url = new URL(window.location.href);
            url.searchParams.set("open", t.id);
            window.history.replaceState(window.history.state, "", url);
            show(t.logKey);
          }}
          onAdd={(k) => {
            setAdding(k);
            show(k);
          }}
        />
      ) : (
        // re-mounted per log and person, so each starts from its own saved filters
        <LogTable
          key={`${view}:${userId}`}
          logKey={view}
          startAdding={adding === view}
          onAddStarted={() => setAdding(null)}
        />
      )}
    </div>
  );
}
