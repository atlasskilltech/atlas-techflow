"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Loader2,
  Mail,
  Pencil,
  Power,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users as UsersIcon,
  UsersRound,
  X,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState, Spinner } from "@/components/ui/misc";
import { useTeamTypes } from "@/components/providers/team-types";
import type { Role, Team, User } from "@/lib/auth/types";
import { ROLE_INFO, ROLES, canAssignRole, canLeadTeam, canManageRole, isAdmin as isAdminRole, roleLabel } from "@/lib/auth/roles";

type Ws = string;

/** Team type name for an id. */
function useTypeName(): (id: string) => string {
  const { get } = useTeamTypes();
  return (id) => get(id)?.name ?? "Unknown type";
}

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, data };
}

export default function UsersPage() {
  const typeName = useTypeName();
  const { user: me, refresh: refreshMe } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();

  const [users, setUsers] = useState<User[] | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [designations, setDesignations] = useState<Record<string, string>>({});
  const [editTeamOpen, setEditTeamOpen] = useState(false);

  const isAdmin = isAdminRole(me?.role);
  const isManager = me?.role === "Manager";

  const load = useCallback(async () => {
    const [u, t, d] = await Promise.all([
      fetch("/api/users", { cache: "no-store" }),
      fetch("/api/teams", { cache: "no-store" }),
      fetch("/api/users/designations", { cache: "no-store" }).catch(() => null),
    ]);
    setUsers(u.ok ? ((await u.json()) as User[]) : []);
    setTeams(t.ok ? ((await t.json()) as Team[]) : []);
    setDesignations(d?.ok ? ((await d.json()) as Record<string, string>) : {});
  }, []);

  useEffect(() => {
    // Async data load on mount; setState happens only after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isAdmin || isManager) void load();
  }, [isAdmin, isManager, load]);

  const byId = useMemo(() => new Map((users ?? []).map((u) => [u.id, u])), [users]);

  /** Run a request; toast its error or the success text; reload on success. */
  const run = async (req: Promise<{ ok: boolean; data: Record<string, unknown> }>, success: string, fallback: string) => {
    const { ok, data } = await req;
    if (!ok) {
      toast.error((data.error as string) || fallback);
      return false;
    }
    if (success) toast.success(success);
    await load();
    return true;
  };

  // ── user actions ──
  const changeRole = (u: User, role: Role) =>
    run(send(`/api/users/${u.id}`, "PUT", { role }), `${u.name || u.email} is now ${roleLabel(role)}.`, "Could not update role.");

  const changeTeam = (u: User, teamId: string) =>
    run(send(`/api/users/${u.id}`, "PUT", { teamId: teamId || null }), "Team updated.", "Could not change team.");

  const editUser = async (u: User, patch: { name: string; email?: string }) => {
    if (!patch.name.trim()) {
      toast.error("Name is required.");
      return false;
    }
    const ok = await run(send(`/api/users/${u.id}`, "PUT", patch), "User updated.", "Could not update user.");
    if (ok && u.id === me?.id) await refreshMe();
    return ok;
  };

  const removeUser = async (u: User) => {
    const ok = await confirm({
      title: `Delete ${u.name || u.email}?`,
      message:
        canLeadTeam(u.role) && teams.some((t) => t.managerId === u.id)
          ? "Their account will be removed. The team they lead and its people are kept, without a manager."
          : "This user will be permanently removed. This cannot be undone.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (ok) await run(send(`/api/users/${u.id}`, "DELETE"), "User deleted.", "Could not delete user.");
  };

  const setActive = async (u: User, active: boolean) => {
    const who = u.name || u.email;
    if (!active) {
      const ok = await confirm({
        title: `Deactivate ${who}?`,
        message: "They can't sign in, and IntelligenceOS can't act as them, until an admin reactivates the account. Nothing they did is removed.",
        confirmLabel: "Deactivate",
        danger: true,
      });
      if (!ok) return;
    }
    await run(send(`/api/users/${u.id}`, "PUT", { active }), active ? `${who} is active again.` : `${who} is deactivated.`, "Could not change the account.");
  };

  // ── team actions (Admin) ──
  const updateTeam = (t: Team, patch: Partial<Pick<Team, "name" | "workspace" | "managerId">>) =>
    run(send(`/api/teams/${t.id}`, "PUT", patch), "Team updated.", "Could not update team.");

  const removeTeam = async (t: Team) => {
    const ok = await confirm({
      title: `Delete ${t.name}?`,
      message: "The team is removed. Its manager and employees are kept, and the employees become unassigned.",
      confirmLabel: "Delete team",
      danger: true,
    });
    if (ok) await run(send(`/api/teams/${t.id}`, "DELETE"), "Team deleted.", "Could not delete team.");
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

  const all = users ?? [];
  const admins = all.filter((u) => isAdminRole(u.role));
  const managers = all.filter((u) => u.role === "Manager");
  const teamIds = new Set(teams.map((t) => t.id));
  const membersOf = (teamId: string) => all.filter((u) => u.role === "Member" && u.teamId === teamId);
  const unassigned = all.filter((u) => u.role === "Member" && !(u.teamId && teamIds.has(u.teamId)));
  const ledTeam = new Map(teams.filter((t) => t.managerId).map((t) => [t.managerId!, t]));
  const managersWithoutTeam = managers.filter((m) => !ledTeam.has(m.id));
  // Who can be made a team's manager: Managers without a team, and Admins / Super Admins who lead none yet.
  const leadChoices = all.filter((u) => canLeadTeam(u.role) && !ledTeam.has(u.id));
  const myTeam = isManager ? (teams[0] ?? null) : null;

  const designationOf = (u: User) => designations[(u.email ?? "").trim().toLowerCase()] ?? "";
  const rosterHref = myTeam ? `/${myTeam.workspace}/roster` : null;

  const rowProps = { me, isAdmin, teams, designationOf, onRole: changeRole, onTeam: changeTeam, onEdit: editUser, onDelete: removeUser, onActive: setActive };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">{isAdmin ? "Users & Teams" : "My Team"}</h1>
        <p className="mt-1 text-sm text-muted">
          {isAdmin
            ? "Create teams, add users and put them in a team. A team's type decides which logs and KPIs its people use."
            : myTeam
              ? `${myTeam.name} (${typeName(myTeam.workspace)}). Add and manage your team's employees.`
              : "Add and manage the employees on your team."}
        </p>
      </div>

      <RolesGuide myRole={me.role} canAssign={isAdmin} />

      {isAdmin ? (
        <div className="grid gap-6 lg:grid-cols-[2fr_3fr]">
          <CreateTeamForm managers={leadChoices} onDone={load} />
          <AddUserForm isAdmin actorRole={me.role} teams={teams} onDone={load} />
        </div>
      ) : myTeam ? (
        <AddUserForm isAdmin={false} actorRole={me.role} teams={teams} onDone={load} />
      ) : null}

      {users === null ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading users…
        </div>
      ) : isManager ? (
        myTeam ? (
          <Card>
            <CardHeader
              title={myTeam.name}
              subtitle={`${typeName(myTeam.workspace)} · ${all.length} employee${all.length === 1 ? "" : "s"}`}
              action={
                <Button variant="outline" onClick={() => setEditTeamOpen(true)}>
                  <Pencil className="h-4 w-4" /> Edit team
                </Button>
              }
            />
            <CardBody>
              <UserTable users={all} {...rowProps} showTeam={false} />
              {rosterHref ? (
                <p className="mt-3 text-xs text-muted">
                  Designations come from the{" "}
                  <Link href={rosterHref} className="font-medium text-primary hover:underline">
                    Team Roster
                  </Link>{" "}
                  (Role / Title, synced from HRMS by email). To change one, update it in HRMS and sync the roster.
                </p>
              ) : null}
            </CardBody>
          </Card>
        ) : (
          <EmptyState
            icon={<UsersRound className="h-6 w-6" />}
            title="You don't lead a team yet"
            message="Ask an admin to make you the manager of a team."
          />
        )
      ) : (
        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Super Admins & Admins"
              subtitle="They see every team. An admin can also lead a team: pick it in the Leads team column."
            />
            <CardBody>
              <UserTable users={admins} {...rowProps} showTeam />
            </CardBody>
          </Card>

          {teams.length === 0 ? (
            <EmptyState
              icon={<UsersRound className="h-6 w-6" />}
              title="No teams yet"
              message="Create a team above, then add a manager and employees to it."
            />
          ) : null}

          {teams.map((t) => (
            <TeamCard
              key={t.id}
              team={t}
              manager={t.managerId ? (byId.get(t.managerId) ?? null) : null}
              managerChoices={leadChoices}
              members={membersOf(t.id)}
              onUpdate={updateTeam}
              onDelete={removeTeam}
              rowProps={rowProps}
            />
          ))}

          {managersWithoutTeam.length > 0 ? (
            <Card>
              <CardHeader
                title="Managers without a team"
                subtitle="Make them a team's manager from the team card, or pick a team here."
              />
              <CardBody>
                <UserTable users={managersWithoutTeam} {...rowProps} showTeam />
              </CardBody>
            </Card>
          ) : null}

          {unassigned.length > 0 ? (
            <Card>
              <CardHeader title="Employees without a team" subtitle="Pick a team so they can log their work." />
              <CardBody>
                <UserTable users={unassigned} {...rowProps} showTeam />
              </CardBody>
            </Card>
          ) : null}
        </div>
      )}

      {myTeam ? (
        <EditTeamModal
          open={editTeamOpen}
          team={myTeam}
          typeName={typeName(myTeam.workspace)}
          onClose={() => setEditTeamOpen(false)}
          onSave={async (name) => {
            const ok = await updateTeam(myTeam, { name });
            if (ok) setEditTeamOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

/** Manager: rename the team they lead. Its type and manager are set by an admin. */
function EditTeamModal({
  open,
  team,
  typeName,
  onClose,
  onSave,
}: {
  open: boolean;
  team: Team;
  typeName: string;
  onClose: () => void;
  onSave: (name: string) => Promise<void>;
}) {
  const toast = useToast();
  const [name, setName] = useState(team.name);
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState({ open, name: team.name });
  if (seen.open !== open || seen.name !== team.name) {
    setSeen({ open, name: team.name });
    if (open) setName(team.name);
  }
  const save = async () => {
    const n = name.trim();
    if (!n) return toast.error("Team name is required.");
    if (n === team.name) return onClose();
    setBusy(true);
    try {
      await onSave(n);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Edit team"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy}>
            {busy ? <Spinner /> : <Check className="h-4 w-4" />} Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Team name">
          {(id) => (
            <Input
              id={id}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void save();
              }}
              autoFocus
            />
          )}
        </Field>
        <Field label="Team type" help="Only an admin can change the team type or its manager.">
          {(id) => <Input id={id} value={typeName} disabled readOnly />}
        </Field>
      </div>
    </Modal>
  );
}


function CreateTeamForm({ managers: choices, onDone }: { managers: User[]; onDone: () => Promise<void> }) {
  const { configs } = useTeamTypes();
  const toast = useToast();
  const [name, setName] = useState("");
  const [workspace, setWorkspace] = useState<Ws>(configs[0]?.id ?? "internal");
  const [managerId, setManagerId] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Team name is required.");
      return;
    }
    setBusy(true);
    try {
      const { ok, data } = await send("/api/teams", "POST", { name: name.trim(), workspace, managerId: managerId || null });
      if (!ok) {
        toast.error((data.error as string) || "Could not create team.");
        return;
      }
      toast.success(`${name.trim()} created.`);
      setName("");
      setManagerId("");
      await onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Create a team" />
      <CardBody>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Team name">
            {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder="Network team" />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Team type" help="Decides which logs and KPIs the team uses.">
              {(id) => (
                <Select id={id} value={workspace} onChange={(e) => setWorkspace(e.target.value as Ws)}>
                  {configs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Manager">
              {(id) => (
                <Select id={id} value={managerId} onChange={(e) => setManagerId(e.target.value)}>
                  <option value="">— Add later —</option>
                  {choices.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name || m.email}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? <Spinner /> : <UsersRound className="h-4 w-4" />}
            Create team
          </Button>
        </form>
      </CardBody>
    </Card>
  );
}

function AddUserForm({
  isAdmin: admin,
  actorRole,
  teams: allTeams,
  onDone,
}: {
  isAdmin: boolean;
  actorRole: Role;
  teams: Team[];
  onDone: () => Promise<void>;
}) {
  const typeName = useTypeName();
  const toast = useToast();
  const [form, setForm] = useState<{ name: string; email: string; role: Role; teamId: string }>({
    name: "",
    email: "",
    role: "Member",
    teamId: "",
  });
  const [busy, setBusy] = useState(false);
  // Someone who leads (Manager / Admin / Super Admin) can only lead a team that has no manager yet.
  const teamChoices = canLeadTeam(form.role) ? allTeams.filter((t) => !t.managerId) : allTeams;
  const chosen = allTeams.find((t) => t.id === form.teamId);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.email.trim() || !form.name.trim()) {
      toast.error("Name and email are required.");
      return;
    }
    setBusy(true);
    try {
      const { ok, data } = await send("/api/users", "POST", {
        name: form.name.trim(),
        email: form.email.trim(),
        role: admin ? form.role : "Member",
        teamId: admin ? form.teamId || null : undefined,
      });
      if (!ok) {
        toast.error((data.error as string) || "Could not create user.");
        return;
      }
      if (data.emailed) toast.success(`User created — ${form.email.trim()} can now sign in with Google.`);
      else
        toast.info(
          `User created — they can sign in with Google. (Invite email not sent: ${(data.emailError as string) ?? "email not configured"}.)`,
        );
      setForm({ ...form, name: "", email: "" });
      await onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title={admin ? "Add a user" : "Add an employee"} />
      <CardBody>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name">
              {(id) => (
                <Input id={id} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Jane Doe" />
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
            {admin ? (
              <Field label="Role">
                {(id) => (
                  <Select
                    id={id}
                    value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value as Role, teamId: "" })}
                  >
                    <RoleOptions actorRole={actorRole} />
                  </Select>
                )}
              </Field>
            ) : null}
            {admin ? (
              <Field
                label={form.role === "Member" ? "Team" : form.role === "Manager" ? "Manager of team" : "Also leads team (optional)"}
                help={chosen ? `Team type: ${typeName(chosen.workspace)}` : undefined}
              >
                {(id) => (
                  <Select id={id} value={form.teamId} onChange={(e) => setForm({ ...form, teamId: e.target.value })}>
                    <option value="">{isAdminRole(form.role) ? "— Doesn't lead a team —" : "— No team yet —"}</option>
                    {teamChoices.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({typeName(t.workspace)})
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            ) : null}
          </div>
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <Mail className="h-3.5 w-3.5" /> No password — they sign in with Google using this email.
            </p>
            <Button type="submit" disabled={busy}>
              {busy ? <Spinner /> : <UserPlus className="h-4 w-4" />}
              Add
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

interface RowProps {
  me: User;
  isAdmin: boolean;
  teams: Team[];
  designationOf: (u: User) => string;
  onRole: (u: User, role: Role) => void;
  onTeam: (u: User, teamId: string) => void;
  onEdit: (u: User, patch: { name: string; email?: string }) => Promise<boolean>;
  onDelete: (u: User) => void;
  onActive: (u: User, active: boolean) => void;
}

function TeamCard({
  team,
  manager,
  managerChoices,
  members,
  onUpdate,
  onDelete,
  rowProps,
}: {
  team: Team;
  manager: User | null;
  managerChoices: User[];
  members: User[];
  onUpdate: (t: Team, patch: Partial<Pick<Team, "name" | "workspace" | "managerId">>) => Promise<boolean>;
  onDelete: (t: Team) => void;
  rowProps: RowProps;
}) {
  const typeName = useTypeName();
  const { configs } = useTeamTypes();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(team.name);
  const saveName = async () => {
    if (name.trim() === team.name) return setRenaming(false);
    if (await onUpdate(team, { name: name.trim() })) setRenaming(false);
  };

  return (
    <Card>
      <div className="flex flex-col gap-3 border-b border-border px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          {renaming ? (
            <div className="flex items-center gap-2">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void saveName();
                  if (e.key === "Escape") setRenaming(false);
                }}
                className="h-8 w-56 py-1"
                aria-label="Team name"
                autoFocus
              />
              <Button size="icon" onClick={() => void saveName()} aria-label="Save name">
                <Check className="h-4 w-4" />
              </Button>
              <Button size="icon" variant="outline" onClick={() => setRenaming(false)} aria-label="Cancel">
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <h3 className="truncate text-sm font-semibold text-foreground">{team.name}</h3>
              <Badge tone={team.workspace === "it" ? "primary" : "amber"}>{typeName(team.workspace)}</Badge>
              <button
                onClick={() => {
                  setName(team.name);
                  setRenaming(true);
                }}
                className="text-muted hover:text-foreground"
                aria-label="Rename team"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <p className="mt-1 flex items-center gap-2 text-xs text-muted">
            {manager ? (
              <>
                <Avatar name={manager.name} email={manager.email} picture={manager.picture} size={18} />
                Manager: <span className="text-foreground">{manager.name || manager.email}</span>
              </>
            ) : (
              "No manager yet"
            )}
            {" · "}
            {members.length} employee{members.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={team.managerId ?? ""}
            onChange={(e) => void onUpdate(team, { managerId: e.target.value || null })}
            className="h-9 w-48"
            aria-label="Team manager"
          >
            <option value="">— No manager —</option>
            {manager ? <option value={manager.id}>{manager.name || manager.email}</option> : null}
            {managerChoices.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name || m.email}
              </option>
            ))}
          </Select>
          <Select
            value={team.workspace}
            onChange={(e) => void onUpdate(team, { workspace: e.target.value as Ws })}
            className="h-9 w-52"
            aria-label="Team type"
          >
            {configs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Button variant="outline" onClick={() => onDelete(team)}>
            <Trash2 className="h-4 w-4" /> Delete team
          </Button>
        </div>
      </div>
      <CardBody>
        <UserTable users={members} {...rowProps} showTeam />
      </CardBody>
    </Card>
  );
}

function UserTable({
  users,
  me,
  isAdmin,
  teams,
  designationOf,
  showTeam,
  onRole,
  onTeam,
  onEdit,
  onDelete,
  onActive,
}: RowProps & { users: User[]; showTeam: boolean }) {
  const typeName = useTypeName();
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
  const keys = (u: User) => (e: React.KeyboardEvent) => {
    if (e.key === "Enter") void save(u);
    if (e.key === "Escape") setEditing(null);
  };

  if (users.length === 0) {
    return <EmptyState icon={<UsersIcon className="h-5 w-5" />} title="No one here yet" message="Add a user with the form above, or move someone into this team." />;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
            <th className="py-2 pr-3 font-medium">Name</th>
            <th className="py-2 pr-3 font-medium">Email</th>
            <th className="py-2 pr-3 font-medium">Designation</th>
            {isAdmin ? <th className="py-2 pr-3 font-medium">Access</th> : null}
            {isAdmin && showTeam ? (
              <th className="py-2 pr-3 font-medium">{users.every((u) => u.role === "Member") ? "Team" : "Team / leads"}</th>
            ) : null}
            <th className="py-2 pl-3 text-right font-medium">Actions</th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => {
            const isEditing = editing === u.id;
            const ledTeam = teams.find((t) => t.managerId === u.id);
            return (
              <tr key={u.id} className="border-b border-border/60">
                <td className="py-2.5 pr-3 font-medium text-foreground">
                  <div className="flex items-center gap-2.5">
                    <Avatar name={u.name} email={u.email} picture={u.picture} size={30} />
                    {isEditing ? (
                      <Input
                        value={draft.name}
                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                        onKeyDown={keys(u)}
                        className="h-8 w-44 py-1"
                        aria-label="Name"
                        autoFocus
                      />
                    ) : (
                      <span>
                        {u.name || "—"}
                        {u.id === me.id ? <span className="ml-1.5 text-xs font-normal text-muted">(you)</span> : null}
                        {u.active === false ? (
                          <Badge tone="red" className="ml-1.5">
                            Deactivated
                          </Badge>
                        ) : null}
                      </span>
                    )}
                  </div>
                </td>
                <td className="py-2.5 pr-3 text-muted">
                  {isEditing && isAdmin ? (
                    <Input
                      type="email"
                      value={draft.email}
                      onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                      onKeyDown={keys(u)}
                      className="h-8 w-64 py-1"
                      aria-label="Email"
                    />
                  ) : (
                    u.email
                  )}
                </td>
                <td className="py-2.5 pr-3">
                  {designationOf(u) ? (
                    <span className="text-foreground">{designationOf(u)}</span>
                  ) : (
                    <span className="text-xs text-muted" title="No Team Roster entry with this email">
                      Not on roster
                    </span>
                  )}
                </td>
                {isAdmin ? (
                  <td className="py-2.5 pr-3">
                    {canManageRole(me.role, u.role) ? (
                      <Select
                        value={u.role}
                        onChange={(e) => onRole(u, e.target.value as Role)}
                        className="h-8 w-40 py-1"
                        aria-label="Change role"
                      >
                        <RoleOptions actorRole={me.role} />
                      </Select>
                    ) : (
                      <Badge tone="primary">{roleLabel(u.role)}</Badge>
                    )}
                  </td>
                ) : null}
                {isAdmin && showTeam ? (
                  <td className="py-2.5 pr-3">
                    {!canManageRole(me.role, u.role) ? (
                      <span className="text-muted">{ledTeam ? `Leads ${ledTeam.name}` : "—"}</span>
                    ) : (
                      <Select
                        value={canLeadTeam(u.role) ? (ledTeam?.id ?? "") : (u.teamId ?? "")}
                        onChange={(e) => onTeam(u, e.target.value)}
                        className="h-8 w-60 py-1"
                        aria-label={canLeadTeam(u.role) ? "Team they lead" : "Change team"}
                      >
                        <option value="">{isAdminRole(u.role) ? "— Doesn't lead a team —" : "— No team —"}</option>
                        {teams
                          .filter((t) => !canLeadTeam(u.role) || !t.managerId || t.managerId === u.id)
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} ({typeName(t.workspace)})
                            </option>
                          ))}
                      </Select>
                    )}
                  </td>
                ) : null}
                <td className="py-2.5 pl-3 text-right">
                  <div className="inline-flex gap-2">
                    {isEditing ? (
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
                        {canManageRole(me.role, u.role) || !isAdmin ? (
                          <Button variant="outline" onClick={() => startEdit(u)} aria-label="Edit user">
                            <Pencil className="h-4 w-4" />
                          </Button>
                        ) : null}
                        {isAdmin && u.id !== me.id && canManageRole(me.role, u.role) ? (
                          <Button
                            variant="outline"
                            onClick={() => onActive(u, u.active === false)}
                            aria-label={u.active === false ? "Reactivate user" : "Deactivate user"}
                            title={u.active === false ? "Reactivate" : "Deactivate"}
                          >
                            <Power className="h-4 w-4" />
                          </Button>
                        ) : null}
                        {u.id !== me.id && (canManageRole(me.role, u.role) || !isAdmin) ? (
                          <Button variant="outline" onClick={() => onDelete(u)} aria-label="Delete user">
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        ) : null}
                      </>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Role choices an actor may hand out: only a Super Admin offers Super Admin. */
function RoleOptions({ actorRole }: { actorRole: Role }) {
  return (
    <>
      {ROLES.filter((r) => canAssignRole(actorRole, r)).map((r) => (
        <option key={r} value={r}>
          {roleLabel(r)}
        </option>
      ))}
    </>
  );
}

/** What each role can do, so an admin picks the right one. */
function RolesGuide({ myRole, canAssign }: { myRole: Role; canAssign: boolean }) {
  const [admins, setAdmins] = useState<{ name: string; role: Role }[] | null>(null);
  useEffect(() => {
    if (canAssign) return;
    let live = true;
    fetch("/api/users/admins", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => live && setAdmins(Array.isArray(d) ? d : []))
      .catch(() => live && setAdmins([]));
    return () => {
      live = false;
    };
  }, [canAssign]);
  const supers = (admins ?? []).filter((a) => a.role === "Super Admin");
  const canGiveSuper = supers.length ? supers : (admins ?? []);
  return (
    <Card>
      <CardHeader
        title="Roles"
        subtitle={
          canAssign
            ? "Leading a team is separate: a Super Admin or Admin can also be a team's manager. Change anyone's role in the Access column below."
            : `Your role is ${roleLabel(myRole)}. Roles are given by an Admin or Super Admin — ask one to change yours (Users & Teams → Access). A Super Admin or Admin can also lead a team.`
        }
      />
      <CardBody className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {ROLES.map((r) => (
          <div key={r} className="rounded-lg border border-border bg-surface-2/50 p-3">
            <div className="flex items-center gap-2">
              <Badge tone={isAdminRole(r) ? "primary" : r === "Manager" ? "amber" : "slate"}>{roleLabel(r)}</Badge>
              {r === myRole ? <span className="text-xs font-medium text-primary">You</span> : null}
            </div>
            <p className="mt-2 text-xs text-muted">{ROLE_INFO[r]}</p>
          </div>
        ))}
        {!canAssign && admins ? (
          <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs text-foreground sm:col-span-2 xl:col-span-4">
            {admins.length ? (
              <>
                <span className="font-semibold">Who can change your role: </span>
                {admins.map((a) => `${a.name} (${roleLabel(a.role)})`).join(", ")}.
                <span className="text-muted">
                  {" "}
                  Making someone a Super Admin needs a Super Admin
                  {`: ${canGiveSuper.map((a) => a.name).join(", ")}`}.
                </span>
              </>
            ) : (
              <span>No Admin account exists yet. The server&apos;s ADMIN_EMAIL account becomes Super Admin at its first sign-in.</span>
            )}
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
