"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ExternalLink,
  GitCommitHorizontal,
  GitPullRequest,
  Globe,
  MessageSquareCode,
  Save,
  Sparkles,
  Trash2,
  User as UserIcon,
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, Spinner } from "@/components/ui/misc";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm";
import { WeeklyWorkChart } from "@/components/charts/charts";
import { cn, fmtDate } from "@/lib/utils";
import type { ProjectDetail } from "@/lib/claude/types";

const KIND_LABEL: Record<string, string> = { repo: "Repository", portal: "Portal", other: "Other" };
const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

export default function ClaudeProjectDetailPage() {
  const { config } = useWorkspace();
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const id = decodeURIComponent(String(params.id ?? ""));
  const [p, setP] = useState<ProjectDetail | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ displayName: "", kind: "repo", managedMode: "auto", homepage: "", description: "", notes: "", hidden: false });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/claude/projects/${encodeURIComponent(id)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not load the project");
      setP(json);
      setForm({
        displayName: json.displayName || "",
        kind: json.kind,
        managedMode: json.managedMode,
        homepage: json.homepage || "",
        description: json.description || "",
        notes: json.notes || "",
        hidden: json.hidden,
      });
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [id]);
  useEffect(() => {
    // Async data load on mount; setState happens only after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const back = `/${config.id}/claude`;

  if (error)
    return (
      <div>
        <BackLink href={back} />
        <Card>
          <EmptyState title="Project not available" message={error} />
        </Card>
      </div>
    );
  if (!p)
    return (
      <div className="flex justify-center py-16">
        <Spinner className="h-6 w-6" />
      </div>
    );

  const s = p.stats;
  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/claude/projects/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not save");
      toast.success("Saved");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    const ok = await confirm({ title: `Delete ${p.displayName || p.name}?`, message: "The project is removed.", confirmLabel: "Delete", danger: true });
    if (!ok) return;
    const res = await fetch(`/api/claude/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Project deleted");
      router.push(back);
    } else toast.error((await res.json().catch(() => ({}))).error || "Could not delete");
  };

  const weekly = p.weekly.map((w) => ({ label: fmtDate(w.week).replace(/\s\d{4}$/, ""), claude: w.claude, manual: w.manual }));

  return (
    <div>
      <BackLink href={back} />
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 border-l-[3px] border-primary pl-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">{p.displayName || p.name}</h1>
            <Badge tone={p.managed === "claude" ? "primary" : "slate"}>
              {p.managed === "claude" ? <Sparkles className="h-3 w-3" /> : <UserIcon className="h-3 w-3" />}
              {p.managed === "claude" ? "Claude-managed" : "Manual"}
            </Badge>
            <Badge tone="slate">{KIND_LABEL[p.kind]}</Badge>
            {p.hidden && <Badge tone="amber">Hidden</Badge>}
          </div>
          <p className="mt-1 text-sm text-muted">
            {p.source === "manual" ? "Added by hand" : p.fullName}
            {p.accountName ? ` · ${p.accountName}` : ""}
            {p.language ? ` · ${p.language}` : ""} · {p.managedReason}
          </p>
          {p.description && <p className="mt-1 max-w-3xl text-sm text-foreground">{p.description}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {p.url && (
            <a href={p.url} target="_blank" rel="noopener noreferrer">
              <Button variant="outline" size="sm">
                <ExternalLink className="h-3.5 w-3.5" /> Code
              </Button>
            </a>
          )}
          {p.homepage && (
            <a href={p.homepage} target="_blank" rel="noopener noreferrer">
              <Button variant="outline" size="sm">
                <Globe className="h-3.5 w-3.5" /> Live site
              </Button>
            </a>
          )}
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile label="Claude share" value={pct(s.claudeShare)} hint={`${s.claudeCommits} of ${s.commits} commits`} accent />
        <Tile label="Commits" value={s.commits.toLocaleString()} hint={`${s.commits30d} in the last 30 days`} />
        <Tile label="Pull requests" value={s.prs.toLocaleString()} hint={`${s.mergedPrs} merged · ${s.openPrs} open · ${s.claudePrs} by Claude`} />
        <Tile label="Claude sessions" value={s.sessions.toLocaleString()} hint="Linked from commits & PRs" />
        <Tile label="Contributors" value={String(s.contributors.length)} hint={s.contributors.slice(0, 3).join(", ") || "—"} />
        <Tile label="Last activity" value={s.lastActivity ? fmtDate(s.lastActivity) : "—"} hint={s.firstActivity ? `since ${fmtDate(s.firstActivity)}` : "No activity yet"} />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Card>
            <CardHeader title="Weekly work · last 12 weeks" subtitle="Commits by Claude (green) and by people (grey)" />
            <CardBody>{s.commits ? <WeeklyWorkChart data={weekly} /> : <p className="py-8 text-center text-sm text-muted">No commits synced yet.</p>}</CardBody>
          </Card>

          <Card>
            <CardHeader title="Recent work" subtitle={`${p.recent.length} latest items`} />
            {p.recent.length === 0 ? (
              <EmptyState icon={<GitCommitHorizontal className="h-6 w-6" />} title="Nothing recorded yet" message="Sync the account, or send activity with a push link." />
            ) : (
              <div className="divide-y divide-border">
                {p.recent.map((e) => (
                  <div key={e.id} className="flex items-start gap-3 px-4 py-2.5 sm:px-5">
                    <span className={cn("mt-0.5", e.claude ? "text-primary" : "text-muted")}>
                      {e.kind === "pr" ? <GitPullRequest className="h-4 w-4" /> : e.kind === "session" ? <MessageSquareCode className="h-4 w-4" /> : <GitCommitHorizontal className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-foreground">
                        {e.url ? (
                          <a href={e.url} target="_blank" rel="noopener noreferrer" className="hover:text-primary hover:underline">
                            {e.title || "(no title)"}
                          </a>
                        ) : (
                          e.title || "(no title)"
                        )}
                      </p>
                      <p className="text-[11px] text-muted">
                        {e.author || "Unknown"} · {when(e.at)}
                        {e.branch && e.kind !== "pr" ? ` · ${e.branch}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      {e.state && <Badge tone={e.state === "merged" ? "green" : e.state === "open" ? "amber" : "slate"}>{e.state}</Badge>}
                      <Badge tone={e.claude ? "primary" : "slate"}>{e.claude ? "Claude" : "Manual"}</Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader title="Claude sessions" subtitle="Open a session on claude.ai" />
            {p.sessionList.length === 0 ? (
              <CardBody className="text-sm text-muted">No session links found in this project&apos;s commits or PRs.</CardBody>
            ) : (
              <div className="divide-y divide-border">
                {p.sessionList.map((x) => (
                  <a
                    key={x.id}
                    href={x.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm hover:bg-surface-2 sm:px-5"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-mono text-xs text-foreground">{x.id}</span>
                      <span className="text-[11px] text-muted">
                        {x.items} item{x.items === 1 ? "" : "s"} · {x.lastAt ? fmtDate(x.lastAt) : "—"}
                      </span>
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted" />
                  </a>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Who did the work" subtitle="Commits per contributor" />
            {p.topContributors.length === 0 ? (
              <CardBody className="text-sm text-muted">No commits yet.</CardBody>
            ) : (
              <CardBody className="space-y-2">
                {p.topContributors.map((c) => {
                  const max = p.topContributors[0].commits || 1;
                  return (
                    <div key={c.name}>
                      <div className="flex justify-between text-xs">
                        <span className={cn("font-medium", c.name === "Claude" ? "text-primary" : "text-foreground")}>{c.name}</span>
                        <span className="text-muted">{c.commits}</span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
                        <div
                          className={cn("h-full rounded-full", c.name === "Claude" ? "bg-primary" : "bg-slate-400")}
                          style={{ width: `${Math.round((c.commits / max) * 100)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </CardBody>
            )}
          </Card>

          <Card>
            <CardHeader title="Project details" subtitle="Kept when the account syncs again" />
            <CardBody className="space-y-3">
              <Field label="Name shown" help={p.source !== "manual" ? `Blank = ${p.name}` : undefined}>
                {(fid) => <Input id={fid} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} placeholder={p.name} />}
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Type">
                  {(fid) => (
                    <Select id={fid} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                      <option value="repo">Repository</option>
                      <option value="portal">Portal</option>
                      <option value="other">Other</option>
                    </Select>
                  )}
                </Field>
                <Field label="Built by">
                  {(fid) => (
                    <Select id={fid} value={form.managedMode} onChange={(e) => setForm({ ...form, managedMode: e.target.value })}>
                      <option value="auto">Decide from the work</option>
                      <option value="claude">Claude-managed</option>
                      <option value="manual">Manual</option>
                    </Select>
                  )}
                </Field>
              </div>
              <Field label="Live site">
                {(fid) => <Input id={fid} value={form.homepage} onChange={(e) => setForm({ ...form, homepage: e.target.value })} placeholder="https://…" />}
              </Field>
              <Field label="What it is">
                {(fid) => <Textarea id={fid} rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />}
              </Field>
              <Field label="Notes">
                {(fid) => <Textarea id={fid} rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />}
              </Field>
              <label className="flex items-center gap-2 text-sm text-foreground">
                <input type="checkbox" checked={form.hidden} onChange={(e) => setForm({ ...form, hidden: e.target.checked })} className="h-4 w-4 accent-[var(--primary)]" />
                Hide from the project list
              </label>
              <div className="flex justify-between gap-2 pt-1">
                {p.source === "manual" ? (
                  <Button variant="ghost" size="sm" onClick={remove}>
                    <Trash2 className="h-3.5 w-3.5 text-red" /> Delete
                  </Button>
                ) : (
                  <span />
                )}
                <Button size="sm" onClick={save} disabled={saving}>
                  <Save className="h-3.5 w-3.5" /> {saving ? "Saving…" : "Save"}
                </Button>
              </div>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}

function BackLink({ href }: { href: string }) {
  return (
    <Link href={href} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-primary">
      <ArrowLeft className="h-4 w-4" /> All Claude projects
    </Link>
  );
}

function Tile({ label, value, hint, accent }: { label: string; value: string; hint: string; accent?: boolean }) {
  return (
    <Card>
      <CardBody className="p-4">
        <span className="text-xs text-muted">{label}</span>
        <p className={cn("mt-1 text-2xl font-bold", accent ? "text-primary" : "text-foreground")}>{value}</p>
        <p className="truncate text-[11px] text-muted" title={hint}>
          {hint}
        </p>
      </CardBody>
    </Card>
  );
}
