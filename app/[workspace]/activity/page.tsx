"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleDot, ExternalLink, Globe, Layers, Network, RefreshCw, Shapes, Trash2, UserRound } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { useAuth } from "@/components/providers/auth";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/field";
import { DateRangeFilter, FilterBar, FilterSelect, SearchFilter } from "@/components/ui/filter-pills";
import { EmptyState, PageHeader, Spinner } from "@/components/ui/misc";
import { categoryOf, cleanTitle, portalLabel, titleMeta, typeLabel } from "@/lib/sync/display";
import { useToast } from "@/components/ui/toast";
import { fmtDateTime, fmtDate, fmtKnownTime, istDay } from "@/lib/utils";
import { isAdmin as isAdminRole } from "@/lib/auth/roles";
import { Section, StatGrid, StatTile, TABLE_HEAD } from "@/components/ui/summary";
import { PersonTag, StatusTag, ValueTag } from "@/components/ui/tags";
import { TILE_ACCENTS, TONES } from "@/lib/ui/tag-colors";
import { cn } from "@/lib/utils";

interface Activity {
  id: string;
  itemKey: string;
  source: string;
  kind: string;
  ref: string;
  title: string;
  itemType: string | null;
  category: string | null;
  priority: string | null;
  status: string;
  memberEmail: string;
  memberName: string;
  roles: string[];
  requester: string | null;
  url: string | null;
  eventAt: string | null;
  actedAt: string | null;
  resolvedAt: string | null;
}

interface SyncStatus {
  enabled: boolean;
  intervalMin: number;
  since: string;
  running: boolean;
  sources: {
    id: string;
    label: string;
    mode: "api" | "db";
    configured: boolean;
    lastRunAt: string | null;
    lastOkAt: string | null;
    lastError: string | null;
    lastCount: number;
  }[];
  team: { email: string; name: string }[];
  aliases: { id: string; source: string; alias: string; memberEmail: string }[];
  uptime?: { at: string; status: "ok" | "not_configured" | "error"; error?: string; sites: number; read: string[]; assumed: string[] } | null;
  infra?: { at: string; ok: boolean; platforms: number; updated: number; problems: string[] } | null;
  connections: {
    source: string;
    baseUrl: string;
    hasSecret: boolean;
    secretHint: string;
    enabled: boolean;
    updatedAt: string | null;
    updatedBy: string | null;
  }[];
}

/** Where an admin gets each portal's API address and key. */
const CONNECT_HELP: Record<string, { url: string; key: string }> = {
  crm: { url: "https://<crm domain>/api/intos/v1", key: "CRM → Settings → IntelligenceOS Connector — copy the existing API key (do NOT regenerate it)" },
  career: { url: "https://<career domain>/api/intos/v1", key: "Career Service → Admin → Settings → IntelligenceOS — copy the existing API key (do NOT regenerate it)" },
  international: { url: "https://<international domain>/api/intos/v1", key: "International → Settings → VOYA → create a key with scope voya.read" },
  hr: { url: "https://<hrms domain>/agent-api", key: "HRMS → Admin → Agent API → create a key with scope admin.read" },
  dashboard: { url: "https://<dashboard domain>/agent-api", key: "ATLAS Dashboard → Agent API keys → create a key with scope tickets.read and 'Require user' OFF" },
  procurement: {
    url: "https://<procurement domain>/agent-api",
    key: "Procurement → Users & Access → AI Access → create an IntelligenceOS key with Read only access",
  },
  github: { url: "atlasskilltech", key: "GitHub → Settings → Developer settings → fine-grained token, read-only Contents, Pull requests, Actions (releases) and Dependabot alerts (patches on time)" },
  aws: {
    url: "ap-south-1",
    key: "AWS → IAM → a user with only the read-only policy in the README → Security credentials → Create access key. Tag each server and database Platform = its platform here (\"CRM + HRMS\" when they share it, \"Shared\" for all), and switch that tag on under Billing → Cost allocation tags.",
  },
  webinsight: {
    url: "https://<web insights domain>/api/agent-api",
    key: "Web Insights → Settings → Agent API → generate a key with scope operations.read (Backend & server). Feeds platform uptime into the Platform Health Log.",
  },
};

const PORTALS: Record<string, string> = {
  crm: "CRM",
  career: "Career Service",
  international: "International",
  hr: "HRMS",
  dashboard: "ATLAS Dashboard",
  procurement: "Procurement",
  github: "GitHub",
  techtrack: "TechTrack",
  webinsight: "Web Insights (uptime)",
  aws: "AWS (backups, patches, cost)",
};

const DONE = new Set(["resolved", "closed", "invalid", "merged"]);
/** Work items shown per page. */
const PAGE_SIZE = 10;

/** One activity row with every field in the shape the page expects, whatever the API sent. */
function cleanRow(raw: unknown): Activity | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const opt = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
  const memberEmail = str(r.memberEmail);
  const itemKey = str(r.itemKey) || str(r.id);
  if (!memberEmail || !itemKey) return null;
  return {
    id: str(r.id) || itemKey,
    itemKey,
    source: str(r.source),
    kind: str(r.kind),
    ref: str(r.ref),
    title: str(r.title),
    itemType: opt(r.itemType),
    category: opt(r.category),
    priority: opt(r.priority),
    status: str(r.status),
    memberEmail,
    memberName: str(r.memberName),
    roles: Array.isArray(r.roles) ? r.roles.map(String) : str(r.roles).split(",").filter(Boolean),
    requester: opt(r.requester),
    url: opt(r.url),
    eventAt: opt(r.eventAt),
    actedAt: opt(r.actedAt),
    resolvedAt: opt(r.resolvedAt),
  };
}

function ago(iso: string | null): string {
  if (!iso) return "never";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return fmtDate(iso);
}

/** "in progress" → "In progress". */
function sentence(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export default function PortalActivityPage() {
  const { config } = useWorkspace();
  const { user } = useAuth();
  const toast = useToast();
  const canSeeSync = isAdminRole(user?.role) || user?.role === "Manager";
  const isAdmin = isAdminRole(user?.role);

  const [from, setFrom] = useState("2026-07-01");
  const [to, setTo] = useState(() => istDay());
  const [member, setMember] = useState("all");
  const [portal, setPortal] = useState("all");
  const [kind, setKind] = useState("all");
  const [search, setSearch] = useState("");
  const [itemStatus, setItemStatus] = useState("all");
  const [itemType, setItemType] = useState("all");
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<Activity[] | null>(null);
  const [rowsError, setRowsError] = useState("");
  const [status, setStatus] = useState<SyncStatus | null>(null);

  const loadRows = useCallback(async () => {
    try {
      const res = await fetch(`/api/workspace/${config.id}/activity?from=${from}&to=${to}`, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(data)) {
        setRowsError(
          (data && typeof data === "object" && "error" in data && String(data.error)) ||
            `The activity list could not load (HTTP ${res.status}).`,
        );
        setRows((prev) => prev ?? []);
        return;
      }
      setRowsError("");
      setRows(data.map(cleanRow).filter((x): x is Activity => x !== null));
    } catch {
      setRowsError("The activity list could not load. Check your connection and try again.");
      setRows((prev) => prev ?? []);
    }
  }, [config.id, from, to]);

  const loadStatus = useCallback(async () => {
    if (!canSeeSync) return;
    try {
      const res = await fetch("/api/sync", { cache: "no-store" });
      if (res.ok) setStatus(await res.json());
    } catch {
      /* status is optional */
    }
  }, [canSeeSync]);

  useEffect(() => {
    // Async data load; setState happens only after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadRows();
  }, [loadRows]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadStatus();
    const t = setInterval(() => {
      void loadStatus();
      void loadRows();
    }, 60_000);
    return () => clearInterval(t);
  }, [loadStatus, loadRows]);

  const members = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rows ?? []) m.set(r.memberEmail, r.memberName || r.memberEmail);
    for (const t of status?.team ?? []) m.set(t.email, t.name);
    return [...m.entries()].sort((a, b) => String(a[1] ?? "").localeCompare(String(b[1] ?? "")));
  }, [rows, status]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (rows ?? []).filter(
      (r) =>
        (member === "all" || r.memberEmail === member) &&
        (portal === "all" || r.source === portal) &&
        (kind === "all" || r.kind === kind) &&
        (!q || `${r.ref} ${r.title} ${r.category ?? ""} ${r.requester ?? ""}`.toLowerCase().includes(q)),
    );
  }, [rows, member, portal, kind, search]);

  /** Per-member totals for the current filter. */
  const summary = useMemo(() => {
    const out = new Map<
      string,
      { name: string; tickets: Set<string>; resolved: Set<string>; open: Set<string>; commits: number; prs: number; byPortal: Map<string, number> }
    >();
    for (const r of filtered) {
      const s = out.get(r.memberEmail) ?? {
        name: r.memberName || r.memberEmail,
        tickets: new Set<string>(),
        resolved: new Set<string>(),
        open: new Set<string>(),
        commits: 0,
        prs: 0,
        byPortal: new Map<string, number>(),
      };
      if (r.kind === "ticket") {
        s.tickets.add(r.itemKey);
        if (DONE.has(r.status)) s.resolved.add(r.itemKey);
        else s.open.add(r.itemKey);
      } else if (r.kind === "commit") s.commits++;
      else if (r.kind === "pr") s.prs++;
      s.byPortal.set(r.source, (s.byPortal.get(r.source) ?? 0) + 1);
      out.set(r.memberEmail, s);
    }
    return [...out.entries()].sort((a, b) => b[1].tickets.size + b[1].commits - (a[1].tickets.size + a[1].commits));
  }, [filtered]);

  /** One row per item, with everyone on the team who worked it — newest first. */
  const allItems = useMemo(() => {
    const byItem = new Map<string, { row: Activity; people: { name: string; roles: string[] }[] }>();
    for (const r of filtered) {
      const it = byItem.get(r.itemKey) ?? { row: r, people: [] };
      it.people.push({ name: r.memberName, roles: r.roles });
      byItem.set(r.itemKey, it);
    }
    return [...byItem.values()].sort((a, b) => (b.row.eventAt ?? "").localeCompare(a.row.eventAt ?? ""));
  }, [filtered]);

  /** Totals for the summary tiles (each item once, however many people worked it). */
  const totals = useMemo(() => {
    const t = { tickets: 0, resolved: 0, open: 0, commits: 0, prs: 0, releases: 0 };
    for (const { row } of allItems) {
      if (row.kind === "ticket") {
        t.tickets++;
        if (DONE.has(row.status)) t.resolved++;
        else t.open++;
      } else if (row.kind === "commit") t.commits++;
      else if (row.kind === "pr") t.prs++;
      else if (row.kind === "release") t.releases++;
    }
    return t;
  }, [allItems]);
  const sec = (name: string) => `activity-${name}:${config.id}:${user?.id ?? "anon"}`;
  /** A tile filters by type (and ticket status); clicking the chosen one again clears it. */
  const tileOn = (k: string, st = "all") => kind === k && itemStatus === st;
  const tileClick = (k: string, st = "all") => {
    const on = tileOn(k, st);
    setKind(on ? "all" : k);
    setItemStatus(on ? "all" : st);
  };

  /** Item types present (bug_fix, enhancement, commit, …) for the Type filter. */
  const itemTypes = useMemo(
    () => [...new Set(allItems.map((i) => i.row.itemType).filter((t): t is string => Boolean(t)))].sort(),
    [allItems],
  );

  /** Work-items table filters: status group and item type. */
  const items = useMemo(
    () =>
      allItems.filter(
        ({ row }) =>
          (itemStatus === "all" ||
            (itemStatus === "open" && !DONE.has(row.status)) ||
            (itemStatus === "done" && DONE.has(row.status))) &&
          (itemType === "all" || row.itemType === itemType),
      ),
    [allItems, itemStatus, itemType],
  );

  // Any filter change goes back to page 1.
  const filterKey = `${from}|${to}|${member}|${portal}|${kind}|${search}|${itemStatus}|${itemType}`;
  const [lastFilterKey, setLastFilterKey] = useState(filterKey);
  if (lastFilterKey !== filterKey) {
    setLastFilterKey(filterKey);
    setPage(0);
  }
  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = items.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  const runNow = async () => {
    const res = await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "run" }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(data.error ?? "Could not start the sync.");
    if (!data.started) return toast.info(data.reason ?? "A sync is already running.");
    toast.success("Sync started. New work appears here in a minute or two.");
    setTimeout(() => {
      void loadStatus();
      void loadRows();
    }, 15_000);
  };

  return (
    <div>
      <PageHeader
        title="Portal Activity"
        description="Work the Software Development team did in the other ATLAS portals (support tickets), on GitHub, and tickets raised here in TechTrack (Work Item Log and Bug & Incident Log)."
        action={
          isAdmin ? (
            <Button onClick={() => runNow()}>
              <RefreshCw className="h-4 w-4" /> Sync now
            </Button>
          ) : undefined
        }
      />

      <Card className="mb-5">
        <CardBody>
          <FilterBar
            canClear={member !== "all" || portal !== "all" || kind !== "all" || search !== ""}
            onClear={() => {
              setMember("all");
              setPortal("all");
              setKind("all");
              setSearch("");
            }}
          >
            <SearchFilter value={search} onChange={setSearch} placeholder="Search ticket no, subject…" />
            <DateRangeFilter
              label="Date"
              start={from}
              end={to}
              onChange={({ start, end }) => {
                setFrom(start);
                setTo(end);
              }}
            />
            <FilterSelect
              label="Team member"
              icon={<UserRound className="h-4 w-4" />}
              allValue="all"
              allLabel="All team members"
              value={member}
              onChange={setMember}
              options={members.map(([email, name]) => ({ value: email, label: name }))}
            />
            <FilterSelect
              label="Portal"
              icon={<Globe className="h-4 w-4" />}
              allValue="all"
              allLabel="All portals"
              value={portal}
              onChange={setPortal}
              options={Object.entries(PORTALS)
                .filter(([id]) => id !== "webinsight" && id !== "aws")
                .map(([id, label]) => ({ value: id, label }))}
            />
            <FilterSelect
              label="Type"
              icon={<Layers className="h-4 w-4" />}
              allValue="all"
              allLabel="Tickets & code"
              value={kind}
              onChange={setKind}
              options={[
                { value: "ticket", label: "Tickets" },
                { value: "commit", label: "Commits" },
                { value: "pr", label: "Pull requests" },
                { value: "release", label: "Releases (UAT → Production)" },
              ]}
            />
          </FilterBar>
        </CardBody>
      </Card>

      {rowsError && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red/30 bg-red-soft px-4 py-3 text-sm text-red">
          <span>{rowsError}</span>
          <Button size="sm" variant="outline" onClick={() => void loadRows()}>
            <RefreshCw className="h-4 w-4" /> Try again
          </Button>
        </div>
      )}

      {rows !== null && (
        <StatGrid count={7} className="mb-1">
          <StatTile value={String(totals.tickets)} label="Tickets worked" color={TILE_ACCENTS[0]} on={tileOn("ticket")} onClick={() => tileClick("ticket")} title="Show only tickets" />
          <StatTile value={String(totals.open)} label="Still open" color={TONES.blue} on={tileOn("ticket", "open")} onClick={() => tileClick("ticket", "open")} title="Show only open tickets" />
          <StatTile value={String(totals.resolved)} label="Resolved / closed" color={TONES.green} on={tileOn("ticket", "done")} onClick={() => tileClick("ticket", "done")} title="Show only resolved or closed tickets" />
          <StatTile value={String(totals.commits)} label="Commits" color={TILE_ACCENTS[3]} on={tileOn("commit")} onClick={() => tileClick("commit")} title="Show only commits" />
          <StatTile value={String(totals.prs)} label="Pull requests" color={TILE_ACCENTS[2]} on={tileOn("pr")} onClick={() => tileClick("pr")} title="Show only pull requests" />
          <StatTile value={String(totals.releases)} label="Releases" sub="UAT → Production" color={TILE_ACCENTS[1]} on={tileOn("release")} onClick={() => tileClick("release")} title="Show only releases" />
          <StatTile value={String(summary.length)} label="Team members" sub="with work in this view" color={TONES.slate} on={member !== "all"} onClick={() => setMember("all")} title="Show everyone" />
        </StatGrid>
      )}

      <Section
        id={sec("breakup")}
        title="Team member break-up"
        note="a ticket counts for everyone who was assigned to it, replied on it or resolved it · GitHub: commits and pull requests in every repo · click a name to show only theirs"
      >
      <Card className="mb-5 overflow-hidden">
        {rows === null ? (
          <div className="flex justify-center p-8">
            <Spinner />
          </div>
        ) : summary.length === 0 ? (
          <EmptyState icon={<Network className="h-6 w-6" />} title="No portal work in this period yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={TABLE_HEAD}>
                  <th className="px-4 py-2 text-left font-semibold">Team member</th>
                  <th className="px-3 py-2 text-center font-semibold">Tickets worked</th>
                  <th className={cn("px-3 py-2 text-center font-semibold", TONES.green.accent)}>Resolved / closed</th>
                  <th className={cn("px-3 py-2 text-center font-semibold", TONES.blue.accent)}>Still open</th>
                  <th className="px-3 py-2 text-center font-semibold">Commits</th>
                  <th className="px-3 py-2 text-center font-semibold">PRs</th>
                  <th className="px-4 py-2 text-left font-semibold">By portal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {summary.map(([email, s]) => (
                  <tr key={email} className={cn("hover:bg-surface-2/40", member === email && "bg-accent/40")}>
                    <td className="px-4 py-2 font-medium">
                      <button className="hover:underline" onClick={() => setMember(member === email ? "all" : email)} title={member === email ? "Show everyone" : `Show only ${s.name}`}>
                        <PersonTag name={s.name} />
                      </button>
                    </td>
                    <td className="px-3 py-2 text-center font-semibold tabular-nums text-foreground">{s.tickets.size}</td>
                    <td className={cn("px-3 py-2 text-center font-semibold tabular-nums", s.resolved.size ? TONES.green.accent : "text-muted/50")}>
                      {s.resolved.size}
                      {s.tickets.size ? <span className="font-normal opacity-70"> ({Math.round((s.resolved.size / s.tickets.size) * 100)}%)</span> : null}
                    </td>
                    <td className={cn("px-3 py-2 text-center font-semibold tabular-nums", s.open.size ? TONES.blue.accent : "text-muted/50")}>{s.open.size}</td>
                    <td className={cn("px-3 py-2 text-center tabular-nums", s.commits ? "text-foreground" : "text-muted/50")}>{s.commits}</td>
                    <td className={cn("px-3 py-2 text-center tabular-nums", s.prs ? "text-foreground" : "text-muted/50")}>{s.prs}</td>
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap gap-1">
                        {[...s.byPortal.entries()].map(([p, n]) => (
                          <ValueTag key={p} value={`${PORTALS[p] ?? p}: ${n}`} />
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      </Section>

      <Section
        id={sec("items")}
        title="Work items"
        note={`${items.length} item${items.length === 1 ? "" : "s"}${items.length !== allItems.length ? ` (of ${allItems.length})` : ""} · newest first · times in IST`}
      >
      <Card className="mb-5 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3 sm:px-5">
          <FilterBar
            canClear={itemStatus !== "all" || itemType !== "all"}
            onClear={() => {
              setItemStatus("all");
              setItemType("all");
            }}
          >
            <FilterSelect
              label="Status"
              icon={<CircleDot className="h-4 w-4" />}
              allValue="all"
              allLabel="All statuses"
              value={itemStatus}
              onChange={setItemStatus}
              options={[
                { value: "open", label: "Open / in progress" },
                { value: "done", label: "Resolved / closed / merged" },
              ]}
            />
            <FilterSelect
              label="Item type"
              icon={<Shapes className="h-4 w-4" />}
              allValue="all"
              allLabel="All types"
              value={itemType}
              onChange={setItemType}
              options={itemTypes.map((t) => ({ value: t, label: typeLabel(t) }))}
            />
          </FilterBar>
        </div>
        {items.length === 0 ? (
          <EmptyState title="Nothing matches these filters" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={TABLE_HEAD}>
                  <th className="px-4 py-2 text-left font-semibold">Ref</th>
                  <th className="px-3 py-2 text-left font-semibold">Title</th>
                  <th className="px-3 py-2 text-left font-semibold">Category</th>
                  <th className="px-3 py-2 text-left font-semibold">Status</th>
                  <th className="px-3 py-2 text-left font-semibold">Worked by</th>
                  <th className="px-3 py-2 text-left font-semibold">Raised</th>
                  <th className="px-4 py-2 text-left font-semibold">Resolved</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pageItems.map(({ row, people }) => (
                  <tr key={row.itemKey} className="align-top hover:bg-surface-2">
                    <td className="px-4 py-2 whitespace-nowrap">
                      <p className="font-mono text-xs">
                        {row.url ? (
                          <a href={row.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">
                            {row.ref} <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          row.ref
                        )}
                      </p>
                      <p className="text-[11px] text-muted">via {portalLabel(row.source)}</p>
                    </td>
                    <td className="max-w-md px-3 py-2">
                      <p className="text-foreground">{cleanTitle(row)}</p>
                      {titleMeta(row) && <p className="text-[11px] text-muted">{titleMeta(row)}</p>}
                    </td>
                    <td className="max-w-[14rem] px-3 py-2">
                      <p className="text-xs text-foreground">{categoryOf(row).main}</p>
                      {categoryOf(row).sub && <p className="text-[11px] text-muted">{categoryOf(row).sub}</p>}
                    </td>
                    <td className="px-3 py-2">
                      <StatusTag status={sentence(row.status.replace(/_/g, " "))} doneOn={["merged"]} />
                    </td>
                    <td className="px-3 py-2">
                      {people.map((p) => (
                        <p key={p.name} className="flex items-center gap-1 whitespace-nowrap py-0.5 text-xs">
                          <PersonTag name={p.name} /> <span className="text-muted">({p.roles.join(", ")})</span>
                        </p>
                      ))}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-xs text-muted"><When at={row.eventAt} /></td>
                    <td className="px-4 py-2 whitespace-nowrap text-xs text-muted"><When at={row.resolvedAt} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {items.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-muted sm:px-5">
            <span>
              Showing {safePage * PAGE_SIZE + 1}–{Math.min(items.length, (safePage + 1) * PAGE_SIZE)} of {items.length}
            </span>
            {pageCount > 1 && (
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={safePage === 0} onClick={() => setPage(0)}>
                  First
                </Button>
                <Button variant="outline" size="sm" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>
                  Prev
                </Button>
                <span>
                  Page {safePage + 1} / {pageCount}
                </span>
                <Button variant="outline" size="sm" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>
                  Next
                </Button>
                <Button variant="outline" size="sm" disabled={safePage >= pageCount - 1} onClick={() => setPage(pageCount - 1)}>
                  Last
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>
      </Section>

      {canSeeSync && status && (
        <SyncPanel status={status} onChanged={loadStatus} />
      )}
      {isAdmin && status && <ConnectionsPanel status={status} onChanged={loadStatus} />}
    </div>
  );
}

/** Date, with its IST time under it when the time is known. */
function When({ at }: { at: string | null }) {
  if (!at) return <>—</>;
  const time = fmtKnownTime(at);
  return (
    <>
      <p className="tabular-nums">{fmtDate(at)}</p>
      {time && <p className="text-[11px] tabular-nums">{time} IST</p>}
    </>
  );
}

function SyncPanel({
  status,
  onChanged,
}: {
  status: SyncStatus;
  onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const [source, setSource] = useState("*");
  const [alias, setAlias] = useState("");
  const [email, setEmail] = useState("");

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(data.error ?? "Could not save.");
      return false;
    }
    await onChanged();
    return true;
  };

  const nameOf = (mail: string) => status.team.find((t) => t.email === mail)?.name ?? mail;

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader
          title="Sync status"
          subtitle={`${status.enabled ? `Every ${status.intervalMin} min · full re-read by itself when the team or portals change` : "Automatic sync is OFF"} · from ${fmtDate(status.since)} · ${status.team.length} team member${status.team.length === 1 ? "" : "s"}${status.running ? " · sync running now…" : ""}`}
        />
        <div className="divide-y divide-border">
          {status.sources.map((s) => (
            <div key={s.id} className="flex items-start justify-between gap-3 px-4 py-2.5 sm:px-5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">{s.label}</p>
                {s.lastError ? (
                  <p className="text-[11px] text-red">{s.lastError}</p>
                ) : (
                  <p className="text-[11px] text-muted">
                    Last sync {ago(s.lastOkAt)}
                    {s.lastCount ? ` · ${s.lastCount} read` : ""}
                  </p>
                )}
              </div>
              {!s.configured ? (
                <Badge tone="slate">Not connected</Badge>
              ) : s.lastError ? (
                <Badge tone="red">Error</Badge>
              ) : s.lastOkAt ? (
                <Badge tone="green">{s.mode === "api" ? "OK · API" : "OK · Database"}</Badge>
              ) : (
                <Badge tone="amber">Waiting</Badge>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Other names & GitHub logins"
          subtitle="If a team member shows up under a different name in a portal, or commits from a personal GitHub login, link it here."
        />
        <CardBody className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Select value={source} onChange={(e) => setSource(e.target.value)} className="h-9 w-auto" aria-label="Portal">
              <option value="*">Any portal</option>
              {status.sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
            <Input placeholder="Name or GitHub login" value={alias} onChange={(e) => setAlias(e.target.value)} className="h-9 w-48" />
            <Select value={email} onChange={(e) => setEmail(e.target.value)} className="h-9 w-auto" aria-label="Team member">
              <option value="">Team member…</option>
              {status.team.map((t) => (
                <option key={t.email} value={t.email}>
                  {t.name}
                </option>
              ))}
            </Select>
            <Button
              size="sm"
              className="h-9"
              onClick={async () => {
                if (await post({ action: "alias.add", source, alias, email })) {
                  setAlias("");
                  toast.success("Linked. Their past work is credited on the next sync, in a minute or two.");
                }
              }}
            >
              Link
            </Button>
          </div>
          {status.aliases.length === 0 ? (
            <p className="text-xs text-muted">No links yet. Team members are matched by their email and name automatically.</p>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {status.aliases.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span>
                    <span className="font-mono text-xs">{a.alias}</span>{" "}
                    <span className="text-muted">({a.source === "*" ? "any portal" : (PORTALS[a.source] ?? a.source)})</span> →{" "}
                    <span className="text-foreground">{nameOf(a.memberEmail)}</span>
                  </span>
                  <Button variant="ghost" size="icon" aria-label="Remove link" onClick={() => post({ action: "alias.delete", id: a.id })}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function ConnectionsPanel({ status, onChanged }: { status: SyncStatus; onChanged: () => Promise<void> }) {
  return (
    <Card className="mt-5">
      <CardHeader
        title="Connections"
        subtitle="Each portal is read through its connector API (like IntelligenceOS). Paste the API address and key from that portal. Keys are stored encrypted and never shown again."
      />
      <div className="divide-y divide-border">
        {status.connections.map((c) => (
          <ConnectionRow key={c.source} conn={c} label={PORTALS[c.source] ?? c.source} onChanged={onChanged} />
        ))}
        {status.uptime && <UptimeState report={status.uptime} />}
        {status.infra && <InfraStatus report={status.infra} />}
      </div>
    </Card>
  );
}

/** Which platforms got their uptime from Web Insights, and which are taken as up. */
function UptimeState({ report }: { report: NonNullable<SyncStatus["uptime"]> }) {
  const problem =
    report.status === "not_configured"
      ? "Web Insights is not connected."
      : report.status === "error"
        ? `Web Insights could not be read: ${report.error ?? "no answer"}`
        : report.sites === 0
          ? "Web Insights lists no monitored production sites."
          : null;
  return (
    <div className="space-y-1 px-4 py-3 text-xs text-muted sm:px-5">
      <p>
        Uptime last read {fmtDateTime(report.at)}: {report.sites} production site{report.sites === 1 ? "" : "s"} monitored.
      </p>
      {problem && <p className="text-amber">{problem}</p>}
      {report.read.length > 0 && <p>Read from Web Insights: {report.read.join(", ")}.</p>}
      {report.assumed.length > 0 && <p>No reading, so taken as up: {report.assumed.join(", ")}.</p>}
    </div>
  );
}

/** What the last daily check of backups, patches and cost could and could not read. */
function InfraStatus({ report }: { report: NonNullable<SyncStatus["infra"]> }) {
  return (
    <div className="px-4 py-3 text-xs text-muted sm:px-5">
      <p>
        Backups, patches and cost last checked {fmtDateTime(report.at)}: {report.platforms} platform{report.platforms === 1 ? "" : "s"} with an owner, {report.updated} updated.
      </p>
      {report.problems.length ? (
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-amber">
          {report.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ConnectionRow({
  conn,
  label,
  onChanged,
}: {
  conn: SyncStatus["connections"][number];
  label: string;
  onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const help = CONNECT_HELP[conn.source];
  const isGithub = conn.source === "github";
  const [baseUrl, setBaseUrl] = useState(conn.baseUrl);
  const [key, setKey] = useState("");
  // AWS: a key has two parts and the address holds the region and the dollar rate
  const isAws = conn.source === "aws";
  const [keyId, setKeyId] = useState("");
  const [region, rate] = [baseUrl.split(";")[0], (baseUrl.split(";")[1] ?? "").replace("usd=", "")];
  const [enabled, setEnabled] = useState(conn.enabled || !conn.hasSecret);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const call = async (action: string) => {
    setBusy(true);
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, source: conn.source, baseUrl, key: isAws && (key || keyId) ? `${keyId.trim()}:${key.trim()}` : key, enabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (action === "connection.test") {
        setResult({ ok: Boolean(data.ok), message: data.message ?? data.error ?? "No answer" });
        return;
      }
      if (!res.ok) return toast.error(data.error ?? "Could not save.");
      if (data.warning) toast.error(String(data.warning));
      else toast.success(action === "connection.delete" ? `${label} disconnected.` : `${label} saved. It syncs within 2 minutes.`);
      setKey("");
      setKeyId("");
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 px-4 py-3 sm:px-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">{label}</p>
        {conn.hasSecret ? (
          <Badge tone={conn.enabled ? "green" : "slate"}>
            {conn.enabled ? "Connected" : "Paused"} · key {conn.secretHint}
          </Badge>
        ) : (
          <Badge tone="slate">Not connected</Badge>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={isAws ? region : baseUrl}
          onChange={(e) => setBaseUrl(isAws ? `${e.target.value};usd=${rate}` : e.target.value)}
          placeholder={help?.url ?? "https://…"}
          className="h-9 min-w-64 flex-1"
          aria-label={isGithub ? "GitHub organisation" : isAws ? "AWS region" : "API address"}
        />
        {isAws && (
          <>
            <Input value={rate} onChange={(e) => setBaseUrl(`${region};usd=${e.target.value}`)} placeholder="₹ per US$" inputMode="decimal" className="h-9 w-28" aria-label="Rupees per US dollar" />
            <Input value={keyId} onChange={(e) => setKeyId(e.target.value)} placeholder="Access key ID" className="h-9 min-w-44 flex-1" autoComplete="off" aria-label="AWS access key ID" />
          </>
        )}
        <Input
          type="password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={conn.hasSecret ? "Key saved — paste a new one to replace" : isGithub ? "GitHub token" : isAws ? "Secret access key" : "API key"}
          className="h-9 min-w-56 flex-1"
          autoComplete="off"
          aria-label="API key"
        />
        <label className="flex items-center gap-1.5 text-xs text-muted">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> On
        </label>
        <Button size="sm" variant="outline" className="h-9" disabled={busy} onClick={() => call("connection.test")}>
          Test
        </Button>
        <Button size="sm" className="h-9" disabled={busy} onClick={() => call("connection.save")}>
          Save
        </Button>
        {conn.hasSecret && (
          <Button size="sm" variant="ghost" className="h-9" disabled={busy} onClick={() => call("connection.delete")}>
            Remove
          </Button>
        )}
      </div>
      {help && <p className="text-[11px] text-muted">Key: {help.key}</p>}
      {result && <p className={`text-xs ${result.ok ? "text-green" : "text-red"}`}>{result.message}</p>}
    </div>
  );
}
