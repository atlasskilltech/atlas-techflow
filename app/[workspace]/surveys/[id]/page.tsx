"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Building2, Copy, Download, ExternalLink, LayoutGrid, Lock, Mail, Play, Save, Trash2, Undo2 } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { useAuth } from "@/components/providers/auth";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/field";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { TABLE_HEAD } from "@/components/ui/summary";
import { FilterBar, FilterSelect } from "@/components/ui/filter-pills";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { surveyApi, type SurveyBundle } from "@/components/survey/api";
import { SurveyBuilder } from "@/components/survey/builder";
import { SurveyReport } from "@/components/survey/report";
import { useHrDirectory } from "@/components/survey/hr";
import { NO_RECIPIENTS, RecipientPicker, recipientCount, type Recipients } from "@/components/survey/recipients";
import { ownerList, surveyProblem, type SurveyDef, type SurveyStatus } from "@/lib/survey/def";
import { responseHours } from "@/lib/survey/analysis";

type Tab = "report" | "build" | "share" | "responses";
const STATUS: Record<SurveyStatus, { label: string; tone: "slate" | "green" | "amber" }> = {
  draft: { label: "Draft", tone: "slate" },
  open: { label: "Open — taking answers", tone: "green" },
  closed: { label: "Closed", tone: "amber" },
};

export default function SurveyPage() {
  const { id } = useParams<{ id: string }>();
  const { config } = useWorkspace();
  const { user } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<SurveyBundle | null>(null);
  const [draft, setDraft] = useState<SurveyDef | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab | null>(null);
  const [exporting, setExporting] = useState(false);
  const [respFilter, setRespFilter] = useState({ dept: "", portal: "" });
  const [saving, setSaving] = useState(false);
  const [analysing, setAnalysing] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await surveyApi.get(id);
      setData(d);
      setDraft((cur) => cur ?? d.survey);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the survey.");
    }
  }, [id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (error) {
    return (
      <Card>
        <EmptyState title="Could not open the survey" message={error} />
      </Card>
    );
  }
  if (!data || !draft) return <Card className="p-6 text-sm text-muted">Loading…</Card>;

  const saved = data.survey;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const active: Tab = tab ?? (data.responses.length ? "report" : saved.status === "draft" ? "build" : "share");
  const sec = (name: string) => `survey-${name}:${id}:${user?.id ?? "anon"}`;

  const save = async (next: SurveyDef = draft): Promise<boolean> => {
    setSaving(true);
    try {
      const { survey } = await surveyApi.save(next);
      setData((d) => (d ? { ...d, survey } : d));
      setDraft(survey);
      toast.success("Survey saved.");
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the survey.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (status: SurveyStatus) => {
    const next = { ...draft, status };
    if (status === "open") {
      const problem = surveyProblem(next);
      if (problem) return toast.error(problem);
    }
    await save(next);
  };

  const analyse = async () => {
    setAnalysing(true);
    try {
      const r = await surveyApi.analyse(id);
      setData((d) => (d ? { ...d, analysis: r.analysis, analysedAt: r.analysedAt } : d));
      toast.success("AI analysis ready.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not analyse the survey.");
    } finally {
      setAnalysing(false);
    }
  };

  const exportSetup = async () => {
    setExporting(true);
    try {
      const { downloadSetupExcel } = await import("@/lib/export/survey");
      await downloadSetupExcel(draft, { unsaved: dirty });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export the survey.");
    } finally {
      setExporting(false);
    }
  };

  const exportShare = async () => {
    setExporting(true);
    try {
      const [links, { downloadShareExcel }] = await Promise.all([surveyApi.links(id), import("@/lib/export/survey")]);
      await downloadShareExcel(saved, links, data.responses.length);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export the links.");
    } finally {
      setExporting(false);
    }
  };

  const exportResponses = async () => {
    setExporting(true);
    try {
      const { shown, label } = filterResponses(data.responses, respFilter);
      const { downloadResponsesExcel } = await import("@/lib/export/survey");
      await downloadResponsesExcel(saved, shown, label);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export the responses.");
    } finally {
      setExporting(false);
    }
  };

  const exportReport = async () => {
    setExporting(true);
    try {
      const { downloadSurveyExcel } = await import("@/lib/export/survey");
      await downloadSurveyExcel(saved, data.responses, data.analysis);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export the report.");
    } finally {
      setExporting(false);
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Delete “${saved.title}”?`,
      message: `The survey and its ${data.responses.length} response${data.responses.length === 1 ? "" : "s"} are deleted for good. Export the report first if you need it.`,
      confirmLabel: "Delete survey",
      danger: true,
    });
    if (!ok) return;
    try {
      await surveyApi.remove(id);
      router.push(`/${config.id}/surveys`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the survey.");
    }
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: "report", label: `Report${data.responses.length ? ` (${data.responses.length})` : ""}` },
    { key: "build", label: "Build" },
    { key: "share", label: "Share" },
    { key: "responses", label: "Responses" },
  ];

  return (
    <div>
      <Link href={`/${config.id}/surveys`} className="mb-3 inline-flex items-center gap-1 text-xs text-muted hover:text-primary">
        <ArrowLeft className="h-3.5 w-3.5" /> All surveys
      </Link>
      <PageHeader
        title={saved.title}
        description={`${saved.portals.length} portals · ${saved.questions.length} questions · ${data.responses.length} response${data.responses.length === 1 ? "" : "s"}`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS[saved.status].tone}>{STATUS[saved.status].label}</Badge>
            {saved.status !== "open" ? (
              <Button onClick={() => void setStatus("open")} disabled={saving || dirty} title={dirty ? "Save your changes first" : "Start taking answers"}>
                <Play className="h-4 w-4" /> {saved.status === "closed" ? "Re-open" : "Open survey"}
              </Button>
            ) : (
              <Button variant="outline" onClick={() => void setStatus("closed")} disabled={saving || dirty}>
                <Lock className="h-4 w-4" /> Close survey
              </Button>
            )}
          </div>
        }
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "rounded-md px-4 py-1.5 text-sm font-medium transition-colors",
                active === t.key ? "bg-primary text-primary-foreground" : "text-muted hover:text-foreground",
              )}
            >
              {t.label}
              {t.key === "build" && dirty ? " •" : ""}
            </button>
          ))}
        </div>
        {active === "report" && (
          <Button variant="outline" onClick={() => void exportReport()} disabled={exporting} title="The report, every response and the survey's setup, as an Excel file">
            <Download className="h-4 w-4" /> {exporting ? "Exporting…" : "Export report"}
          </Button>
        )}
        {active === "responses" && (
          <Button
            variant="outline"
            onClick={() => void exportResponses()}
            disabled={exporting || (data.responses.length > 0 && !filterResponses(data.responses, respFilter).shown.length)}
            title={respFilter.dept || respFilter.portal ? "The responses the filters show, as an Excel file" : "Every response, as an Excel file"}
          >
            <Download className="h-4 w-4" /> {exporting ? "Exporting…" : "Export responses"}
          </Button>
        )}
        {active === "share" && (
          <Button variant="outline" onClick={() => void exportShare()} disabled={exporting} title="The survey link and every portal owner's personal link, as an Excel file">
            <Download className="h-4 w-4" /> {exporting ? "Exporting…" : "Export links"}
          </Button>
        )}
        {active === "build" && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => void exportSetup()}
              disabled={exporting}
              title={dirty ? "The survey as on screen, changes not saved yet included" : "Settings, questions, portals and owners, as an Excel file"}
            >
              <Download className="h-4 w-4" /> {exporting ? "Exporting…" : "Export"}
            </Button>
            <Button variant="outline" onClick={() => setDraft(saved)} disabled={!dirty || saving}>
              <Undo2 className="h-4 w-4" /> Discard
            </Button>
            <Button onClick={() => void save()} disabled={!dirty || saving}>
              <Save className="h-4 w-4" /> {saving ? "Saving…" : dirty ? "Save changes" : "Saved"}
            </Button>
          </div>
        )}
      </div>

      {active === "report" && (
        <SurveyReport
          survey={saved}
          responses={data.responses}
          insights={data.analysis}
          analysedAt={data.analysedAt}
          analysing={analysing}
          onAnalyse={() => void analyse()}
          sec={sec}
        />
      )}
      {active === "build" && <SurveyBuilder survey={draft} onChange={setDraft} locked={data.responses.length > 0} unsaved={dirty} />}
      {active === "share" && <Share bundle={data} onOpen={() => void setStatus("open")} onBuild={() => setTab("build")} />}
      {active === "responses" && (
        <Responses
          bundle={data}
          filter={respFilter}
          onFilter={setRespFilter}
          onDelete={async (rid) => {
            const ok = await confirm({ title: "Delete this response?", message: "It is removed from the report for good.", confirmLabel: "Delete", danger: true });
            if (!ok) return;
            try {
              await surveyApi.removeResponse(id, rid);
              setData((d) => (d ? { ...d, responses: d.responses.filter((r) => r.id !== rid) } : d));
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Could not delete the response.");
            }
          }}
        />
      )}

      <Card className="mt-8 border-red/30">
        <CardBody className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted">Delete this survey and all its responses.</p>
          <Button variant="danger" size="sm" onClick={() => void remove()}>
            <Trash2 className="h-4 w-4" /> Delete survey
          </Button>
        </CardBody>
      </Card>
    </div>
  );
}

function Share({ bundle, onOpen, onBuild }: { bundle: SurveyBundle; onOpen: () => void; onBuild: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const s = bundle.survey;
  const owners = ownerList(s);
  const answered = new Set(bundle.ownersAnswered ?? []);
  const waiting = owners.filter((o) => !answered.has(o.email));
  const [mailing, setMailing] = useState<string | null>(null); // "all" or an owner's e-mail
  const [exporting, setExporting] = useState(false);
  const exportOwners = async () => {
    setExporting(true);
    try {
      const { downloadOwnersExcel } = await import("@/lib/export/survey");
      await downloadOwnersExcel(s, bundle.responses, bundle.ownerResponses ?? {});
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export the portal owners.");
    } finally {
      setExporting(false);
    }
  };

  const mailOwners = async (one?: (typeof owners)[number]) => {
    const list = one ? [one] : waiting;
    if (!list.length) return;
    const ok = await confirm({
      title: one ? `E-mail ${one.name || one.email}?` : `E-mail ${list.length} portal owner${list.length === 1 ? "" : "s"}?`,
      message: one
        ? `${one.email} gets their personal link to rate ${one.portals.join(", ")}, from the Tech mailbox.`
        : `Each owner gets their personal link to rate their own portal(s), from the Tech mailbox.${answered.size ? ` ${answered.size} who already answered ${answered.size === 1 ? "is" : "are"} skipped.` : ""}`,
      confirmLabel: "Send",
    });
    if (!ok) return;
    setMailing(one ? one.email : "all");
    try {
      const r = await surveyApi.emailOwners(s.id, one ? [one.email] : undefined);
      if (r.note && !r.sent) toast.success(r.note);
      else if (r.failed) toast.error(`Sent ${r.sent}; ${r.failed} could not be sent (${r.failedEmails.slice(0, 3).join(", ")}${r.failed > 3 ? "…" : ""}).`);
      else toast.success(`E-mailed ${r.sent} portal owner${r.sent === 1 ? "" : "s"}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not e-mail the portal owners.");
    } finally {
      setMailing(null);
    }
  };
  const dir = useHrDirectory();
  const [to, setTo] = useState<Recipients>(NO_RECIPIENTS);
  const [emails, setEmails] = useState("");
  const [sending, setSending] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(bundle.link);
      toast.success("Link copied.");
    } catch {
      toast.error("Could not copy. Select the link and copy it.");
    }
  };

  const typed = emails
    .split(/[\s,;]+/)
    .map((e) => e.trim())
    .filter(Boolean);

  const send = async () => {
    setSending(true);
    try {
      const r = await surveyApi.invite(s.id, to.departments, typed, to.people);
      const noMail = r.unknown ? ` ${r.unknown} had no e-mail in HRMS.` : "";
      if (r.failed) toast.error(`Sent ${r.sent}; ${r.failed} could not be sent (${r.failedEmails.slice(0, 3).join(", ")}${r.failed > 3 ? "…" : ""}).${noMail}`);
      else if (r.unknown) toast.error(`Invitation sent to ${r.sent} ${r.sent === 1 ? "person" : "people"}.${noMail}`);
      else toast.success(`Invitation sent to ${r.sent} ${r.sent === 1 ? "person" : "people"}.`);
      setTo(NO_RECIPIENTS);
      setEmails("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send the invitations.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid gap-5">
      {s.status !== "open" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber/40 bg-amber-soft px-4 py-3 text-sm text-amber">
          <span>{s.status === "draft" ? "The survey is a draft: the link shows “not open yet” until you open it." : "The survey is closed: the link no longer takes answers."}</span>
          <Button size="sm" onClick={onOpen}>
            <Play className="h-3.5 w-3.5" /> {s.status === "closed" ? "Re-open" : "Open survey"}
          </Button>
        </div>
      )}
      <Card>
        <CardHeader title="Survey link" subtitle="Anyone with this link can answer. Share it on WhatsApp, Teams or a staff e-mail." />
        <CardBody>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-foreground">{bundle.link}</code>
            <Button variant="outline" size="sm" onClick={() => void copy()}>
              <Copy className="h-3.5 w-3.5" /> Copy
            </Button>
            <a href={bundle.link} target="_blank" rel="noreferrer">
              <Button variant="outline" size="sm">
                <ExternalLink className="h-3.5 w-3.5" /> Preview
              </Button>
            </a>
            <Button
              size="sm"
              onClick={() => void mailOwners()}
              disabled={mailing !== null || s.status !== "open" || !waiting.length}
              title={
                s.status !== "open"
                  ? "Open the survey first"
                  : !owners.length
                    ? "Add portal owners in Build"
                    : !waiting.length
                      ? "Every portal owner has answered"
                      : "Each owner gets their personal link from the Tech mailbox"
              }
            >
              <Mail className="h-3.5 w-3.5" /> {mailing === "all" ? "Sending…" : `E-mail portal owners${waiting.length ? ` (${waiting.length})` : ""}`}
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader
          title={`Portal owners (${owners.length})`}
          subtitle="Owners get a personal link: their details come from HRMS and they rate their own portal(s) only. Sent from the Tech mailbox."
          action={
            <Button variant="outline" size="sm" onClick={() => void exportOwners()} disabled={exporting}>
              <Download className="h-3.5 w-3.5" /> {exporting ? "Exporting…" : "Export"}
            </Button>
          }
        />
        {!owners.length ? (
          <CardBody>
            <p className="text-sm text-muted">
              No owners yet.{" "}
              <button type="button" className="font-medium text-primary hover:underline" onClick={onBuild}>
                Add them in Build
              </button>
              , next to each portal.
            </p>
          </CardBody>
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={cn(TABLE_HEAD, "text-left")}>
                  <th className="px-3 py-2 font-semibold">Owner</th>
                  <th className="px-3 py-2 font-semibold">Department</th>
                  <th className="px-3 py-2 font-semibold">Portals</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {owners.map((o) => {
                  const done = answered.has(o.email);
                  return (
                    <tr key={o.email} className="border-t border-border">
                      <td className="px-3 py-2">
                        <div className="text-foreground">{o.name || o.email}</div>
                        <div className="text-[11px] text-muted">{[o.designation, o.email].filter(Boolean).join(" · ")}</div>
                      </td>
                      <td className="px-3 py-2 text-muted">{o.department || "—"}</td>
                      <td className="px-3 py-2 text-xs text-foreground">{o.portals.join(", ")}</td>
                      <td className="px-3 py-2">
                        <Badge tone={done ? "green" : "neutral"}>{done ? "Answered" : "Not yet"}</Badge>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button size="sm" variant="ghost" onClick={() => void mailOwners(o)} disabled={mailing !== null || s.status !== "open"}>
                          <Mail className="h-3.5 w-3.5" /> {mailing === o.email ? "Sending…" : done ? "Send again" : "Send"}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title="E-mail invitations"
          subtitle={`Each person gets their own link${s.anonymous ? "" : " (answering again updates their answers)"}. Choose a department, then the people in it (or everyone), and / or type addresses. A portal owner gets the e-mail to rate their own portal.`}
        />
        <CardBody className="grid gap-4">
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted">Department, then the people in it</p>
            {dir === null ? (
              <p className="text-sm text-muted">Loading departments from HRMS…</p>
            ) : dir.departments.length === 0 ? (
              <p className="text-sm text-muted">HRMS can&apos;t be read right now; type the addresses below.</p>
            ) : (
              <RecipientPicker dir={dir} owners={owners} value={to} onChange={setTo} />
            )}
          </div>
          <label>
            <span className="mb-1 block text-xs font-medium text-muted">E-mail addresses (comma, space or one per line)</span>
            <Textarea rows={3} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="name@atlasuniversity.edu.in" />
          </label>
          <div>
            <Button onClick={() => void send()} disabled={sending || s.status !== "open" || (!to.departments.length && !to.people.length && !typed.length)}>
              <Mail className="h-4 w-4" /> {sending ? "Sending…" : `Send invitations${recipientCount(dir, to) + typed.length ? ` (${recipientCount(dir, to) + typed.length})` : ""}`}
            </Button>
            {s.status !== "open" && <p className="mt-1 text-xs text-muted">Open the survey to send invitations.</p>}
          </div>
        </CardBody>
      </Card>
    </div>
  );
}

/** The responses the Responses tab's filters leave, and a label for the file name. Pure. */
function filterResponses(responses: SurveyBundle["responses"], f: { dept: string; portal: string }) {
  return {
    shown: responses.filter((r) => (!f.dept || r.respondent.department === f.dept) && (!f.portal || r.portals.includes(f.portal))),
    label: [f.dept, f.portal].filter(Boolean).join(" · "),
  };
}

function Responses({
  bundle,
  filter,
  onFilter,
  onDelete,
}: {
  bundle: SurveyBundle;
  filter: { dept: string; portal: string };
  onFilter: (f: { dept: string; portal: string }) => void;
  onDelete: (id: string) => void;
}) {
  const { survey, responses } = bundle;
  const { dept, portal } = filter;
  const setDept = (v: string) => onFilter({ ...filter, dept: v });
  const setPortal = (v: string) => onFilter({ ...filter, portal: v });
  if (!responses.length) {
    return (
      <Card>
        <EmptyState title="No responses yet" message="Answers appear here as soon as they are sent. Export responses already gives the sheet with its columns." />
      </Card>
    );
  }
  const depts = [...new Set(responses.map((r) => r.respondent.department))].sort();
  const portals = survey.portals.filter((p) => responses.some((r) => r.portals.includes(p)));
  const { shown } = filterResponses(responses, filter);
  const totalHours = shown.reduce((s, r) => s + responseHours(survey, r), 0);
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <FilterBar>
          <FilterSelect
            label="Department"
            icon={<Building2 className="h-4 w-4" />}
            value={dept}
            onChange={setDept}
            options={[{ value: "", label: "All" }, ...depts.map((d) => ({ value: d, label: d }))]}
          />
          <FilterSelect
            label="Portal"
            icon={<LayoutGrid className="h-4 w-4" />}
            value={portal}
            onChange={setPortal}
            options={[{ value: "", label: "All" }, ...portals.map((p) => ({ value: p, label: p }))]}
          />
        </FilterBar>
        <span className="text-xs text-muted">
          {shown.length} of {responses.length} · {Math.round(totalHours * 10) / 10} h saved / week
        </span>
      </div>
      {!shown.length ? (
        <EmptyState title="No responses match" message="Try another department or portal." />
      ) : (
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className={cn(TABLE_HEAD, "text-left")}>
              <th className="px-3 py-2 font-semibold">Submitted</th>
              {!survey.anonymous && <th className="px-3 py-2 font-semibold">Name</th>}
              <th className="px-3 py-2 font-semibold">Department</th>
              <th className="px-3 py-2 font-semibold">Function</th>
              <th className="px-3 py-2 font-semibold">Portals</th>
              <th className="px-3 py-2 text-right font-semibold">Hours saved / week</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {[...shown].reverse().map((r) => (
              <tr key={r.id} className="border-t border-border">
                <td className="whitespace-nowrap px-3 py-2 text-xs text-muted">{new Date(r.submittedAt).toLocaleString("en-GB")}</td>
                {!survey.anonymous && (
                  <td className="px-3 py-2">
                    <div className="text-foreground">{r.respondent.name || "—"}</div>
                    <div className="text-[11px] text-muted">{r.respondent.email}</div>
                  </td>
                )}
                <td className="px-3 py-2 text-foreground">{r.respondent.department}</td>
                <td className="px-3 py-2 text-muted">{r.respondent.function || "—"}</td>
                <td className="px-3 py-2 text-xs text-muted">{r.portals.join(", ") || "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums text-foreground">{Math.round(responseHours(survey, r) * 10) / 10}</td>
                <td className="px-3 py-2 text-right">
                  <button className="rounded p-1 text-muted hover:text-red" aria-label="Delete response" onClick={() => onDelete(r.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
    </Card>
  );
}
