"use client";

import { useParams } from "next/navigation";
import { useWorkspace } from "@/components/providers/workspace-store";
import { PageHeader } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { LogTable } from "@/components/logs/log-table";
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

export default function LogPage() {
  const params = useParams();
  const { config } = useWorkspace();
  const { user } = useAuth();
  const logKey = String(params.log);
  const log = config.logs.find((l) => l.key === logKey);

  if (!log) {
    return (
      <Card>
        <div className="p-8 text-center text-sm text-muted">This log does not exist for {config.name}.</div>
      </Card>
    );
  }

  return (
    <div>
      <PageHeader title={log.label} description={DESCRIPTIONS[logKey]} />
      {/* re-mounted per log and person, so each starts from its own saved filters */}
      <LogTable key={`${logKey}:${user?.id ?? ""}`} logKey={logKey} />
    </div>
  );
}
