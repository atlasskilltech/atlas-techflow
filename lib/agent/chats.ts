/**
 * Saved conversations with TARA (agent_chats_techtrack / agent_messages_techtrack).
 * SERVER-ONLY. Every read and write is scoped to the owner's user id, so one
 * person can never open or change another's chat.
 */
import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { cleanLinks, type AgentCard, type AgentChatSummary, type AgentMessage } from "./types";

const MAX_LOAD = 100;

function parseJson<T>(v: unknown, fallback: T): T {
  if (typeof v !== "string" || !v) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}

/** A chat's title from its first message. */
export function titleFrom(text: string): string {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  return (t || "Image").slice(0, 80);
}

export async function ownsChat(userId: string, chatId: string): Promise<boolean> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT 1 FROM agent_chats_techtrack WHERE id = ? AND user_id = ? LIMIT 1", [chatId, userId]);
  return rows.length > 0;
}

export async function createChat(userId: string, title: string, kind: "agent" | "chat" = "agent"): Promise<string> {
  await ensureSchema();
  const id = randomUUID();
  const now = new Date();
  await getPool().query("INSERT INTO agent_chats_techtrack (id, user_id, title, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", [
    id,
    userId,
    titleFrom(title),
    kind,
    now,
    now,
  ]);
  return id;
}

export async function listChats(userId: string, limit = 40): Promise<AgentChatSummary[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT id, title, updated_at FROM agent_chats_techtrack WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?",
    [userId, limit],
  );
  return rows.map((r) => ({ id: String(r.id), title: String(r.title), updatedAt: new Date(r.updated_at).toISOString() }));
}

/** A saved chat as the agent page lists it (History). */
export interface ChatListItem {
  id: string;
  title: string;
  kind: "agent" | "chat";
  pinned: boolean;
  at: string;
  count: number;
  userId: string;
}

/**
 * Chats for the agent page's History, pinned first, newest first. `userId` null = everyone's
 * (an Admin's "All users" view — the caller checks the role). Optional kind / title search.
 */
export async function listChatsFor(opts: { userId: string | null; kind?: "agent" | "chat" | null; q?: string; limit?: number }): Promise<ChatListItem[]> {
  await ensureSchema();
  const where: string[] = [];
  const args: unknown[] = [];
  if (opts.userId) {
    where.push("c.user_id = ?");
    args.push(opts.userId);
  }
  if (opts.kind) {
    where.push("c.kind = ?");
    args.push(opts.kind);
  }
  const q = String(opts.q ?? "").trim().slice(0, 80);
  if (q) {
    where.push("c.title LIKE ?");
    args.push(`%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
  }
  args.push(Math.min(200, Math.max(1, opts.limit ?? 60)));
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT c.id, c.user_id, c.title, c.kind, c.pinned, c.updated_at, (SELECT COUNT(*) FROM agent_messages_techtrack m WHERE m.chat_id = c.id) AS n
       FROM agent_chats_techtrack c ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY c.pinned DESC, c.updated_at DESC LIMIT ?`,
    args,
  );
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    kind: r.kind === "chat" ? "chat" : "agent",
    pinned: !!Number(r.pinned ?? 0),
    at: new Date(r.updated_at).toISOString(),
    count: Number(r.n ?? 0),
    userId: String(r.user_id),
  }));
}

/** Who a chat belongs to and its title / kind, or null. Any chat — the caller decides who may read it. */
export async function chatInfo(chatId: string): Promise<{ id: string; userId: string; title: string; kind: "agent" | "chat"; pinned: boolean } | null> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT id, user_id, title, kind, pinned FROM agent_chats_techtrack WHERE id = ? LIMIT 1", [chatId]);
  const r = rows[0];
  return r ? { id: String(r.id), userId: String(r.user_id), title: String(r.title), kind: r.kind === "chat" ? "chat" : "agent", pinned: !!Number(r.pinned ?? 0) } : null;
}

/** Pin or unpin one of the person's own chats. */
export async function setPinned(userId: string, chatId: string, pinned: boolean): Promise<boolean> {
  await ensureSchema();
  const [res] = await getPool().query("UPDATE agent_chats_techtrack SET pinned = ? WHERE id = ? AND user_id = ?", [pinned ? 1 : 0, chatId, userId]);
  return ((res as { affectedRows?: number }).affectedRows ?? 0) > 0;
}

/** The last MAX_LOAD messages, oldest first (empty when the chat is not theirs). */
export async function loadMessages(userId: string, chatId: string): Promise<AgentMessage[]> {
  if (!(await ownsChat(userId, chatId))) return [];
  return readMessages(chatId);
}

/** The messages of any chat (an Admin reading someone else's chat, read-only — the caller checks). */
export async function readMessages(chatId: string): Promise<AgentMessage[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT * FROM (SELECT id, role, content, images, cards, notes, links, via, created_at FROM agent_messages_techtrack
       WHERE chat_id = ? ORDER BY id DESC LIMIT ?) t ORDER BY id ASC`,
    [chatId, MAX_LOAD],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    role: r.role === "user" ? "user" : "assistant",
    content: String(r.content ?? ""),
    images: parseJson<string[]>(r.images, []),
    cards: parseJson<AgentCard[]>(r.cards, []),
    facts: parseJson<Record<string, string>>(r.notes, {}),
    links: cleanLinks(parseJson<unknown>(r.links, [])),
    via: r.via === "voice" ? "voice" : "text",
    at: new Date(r.created_at).toISOString(),
  }));
}

export async function appendMessage(chatId: string, m: AgentMessage): Promise<void> {
  await ensureSchema();
  const now = new Date();
  await getPool().query(
    "INSERT INTO agent_messages_techtrack (chat_id, role, content, images, cards, notes, links, via, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [
      chatId,
      m.role,
      String(m.content ?? ""),
      m.images?.length ? JSON.stringify(m.images) : null,
      m.cards?.length ? JSON.stringify(m.cards) : null,
      m.facts && Object.keys(m.facts).length ? JSON.stringify(m.facts) : null,
      m.links?.length ? JSON.stringify(cleanLinks(m.links)) : null,
      m.via === "voice" ? "voice" : "text",
      now,
    ],
  );
  await getPool().query("UPDATE agent_chats_techtrack SET updated_at = ? WHERE id = ?", [now, chatId]);
}

/** Record what became of a card (saved / cancelled / failed) on the message that holds it. */
export async function setCardState(userId: string, chatId: string, token: string, patch: Partial<AgentCard>): Promise<boolean> {
  if (!(await ownsChat(userId, chatId))) return false;
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT id, cards FROM agent_messages_techtrack WHERE chat_id = ? AND cards LIKE ? ORDER BY id DESC LIMIT 1",
    [chatId, `%${token.slice(-40)}%`],
  );
  const row = rows[0];
  if (!row) return false;
  const cards = parseJson<AgentCard[]>(row.cards, []).map((c) => (c.token === token ? { ...c, ...patch } : c));
  await getPool().query("UPDATE agent_messages_techtrack SET cards = ? WHERE id = ?", [JSON.stringify(cards), row.id]);
  return true;
}

export async function renameChat(userId: string, chatId: string, title: string): Promise<boolean> {
  await ensureSchema();
  const [res] = await getPool().query("UPDATE agent_chats_techtrack SET title = ? WHERE id = ? AND user_id = ?", [titleFrom(title), chatId, userId]);
  return ((res as { affectedRows?: number }).affectedRows ?? 0) > 0;
}

export async function deleteChat(userId: string, chatId: string): Promise<boolean> {
  if (!(await ownsChat(userId, chatId))) return false;
  await getPool().query("DELETE FROM agent_messages_techtrack WHERE chat_id = ?", [chatId]);
  await getPool().query("DELETE FROM agent_chats_techtrack WHERE id = ? AND user_id = ?", [chatId, userId]);
  return true;
}

/** The card for `token` in this person's chat, or null when the chat / card isn't theirs. */
export async function findCard(userId: string, chatId: string, token: string): Promise<AgentCard | null> {
  if (!(await ownsChat(userId, chatId))) return null;
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT cards FROM agent_messages_techtrack WHERE chat_id = ? AND cards LIKE ? ORDER BY id DESC LIMIT 1",
    [chatId, `%${token.slice(-40)}%`],
  );
  return parseJson<AgentCard[]>(rows[0]?.cards, []).find((c) => c.token === token) ?? null;
}

/**
 * Answers TARA matched earlier in this chat, since the last ticket was created — without
 * this each turn saw only the raw words ("hr") and asked the same question again.
 */
export function knownAnswers(history: AgentMessage[]): Record<string, string> {
  let known: Record<string, string> = {};
  for (const m of history) {
    if (m.role !== "assistant") continue;
    // a ticket saved in this message: what came before belonged to it
    if ((m.cards ?? []).some((c) => c.kind === "add" && c.state === "done")) known = {};
    Object.assign(known, m.facts ?? {});
  }
  return known;
}
