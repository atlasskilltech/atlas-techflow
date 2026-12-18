/**
 * What a status is called on screen and in e-mails. The stored value stays the
 * same (portal sync, procurement and reports all key on it); only its name changes.
 */
export const STATUS_LABELS: Record<string, string> = {
  "To do": "Open",
  Done: "Completed",
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}
