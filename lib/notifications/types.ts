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
export function notificationHref(n: Pick<AppNotification, "workspace" | "logKey" | "recordId">): string {
  if (n.logKey === "agent") return `/${encodeURIComponent(n.workspace || "internal")}/intelligence-os`;
  return `/${encodeURIComponent(n.workspace)}/logs/${encodeURIComponent(n.logKey)}?open=${encodeURIComponent(n.recordId)}`;
}
