/**
 * How a Portal Activity work item is shown: where it came from ("via"), its
 * category, its type, and a title without a repeated category prefix. Pure —
 * shared by the page and its tests.
 */

const PORTAL_LABELS: Record<string, string> = {
  crm: "CRM",
  career: "Career Service",
  international: "International",
  hr: "HRMS",
  dashboard: "ATLAS Dashboard",
  github: "GitHub",
  techtrack: "TechTrack",
};

export function portalLabel(source: string): string {
  return PORTAL_LABELS[source] ?? source;
}

/** `new_feature` → "New Feature", `pull request` → "Pull Request". */
export function typeLabel(t: string | null | undefined): string {
  return String(t ?? "")
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

interface Row {
  source: string;
  kind: string;
  title: string;
  itemType: string | null;
  category: string | null;
  priority: string | null;
  requester: string | null;
}

const isCode = (r: Pick<Row, "source" | "kind">) => r.source === "github" || r.kind === "commit" || r.kind === "pr";

/** The Category column: the ticket's category (main line) and its type (small line). */
export function categoryOf(r: Row): { main: string; sub: string } {
  if (isCode(r)) return { main: typeLabel(r.itemType || r.kind) || "—", sub: "" };
  return { main: r.category?.trim() || "—", sub: typeLabel(r.itemType) };
}

/** Title without a leading "<category>: " the portal glued on (ATLAS Dashboard does). */
export function cleanTitle(r: Pick<Row, "title" | "category">): string {
  const t = r.title ?? "";
  const c = r.category?.trim();
  if (c && t.startsWith(`${c}: `)) return t.slice(c.length + 2);
  return t;
}

/** The small line under the title: priority + who raised it, or the repo for code. */
export function titleMeta(r: Row): string {
  if (isCode(r)) return r.category ?? "";
  return [r.priority, r.requester ? `by ${r.requester}` : null].filter(Boolean).join(" · ");
}
