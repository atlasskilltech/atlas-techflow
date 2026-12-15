"use client";

import { useState } from "react";
import { CheckCircle2, Download, FileSpreadsheet, Info } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { useAuth } from "@/components/providers/auth";
import { useTeamTypes } from "@/components/providers/team-types";
import { repository } from "@/lib/repo";
import { emptyState } from "@/lib/seed/seed";
import { exportFilename, triggerDownload, workspaceBlob } from "@/lib/export/excel";
import type { WorkspaceConfig, WorkspaceState } from "@/lib/types";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader, Spinner } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { isAdmin as isAdminRole } from "@/lib/auth/roles";

async function loadState(cfg: WorkspaceConfig): Promise<WorkspaceState> {
  const existing = await repository.load(cfg.id);
  return existing ?? emptyState(cfg);
}

export default function ExportPage() {
  const { config, state } = useWorkspace();
  const { user } = useAuth();
  const isAdmin = isAdminRole(user?.role);
  const { configs } = useTeamTypes();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  const downloadCurrent = async () => {
    setBusy("current");
    try {
      const blob = await workspaceBlob(config, state);
      triggerDownload(blob, exportFilename(config));
      toast.success("Excel file downloaded.");
    } catch {
      toast.error("Could not generate the Excel file.");
    } finally {
      setBusy(null);
    }
  };

  const downloadBoth = async () => {
    setBusy("both");
    try {
      for (const cfg of configs) {
        const st = cfg.id === config.id ? state : await loadState(cfg);
        const blob = await workspaceBlob(cfg, st);
        triggerDownload(blob, exportFilename(cfg));
      }
      toast.success(`${configs.length} workbooks downloaded.`);
    } catch {
      toast.error("Could not generate one of the files.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Export to Excel"
        description="Download your data in the exact format of the original Atlas scorecard template — all sheets, formulas, styling and validations preserved."
      />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title={`${config.name} scorecard`} subtitle={exportFilename(config)} />
          <CardBody className="space-y-4">
            <div className="flex items-center gap-3 rounded-lg bg-surface-2 p-3">
              <FileSpreadsheet className="h-8 w-8 text-green" />
              <div className="text-sm">
                <p className="font-medium text-foreground">Template-matched .xlsx</p>
                <p className="text-xs text-muted">Your roster, logs, targets and periods written into the input cells.</p>
              </div>
            </div>
            <Button onClick={downloadCurrent} disabled={busy !== null} className="w-full">
              {busy === "current" ? <Spinner /> : <Download className="h-4 w-4" />}
              Download {config.name} Excel
            </Button>
          </CardBody>
        </Card>

        {isAdmin && (
          <Card>
            <CardHeader title="All team types" subtitle={configs.map((c) => c.name).join(" + ")} />
            <CardBody className="space-y-4">
              <div className="flex items-center gap-3 rounded-lg bg-surface-2 p-3">
                <div className="flex -space-x-2">
                  <FileSpreadsheet className="h-8 w-8 text-green" />
                  <FileSpreadsheet className="h-8 w-8 text-primary" />
                </div>
                <div className="text-sm">
                  <p className="font-medium text-foreground">Download both</p>
                  <p className="text-xs text-muted">Generates one file per team type.</p>
                </div>
              </div>
              <Button variant="secondary" onClick={downloadBoth} disabled={busy !== null} className="w-full">
                {busy === "both" ? <Spinner /> : <Download className="h-4 w-4" />}
                Download all workbooks
              </Button>
            </CardBody>
          </Card>
        )}
      </div>

      <Card className="mt-5">
        <CardHeader title="What gets written" />
        <CardBody>
          <ul className="grid gap-2 sm:grid-cols-2">
            {[
              "Team Roster — members, roles and role groups",
              "All log sheets — your current entries (example rows removed)",
              "KPI Targets — targets, weights, SLA hours and thresholds",
              "Lists — your edited dropdown values",
              "Productivity Matrix — period start & end",
              "Individual Scorecard — member, reviewer and period",
              "Team / Individual Trend — first month",
              "Formulas, styling, conditional formatting & validations — untouched",
            ].map((item) => (
              <li key={item} className="flex items-start gap-2 text-sm text-muted">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green" />
                {item}
              </li>
            ))}
          </ul>
          <div className="mt-4 flex items-start gap-2 rounded-lg bg-surface-2 p-3 text-xs text-muted">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>
              Only the yellow input cells are written; the auto / formula columns recalculate when you open the file in
              Excel. The app computes the same KPIs independently, so the numbers match.
            </span>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
