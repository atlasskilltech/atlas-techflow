/** Search rule for the Combobox. Pure — unit tested. */
export interface ComboOption {
  value: string;
  label: string;
  /** Second line, e.g. a designation. Searched too. */
  hint?: string;
  /** Show the choice as a coloured tag: the tag's classes (e.g. a status colour). */
  pill?: string;
}

const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Every word typed must appear (in any order) in the label or hint; spacing,
 * case and punctuation don't matter ("acad admin law" finds
 * "Academic Administration - Law"). Options starting with the text come first.
 */
export function filterOptions(options: ComboOption[], query: string): ComboOption[] {
  const q = fold(query);
  if (!q) return options;
  const words = q.split(" ");
  const hits = options.filter((o) => {
    const hay = fold(`${o.label} ${o.hint ?? ""}`);
    return words.every((w) => hay.includes(w));
  });
  const starts = (o: ComboOption) => (fold(o.label).startsWith(q) ? 0 : 1);
  return hits.map((o, i) => ({ o, i })).sort((a, b) => starts(a.o) - starts(b.o) || a.i - b.i).map((x) => x.o);
}
