"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Loader2, Mail, Pencil, ShieldAlert, Trash2, UserPlus, Users as UsersIcon, X } from "lucide-react";
import { useAuth } from "@/components/providers/auth";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState, Spinner } from "@/components/ui/misc";
import type { Role, User } from "@/lib/auth/types";
import { WORKSPACE_IDS, WORKSPACES } from "@/lib/config";

const ROLE_TONE: Record<Role, "primary" | "amber" | "slate"> = {
  Admin: "primary",
  Manager: "amber",
  Member: "slate",
};

export default function UsersPage() {
  const { user: me, refresh: refreshMe } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();

  const [users, setUsers] = useState<User[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<{ name: string; email: string; role: Role; managerId: string; workspace: string }>({
    name: "",
    email: "",
    role: "Member",
    managerId: "",
    workspace: "it",
  });

  const isAdmin = me?.role === "Admin";
  const isManager = me?.role === "Manager";

  const load = useCallback(async () => {
    const res = await fetch("/api/users", { cache: "no-store" });
    if (!res.ok) {
      setUsers([]);
      return;
    }
    setUsers((await res.json()) as User[]);
  }, []);

  useEffect(() => {
    // Async data load on mount; setState happens only after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isAdmin || isManager) void load();
  }, [isAdmin, isManager, load]);

  const managers = useMemo(() => (users ?? []).filter((u) => u.role === "Manager"), [users]);
  const managerName = useCallback(
    (id: string | null | undefined) => managers.find((m) => m.id === id)?.name || "—",
    [managers],
  );

  const createUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.email.trim() || !form.name.trim()) {
      toast.error("Name and email are required.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email.trim(),
          role: isAdmin ? form.role : "Member",
          managerId: isAdmin ? (form.role === "Member" ? form.managerId || null : null) : undefined,
          workspace: isAdmin && form.role !== "Admin" ? form.workspace : undefined,
        }),
      });
      const data = (await res.json()) as { error?: string; emailed?: boolean; emailError?: string; rostered?: boolean };
      if (!res.ok) {
        toast.error(data.error || "Could not create user.");
        return;
      }
      if (data.emailed) {
        toast.success(`User created — ${form.email.trim()} can now sign in with Google.`);
      } else {
        toast.info(`User created — they can sign in with Google. (Invite email not sent: ${data.emailError ?? "email not configured"}.)`);
      }
      setForm({ name: "", email: "", role: "Member", managerId: "", workspace: form.workspace });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (u: User, role: Role) => {
    const res = await fetch(`/api/users/${u.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      toast.error(d.error || "Could not update role.");
      return;
    }
    toast.success(`${u.name || u.email} is now ${role}.`);
    await load();
  };

  const changeManager = async (u: User, managerId: string) => {
    const res = await fetch(`/api/users/${u.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ managerId: managerId || null }),
    });
    if (!res.ok) {
      toast.error("Could not reassign manager.");
      return;
    }
    await load();
  };

  const changeWorkspace = async (u: User, workspace: string) => {
    const res = await fetch(`/api/users/${u.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workspace }),
    });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      toast.error(d.error || "Could not change workspace.");
      return;
    }
    toast.success(`${u.name || u.email} now works in ${WORKSPACES[workspace as "it" | "internal"].name}.`);
    await load();
  };

  /** Save an edited name (and, for admins, email). Returns true on success. */
  const editUser = async (u: User, patch: { name: string; email?: string }): Promise<boolean> => {
    if (!patch.name.trim()) {
      toast.error("Name is required.");
      return false;
    }
    const res = await fetch(`/api/users/${u.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      toast.error(d.error || "Could not update user.");
      return false;
    }
    toast.success("User updated.");
    await load();
    if (u.id === me?.id) await refreshMe();
    return true;
  };

  const removeUser = async (u: User) => {
    const cascades = u.role === "Manager";
    const ok = await confirm({
      title: `Delete ${u.name || u.email}?`,
      message: cascades
        ? "This is a manager — all of their employees will be deleted too. This cannot be undone."
        : "This user will be permanently removed. This cannot be undone.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    const res = await fetch(`/api/users/${u.id}`, { method: "DELETE" });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      toast.error(d.error || "Could not delete user.");
      return;
    }
    toast.success("User deleted.");
    await load();
  };

  if (!me) return null;
  if (!isAdmin && !isManager) {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <EmptyState
          icon={<ShieldAlert className="h-6 w-6" />}
          title="No access"
          message="Only admins and managers can manage users."
        />
      </div>
    );
  }

  const admins = (users ?? []).filter((u) => u.role === "Admin");
  const employeesOf = (mgrId: string) => (users ?? []).filter((u) => u.role === "Member" && u.managerId === mgrId);
  const unassigned = (users ?? []).filter((u) => u.role === "Member" && !managers.some((m) => m.id === u.managerId));

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">
          {isAdmin ? "Users & Teams" : "My Team"}
        </h1>
        <p className="mt-1 text-sm text-muted">
          {isAdmin
            ? "Create, edit and remove users. Assign roles and build managers' teams."
            : "Add and manage the employees on your team. New users sign in with their Google account."}
        </p>
      </div>

      {/* Create form */}
      <Card>
        <CardHeader title={isAdmin ? "Add a user" : "Add an employee"} />
        <CardBody>
          <form onSubmit={createUser} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Full name">
              {(id) => (
                <Input
                  id={id}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Jane Doe"
                />
              )}
            </Field>
            <Field label="Email">
              {(id) => (
                <Input
                  id={id}
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="jane@atlasuniversity.edu.in"
                />
              )}
            </Field>
            {isAdmin && form.role !== "Admin" ? (
              <Field label="Team workspace">
                {(id) => (
                  <Select
                    id={id}
                    value={form.workspace}
                    onChange={(e) => setForm({ ...form, workspace: e.target.value })}
                  >
                    {WORKSPACE_IDS.map((w) => (
                      <option key={w} value={w}>
                        {WORKSPACES[w].name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            ) : null}
            {isAdmin ? (
              <Field label="Role">
                {(id) => (
                  <Select
                    id={id}
                    value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
                  >
                    <option value="Member">Employee (Member)</option>
                    <option value="Manager">Manager</option>
                    <option value="Admin">Admin</option>
                  </Select>
                )}
              </Field>
            ) : (
              <Field label="Role">{(id) => <Input id={id} value="Employee" disabled />}</Field>
            )}
            {isAdmin && form.role === "Member" ? (
              <Field label="Manager">
                {(id) => (
                  <Select
                    id={id}
                    value={form.managerId}
                    onChange={(e) => {
                      const mgr = managers.find((m) => m.id === e.target.value);
                      setForm({ ...form, managerId: e.target.value, workspace: mgr?.workspace ?? form.workspace });
                    }}
                  >
                    <option value="">— Unassigned —</option>
                    {managers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name || m.email}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            ) : (
              <div className="flex items-end">
                <Button type="submit" className="w-full" disabled={busy}>
                  {busy ? <Spinner /> : <UserPlus className="h-4 w-4" />}
                  Add
                </Button>
              </div>
            )}
            {isAdmin && form.role === "Member" ? (
              <div className="flex items-end lg:col-start-4">
                <Button type="submit" className="w-full" disabled={busy}>
                  {busy ? <Spinner /> : <UserPlus className="h-4 w-4" />}
                  Add
                </Button>
              </div>
            ) : null}
          </form>
          <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
            <Mail className="h-3.5 w-3.5" /> No password — the user signs in with Google using this email.
          </p>
        </CardBody>
      </Card>

      {users === null ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading users…
        </div>
      ) : isManager ? (
        <TeamList
          title="My employees"
          users={users}
          managerName={managerName}
          showManagerCol={false}
          isAdmin={false}
          onRole={changeRole}
          onManager={changeManager}
          onDelete={removeUser}
          onEdit={editUser}
          onWorkspace={changeWorkspace}
          meId={me.id}
          managers={managers}
        />
      ) : (
        <div className="space-y-6">
          <TeamList
            title="Admins"
            users={admins}
            managerName={managerName}
            showManagerCol={false}
            isAdmin
            onRole={changeRole}
            onManager={changeManager}
            onDelete={removeUser}
          onEdit={editUser}
          onWorkspace={changeWorkspace}
          meId={me.id}
            managers={managers}
          />
          {managers.map((m) => (
            <TeamList
              key={m.id}
              title={`${m.name || m.email}'s team`}
              subtitle={m.email}
              headerUser={m}
              users={employeesOf(m.id)}
              managerName={managerName}
              showManagerCol={false}
              isAdmin
              onRole={changeRole}
              onManager={changeManager}
              onDelete={removeUser}
          onEdit={editUser}
          onWorkspace={changeWorkspace}
          meId={me.id}
              managers={managers}
            />
          ))}
          {unassigned.length > 0 ? (
            <TeamList
              title="Unassigned employees"
              users={unassigned}
              managerName={managerName}
              showManagerCol
              isAdmin
              onRole={changeRole}
              onManager={changeManager}
              onDelete={removeUser}
          onEdit={editUser}
          onWorkspace={changeWorkspace}
          meId={me.id}
              managers={managers}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}

function TeamList({
  title,
  subtitle,
  headerUser,
  users,
  isAdmin,
  showManagerCol,
  managers,
  onRole,
  onManager,
  onDelete,
  onEdit,
  onWorkspace,
  meId,
}: {
  title: string;
  subtitle?: string;
  headerUser?: User;
  users: User[];
  isAdmin: boolean;
  showManagerCol: boolean;
  managers: User[];
  managerName?: (id: string | null | undefined) => string;
  onRole: (u: User, role: Role) => void;
  onManager: (u: User, managerId: string) => void;
  onDelete: (u: User) => void;
  onEdit: (u: User, patch: { name: string; email?: string }) => Promise<boolean>;
  onWorkspace: (u: User, workspace: string) => void;
  meId: string;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ name: "", email: "" });
  const [saving, setSaving] = useState(false);

  const startEdit = (u: User) => {
    setEditing(u.id);
    setDraft({ name: u.name, email: u.email });
  };
  const save = async (u: User) => {
    setSaving(true);
    try {
      const ok = await onEdit(u, isAdmin ? { name: draft.name.trim(), email: draft.email.trim() } : { name: draft.name.trim() });
      if (ok) setEditing(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title={title}
        subtitle={subtitle}
        action={
          headerUser && isAdmin ? (
            <div className="flex items-center gap-2">
              <Select
                value={headerUser.workspace ?? ""}
                onChange={(e) => onWorkspace(headerUser, e.target.value)}
                className="h-9 w-44"
                aria-label="Manager's workspace"
              >
                {!headerUser.workspace ? <option value="">— Workspace not set —</option> : null}
                {WORKSPACE_IDS.map((w) => (
                  <option key={w} value={w}>
                    {WORKSPACES[w].name}
                  </option>
                ))}
              </Select>
              <Button variant="outline" onClick={() => onDelete(headerUser)}>
                <Trash2 className="h-4 w-4" /> Delete team
              </Button>
            </div>
          ) : undefined
        }
      />
      <CardBody>
        {users.length === 0 ? (
          <EmptyState
            icon={<UsersIcon className="h-5 w-5" />}
            title="No users yet"
            message="Add one with the form above."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
                  <th className="py-2 pr-3 font-medium">Name</th>
                  <th className="py-2 pr-3 font-medium">Email</th>
                  <th className="py-2 pr-3 font-medium">Role</th>
                  {isAdmin ? <th className="py-2 pr-3 font-medium">Workspace</th> : null}
                  {showManagerCol ? <th className="py-2 pr-3 font-medium">Manager</th> : null}
                  <th className="py-2 pl-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-border/60">
                    <td className="py-2.5 pr-3 font-medium text-foreground">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={u.name} email={u.email} picture={u.picture} size={30} />
                        {editing === u.id ? (
                          <Input
                            value={draft.name}
                            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void save(u);
                              if (e.key === "Escape") setEditing(null);
                            }}
                            className="h-8 w-44"
                            aria-label="Name"
                            autoFocus
                          />
                        ) : (
                          <span>
                            {u.name || "—"}
                            {u.id === meId ? <span className="ml-1.5 text-xs font-normal text-muted">(you)</span> : null}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-muted">
                      {editing === u.id && isAdmin ? (
                        <Input
                          type="email"
                          value={draft.email}
                          onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void save(u);
                            if (e.key === "Escape") setEditing(null);
                          }}
                          className="h-8 w-64"
                          aria-label="Email"
                        />
                      ) : (
                        u.email
                      )}
                    </td>
                    <td className="py-2.5 pr-3">
                      {isAdmin ? (
                        <Select
                          value={u.role}
                          onChange={(e) => onRole(u, e.target.value as Role)}
                          className="h-8 w-32"
                          aria-label="Change role"
                        >
                          <option value="Member">Employee</option>
                          <option value="Manager">Manager</option>
                          <option value="Admin">Admin</option>
                        </Select>
                      ) : (
                        <Badge tone={ROLE_TONE[u.role]}>{u.role === "Member" ? "Employee" : u.role}</Badge>
                      )}
                    </td>
                    {isAdmin ? (
                      <td className="py-2.5 pr-3">
                        {u.role === "Admin" ? (
                          <span className="text-xs text-muted">All workspaces</span>
                        ) : (
                          <Select
                            value={u.workspace ?? ""}
                            onChange={(e) => onWorkspace(u, e.target.value)}
                            className="h-8 w-40"
                            aria-label="Change workspace"
                          >
                            {!u.workspace ? <option value="">— Not set —</option> : null}
                            {WORKSPACE_IDS.map((w) => (
                              <option key={w} value={w}>
                                {WORKSPACES[w].name}
                              </option>
                            ))}
                          </Select>
                        )}
                      </td>
                    ) : null}
                    {showManagerCol ? (
                      <td className="py-2.5 pr-3">
                        {isAdmin && u.role === "Member" ? (
                          <Select
                            value={u.managerId ?? ""}
                            onChange={(e) => onManager(u, e.target.value)}
                            className="h-8 w-40"
                            aria-label="Change manager"
                          >
                            <option value="">— Unassigned —</option>
                            {managers.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name || m.email}
                              </option>
                            ))}
                          </Select>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    ) : null}
                    <td className="py-2.5 pl-3 text-right">
                      <div className="inline-flex gap-2">
                        {editing === u.id ? (
                          <>
                            <Button onClick={() => void save(u)} disabled={saving} aria-label="Save">
                              {saving ? <Spinner /> : <Check className="h-4 w-4" />}
                            </Button>
                            <Button variant="outline" onClick={() => setEditing(null)} disabled={saving} aria-label="Cancel">
                              <X className="h-4 w-4" />
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button variant="outline" onClick={() => startEdit(u)} aria-label="Edit user">
                              <Pencil className="h-4 w-4" />
                            </Button>
                            {u.id !== meId ? (
                              <Button variant="outline" onClick={() => onDelete(u)} aria-label="Delete user">
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            ) : null}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
