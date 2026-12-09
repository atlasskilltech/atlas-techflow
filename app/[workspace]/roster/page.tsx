"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { useAuth } from "@/components/providers/auth";
import { can } from "@/lib/auth";
import type { Member } from "@/lib/types";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";

interface FormState {
  name: string;
  title: string;
  roleGroup: string;
  shiftArea: string;
  notes: string;
}

const empty = (roleGroup: string): FormState => ({ name: "", title: "", roleGroup, shiftArea: "", notes: "" });

export default function RosterPage() {
  const { config, state, addMember, updateMember, deleteMember } = useWorkspace();
  const { user } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const canEdit = can(user?.role, "editRoster");

  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(empty(config.roleGroups[0]));
  const [error, setError] = useState("");

  const openAdd = () => {
    setEditingId(null);
    setForm(empty(config.roleGroups[0]));
    setError("");
    setOpen(true);
  };
  const openEdit = (m: Member) => {
    setEditingId(m.id);
    setForm({ name: m.name, title: m.title, roleGroup: m.roleGroup, shiftArea: m.shiftArea ?? "", notes: m.notes ?? "" });
    setError("");
    setOpen(true);
  };

  const save = () => {
    if (!form.name.trim()) {
      setError("Name is required.");
      return;
    }
    const payload = {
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

  return (
    <div>
      <PageHeader
        title="Team Roster"
        description={`Up to ${config.id === "it" ? 12 : 40} members. The role group decides which targets and weights apply.`}
        action={
          canEdit ? (
            <Button onClick={openAdd}>
              <Plus className="h-4 w-4" /> Add member
            </Button>
          ) : undefined
        }
      />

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
                    <td className="px-4 py-2.5 font-medium text-foreground">{m.name}</td>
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
