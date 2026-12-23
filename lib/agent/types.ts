/** Shapes shared by TARA's server code and the chat / voice UI. Client-safe. */

/** A change TARA prepared: shown as a card, saved only on Confirm. */
export interface AgentCard {
  token: string;
  kind: "add" | "update" | "delete";
  title: string;
  workspace: string;
  workspaceName: string;
  logLabel: string;
  fields: { label: string; value: string }[];
  /** "expired": undecided past its lifetime (Agent Autonomy Standard v1) — it can no longer be confirmed. */
  state?: "done" | "cancelled" | "error" | "expired";
  note?: string;
  logKey?: string;
  /** "person" (asked for in this chat — the default) or "agent" (TARA prepared it by herself). */
  origin?: "agent" | "person";
  /** Who confirmed / cancelled it, and as what (requester, owner, backup, super_admin). */
  approvedBy?: string;
  approvedAs?: "owner" | "backup" | "super_admin" | "requester";
}

/** An entry TARA found, shown under her reply as a link that opens it. */
export interface AgentLink {
  title: string;
  /** In-app path (/internal/logs/workItems?open=<id>) or a portal's own https URL. */
  href: string;
  status?: string;
  meta?: string;
}

/** Links kept with a message: in-app paths and https URLs only, bounded. */
export function cleanLinks(v: unknown): AgentLink[] {
  if (!Array.isArray(v)) return [];
  const out: AgentLink[] = [];
  for (const l of v) {
    if (!l || typeof l !== "object") continue;
    const x = l as Record<string, unknown>;
    const href = String(x.href ?? "");
    if (!(/^\/[A-Za-z0-9]/.test(href) || /^https:\/\//.test(href))) continue;
    out.push({
      title: String(x.title ?? "").slice(0, 160) || href,
      href: href.slice(0, 600),
      ...(x.status ? { status: String(x.status).slice(0, 40) } : {}),
      ...(x.meta ? { meta: String(x.meta).slice(0, 80) } : {}),
    });
    if (out.length >= 15) break;
  }
  return out;
}

export interface AgentMessage {
  id?: number;
  role: "user" | "assistant";
  content: string;
  /** Pictures attached to the message (data URLs). */
  images?: string[];
  cards?: AgentCard[];
  /** Answers TARA matched in this turn (field label → value), so later turns never ask them again. */
  facts?: Record<string, string>;
  /** Tap-to-answer choices for the question this message asks (latest message only). */
  options?: string[];
  /** Entries this reply found, as links that open them. */
  links?: AgentLink[];
  via?: "text" | "voice";
  at?: string;
}

export interface AgentChatSummary {
  id: string;
  title: string;
  updatedAt: string;
}

/**
 * Image data URLs TARA accepts: png / jpeg / webp / gif (never SVG — it carries script), at most
 * MAX_IMAGES a question, each at most MAX_IMAGE_BYTES as uploaded. Held in memory for the turn only:
 * a stored chat message keeps a note of how many pictures it had, never the bytes (forStorage).
 */
export const MAX_IMAGES = 4;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** The data-URL length of a MAX_IMAGE_BYTES picture (base64 is 4 chars per 3 bytes, plus the prefix). */
export const MAX_IMAGE_CHARS = Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 32;
export const IMAGE_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export function cleanImages(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((s): s is string => typeof s === "string" && s.length <= MAX_IMAGE_CHARS && IMAGE_RE.test(s))
    .slice(0, MAX_IMAGES);
}

/** The message as it is saved: picture bytes are dropped and named in the text instead. */
export function forStorage<T extends { content: string; images?: string[] }>(m: T): T {
  const n = m.images?.length ?? 0;
  if (!n) return m;
  const note = `[${n} picture${n > 1 ? "s" : ""} attached]`;
  return { ...m, images: undefined, content: m.content ? `${m.content}\n${note}` : note };
}

/** Text for the speaker: no emoji, no markdown symbols, links read as "link". */
export function speakable(text: string): string {
  return String(text ?? "")
    .replace(/https?:\/\/\S+/g, "link")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/[*_#`>|~]+/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}
