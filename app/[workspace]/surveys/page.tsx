"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClipboardCheck, Download, Plus } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { useAuth } from "@/components/providers/auth";
import { can } from "@/lib/auth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { surveyApi, type SurveyListRow } from "@/components/survey/api";

const STATUS_TONE = { draft: "slate", open: "green", closed: "amber" } as const;

export default function SurveysPage() {
  const { config } = useWorkspace();
  const { user } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const allowed = can(user?.role, "editTargets");
  const [rows, setRows] = useState<SurveyListRow[] | null>(null);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await surveyApi.list(config.id);
      setRows(r.surveys);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the surveys.");
    }
  }, [config.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (allowed) void load();
  }, [allowed, load]);

  const create = async () => {
    setCreating(true);
    try {
      const { survey } = await surveyApi.create(config.id);
      router.push(`/${config.id}/surveys/${survey.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create the survey.");
      setCreating(false);
    }
  };

  const exportList = async () => {
    if (!rows?.length) return;
    setExporting(true);
    try {
      const { downloadSurveyListExcel } = await import("@/lib/export/survey");
      await downloadSurveyListExcel(rows, config.name);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export the surveys.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Stakeholder Surveys"
        description="Ask the people who use the ATLAS portals how much time and money each one saves them, and get a report of what is cutting costs and improving efficiency, by portal, department and function."
        action={
          allowed ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => void exportList()} disabled={exporting || !rows?.length}>
                <Download className="h-4 w-4" /> {exporting ? "Exporting…" : "Export"}
              </Button>
              <Button onClick={() => void create()} disabled={creating}>
                <Plus className="h-4 w-4" /> {creating ? "Creating…" : "New survey"}
              </Button>
            </div>
          ) : undefined
        }
      />
      {!allowed ? (
        <Card>
          <EmptyState title="Managers and Admins only" message="Ask your manager to run a survey." />
        </Card>
      ) : error ? (
        <Card>
          <EmptyState title="Could not load the surveys" message={error} />
        </Card>
      ) : rows === null ? (
        <Card className="p-6 text-sm text-muted">Loading…</Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ClipboardCheck className="h-6 w-6" />}
            title="No surveys yet"
            message="Press New survey: it starts with your portals and 12 suggested questions (ratings, hours saved and written remarks), all editable."
          />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => (
            <Link key={r.def.id} href={`/${config.id}/surveys/${r.def.id}`}>
              <Card className="h-full p-4 transition-shadow hover:shadow-card-hover">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-foreground">{r.def.title}</p>
                  <Badge tone={STATUS_TONE[r.def.status]}>{r.def.status === "open" ? "Open" : r.def.status === "closed" ? "Closed" : "Draft"}</Badge>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {r.def.portals.length} portals · {r.def.questions.length} questions · created {new Date(r.def.createdAt).toLocaleDateString("en-GB")}
                </p>
                <p className="mt-3 text-2xl font-bold tabular-nums text-foreground">
                  {r.responses} <span className="text-sm font-medium text-muted">response{r.responses === 1 ? "" : "s"}</span>
                </p>
                {r.summary && r.summary.hoursPerMonth > 0 && (
                  <p className="mt-1 text-xs text-foreground">
                    {Math.round(r.summary.hoursPerMonth).toLocaleString("en-IN")} man-hours · ₹{r.summary.costPerMonth.toLocaleString("en-IN")} saved a month
                    {r.summary.impact !== null ? ` · impact ${r.summary.impact}` : ""}
                  </p>
                )}
                {r.summary && r.summary.owners > 0 && (
                  <p className="mt-0.5 text-[11px] text-muted">
                    {r.summary.ownersAnswered} of {r.summary.owners} portal owner{r.summary.owners === 1 ? "" : "s"} answered
                  </p>
                )}
                <p className="mt-1 text-[11px] text-muted">{r.analysedAt ? `AI analysis ${new Date(r.analysedAt).toLocaleDateString("en-GB")}` : "Not analysed yet"}</p>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
