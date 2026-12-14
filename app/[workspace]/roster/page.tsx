"use client";

import { useEffect, useMemo, useState } from "react";
import { BadgeCheck, Link2, Pencil, RefreshCw, Plus, Trash2, UserPlus, Users } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { useAuth } from "@/components/providers/auth";
import { can } from "@/lib/auth";
import type { Member } from "@/lib/types";
import type { User } from "@/lib/auth/types";
import { defaultRoleGroup } from "@/lib/repo/ops";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";

interface FormState {
  email: string;
  name: string;
  title: string;
  roleGroup: string;
  shiftArea: string;
  notes: string;
}

const empty = (roleGroup: string): FormState => ({ email: "", name: "", title: "", roleGroup, shiftArea: "", notes: "" });

export default function RosterPage() {
  const { config, state, addMember, updateMember, deleteMember, reload } = useWorkspace();
  const { user } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const canEdit = can(user?.role, "editRoster");

  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(empty(config.roleGroups[0]));
  const [error, setError] = useState("");

  // Login users (from the Users page) — a roster entry is linked to one by email,
  // which is how an employee's own entries are credited to them.
  const [users, setUsers] = useState<User[]>([]);
  useEffect(() => {
    if (!canEdit) return;
    let active = true;
    fetch("/api/users", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<User[]>) : []))
      .then((list) => {
        if (active) setUsers(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [canEdit]);
  const linked = useMemo(
    () => new Set(state.roster.map((m) => (m.email ?? "").toLowerCase()).filter(Boolean)),
    [state.roster],
  );
  const notOnRoster = users.filter((u) => u.role !== "Admin" && !linked.has(u.email.toLowerCase()));

  const addUsers = (list: User[]) => {
    const names = new Set(state.roster.map((m) => m.name.trim().toLowerCase()));
    let added = 0;
    for (const u of list) {
      const name = (u.name || u.email.split("@")[0]).trim();
      const existing = state.roster.find((m) => m.name.trim().toLowerCase() === name.toLowerCase() && !m.email);
      if (existing) {
        updateMember(existing.id, { email: u.email }); // link an old entry with the same name
      } else if (!names.has(name.toLowerCase())) {
        addMember({ name, email: u.email, title: "", roleGroup: defaultRoleGroup(config) });
      } else continue;
      names.add(name.toLowerCase());
      added += 1;
    }
    if (added) toast.success(`${added} user${added === 1 ? "" : "s"} added to the roster.`);
  };

  const openAdd = () => {
    setEditingId(null);
    setForm(empty(config.roleGroups[0]));
    setError("");
    setOpen(true);
  };
  const openEdit = (m: Member) => {
    setEditingId(m.id);
    setForm({ email: m.email ?? "", name: m.name, title: m.title, roleGroup: m.roleGroup, shiftArea: m.shiftArea ?? "", notes: m.notes ?? "" });
    setError("");
    setOpen(true);
  };

  const save = () => {
    if (!form.name.trim()) {
      setError("Name is required.");
      return;
    }
    const payload = {
      email: form.email || null,
      name: form.name.trim(),
      title: form.title.trim(),
      roleGroup: form.roleGroup,
      shiftArea: config.rosterHasShift ? form.shiftArea.trim() : undefined,
      notes: form.notes.trim(),
    };
    if (editingId) {
      updateMember(editingId, payload);
      toast.success("Member updated.");
    } else {
      addMember(payload);
      toast.success("Member added.");
    }
    setOpen(false);
  };

  const remove = async (m: Member) => {
    const ok = await confirm({
      title: `Remove ${m.name}?`,
      message: "Their log entries stay, but they will no longer appear in scores. This cannot be undone.",
      danger: true,
      confirmLabel: "Remove",
    });
    if (ok) {
      deleteMember(m.id);
      toast.success("Member removed.");
    }
  };

  // Designations come from HRMS. This reads HRMS now and says, per member, why
  // a designation did or did not match.
  type HrRow = { memberId: string; name: string; how: string; designation: string | null; hrName: string | null; updated: boolean };
  const [hrBusy, setHrBusy] = useState(false);
  const [hrReport, setHrReport] = useState<{ connected: boolean; members: HrRow[] } | null>(null);
  const syncDesignations = async () => {
    setHrBusy(true);
    try {
      const res = await fetch(`/api/hr/titles?workspace=${encodeURIComponent(config.id)}`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || "Could not read HRMS.");
      setHrReport(body);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read HRMS.");
    } finally {
      setHrBusy(false);
    }
  };
  const HOW: Record<string, string> = {
    email: "Matched by e-mail",
    name: "Matched by name",
    "first-last": "Matched by first and last name",
    ambiguous: "More than one person in HRMS has this name — add their official e-mail on the roster",
    "no-designation": "Found in HRMS, but no designation is set there",
    "not-found": "Not found in HRMS — check the e-mail on the roster",
  };

  return (
    <div>
      <PageHeader
        title="Team Roster"
        description={`Up to ${config.id === "it" ? 12 : config.id === "internal" ? 40 : 100} members. The role group decides which targets and weights apply.`}
        action={
          canEdit ? (
            <div className="flex gap-2">
            <Button variant="secondary" onClick={syncDesignations} disabled={hrBusy}>
              <RefreshCw className={`h-4 w-4 ${hrBusy ? "animate-spin" : ""}`} /> Update designations from HRMS
            </Button>
            <Button onClick={openAdd}>
              <Plus className="h-4 w-4" /> Add member
            </Button>
            </div>
          ) : undefined
        }
      />

      {canEdit && notOnRoster.length > 0 && (
        <Card className="mb-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Users className="mt-0.5 h-5 w-5 shrink-0 text-amber" />
            <div>
              <p className="text-sm font-medium text-foreground">
                {notOnRoster.length} login user{notOnRoster.length === 1 ? " is" : "s are"} not on this roster
              </p>
              <p className="mt-0.5 text-xs text-muted">
                {notOnRoster.map((u) => u.name || u.email).join(", ")}. They can&rsquo;t log their own work here until
                they&rsquo;re added.
              </p>
            </div>
          </div>
          <Button size="sm" onClick={() => addUsers(notOnRoster)}>
            <UserPlus className="h-4 w-4" /> Add {notOnRoster.length === 1 ? "them" : "all"}
          </Button>
        </Card>
      )}

      {hrReport && (
        <Modal open onClose={() => setHrReport(null)} title="Designations from HRMS">
          {!hrReport.connected ? (
            <p className="text-sm text-muted">HRMS could not be read. Check the HRMS connection under Integrations.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {hrReport.members.map((r) => (
                <li key={r.memberId} className="rounded-lg border border-border p-2.5">
                  <div className="flex items-center gap-2 font-medium text-foreground">
                    {r.designation && <BadgeCheck className="h-4 w-4 text-primary" />}
                    {r.name}
                    {r.updated && <Badge tone="green">Updated</Badge>}
                  </div>
                  <div className="mt-0.5 text-xs text-muted">
                    {r.designation ? `${r.designation} · ` : ""}
                    {HOW[r.how] ?? r.how}
                    {r.hrName && r.hrName !== r.name ? ` (HRMS name: ${r.hrName})` : ""}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}

      <Card className="overflow-hidden">
        {state.roster.length === 0 ? (
          <EmptyState icon={<UserPlus className="h-6 w-6" />} title="No members yet" message="Add your first team member." />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-2 text-left">
                  <th className="px-4 py-2.5 font-medium text-muted">Member</th>
                  <th className="px-4 py-2.5 font-medium text-muted">Role / title</th>
                  <th className="px-4 py-2.5 font-medium text-muted">Role group</th>
                  {config.rosterHasShift && <th className="px-4 py-2.5 font-medium text-muted">Shift / area</th>}
                  <th className="px-4 py-2.5 font-medium text-muted">Notes</th>
                  {canEdit && <th className="px-4 py-2.5 text-right font-medium text-muted">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {state.roster.map((m) => (
                  <tr key={m.id} className="border-b border-border last:border-0 hover:bg-surface-2/40">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-foreground">{m.name}</div>
                      {m.email ? (
                        <div className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                          <Link2 className="h-3 w-3" /> {m.email}
                        </div>
                      ) : (
                        <div className="mt-0.5 text-xs text-muted">No login linked</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-muted">{m.title || "—"}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone="slate">{m.roleGroup}</Badge>
                    </td>
                    {config.rosterHasShift && <td className="px-4 py-2.5 text-muted">{m.shiftArea || "—"}</td>}
                    <td className="max-w-[220px] truncate px-4 py-2.5 text-muted">{m.notes || "—"}</td>
                    {canEdit && (
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        <Button variant="ghost" size="icon" aria-label="Edit" onClick={() => openEdit(m)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" aria-label="Remove" onClick={() => remove(m)}>
                          <Trash2 className="h-4 w-4 text-red" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {!canEdit && <p className="mt-3 text-xs text-muted">You have view-only access to the roster.</p>}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editingId ? "Edit member" : "Add member"}
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={save}>{editingId ? "Save" : "Add"}</Button>
          </>
        }
      >
        <div className="space-y-4">
          {canEdit && (
            <Field label="Login user" help="Links this member to a sign-in, so they can log their own work.">
              {(id) => (
                <Select
                  id={id}
                  value={form.email}
                  onChange={(e) => {
                    const u = users.find((x) => x.email === e.target.value);
                    setForm({ ...form, email: e.target.value, name: form.name || u?.name || "" });
                  }}
                >
                  <option value="">— Not linked —</option>
                  {users
                    .filter((u) => u.email === form.email || !linked.has(u.email.toLowerCase()))
                    .map((u) => (
                      <option key={u.id} value={u.email}>
                        {u.name ? `${u.name} (${u.email})` : u.email}
                      </option>
                    ))}
                  {form.email && !users.some((u) => u.email === form.email) && (
                    <option value={form.email}>{form.email}</option>
                  )}
                </Select>
              )}
            </Field>
          )}
          <Field label="Team member" required error={error}>
            {(id) => <Input id={id} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}
          </Field>
          <Field label="Role / title">
            {(id) => <Input id={id} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />}
          </Field>
          <Field label="Role group (sets targets)" required>
            {(id) => (
              <Select id={id} value={form.roleGroup} onChange={(e) => setForm({ ...form, roleGroup: e.target.value })}>
                {config.roleGroups.map((rg) => (
                  <option key={rg} value={rg}>
                    {rg}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {config.rosterHasShift && (
            <Field label="Shift / area">
              {(id) => <Input id={id} value={form.shiftArea} onChange={(e) => setForm({ ...form, shiftArea: e.target.value })} />}
            </Field>
          )}
          <Field label="Notes">
            {(id) => <Textarea id={id} rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />}
          </Field>
        </div>
      </Modal>
    </div>
  );
}
