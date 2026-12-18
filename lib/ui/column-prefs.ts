/**
 * A viewer's own column layout for a table: which columns show, and in what order.
 * Stored per device; columns added to the table later appear in their default
 * place, and columns that no longer exist are dropped.
 */
export interface ColumnPrefs {
  /** Column ids in the viewer's order (may omit columns added since). */
  order: string[];
  /** Column ids the viewer hid. */
  hidden: string[];
}

export const emptyColumnPrefs = (): ColumnPrefs => ({ order: [], hidden: [] });

/** Read saved prefs, tolerating anything malformed. */
export function parseColumnPrefs(raw: string | null | undefined): ColumnPrefs {
  if (!raw) return emptyColumnPrefs();
  try {
    const v = JSON.parse(raw) as Partial<ColumnPrefs>;
    const ids = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);
    return { order: ids(v?.order), hidden: ids(v?.hidden) };
  } catch {
    return emptyColumnPrefs();
  }
}

/**
 * The full column order: the viewer's saved order for columns that still exist,
 * with any column they have never placed inserted after its default predecessor.
 */
export function orderColumns(defaults: string[], prefs: ColumnPrefs): string[] {
  const known = new Set(defaults);
  const out = [...new Set(prefs.order)].filter((id) => known.has(id));
  const placed = new Set(out);
  defaults.forEach((id, i) => {
    if (placed.has(id)) return;
    // after the nearest earlier default column already placed, else at the start
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = out.indexOf(defaults[j]);
      if (k >= 0) {
        at = k + 1;
        break;
      }
    }
    out.splice(at, 0, id);
    placed.add(id);
  });
  return out;
}

/** The columns to draw, in order. Hiding every column is not allowed: then all show. */
export function visibleColumns(defaults: string[], prefs: ColumnPrefs): string[] {
  const hidden = new Set(prefs.hidden);
  const shown = orderColumns(defaults, prefs).filter((id) => !hidden.has(id));
  return shown.length ? shown : orderColumns(defaults, prefs);
}

/** Move one column to another column's position in the full order. */
export function moveColumn(order: string[], id: string, toIndex: number): string[] {
  const from = order.indexOf(id);
  if (from < 0) return order;
  const to = Math.max(0, Math.min(order.length - 1, toIndex));
  if (from === to) return order;
  const out = [...order];
  out.splice(from, 1);
  out.splice(to, 0, id);
  return out;
}

/** Same as the default layout (nothing to reset). */
export function isDefaultLayout(defaults: string[], prefs: ColumnPrefs): boolean {
  const hidden = prefs.hidden.filter((id) => defaults.includes(id));
  const order = orderColumns(defaults, prefs);
  return hidden.length === 0 && order.every((id, i) => id === defaults[i]);
}
