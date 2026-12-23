"use client";

/**
 * TARA's standing work (ATLAS Agent Autonomy Standard v1), on the IntelligenceOS page:
 * what a mission may do by itself, the changes waiting for the owner, and the missions.
 * For TARA's owner, the backup and Super Admins (the APIs check again).
 */
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Check, Play, X } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/field";
import { EmptyState, Spinner } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm";
import { AGENT_NAME } from "@/lib/agent/persona";
import { scheduleLabel, type MissionView } from "@/lib/agent/missions-core";
import { fmtDate } from "@/lib/utils";
import { PagePolicyCard } from "./page-policy-card";
import { returnAfterSave } from "@/lib/agent/page/settings-return";

interface KindView {
  id: string;
  label: string;
  highRisk: boolean;
  alwaysConfirm: boolean;
}
interface AutonomyPayload {
  autoRunKinds: string[];
  maxProposalsPerRun: number;
  kinds: KindView[];
}
interface ProposalView {
  id: string;
  status: string;
  title: string;
  missionName: string | null;
  createdAt: string;
  expiresAt: string;
  decidedBy: string | null;
  note: string | null;
  card: { workspaceName: string; logLabel: string; fields: { label: string; value: string }[] };
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `Could not load ${url}`);
  return out as T;
}

/** Null until loaded; "forbidden" when this person may not manage TARA. */
export function useAgentAccess(): "loading" | "yes" | "no" {
  const [state, setState] = useState<"loading" | "yes" | "no">("loading");
  useEffect(() => {
    let alive = true;
    fetch("/api/agent/autonomy", { cache: "no-store" })
      .then((r) => alive && setState(r.ok ? "yes" : "no"))
      .catch(() => alive && setState("no"));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

function AutonomyCard() {
  const toast = useToast();
  const params = useParams();
  const router = useRouter();
  const [data, setData] = useState<AutonomyPayload | null>(null);
  const [kinds, setKinds] = useState<string[]>([]);
  const [max, setMax] = useState("10");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const out = await getJson<AutonomyPayload>("/api/agent/autonomy");
      setData(out);
      setKinds(out.autoRunKinds);
      setMax(String(out.maxProposalsPerRun));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const save = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/agent/autonomy", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ autoRunKinds: kinds, maxProposalsPerRun: Number(max) }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || "Could not save");
      toast.success(out.changes?.length ? "Saved — the change is in TARA's activity log" : "Nothing changed");
      // opened from TARA's agent page (?from=agent): go back there
      if (returnAfterSave(String(params.workspace ?? "internal"), (to) => router.push(to))) return;
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title={`What ${AGENT_NAME}'s missions may do by themselves`}
        subtitle="A ticked kind is saved straight away, as the mission's runner and within their own permissions. Everything else waits for the owner. High-risk kinds are off by default."
      />
      <CardBody className="space-y-3 text-sm">
        {error ? <p className="text-red">{error}</p> : null}
        {!data ? (
          <Spinner />
        ) : (
          <>
            {data.kinds.map((k) => (
              <label key={k.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={k.alwaysConfirm}
                  checked={kinds.includes(k.id)}
                  onChange={(e) => setKinds((cur) => (e.target.checked ? [...new Set([...cur, k.id])] : cur.filter((x) => x !== k.id)))}
                />
                {k.label}
                {k.highRisk ? <Badge tone="red">High-risk</Badge> : null}
                {k.alwaysConfirm ? <Badge tone="amber">Always asks</Badge> : null}
              </label>
            ))}
            <label className="flex items-center gap-2">
              Max proposals per mission run
              <Input className="w-20" type="number" min={0} max={25} value={max} onChange={(e) => setMax(e.target.value)} />
            </label>
            <Button onClick={save} disabled={busy}>
              {busy ? <Spinner /> : <Check className="h-4 w-4" />} Save
            </Button>
          </>
        )}
      </CardBody>
    </Card>
  );
}

function ProposalsCard() {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<{ waiting: ProposalView[]; recent: ProposalView[] } | null>(null);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await getJson("/api/agent/proposals"));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const decide = async (p: ProposalView, decision: "confirm" | "cancel") => {
    const ok = await confirm({
      title: decision === "confirm" ? "Approve this change?" : "Reject this change?",
      message: p.title,
      confirmLabel: decision === "confirm" ? "Approve" : "Reject",
      danger: decision === "cancel",
    });
    if (!ok) return;
    setBusyId(p.id);
    try {
      const res = await fetch("/api/agent/proposals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: p.id, decision }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || "Could not decide");
      toast.success(out.note || "Done");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId("");
      await load();
    }
  };

  const decided = (data?.recent ?? []).filter((p) => p.status !== "pending").slice(0, 10);
  return (
    <Card>
      <CardHeader title={`Waiting for ${AGENT_NAME}'s owner`} subtitle="Changes a mission prepared by itself. They expire after 7 days without a decision." />
      <CardBody className="space-y-3 text-sm">
        {error ? <p className="text-red">{error}</p> : null}
        {!data ? (
          <Spinner />
        ) : !data.waiting.length ? (
          <EmptyState title="Nothing waiting" message="Changes a mission can't do by itself appear here." />
        ) : (
          <ul className="divide-y divide-border">
            {data.waiting.map((p) => (
              <li key={p.id} className="space-y-1 py-2.5">
                <p className="font-medium">{p.title}</p>
                <p className="text-xs text-muted">
                  {p.missionName ?? "Mission"} · {p.card.workspaceName} · {p.card.logLabel} · {fmtDate(p.createdAt)} · expires {fmtDate(p.expiresAt)}
                </p>
                {p.card.fields.length ? (
                  <p className="text-xs">
                    {p.card.fields
                      .slice(0, 6)
                      .map((f) => `${f.label}: ${f.value}`)
                      .join(" · ")}
                  </p>
                ) : null}
                <div className="flex gap-2">
                  <Button size="sm" disabled={busyId === p.id} onClick={() => void decide(p, "confirm")}>
                    <Check className="h-3.5 w-3.5" /> Approve
                  </Button>
                  <Button size="sm" variant="outline" disabled={busyId === p.id} onClick={() => void decide(p, "cancel")}>
                    <X className="h-3.5 w-3.5" /> Reject
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {decided.length ? (
          <div>
            <p className="mb-1 text-xs font-semibold text-muted">Recent</p>
            <ul className="space-y-1 text-xs">
              {decided.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2">
                  <Badge tone={p.status === "done" ? "green" : p.status === "failed" ? "red" : "slate"}>{p.status}</Badge>
                  <span className="min-w-0 flex-1 truncate">{p.title}</span>
                  <span className="text-muted">{p.decidedBy === "auto-run" ? "by itself" : (p.decidedBy ?? "")}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}

function MissionsCard() {
  const toast = useToast();
  const [missions, setMissions] = useState<MissionView[] | null>(null);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setMissions((await getJson<{ missions: MissionView[] }>("/api/agent/missions")).missions);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const act = async (m: MissionView, action: "enable" | "disable" | "run") => {
    setBusyId(m.id);
    try {
      const res = await fetch("/api/agent/missions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: m.id, action }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || "Could not do that");
      toast.success(action === "run" ? (out.note ?? "Started") : action === "enable" ? "Mission on" : "Mission off");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId("");
      await load();
    }
  };

  return (
    <Card>
      <CardHeader title={`${AGENT_NAME}'s missions`} subtitle="Work she does by herself on a schedule. Reports go to her owner and backup, in TechTrack and by e-mail (no owner: e-mail to the Tech mailbox only)." />
      <CardBody>
        {error ? <p className="text-sm text-red">{error}</p> : null}
        {!missions ? (
          <Spinner />
        ) : !missions.length ? (
          <EmptyState title="No missions yet" message="The standing missions are added automatically." />
        ) : (
          <ul className="divide-y divide-border text-sm">
            {missions.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{m.name}</p>
                  <p className="text-xs text-muted">
                    {scheduleLabel(m.schedule, m.atMinute)} · last run {m.lastRunAt ? fmtDate(m.lastRunAt) : "never"}
                    {m.enabled ? ` · next ${fmtDate(m.nextRunAt)}` : ""}
                  </p>
                  {m.lastSummary ? <p className="line-clamp-2 text-xs text-muted">{m.lastSummary}</p> : null}
                </div>
                {m.lastOk === false ? <Badge tone="red">Last run failed</Badge> : m.lastOk ? <Badge tone="green">OK</Badge> : null}
                <label className="flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={m.enabled} disabled={busyId === m.id} onChange={(e) => void act(m, e.target.checked ? "enable" : "disable")} />
                  On
                </label>
                <Button size="sm" variant="ghost" disabled={busyId === m.id} onClick={() => void act(m, "run")}>
                  <Play className="h-3.5 w-3.5" /> Run now
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

/** The three cards together. */
export function AgentAutonomyPanel() {
  return (
    <>
      <ProposalsCard />
      <MissionsCard />
      <AutonomyCard />
      <PagePolicyCard />
    </>
  );
}
