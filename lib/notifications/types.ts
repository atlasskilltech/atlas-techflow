/** A notification as the bell / right sidebar shows it. Client-safe. */
export interface AppNotification {
  id: number;
  kind: string;
  workspace: string;
  logKey: string;
  recordId: string;
  title: string;
  body: string;
  actor: string | null;
  /** ISO time it was created. */
  at: string;
  read: boolean;
}

/** Where a notification leads: the log, with the entry opened (TARA's own notices: her page). */
export function notificationHref(n: Pick<AppNotification, "workspace" | "logKey" | "recordId"> & { kind?: string }): string {
  // TARA's own notices open her page: a change waiting for a decision opens Waiting for you
  if (n.logKey === "agent") return `/${encodeURIComponent(n.workspace || "internal")}/agent${n.kind === "agent_waiting" ? "?open=waiting" : ""}`;
  return `/${encodeURIComponent(n.workspace)}/logs/${encodeURIComponent(n.logKey)}?open=${encodeURIComponent(n.recordId)}`;
}
