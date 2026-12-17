/** Shapes shared by Vincenzo's server code and the chat / voice UI. Client-safe. */

/** A change Vincenzo prepared: shown as a card, saved only on Confirm. */
export interface AgentCard {
  token: string;
  kind: "add" | "update" | "delete";
  title: string;
  workspace: string;
  workspaceName: string;
  logLabel: string;
  fields: { label: string; value: string }[];
  state?: "done" | "cancelled" | "error";
  note?: string;
  logKey?: string;
}

export interface AgentMessage {
  id?: number;
  role: "user" | "assistant";
  content: string;
  /** Pictures attached to the message (data URLs). */
  images?: string[];
  cards?: AgentCard[];
  /** Answers Vincenzo matched in this turn (field label → value), so later turns never ask them again. */
  facts?: Record<string, string>;
  /** Tap-to-answer choices for the question this message asks (latest message only). */
  options?: string[];
  via?: "text" | "voice";
  at?: string;
}

export interface AgentChatSummary {
  id: string;
  title: string;
  updatedAt: string;
}

/** Image data URLs Vincenzo accepts: png / jpeg / webp / gif, at most MAX_IMAGES, each under MAX_IMAGE_CHARS. */
export const MAX_IMAGES = 3;
export const MAX_IMAGE_CHARS = 3_000_000;
export const IMAGE_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export function cleanImages(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((s): s is string => typeof s === "string" && s.length <= MAX_IMAGE_CHARS && IMAGE_RE.test(s))
    .slice(0, MAX_IMAGES);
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
