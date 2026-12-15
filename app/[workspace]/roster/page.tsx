"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, BadgeCheck, GripVertical, CircleSlash, Link2, Pencil, RefreshCw, Plus, Trash2, UserPlus, Users } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { useAuth } from "@/components/providers/auth";
import { can } from "@/lib/auth";
import type { Member } from "@/lib/types";
import type { Team, User } from "@/lib/auth/types";
import type { TitleSyncRow } from "@/lib/hr/titles";
import { defaultRoleGroup } from "@/lib/repo/ops";
import { targetRoleFor } from "@/lib/hr/titles";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { isAdmin } from "@/lib/auth/roles";

interface FormState {
  email: string;
  name: string;
  title: string;
  roleGroup: string;
  shiftArea: string;
  notes: string;
  teamLabel: string;
}

const empty = (roleGroup: string): FormState => ({ email: "", name: "", title: "", roleGroup, shiftArea: "", notes: "", teamLabel: "" });

export default function RosterPage() {
  const { config, state, addMember, updateMember, deleteMember, reorderMembers, reload } = useWorkspace();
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
  // Teams (Users & Teams) — the Role Group column shows the member's team name.
  const [teams, setTeams] = useState<Team[]>([]);
  useEffect(() => {
    if (!canEdit) return;
    let active = true;
    fetch("/api/teams", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Team[]>) : []))
      .then((list) => {
        if (active) setTeams(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [canEdit]);
  const teamNameOf = useMemo(() => {
    const byId = new Map(teams.map((t) => [t.id, t]));
    const here = teams.filter((t) => t.workspace === config.id);
    return (m: Member): string => {
      const u = m.email ? users.find((x) => x.email.toLowerCase() === m.email!.toLowerCase()) : undefined;
      const own = u ? (u.teamId ? byId.get(u.teamId) : teams.find((t) => t.managerId === u.id)) : undefined;
      if (own) return own.name;
      // One team in this team type: everyone on the roster is in it.
      return here.length === 1 ? here[0].name : "";
    };
  }, [teams, users, config.id]);

  const linked = useMemo(
    () => new Set(state.roster.map((m) => (m.email ?? "").toLowerCase()).filter(Boolean)),
    [state.roster],
  );
  const notOnRoster = users.filter((u) => !isAdmin(u.role) && !linked.has(u.email.toLowerCase()));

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
    setForm({
      email: m.email ?? "",
      name: m.name,
      title: m.title,
      roleGroup: m.roleGroup,
      shiftArea: m.shiftArea ?? "",
      notes: m.notes ?? "",
      teamLabel: m.teamLabel ?? "",
    });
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
      teamLabel: form.teamLabel.trim(),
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

  // ── sequence: the order members are listed in, here and on every KPI view ──
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const moveTo = (id: string, to: number) => {
    const ids = state.roster.map((m) => m.id);
    const from = ids.indexOf(id);
    if (from < 0 || to < 0 || to >= ids.length || from === to) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    reorderMembers(ids);
  };
  const dropOn = (targetId: string) => {
    if (dragId && dragId !== targetId) moveTo(dragId, state.roster.findIndex((m) => m.id === targetId));
    setDragId(null);
    setOverId(null);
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

  // Designations come from HRMS, matched by e-mail. The button opens a PREVIEW of
  // what would change; "Sync" writes it (Role / Title = designation, and the
  // member's targets follow the designation).
  const [hrBusy, setHrBusy] = useState(false);
  const [hrReport, setHrReport] = useState<{ connected: boolean; applied: boolean; updated?: number; members: TitleSyncRow[] } | null>(
    null,
  );
  const callHr = async (apply: boolean) => {
    setHrBusy(true);
    try {
      const res = await fetch(`/api/hr/titles?workspace=${encodeURIComponent(config.id)}${apply ? "&apply=1" : ""}`, {
        method: "POST",
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || "Could not read HRMS.");
      setHrReport(body);
      if (apply) {
        await reload();
        toast.success(body.updated ? `${body.updated} member${body.updated === 1 ? "" : "s"} updated from HRMS.` : "Already up to date.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read HRMS.");
    } finally {
      setHrBusy(false);
    }
  };
  const HOW: Record<string, string> = {
    email: "Matched by e-mail",
    "name-only": "Found in HRMS by name, but HRMS has a different e-mail",
    ambiguous: "More than one person in HRMS has this name — add their official e-mail on the roster",
    "no-designation": "Found in HRMS, but no designation is set there",
    "not-found": "Not found in HRMS by e-mail — check the e-mail on the roster",
  };
  const hrRows = hrReport?.members ?? [];
  const hrChanges = hrRows.filter((r) => r.change);
  const hrSame = hrRows.filter((r) => !r.change && r.how === "email" && r.designation);
  const hrMissed = hrRows.filter((r) => !(r.how === "email" && r.designation));
  const hrGroups: { key: string; label: string; rows: TitleSyncRow[] }[] = [
    { key: "change", label: hrReport?.applied ? "Updated" : "Will be updated", rows: hrChanges },
    { key: "missed", label: "Not synced", rows: hrMissed },
    { key: "same", label: "Already up to date", rows: hrSame },
  ];

  return (
    <div>
      <PageHeader
        title="Team Roster"
        description={`Up to ${config.id === "it" ? 12 : config.id === "internal" ? 40 : 100} members. Role / Title is each member’s HRMS designation; KPI targets and weights follow it. Drag ⋮⋮ or use the arrows to set the sequence members appear in on KPI views.`}
        action={
          canEdit ? (
            <div className="flex gap-2">
            <Button variant="secondary" onClick={() => callHr(false)} disabled={hrBusy}>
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
        <Modal
          open
          onClose={() => setHrReport(null)}
          size="lg"
          title="Designations from HRMS"
          subtitle={
            hrReport.applied
              ? "Sync complete. Role / Title is each member's HRMS designation, matched by e-mail."
              : "Preview — nothing has changed yet. Role / Title becomes each member's HRMS designation, matched by e-mail; targets follow the designation."
          }
          footer={
            hrReport.applied || !hrReport.connected ? (
              <Button onClick={() => setHrReport(null)}>Done</Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => setHrReport(null)}>
                  Cancel
                </Button>
                <Button onClick={() => callHr(true)} disabled={hrBusy || hrChanges.length === 0}>
                  <RefreshCw className={`h-4 w-4 ${hrBusy ? "animate-spin" : ""}`} />
                  {hrChanges.length ? `Sync ${hrChanges.length} member${hrChanges.length === 1 ? "" : "s"}` : "Nothing to sync"}
                </Button>
              </>
            )
          }
        >
          {!hrReport.connected ? (
            <p className="text-sm text-muted">HRMS could not be read. Check the HRMS connection under Integrations.</p>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2">
                {[
                  { n: hrChanges.length, label: hrReport.applied ? "Updated" : "To update", tone: "text-primary" },
                  { n: hrSame.length, label: "Up to date", tone: "text-foreground" },
                  { n: hrMissed.length, label: "Not synced", tone: hrMissed.length ? "text-amber" : "text-foreground" },
                ].map((t) => (
                  <div key={t.label} className="rounded-xl border border-border bg-surface-2 px-3 py-2.5 text-center">
                    <div className={`text-xl font-bold ${t.tone}`}>{t.n}</div>
                    <div className="text-[11px] font-medium text-muted">{t.label}</div>
                  </div>
                ))}
              </div>
              {hrGroups
                .filter((g) => g.rows.length)
                .map((g) => (
                  <div key={g.key}>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                      {g.label} ({g.rows.length})
                    </p>
                    <ul className="space-y-1.5 text-sm">
                      {g.rows.map((r) => (
                        <li key={r.memberId} className="rounded-lg border border-border px-3 py-2">
                          <div className="flex items-center gap-2 font-medium text-foreground">
                            {g.key === "missed" ? (
                              <CircleSlash className="h-4 w-4 shrink-0 text-amber" />
                            ) : (
                              <BadgeCheck className="h-4 w-4 shrink-0 text-primary" />
                            )}
                            <span className="truncate">{r.name}</span>
                            {r.email && <span className="truncate text-xs font-normal text-muted">{r.email}</span>}
                          </div>
                          {g.key === "change" ? (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                              <span className="text-muted line-through">{r.currentTitle || "No title"}</span>
                              <ArrowRight className="h-3 w-3 text-muted" />
                              <span className="font-semibold text-primary">{r.newTitle}</span>
                              {r.newTargetRole !== r.currentTargetRole && (
                                <span className="text-muted">· targets: {r.newTargetRole}</span>
                              )}
                            </div>
                          ) : (
                            <div className="mt-0.5 text-xs text-muted">
                              {r.designation ? `${r.designation} · ` : ""}
                              {HOW[r.how] ?? r.how}
                              {r.hrName && r.hrName !== r.name ? ` (HRMS name: ${r.hrName})` : ""}
                            </div>
                          )}
                          {r.how === "name-only" && (
                            <div className="mt-1.5 text-xs">
                              {r.hrEmails?.length ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-muted">Roster: {r.email || "no e-mail"} · HRMS:</span>
                                  {r.hrEmails.map((e) => (
                                    <Button
                                      key={e}
                                      size="sm"
                                      variant="secondary"
                                      disabled={hrBusy}
                                      onClick={async () => {
                                        if ((await updateMember(r.memberId, { email: e })) === false) return;
                                        toast.info(`${r.name}'s roster e-mail is now ${e}.`);
                                        void callHr(false);
                                      }}
                                    >
                                      Use {e}
                                    </Button>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-amber">HRMS has no e-mail for this person — add it in HRMS, then sync.</span>
                              )}
                            </div>
                          )}
                          {r.noTargetColumn && (
                            <div className="mt-1 flex items-center gap-1 text-xs text-amber">
                              <AlertTriangle className="h-3 w-3" /> No KPI targets for &ldquo;{r.newTitle}&rdquo; yet — targets
                              stay on {r.newTargetRole || "the default role"}. Add it under KPI Targets & Settings.
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </div>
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
                  <th className="w-16 py-2.5 pl-3 pr-1 font-medium text-muted" title="Members are listed in this order on every KPI view">
                    #
                  </th>
                  <th className="px-4 py-2.5 font-medium text-muted">Member</th>
                  <th className="px-4 py-2.5 font-medium text-muted">Role / Title (designation)</th>
                  <th className="px-4 py-2.5 font-medium text-muted">Role group (team)</th>
                  {config.rosterHasShift && <th className="px-4 py-2.5 font-medium text-muted">Shift / area</th>}
                  <th className="px-4 py-2.5 font-medium text-muted">Notes</th>
                  {canEdit && <th className="px-4 py-2.5 text-right font-medium text-muted">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {state.roster.map((m, i) => (
                  <tr
                    key={m.id}
                    onDragOver={(e) => {
                      if (!dragId) return;
                      e.preventDefault();
                      if (overId !== m.id) setOverId(m.id);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      dropOn(m.id);
                    }}
                    className={
                      "border-b border-border last:border-0 hover:bg-surface-2/40 " +
                      (dragId === m.id ? "opacity-40 " : "") +
                      (overId === m.id && dragId && dragId !== m.id ? "bg-accent/60 shadow-[inset_0_2px_0_var(--primary)]" : "")
                    }
                  >
                    <td className="py-2.5 pl-3 pr-1">
                      <div className="flex items-center gap-1">
                        {canEdit ? (
                          <span
                            draggable
                            onDragStart={(e) => {
                              setDragId(m.id);
                              e.dataTransfer.effectAllowed = "move";
                            }}
                            onDragEnd={() => {
                              setDragId(null);
                              setOverId(null);
                            }}
                            className="cursor-grab text-muted hover:text-foreground active:cursor-grabbing"
                            title="Drag to change the sequence"
                            aria-label={`Drag ${m.name}`}
                          >
                            <GripVertical className="h-4 w-4" />
                          </span>
                        ) : null}
                        <span className="w-5 text-center text-xs font-semibold tabular-nums text-muted">{i + 1}</span>
                      </div>
                    </td>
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
                    <td className="px-4 py-2.5">
                      <div className="text-foreground">{m.title || "—"}</div>
                      {m.roleGroup && m.roleGroup !== m.title && (
                        <div className="mt-0.5 text-xs text-muted">Targets: {m.roleGroup}</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {m.teamLabel ? (
                        <Badge tone="amber">
                          <span title="Display label only — team membership, targets and access are unchanged">{m.teamLabel}</span>
                        </Badge>
                      ) : teamNameOf(m) ? (
                        <Badge tone="primary">{teamNameOf(m)}</Badge>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    {config.rosterHasShift && <td className="px-4 py-2.5 text-muted">{m.shiftArea || "—"}</td>}
                    <td className="max-w-[220px] truncate px-4 py-2.5 text-muted">{m.notes || "—"}</td>
                    {canEdit && (
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Move up"
                          title="Move up"
                          disabled={i === 0}
                          onClick={() => moveTo(m.id, i - 1)}
                        >
                          <ArrowUp className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Move down"
                          title="Move down"
                          disabled={i === state.roster.length - 1}
                          onClick={() => moveTo(m.id, i + 1)}
                        >
                          <ArrowDown className="h-4 w-4" />
                        </Button>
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
          <Field label="Role / Title (designation)" help="Filled from HRMS by e-mail with “Update designations from HRMS”.">
            {(id) => (
              <Input
                id={id}
                value={form.title}
                onChange={(e) => {
                  const title = e.target.value;
                  const col = targetRoleFor(title, config.roleGroups);
                  setForm({ ...form, title, roleGroup: col ?? form.roleGroup });
                }}
              />
            )}
          </Field>
          <Field label="Targets based on" help="Follows the designation when it has a column under KPI Targets & Settings." required>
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
          <Field
            label="Role group label"
            help="Display only — shown instead of the team name in the Role group column (e.g. Leadership for the team's manager). Team membership, targets and access don't change. Leave blank to show the team name."
          >
            {(id) => (
              <Input
                id={id}
                value={form.teamLabel}
                maxLength={255}
                placeholder={(editingId && teamNameOf(state.roster.find((x) => x.id === editingId)!)) || "Team name"}
                onChange={(e) => setForm({ ...form, teamLabel: e.target.value })}
              />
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
