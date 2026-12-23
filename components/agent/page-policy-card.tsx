"use client";

/**
 * TARA's page policy (ATLAS Agent Page Standard M2 / H5): which roles may switch on "Just do it"
 * (a new ticket is then saved without a Confirm card — updates and deletes still ask), and the
 * daily question / change limits per person. For TARA's owner, the backup and Super Admins.
 */
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Spinner } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { ROLES, roleLabel } from "@/lib/auth/roles";
import { AGENT_NAME } from "@/lib/agent/persona";
import type { Role } from "@/lib/auth/types";
import { returnAfterSave } from "@/lib/agent/page/settings-return";

interface Policy {
  doRoles: Role[];
  questionsPerDay: number | null;
  changesPerDay: number | null;
}

export function PagePolicyCard() {
  const toast = useToast();
  const params = useParams();
  const router = useRouter();
  const ws = String(params.workspace ?? "internal");
  const base = `/${encodeURIComponent(ws)}/agent/ui/policy`;
  const [data, setData] = useState<Policy | null>(null);
  const [roles, setRoles] = useState<Role[]>([]);
  const [q, setQ] = useState("");
  const [ch, setCh] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch(base, { cache: "no-store" });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Could not load the page policy");
      setData(out.policy);
      setRoles(out.policy.doRoles);
      setQ(out.policy.questionsPerDay == null ? "" : String(out.policy.questionsPerDay));
      setCh(out.policy.changesPerDay == null ? "" : String(out.policy.changesPerDay));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [base]);

  useEffect(() => {
    // Async data load; setState happens only after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const save = async () => {
    setBusy(true);
    try {
      const res = await fetch(base, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ doRoles: roles, questionsPerDay: q.trim() ? Number(q) : null, changesPerDay: ch.trim() ? Number(ch) : null }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || "Could not save");
      toast.success("Saved — the change is in TARA's activity log");
      // opened from TARA's agent page (?from=agent): go back there
      if (returnAfterSave(ws, (to) => router.push(to))) return;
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
        title={`${AGENT_NAME}'s page: Just do it and daily limits`}
        subtitle={`By default everyone gets "Ask me first": every change ${AGENT_NAME} prepares in a chat — a new ticket too — waits for that person's Confirm. A ticked role may switch on "Just do it": a new ticket is then saved straight away; changes to and deletions of existing entries still ask. Empty limit = no daily limit.`}
      />
      <CardBody className="space-y-3 text-sm">
        {error ? <p className="text-red">{error}</p> : null}
        {!data ? (
          <Spinner />
        ) : (
          <>
            <div className="flex flex-wrap gap-4">
              {ROLES.map((r) => (
                <label key={r} className="flex items-center gap-2">
                  <input type="checkbox" checked={roles.includes(r)} onChange={(e) => setRoles((cur) => (e.target.checked ? [...new Set([...cur, r])] : cur.filter((x) => x !== r)))} />
                  {roleLabel(r)} may use Just do it
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2">
                Questions per person per day
                <Input className="w-24" type="number" min={1} value={q} onChange={(e) => setQ(e.target.value)} placeholder="No limit" />
              </label>
              <label className="flex items-center gap-2">
                Changes per person per day
                <Input className="w-24" type="number" min={1} value={ch} onChange={(e) => setCh(e.target.value)} placeholder="No limit" />
              </label>
            </div>
            <Button onClick={save} disabled={busy}>
              {busy ? <Spinner /> : <Check className="h-4 w-4" />} Save
            </Button>
          </>
        )}
      </CardBody>
    </Card>
  );
}
