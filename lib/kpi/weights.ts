/**
 * Switching a KPI on or off for a role, keeping that role's weights at 100%.
 * Weights are fractions (0.25 = 25%). Results are whole percentages.
 */

/** Spread `totalPct` whole percent over `shares` in proportion (largest remainder). */
function toWholePercents(shares: Record<string, number>, totalPct: number): Record<string, number> {
  const ids = Object.keys(shares);
  const sum = ids.reduce((s, id) => s + shares[id], 0);
  const out: Record<string, number> = {};
  if (ids.length === 0) return out;
  const raw = ids.map((id) => ({ id, v: sum > 0 ? (shares[id] / sum) * totalPct : totalPct / ids.length }));
  let left = totalPct;
  for (const r of raw) {
    out[r.id] = Math.floor(r.v);
    left -= out[r.id];
  }
  raw.sort((a, b) => b.v - Math.floor(b.v) - (a.v - Math.floor(a.v)));
  for (let i = 0; left > 0; i = (i + 1) % raw.length, left--) out[raw[i].id] += 1;
  return out;
}

/**
 * New weights for one role after switching `kpiId` on or off.
 * Off: its weight is shared out over the KPIs still on. On: it gets `restore`
 * (its weight before it was switched off) or an equal share, and the others shrink to make room.
 */
export function toggleWeight(
  weights: Record<string, number>,
  kpiId: string,
  on: boolean,
  restore?: number,
): Record<string, number> {
  const others: Record<string, number> = {};
  for (const [id, w] of Object.entries(weights)) if (id !== kpiId && w > 0) others[id] = w;
  const next: Record<string, number> = {};
  for (const id of Object.keys(weights)) next[id] = 0;
  const activeOthers = Object.keys(others).length;
  let ownPct = 0;
  if (on) {
    ownPct =
      activeOthers === 0
        ? 100
        : Math.min(99, Math.max(1, Math.round(restore && restore > 0 ? restore * 100 : 100 / (activeOthers + 1))));
  }
  const spread = toWholePercents(others, 100 - ownPct);
  for (const [id, pct] of Object.entries(spread)) next[id] = pct / 100;
  next[kpiId] = ownPct / 100;
  return next;
}
