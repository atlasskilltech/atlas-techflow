/** Page buttons to show: first, last and two either side of the current one; null = a gap. */
export function pageNumbers(current: number, count: number): (number | null)[] {
  const keep = new Set([0, count - 1]);
  for (let i = current - 2; i <= current + 2; i++) if (i >= 0 && i < count) keep.add(i);
  const out: (number | null)[] = [];
  let prev = -1;
  for (const n of [...keep].sort((a, b) => a - b)) {
    if (n - prev > 1) out.push(null);
    out.push(n);
    prev = n;
  }
  return out;
}
