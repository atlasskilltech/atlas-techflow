"use client";

/**
 * IntelligenceOS — connect TARA to ATLAS IntelligenceOS (Super Admin only).
 * Create a key here, then in IntelligenceOS → Connectors → Connect project pick
 * "ATLAS TechTrack · TARA", paste the key and connect. The key is shown once.
 */
import { useCallback, useEffect, useState } from "react";
import { Copy, KeyRound, Plus, Trash2 } from "lucide-react";
import { useAuth } from "@/components/providers/auth";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, Spinner } from "@/components/ui/misc";
import { Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm";
import { isSuperAdmin } from "@/lib/auth/roles";
import { AGENT_AVATAR, AGENT_MEANING, AGENT_NAME } from "@/lib/agent/persona";
import { fmtDate } from "@/lib/utils";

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

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export default function IntelligenceOsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [name, setName] = useState("IntelligenceOS");
  const [scopes, setScopes] = useState<string[]>(["read", "ask"]);
  const [expiresAt, setExpiresAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [plain, setPlain] = useState("");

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

      <Card>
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
