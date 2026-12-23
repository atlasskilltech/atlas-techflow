"use client";

/**
 * IntelligenceOS — connect TARA to ATLAS IntelligenceOS (Super Admin only).
 * Create a key here, then in IntelligenceOS → Connectors → Connect project pick
 * "ATLAS TechTrack · TARA", paste the key and connect. The key is shown once.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Copy, KeyRound, Plus, Trash2, UserCheck } from "lucide-react";
import { useAuth } from "@/components/providers/auth";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, Spinner } from "@/components/ui/misc";
import { Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm";
import { isSuperAdmin } from "@/lib/auth/roles";
import { AGENT_AVATAR, AGENT_MEANING, AGENT_NAME } from "@/lib/agent/persona";
import { fmtDate } from "@/lib/utils";
import { AgentAutonomyPanel, useAgentAccess } from "@/components/agent/autonomy-panel";
import { currentReturnPath, returnAfterSave } from "@/lib/agent/page/settings-return";

interface KeyView {
  id: string;
  name: string;
  last4: string;
  scopes: string[];
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  usable: boolean;
}
interface Payload {
  keys: KeyView[];
  scopes: { id: string; label: string }[];
  agentApiUrl: string;
}

interface OwnerPerson {
  userId: string;
  email: string;
  name: string;
}
interface OwnerPayload {
  owner: OwnerPerson | null;
  backup: OwnerPerson | null;
  candidates: { id: string; name: string; email: string; role: string }[];
}

/**
 * TARA's owner and backup (Agent Owner Standard v1): who approves the work TARA does
 * by herself. Empty = no owner, and everything works as before.
 */
function OwnerCard() {
  const toast = useToast();
  const params = useParams();
  const router = useRouter();
  const [data, setData] = useState<OwnerPayload | null>(null);
  const [ownerId, setOwnerId] = useState("");
  const [backupId, setBackupId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/agent/owner", { cache: "no-store" });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Could not load TARA's owner");
      setData(out);
      setOwnerId(out.owner?.userId ?? "");
      setBackupId(out.backup?.userId ?? "");
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    // Async data load; setState happens only after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const save = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/agent/owner", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ownerId, backupId: ownerId ? backupId : "" }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || "Could not save TARA's owner");
      toast.success(out.owner ? "TARA's owner saved" : "TARA has no owner now");
      // opened from TARA's agent page (?from=agent): go back there
      if (returnAfterSave(String(params.workspace ?? "internal"), (to) => router.push(to))) return;
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const people = data?.candidates ?? [];
  return (
    <Card>
      <CardHeader
        title={`${AGENT_NAME}'s owner`}
        subtitle={`Approves what ${AGENT_NAME} prepares by herself (with the backup or a Super Admin). What someone asks for in their own chat is still confirmed by that person. Active, institutional users only.`}
      />
      <CardBody className="space-y-3">
        {error ? <p className="text-sm text-red">{error}</p> : null}
        {!data ? (
          <Spinner />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Owner">
                {(id) => (
                  <Select id={id} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                    <option value="">— No owner (works as before) —</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.email})
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Backup (optional)">
                {(id) => (
                  <Select id={id} value={ownerId ? backupId : ""} disabled={!ownerId} onChange={(e) => setBackupId(e.target.value)}>
                    <option value="">— No backup —</option>
                    {people
                      .filter((p) => p.id !== ownerId)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.email})
                        </option>
                      ))}
                  </Select>
                )}
              </Field>
            </div>
            <Button onClick={save} disabled={busy}>
              {busy ? <Spinner /> : <UserCheck className="h-4 w-4" />} Save owner
            </Button>
          </>
        )}
      </CardBody>
    </Card>
  );
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** "← Back to TARA" when this page was opened from TARA's agent page (?from=agent). */
function BackToAgent({ workspace }: { workspace: string }) {
  const [to, setTo] = useState<string | null>(null);
  useEffect(() => {
    // Read after mount (the URL is the browser's), so the server render never differs.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTo(currentReturnPath(workspace));
  }, [workspace]);
  if (!to) return null;
  return (
    <Link href={to} className="text-sm text-muted hover:text-foreground">
      &larr; Back to {AGENT_NAME}
    </Link>
  );
}

export default function IntelligenceOsPage() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useParams();
  // the old deep link to a waiting proposal (?proposal=<id>) opens Waiting for you on TARA's page
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("proposal")) router.replace(`/${encodeURIComponent(String(params.workspace))}/agent?open=waiting`);
  }, [router, params.workspace]);
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [name, setName] = useState("IntelligenceOS");
  const [scopes, setScopes] = useState<string[]>(["read", "ask", "approve"]);
  const [expiresAt, setExpiresAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [plain, setPlain] = useState("");
  // TARA's owner / backup manage her missions and approvals here too (not the keys)
  const access = useAgentAccess();

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/intos-keys", { cache: "no-store" });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Could not load the keys");
      setData(out);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    // Async data load; setState happens only after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (user && isSuperAdmin(user.role)) void load();
  }, [user, load]);

  if (user && !isSuperAdmin(user.role)) {
    if (access === "loading") return <Spinner />;
    if (access === "yes") {
      return (
        <div className="space-y-5">
          <BackToAgent workspace={String(params.workspace)} />
          <PageHeader title={AGENT_NAME} description={`You are ${AGENT_NAME}'s owner: approve what she prepared by herself and manage her missions.`} />
          <AgentAutonomyPanel />
        </div>
      );
    }
    return <EmptyState title="Super Admins only" message="Only a Super Admin connects TechTrack to IntelligenceOS." />;
  }

  const create = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/intos-keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, scopes, expiresAt: expiresAt || null }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Could not create the key");
      setPlain(out.plain);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (k: KeyView) => {
    const ok = await confirm({ title: "Revoke this key?", message: `"${k.name}" (…${k.last4}) stops working at once. IntelligenceOS will show the TechTrack connection as needing attention.`, confirmLabel: "Revoke", danger: true });
    if (!ok) return;
    const res = await fetch(`/api/intos-keys/${encodeURIComponent(k.id)}`, { method: "DELETE" });
    if (res.ok) toast.success("Key revoked");
    else toast.error((await res.json().catch(() => ({}))).error || "Could not revoke");
    await load();
  };

  return (
    <div className="space-y-5">
      <BackToAgent workspace={String(params.workspace)} />
      <PageHeader title="IntelligenceOS" description={`Connect ${AGENT_NAME} to ATLAS IntelligenceOS, so NEXUS can ask her, read her brain and see what she is doing.`} />

      <Card>
        <CardBody className="flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={AGENT_AVATAR} alt={AGENT_NAME} className="h-14 w-14 rounded-full" />
          <div className="min-w-0 text-sm">
            <p className="font-semibold">
              {AGENT_NAME} <span className="font-normal text-muted">— {AGENT_MEANING}</span>
            </p>
            <p className="text-muted">
              In IntelligenceOS → Connectors → Connect project, pick <b>ATLAS TechTrack · TARA</b>, check the URL and paste a key from here. Every call names
              the person (X-IntelligenceOS-User) and runs with only their own TechTrack permissions.
            </p>
            {data ? (
              <p className="mt-1 flex items-center gap-2">
                <code className="rounded bg-surface-2 px-2 py-0.5 text-xs">{data.agentApiUrl}</code>
                <Button size="sm" variant="ghost" onClick={async () => (await copy(data.agentApiUrl)) ? toast.success("URL copied") : toast.error("Copy failed — select it by hand")}>
                  <Copy className="h-3.5 w-3.5" /> Copy URL
                </Button>
              </p>
            ) : null}
          </div>
        </CardBody>
      </Card>

      <OwnerCard />

      <AgentAutonomyPanel />

      <Card id="keys">
        <CardHeader title="Create a key" subtitle="Shown once. Only a hash of it is kept." />
        <CardBody className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name">{(id) => <Input id={id} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />}</Field>
            <Field label="Expires (optional)">{(id) => <Input id={id} type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />}</Field>
          </div>
          <div className="space-y-1.5 text-sm">
            {(data?.scopes ?? [{ id: "read", label: "Read" }, { id: "ask", label: "Ask TARA" }]).map((s) => (
              <label key={s.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={scopes.includes(s.id)}
                  onChange={(e) => setScopes((cur) => (e.target.checked ? [...new Set([...cur, s.id])] : cur.filter((x) => x !== s.id)))}
                />
                {s.label}
              </label>
            ))}
          </div>
          <Button onClick={create} disabled={busy || !scopes.length}>
            {busy ? <Spinner /> : <Plus className="h-4 w-4" />} Create key
          </Button>
          {plain ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-semibold">Copy this key now — it will not be shown again.</p>
              <p className="mt-1 flex flex-wrap items-center gap-2">
                <code className="break-all rounded bg-white px-2 py-1 text-xs">{plain}</code>
                <Button size="sm" variant="secondary" onClick={async () => (await copy(plain)) ? toast.success("Key copied") : toast.error("Copy failed — select it by hand")}>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setPlain("")}>
                  Done
                </Button>
              </p>
            </div>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Keys" />
        <CardBody>
          {error ? <p className="text-sm text-red">{error}</p> : null}
          {!data ? (
            <Spinner />
          ) : !data.keys.length ? (
            <EmptyState icon={<KeyRound className="h-6 w-6" />} title="No keys yet" message="Create one above to connect TARA." />
          ) : (
            <ul className="divide-y divide-border text-sm">
              {data.keys.map((k) => {
                return (
                  <li key={k.id} className="flex flex-wrap items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">
                        {k.name} <span className="text-muted">…{k.last4}</span>
                      </p>
                      <p className="text-xs text-muted">
                        {k.scopes.join(" + ")} · by {k.createdBy} on {fmtDate(k.createdAt)} · last used {k.lastUsedAt ? fmtDate(k.lastUsedAt) : "never"}
                        {k.expiresAt ? ` · expires ${fmtDate(k.expiresAt)}` : ""}
                      </p>
                    </div>
                    {k.revokedAt ? <Badge tone="red">Revoked</Badge> : !k.usable ? <Badge tone="amber">Expired</Badge> : <Badge tone="green">Active</Badge>}
                    {!k.revokedAt ? (
                      <Button size="sm" variant="ghost" onClick={() => revoke(k)} aria-label={`Revoke ${k.name}`}>
                        <Trash2 className="h-3.5 w-3.5" /> Revoke
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
