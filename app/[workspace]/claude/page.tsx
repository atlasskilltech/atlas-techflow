"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bot,
  Copy,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Globe,
  KeyRound,
  Link2,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2,
  User as UserIcon,
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, Spinner } from "@/components/ui/misc";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { FilterBar, FilterSelect, SearchFilter } from "@/components/ui/filter-pills";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm";
import { cn, fmtDate } from "@/lib/utils";
import type { ClaudeAccountView, ClaudeProject, UsageTotals } from "@/lib/claude/types";

interface Payload {
  projects: ClaudeProject[];
  accounts: ClaudeAccountView[];
  usage: UsageTotals[];
  sharedGithub: boolean;
  canManageAccounts: boolean;
}

type Filter = "all" | "claude" | "manual" | "hidden";

const KIND_LABEL: Record<string, string> = { repo: "Repository", portal: "Portal", other: "Other" };
const ACCOUNT_LABEL: Record<string, string> = { github: "GitHub", anthropic: "Claude Console", push: "Push link" };

const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const ago = (iso: string | null) => {
  if (!iso) return "never";
  const d = (Date.now() - Date.parse(iso)) / 86400000;
  if (d < 1 / 24) return "just now";
  if (d < 1) return `${Math.round(d * 24)}h ago`;
  if (d < 45) return `${Math.round(d)}d ago`;
  return fmtDate(iso);
};

export default function ClaudeProjectsPage() {
  const { config, state } = useWorkspace();
  const toast = useToast();
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [accountFilter, setAccountFilter] = useState("");
  const [kindFilter, setKindFilter] = useState("");
  const [showAccounts, setShowAccounts] = useState(false);
  const [showAdd, setShowAdd] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/claude/projects", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not load projects");
      setData(json);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    // Async data load on mount; setState happens only after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const sync = async (accountId?: string) => {
    setSyncing(true);
    try {
      const res = await fetch("/api/claude/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(accountId ? { accountId } : {}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Sync failed");
      const results = (json.results ?? []) as { name: string; ok: boolean; message: string }[];
      if (!results.length) toast.info("Connect a Claude account first.");
      else if (json.ok) toast.success(results.map((r) => `${r.name}: ${r.message}`).join(" · "));
      else toast.error(results.filter((r) => !r.ok).map((r) => `${r.name}: ${r.message}`).join(" · "));
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  };

  const projects = useMemo(() => data?.projects ?? [], [data]);
  const visible = projects.filter((p) => !p.hidden);
  const claudeCount = visible.filter((p) => p.managed === "claude").length;
  const manualCount = visible.length - claudeCount;
  const hiddenCount = projects.length - visible.length;
  const totals = useMemo(() => {
    let commits = 0;
    let claudeCommits = 0;
    let sessions = 0;
    let prs = 0;
    for (const p of visible) {
      commits += p.stats.commits;
      claudeCommits += p.stats.claudeCommits;
      sessions += p.stats.sessions;
      prs += p.stats.claudePrs;
    }
    return { commits, claudeCommits, sessions, prs };
  }, [visible]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return projects
      .filter((p) => (filter === "hidden" ? p.hidden : !p.hidden))
      .filter((p) => (filter === "claude" ? p.managed === "claude" : filter === "manual" ? p.managed === "manual" : true))
      .filter((p) => !accountFilter || (accountFilter === "_manual" ? p.source === "manual" : p.accountId === accountFilter))
      .filter((p) => !kindFilter || p.kind === kindFilter)
      .filter(
        (p) =>
          !needle ||
          [p.displayName, p.name, p.fullName, p.description, p.language ?? "", p.notes].join(" ").toLowerCase().includes(needle),
      )
      .sort((a, b) => (b.stats.lastActivity ?? b.updatedAt ?? "").localeCompare(a.stats.lastActivity ?? a.updatedAt ?? ""));
  }, [projects, filter, q, accountFilter, kindFilter]);

  const log = config.logs.find((l) => l.key === config.projectLogKey);
  const logRecords = state.records[config.projectLogKey] ?? [];
  const logClaude = logRecords.filter((r) => r.source === "claude").length;

  return (
    <div>
      <PageHeader
        title="Claude Projects"
        description="Every repo, portal and build Claude has worked on, across all your Claude accounts. Open a project for its summary."
        action={
          <>
            <Button variant="outline" onClick={() => setShowAccounts(true)}>
              <Settings2 className="h-4 w-4" /> Accounts{data ? ` (${data.accounts.length})` : ""}
            </Button>
            <Button variant="outline" onClick={() => setShowAdd(true)}>
              <Plus className="h-4 w-4" /> Add project
            </Button>
            <Button onClick={() => sync()} disabled={syncing}>
              <RefreshCw className={cn("h-4 w-4", syncing && "animate-spin")} /> {syncing ? "Syncing…" : "Sync all"}
            </Button>
          </>
        }
      />

      {error && (
        <Card className="mb-4 border-red/30">
          <CardBody className="text-sm text-red">{error}</CardBody>
        </Card>
      )}

      {!data && !error ? (
        <div className="flex justify-center py-16">
          <Spinner className="h-6 w-6" />
        </div>
      ) : data ? (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            <FilterTile
              label="Claude-managed"
              value={claudeCount}
              hint="Click to list"
              icon={<Sparkles className="h-4 w-4" />}
              active={filter === "claude"}
              onClick={() => setFilter(filter === "claude" ? "all" : "claude")}
              tone="primary"
            />
            <FilterTile
              label="Manual"
              value={manualCount}
              hint="Click to list"
              icon={<UserIcon className="h-4 w-4" />}
              active={filter === "manual"}
              onClick={() => setFilter(filter === "manual" ? "all" : "manual")}
            />
            <FilterTile
              label="All projects"
              value={visible.length}
              hint={hiddenCount ? `${hiddenCount} hidden` : "Across accounts"}
              icon={<FolderGit2 className="h-4 w-4" />}
              active={filter === "all"}
              onClick={() => setFilter("all")}
            />
            <StatTile label="Commits by Claude" value={totals.claudeCommits} hint={`of ${totals.commits} commits`} />
            <StatTile label="Claude sessions" value={totals.sessions} hint="linked to commits & PRs" />
            <StatTile label="PRs by Claude" value={totals.prs} hint={`${data.accounts.length} account${data.accounts.length === 1 ? "" : "s"}`} />
          </div>

          {data.accounts.length === 0 && (
            <Card className="mb-5 border-dashed">
              <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5">
                  <Link2 className="mt-0.5 h-4 w-4 text-primary" />
                  <div className="text-sm text-muted">
                    <p className="font-medium text-foreground">Connect your first Claude account</p>
                    <p>
                      Add a GitHub account or organisation where Claude works — every repo becomes a project and Claude&apos;s
                      commits, branches and PRs are found automatically. Add a Claude Console key for usage, or a push link for
                      any other account.
                    </p>
                  </div>
                </div>
                {data.canManageAccounts && (
                  <Button onClick={() => setShowAccounts(true)}>
                    <Plus className="h-4 w-4" /> Connect account
                  </Button>
                )}
              </CardBody>
            </Card>
          )}

          <Card className="mb-5">
            <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:items-center">
              <FilterBar
                className="flex-1"
                canClear={Boolean(q || accountFilter || kindFilter)}
                onClear={() => {
                  setQ("");
                  setAccountFilter("");
                  setKindFilter("");
                }}
              >
                <SearchFilter value={q} onChange={setQ} placeholder="Search projects…" />
                <FilterSelect
                  label="Account"
                  allValue=""
                  allLabel="All accounts"
                  value={accountFilter}
                  onChange={setAccountFilter}
                  options={[...data.accounts.map((a) => ({ value: a.id, label: a.name })), { value: "_manual", label: "Added by hand" }]}
                />
                <FilterSelect
                  label="Type"
                  allValue=""
                  allLabel="All types"
                  value={kindFilter}
                  onChange={setKindFilter}
                  options={[
                    { value: "repo", label: "Repositories" },
                    { value: "portal", label: "Portals" },
                    { value: "other", label: "Other" },
                  ]}
                />
              </FilterBar>
              {hiddenCount > 0 && (
                <Button variant={filter === "hidden" ? "secondary" : "ghost"} size="sm" onClick={() => setFilter(filter === "hidden" ? "all" : "hidden")}>
                  Hidden ({hiddenCount})
                </Button>
              )}
            </div>
            <div className="px-4 py-2 text-xs text-muted">
              {filter === "claude" ? "Claude-managed · " : filter === "manual" ? "Manual · " : filter === "hidden" ? "Hidden · " : ""}
              {shown.length} project{shown.length === 1 ? "" : "s"}
            </div>
          </Card>

          {shown.length === 0 ? (
            <Card>
              <EmptyState
                icon={<FolderGit2 className="h-6 w-6" />}
                title={projects.length ? "No project matches" : "No projects yet"}
                message={projects.length ? "Change the search or filters." : "Connect an account and press Sync all, or add a project by hand."}
              />
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
              {shown.map((p) => (
                <ProjectCard key={p.id} p={p} href={`/${config.id}/claude/${encodeURIComponent(p.id)}`} />
              ))}
            </div>
          )}

          {data.usage.length > 0 && (
            <Card className="mt-5">
              <CardHeader title="Claude Code usage · last 30 days" subtitle="From Claude Console accounts (per person)" />
              <CardBody className="space-y-4">
                {data.usage.map((u) => (
                  <div key={u.accountId}>
                    <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold text-foreground">{u.accountName}</span>
                      <Badge tone="primary">{u.sessions} sessions</Badge>
                      <Badge>{u.commits} commits</Badge>
                      <Badge>{u.prs} PRs</Badge>
                      <Badge>+{u.linesAdded.toLocaleString()} / −{u.linesRemoved.toLocaleString()} lines</Badge>
                      <Badge tone="slate">{money(u.costCents)} est.</Badge>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-xs text-muted">
                            <th className="py-1.5 pr-3 font-medium">Person</th>
                            <th className="py-1.5 pr-3 text-right font-medium">Sessions</th>
                            <th className="py-1.5 pr-3 text-right font-medium">Commits</th>
                            <th className="py-1.5 pr-3 text-right font-medium">PRs</th>
                            <th className="py-1.5 pr-3 text-right font-medium">Lines added</th>
                            <th className="py-1.5 text-right font-medium">Est. cost</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {u.people.map((p) => (
                            <tr key={p.actor}>
                              <td className="py-1.5 pr-3 text-foreground">{p.actor}</td>
                              <td className="py-1.5 pr-3 text-right">{p.sessions}</td>
                              <td className="py-1.5 pr-3 text-right">{p.commits}</td>
                              <td className="py-1.5 pr-3 text-right">{p.prs}</td>
                              <td className="py-1.5 pr-3 text-right">{p.linesAdded.toLocaleString()}</td>
                              <td className="py-1.5 text-right">{money(p.costCents)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </CardBody>
            </Card>
          )}

          {log && (
            <p className="mt-5 text-xs text-muted">
              {log.label}: {logClaude} item{logClaude === 1 ? "" : "s"} marked Claude, {logRecords.length - logClaude} manual —{" "}
              <Link className="text-primary hover:underline" href={`/${config.id}/logs/${log.key}`}>
                open the log
              </Link>
              .
            </p>
          )}

          <AccountsModal
            open={showAccounts}
            onClose={() => setShowAccounts(false)}
            data={data}
            onChanged={load}
            onSync={sync}
            syncing={syncing}
          />
          <AddProjectModal open={showAdd} onClose={() => setShowAdd(false)} onAdded={load} />
        </>
      ) : null}
    </div>
  );
}

function FilterTile({
  label,
  value,
  hint,
  icon,
  active,
  onClick,
  tone,
}: {
  label: string;
  value: number;
  hint: string;
  icon: React.ReactNode;
  active: boolean;
  onClick: () => void;
  tone?: "primary";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-xl border bg-surface p-4 text-left shadow-sm transition hover:border-primary/50 hover:shadow-md",
        active ? "border-primary ring-2 ring-primary/20" : "border-border",
      )}
    >
      <div className="flex items-center justify-between text-xs text-muted">
        <span>{label}</span>
        <span className={cn(tone === "primary" ? "text-primary" : "text-muted")}>{icon}</span>
      </div>
      <p className={cn("mt-1 text-2xl font-bold", tone === "primary" ? "text-primary" : "text-foreground")}>{value}</p>
      <p className="text-[11px] text-muted">{hint}</p>
    </button>
  );
}

function StatTile({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <Card>
      <CardBody className="p-4">
        <span className="text-xs text-muted">{label}</span>
        <p className="mt-1 text-2xl font-bold text-foreground">{value.toLocaleString()}</p>
        <p className="text-[11px] text-muted">{hint}</p>
      </CardBody>
    </Card>
  );
}

function ProjectCard({ p, href }: { p: ClaudeProject; href: string }) {
  const share = p.stats.claudeShare;
  return (
    <Link href={href} className="group block">
      <Card className="h-full transition group-hover:border-primary/50 group-hover:shadow-md">
        <CardBody className="flex h-full flex-col gap-3 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-start gap-2.5">
              <div
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                  p.managed === "claude" ? "bg-accent text-primary" : "bg-surface-2 text-muted",
                )}
              >
                {p.kind === "portal" ? <Globe className="h-4 w-4" /> : p.source === "github" ? <GitBranch className="h-4 w-4" /> : <FolderGit2 className="h-4 w-4" />}
              </div>
              <div className="min-w-0">
                <p className="truncate font-semibold text-foreground group-hover:text-primary">{p.displayName || p.name}</p>
                <p className="truncate text-[11px] text-muted">
                  {p.source === "manual" ? "Added by hand" : p.fullName}
                  {p.accountName ? ` · ${p.accountName}` : ""}
                </p>
              </div>
            </div>
            <Badge tone={p.managed === "claude" ? "primary" : "slate"}>
              {p.managed === "claude" ? <Sparkles className="h-3 w-3" /> : <UserIcon className="h-3 w-3" />}
              {p.managed === "claude" ? "Claude" : "Manual"}
            </Badge>
          </div>
          {p.description && <p className="line-clamp-2 text-xs text-muted">{p.description}</p>}
          <div>
            <div className="mb-1 flex justify-between text-[11px] text-muted">
              <span>Claude share of commits</span>
              <span className="font-medium text-foreground">{pct(share)}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((share ?? 0) * 100)}%` }} />
            </div>
          </div>
          <div className="mt-auto grid grid-cols-4 gap-2 text-center">
            <Mini label="Commits" value={p.stats.commits} />
            <Mini label="Claude" value={p.stats.claudeCommits} />
            <Mini label="PRs" value={p.stats.prs} />
            <Mini label="Sessions" value={p.stats.sessions} />
          </div>
          <div className="flex items-center justify-between text-[11px] text-muted">
            <span>
              {KIND_LABEL[p.kind]}
              {p.language ? ` · ${p.language}` : ""}
            </span>
            <span>Last activity {ago(p.stats.lastActivity)}</span>
          </div>
        </CardBody>
      </Card>
    </Link>
  );
}

function Mini({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-surface-2 py-1.5">
      <p className="text-sm font-semibold text-foreground">{value.toLocaleString()}</p>
      <p className="text-[10px] text-muted">{label}</p>
    </div>
  );
}

// ── Accounts ────────────────────────────────────────────────────────────

function AccountsModal({
  open,
  onClose,
  data,
  onChanged,
  onSync,
  syncing,
}: {
  open: boolean;
  onClose: () => void;
  data: Payload;
  onChanged: () => Promise<void>;
  onSync: (id?: string) => Promise<void>;
  syncing: boolean;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<"github" | "anthropic" | "push">("github");
  const [form, setForm] = useState({ name: "", owner: "", repos: "", secret: "" });
  const [saving, setSaving] = useState(false);
  const [pushKey, setPushKey] = useState<{ name: string; key: string } | null>(null);
  const manage = data.canManageAccounts;

  const reset = () => {
    setAdding(false);
    setForm({ name: "", owner: "", repos: "", secret: "" });
  };

  const add = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/claude/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, ...form }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not add the account");
      if (json.pushKey) setPushKey({ name: form.name, key: json.pushKey });
      toast.success("Account connected");
      reset();
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const put = async (a: ClaudeAccountView, body: Record<string, unknown>) => {
    const res = await fetch(`/api/claude/accounts/${a.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || "Could not save");
    return json;
  };

  const remove = async (a: ClaudeAccountView) => {
    const ok = await confirm({
      title: `Remove ${a.name}?`,
      message: "Its synced projects and activity are removed too. Projects added by hand stay.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    await fetch(`/api/claude/accounts/${a.id}`, { method: "DELETE" });
    toast.success("Account removed");
    await onChanged();
  };

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <Modal open={open} onClose={onClose} title="Claude accounts" subtitle="Where Claude's work is read from" size="xl">
      <div className="space-y-3">
        {data.accounts.length === 0 && !adding && <p className="text-sm text-muted">No account connected yet.</p>}
        {data.accounts.map((a) => (
          <div key={a.id} className="rounded-xl border border-border p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-foreground">{a.name}</span>
                  <Badge tone="slate">{ACCOUNT_LABEL[a.kind]}</Badge>
                  {!a.enabled && <Badge tone="amber">Paused</Badge>}
                  <Badge tone={a.lastStatus === "ok" ? "green" : a.lastStatus === "error" ? "red" : "slate"}>
                    {a.lastStatus === "never" ? "Not synced yet" : a.lastStatus === "ok" ? `Synced ${ago(a.lastSyncAt)}` : "Last sync failed"}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {a.kind === "github" &&
                    `${a.owner}${a.repos ? ` · ${a.repos}` : " · every repo"} · ${
                      a.hasSecret ? `own token ${a.secretHint}` : a.usesSharedToken ? "uses the Portal Activity GitHub connection" : "no token yet"
                    }`}
                  {a.kind === "anthropic" && `Admin key ${a.secretHint || "not set"}`}
                  {a.kind === "push" && "Receives activity at /api/claude/ingest"}
                </p>
                {a.lastMessage && <p className={cn("mt-1 text-xs", a.lastStatus === "error" ? "text-red" : "text-muted")}>{a.lastMessage}</p>}
              </div>
              {manage && (
                <div className="flex flex-wrap gap-1.5">
                  {a.kind !== "push" && (
                    <Button size="sm" variant="outline" disabled={syncing} onClick={() => onSync(a.id)}>
                      <RefreshCw className={cn("h-3.5 w-3.5", syncing && "animate-spin")} /> Sync
                    </Button>
                  )}
                  {a.kind === "push" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        try {
                          const j = await put(a, { rotateKey: true });
                          setPushKey({ name: a.name, key: j.pushKey });
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : String(e));
                        }
                      }}
                    >
                      <KeyRound className="h-3.5 w-3.5" /> New key
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await put(a, { enabled: !a.enabled });
                      await onChanged();
                    }}
                  >
                    {a.enabled ? "Pause" : "Resume"}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => remove(a)} aria-label={`Remove ${a.name}`}>
                    <Trash2 className="h-3.5 w-3.5 text-red" />
                  </Button>
                </div>
              )}
            </div>
          </div>
        ))}

        {pushKey && (
          <div className="rounded-xl border border-primary/40 bg-accent p-3 text-sm">
            <p className="font-semibold text-foreground">Push key for {pushKey.name} — copy it now, it is shown once.</p>
            <CopyLine text={pushKey.key} />
            <p className="mt-2 text-xs text-muted">Send Claude work from any account (for example a Claude Code hook):</p>
            <CopyLine
              text={`curl -X POST ${origin}/api/claude/ingest -H "x-claude-key: ${pushKey.key}" -H "Content-Type: application/json" -d '{"repo":"owner/repo","session":"https://claude.ai/code/session_…","title":"What Claude did","actor":"you@atlas.edu"}'`}
            />
          </div>
        )}

        {manage && !adding && (
          <Button variant="outline" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> Connect an account
          </Button>
        )}

        {manage && adding && (
          <div className="rounded-xl border border-border p-3">
            <div className="mb-3 grid grid-cols-3 gap-2">
              {(["github", "anthropic", "push"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={cn(
                    "rounded-lg border p-2.5 text-left text-xs transition",
                    kind === k ? "border-primary bg-accent" : "border-border hover:border-primary/40",
                  )}
                >
                  <span className="flex items-center gap-1.5 font-semibold text-foreground">
                    {k === "github" ? <GitBranch className="h-3.5 w-3.5" /> : k === "anthropic" ? <Bot className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                    {ACCOUNT_LABEL[k]}
                  </span>
                  <span className="mt-0.5 block text-muted">
                    {k === "github"
                      ? "Repos where Claude commits and opens PRs"
                      : k === "anthropic"
                        ? "Claude Code usage per person (Admin key)"
                        : "Any other account sends its sessions"}
                  </span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Name" required>
                {(id) => (
                  <Input
                    id={id}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder={kind === "github" ? "ATLAS SkillTech GitHub" : kind === "anthropic" ? "ATLAS Claude Console" : "Prasun's Claude Max"}
                  />
                )}
              </Field>
              {kind === "github" && (
                <>
                  <Field label="GitHub user or organisation" required>
                    {(id) => <Input id={id} value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} placeholder="atlasskilltech" />}
                  </Field>
                  <Field label="Only these repos" help="Comma list. Blank = every repo the token can read.">
                    {(id) => <Input id={id} value={form.repos} onChange={(e) => setForm({ ...form, repos: e.target.value })} placeholder="atlas-techflow, uat-crm" />}
                  </Field>
                  <Field
                    label="Token"
                    help={data.sharedGithub ? "Blank = use the GitHub connection on Portal Activity." : "A GitHub token with read access to the repos."}
                  >
                    {(id) => <Input id={id} type="password" value={form.secret} onChange={(e) => setForm({ ...form, secret: e.target.value })} placeholder="ghp_…" />}
                  </Field>
                </>
              )}
              {kind === "anthropic" && (
                <Field label="Admin API key" required help="Claude Console → Settings → Admin keys. Works for Console organisations.">
                  {(id) => <Input id={id} type="password" value={form.secret} onChange={(e) => setForm({ ...form, secret: e.target.value })} placeholder="sk-ant-admin…" />}
                </Field>
              )}
            </div>
            {kind === "push" && (
              <p className="mt-2 text-xs text-muted">
                For Pro / Max / Team accounts: they have no reporting API, so each sends its work here. You get a key once the account is created.
              </p>
            )}
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="ghost" onClick={reset}>
                Cancel
              </Button>
              <Button onClick={add} disabled={saving || !form.name.trim()}>
                {saving ? "Connecting…" : "Connect"}
              </Button>
            </div>
          </div>
        )}
        {!manage && <p className="text-xs text-muted">Only an Admin can connect or change accounts.</p>}
      </div>
    </Modal>
  );
}

function CopyLine({ text }: { text: string }) {
  const toast = useToast();
  return (
    <div className="mt-1.5 flex items-start gap-2 rounded-lg border border-border bg-surface p-2">
      <code className="min-w-0 flex-1 text-[11px] break-all text-foreground">{text}</code>
      <Button
        size="icon"
        variant="ghost"
        aria-label="Copy"
        onClick={() => {
          navigator.clipboard?.writeText(text).then(
            () => toast.success("Copied"),
            () => toast.error("Copy failed — select the text instead"),
          );
        }}
      >
        <Copy className="h-4 w-4" />
      </Button>
    </div>
  );
}

// ── Add a project by hand ───────────────────────────────────────────────

function AddProjectModal({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: () => Promise<void> }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: "", kind: "portal", managedMode: "claude", url: "", homepage: "", description: "" });
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/claude/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not add the project");
      toast.success("Project added");
      setForm({ name: "", kind: "portal", managedMode: "claude", url: "", homepage: "", description: "" });
      onClose();
      await onAdded();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add a project"
      subtitle="A portal or build that isn't synced from an account"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving || !form.name.trim()}>
            {saving ? "Adding…" : "Add project"}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Name" required className="sm:col-span-2">
          {(id) => <Input id={id} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ATLAS VMS Portal" />}
        </Field>
        <Field label="Type">
          {(id) => (
            <Select id={id} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
              <option value="portal">Portal</option>
              <option value="repo">Repository</option>
              <option value="other">Other</option>
            </Select>
          )}
        </Field>
        <Field label="Built by">
          {(id) => (
            <Select id={id} value={form.managedMode} onChange={(e) => setForm({ ...form, managedMode: e.target.value })}>
              <option value="claude">Claude-managed</option>
              <option value="manual">Manual</option>
            </Select>
          )}
        </Field>
        <Field label="Repository / code link">
          {(id) => <Input id={id} value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://github.com/owner/repo" />}
        </Field>
        <Field label="Live site">
          {(id) => <Input id={id} value={form.homepage} onChange={(e) => setForm({ ...form, homepage: e.target.value })} placeholder="https://vms.atlasskilltech.app" />}
        </Field>
        <Field label="What it is" className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />}
        </Field>
      </div>
      <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
        <ExternalLink className="h-3.5 w-3.5" /> Synced repos appear on their own — add only what no account covers.
      </p>
    </Modal>
  );
}
