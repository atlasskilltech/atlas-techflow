/**
 * TARA's data in the shapes of the shared agent page contract (atlas-agent-ui, IntelligenceOS
 * docs/AGENT_UI_KIT.md). Pure and client-safe: no database, no session.
 *
 * - An answer is structured (text + tables + chips + links), never HTML. TARA's reply text keeps
 *   its light markdown; a markdown table in it becomes a `tables` entry; her tap-to-answer
 *   options become `chips`; the entries she found become `links`.
 * - A card in a person's chat is a PROPOSAL whose id is "chat.<chatId>.<hash of its token>" —
 *   the signed token itself never goes to the page; the server finds the card again by the hash.
 *   A proposal TARA prepared by herself (agent_proposals_techtrack) keeps its own id (a UUID).
 */
import { shortHash, changesFromCard, linesFromCard, reversibleFor, type WireAudience, type WireCategory, type WireProposal } from "../proposal-wire";
import { PERSON_CARD_TTL_MS } from "../hygiene";
import type { AgentCard, AgentLink, AgentMessage } from "../types";

export interface PageTable {
  title?: string;
  columns: string[];
  rows: string[][];
}
export interface PageAnswer {
  text: string;
  tables?: PageTable[];
  chips?: string[];
  links?: { label: string; url: string; status?: string }[];
  switchToAgent?: boolean;
}

export interface PageProposal extends Omit<WireProposal, "agentOriginated" | "dedupeKey" | "agentName"> {
  agentOriginated: boolean;
  canDecide: boolean;
  decision?: { decision: "approve" | "reject"; note: string };
}

// ------------------------------------------------------------------ ids

const CHAT_ID_RE = /^chat\.([A-Za-z0-9-]{1,64})\.([a-z0-9]{1,16})$/;

export function cardProposalId(chatId: string, token: string): string {
  return `chat.${chatId}.${shortHash(token)}`;
}

/** { chatId, hash } for a chat card's proposal id, else null (an agent proposal's own id). */
export function parseCardProposalId(id: string): { chatId: string; hash: string } | null {
  const m = CHAT_ID_RE.exec(String(id ?? ""));
  return m ? { chatId: m[1], hash: m[2] } : null;
}

// ------------------------------------------------------------------ answers

const isRow = (l: string) => /^\s*\|.*\|\s*$/.test(l);
const isRule = (l: string) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(l);
const cells = (l: string) =>
  l
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim().replace(/\*\*/g, ""));

/** Markdown pipe tables in a reply → tables, and the text without them. Pure. */
export function extractTables(text: string): { text: string; tables: PageTable[] } {
  const lines = String(text ?? "").split("\n");
  const out: string[] = [];
  const tables: PageTable[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (isRow(lines[i]) && i + 1 < lines.length && isRule(lines[i + 1])) {
      const columns = cells(lines[i]);
      const rows: string[][] = [];
      let j = i + 2;
      for (; j < lines.length && isRow(lines[j]); j++) rows.push(cells(lines[j]).slice(0, columns.length));
      // the line right above, when it reads like a caption ("**Open work items**:"), names the table
      const prev = out.length ? out[out.length - 1].trim() : "";
      const caption = /^(\*\*)?[^|]{2,80}?(\*\*)?:?$/.test(prev) && prev.length <= 80 ? prev.replace(/\*\*/g, "").replace(/:$/, "") : "";
      if (caption) out.pop();
      tables.push({ ...(caption ? { title: caption } : {}), columns, rows });
      i = j - 1;
      continue;
    }
    out.push(lines[i]);
  }
  return { text: out.join("\n").replace(/\n{3,}/g, "\n\n").trim(), tables };
}

/** One TARA reply as the page's structured answer. Pure. */
export function answerOf(r: { reply: string; options?: string[]; links?: AgentLink[]; switchToAgent?: boolean }): PageAnswer {
  const { text, tables } = extractTables(r.reply || "");
  return {
    text: text || (tables.length ? "" : "Done ✅"),
    ...(tables.length ? { tables } : {}),
    ...(r.options?.length ? { chips: r.options.slice(0, 8) } : {}),
    ...(r.links?.length ? { links: r.links.map((l) => ({ label: l.title, url: l.href, ...(l.status ? { status: l.status } : {}) })) } : {}),
    ...(r.switchToAgent ? { switchToAgent: true } : {}),
  };
}

// ------------------------------------------------------------------ cards → proposals

const CATEGORY_OF: Record<AgentCard["kind"], WireCategory> = { add: "task", update: "update", delete: "delete" };

/** A chat card's status on the page. Pure. */
export function cardStatus(card: Pick<AgentCard, "state">, createdAt: string, now = Date.now()): PageProposal["status"] {
  if (card.state === "done") return "done";
  if (card.state === "cancelled") return "cancelled";
  if (card.state === "error") return "failed";
  if (card.state === "expired") return "expired";
  return now - new Date(createdAt).getTime() > PERSON_CARD_TTL_MS ? "expired" : "proposed";
}

/**
 * A card in a person's chat as a PROPOSAL. `labels` are the honest labels for its change
 * (lib/agent/proposal-events labelsFor), when known. Pure.
 */
export function cardToProposal(
  card: AgentCard,
  o: {
    chatId: string;
    createdAt: string;
    requestedBy: { name: string; email: string };
    canDecide: boolean;
    labels?: { audience?: WireAudience; category?: WireCategory; reversible?: boolean } | null;
    now?: number;
  },
): PageProposal {
  const status = cardStatus(card, o.createdAt, o.now);
  const audience: WireAudience = o.labels?.audience ?? "unknown";
  const lines = linesFromCard(card);
  const agentMade = card.origin === "agent";
  const expiresAt = new Date(new Date(o.createdAt).getTime() + PERSON_CARD_TTL_MS).toISOString();
  const ws = card.workspace;
  const p: PageProposal = {
    id: cardProposalId(o.chatId, card.token),
    kind: card.kind,
    title: card.title,
    summary: [card.workspaceName, card.logLabel].filter(Boolean).join(" · "),
    status,
    category: o.labels?.category ?? CATEGORY_OF[card.kind] ?? "other",
    audience,
    count: 1,
    reversible: o.labels?.reversible ?? reversibleFor(card.kind, audience),
    agentOriginated: agentMade,
    origin: agentMade ? "mission" : "chat",
    requestedBy: agentMade ? null : o.requestedBy,
    createdAt: o.createdAt,
    expiresAt,
    evidence: agentMade ? "TARA prepared this by herself." : "You asked for this in your chat with TARA.",
    preview: { lines, changes: changesFromCard(card) },
    ...(ws ? { url: `/${encodeURIComponent(ws)}/agent?chat=${encodeURIComponent(o.chatId)}` } : {}),
    canDecide: o.canDecide && status === "proposed",
  };
  if (status === "done") p.result = { status: "done", summary: card.note || `Saved in ${card.logLabel}.`, error: "" };
  else if (status === "failed") p.result = { status: "failed", summary: "", error: card.note || "Could not save." };
  else if (status === "cancelled") p.decision = { decision: "reject", note: "" };
  if (card.approvedBy) p.decidedBy = { name: card.approvedBy, email: card.approvedBy };
  return p;
}

/** A stored proposal (agent_proposals_techtrack, §2d wire shape) for the page. Pure. */
export function wireToPage(w: WireProposal, canDecide: boolean): PageProposal {
  const { dedupeKey, agentName, ...rest } = w;
  void dedupeKey;
  void agentName;
  const p: PageProposal = { ...rest, canDecide: canDecide && w.status === "proposed" };
  if (w.status === "cancelled") p.decision = { decision: "reject", note: w.decisionNote ?? "" };
  else if (w.status === "done") p.decision = { decision: "approve", note: w.decisionNote ?? "" };
  return p;
}

// ------------------------------------------------------------------ history

export interface PageMessage {
  role: "user" | "agent";
  text: string;
  at?: string;
  answer?: PageAnswer;
  proposals?: PageProposal[];
}

/** A saved chat's messages for the page (pictures are not re-sent). Pure. */
export function pageMessages(messages: AgentMessage[], cardProposals: (m: AgentMessage) => PageProposal[]): PageMessage[] {
  return messages.map((m) => {
    if (m.role === "user") return { role: "user", text: m.content || (m.images?.length ? "📎 Picture" : ""), ...(m.at ? { at: m.at } : {}) };
    const proposals = m.cards?.length ? cardProposals(m) : [];
    return {
      role: "agent",
      text: m.content,
      ...(m.at ? { at: m.at } : {}),
      answer: answerOf({ reply: m.content, links: m.links }),
      ...(proposals.length ? { proposals } : {}),
    };
  });
}

/** A plain-text transcript of a chat (TechTrack has no PDF helper). Pure. */
export function transcriptText(chat: { title: string; owner: string }, messages: AgentMessage[], agentName = "TARA"): string {
  const when = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "");
  const lines = [`${agentName} — ${chat.title}`, `Chat of ${chat.owner} · downloaded ${when(new Date().toISOString())} (IST)`, ""];
  for (const m of messages) {
    lines.push(`[${when(m.at)}] ${m.role === "user" ? chat.owner : agentName}:`);
    lines.push(m.content || (m.images?.length ? "(picture)" : ""));
    for (const c of m.cards ?? []) {
      lines.push(`  Card: ${c.title} — ${c.state === "done" ? "saved" : c.state === "cancelled" ? "cancelled" : c.state === "expired" ? "expired" : c.state === "error" ? "failed" : "waiting for Confirm"}`);
      for (const f of c.fields) lines.push(`    ${f.label}: ${f.value}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

// ------------------------------------------------------------------ noticed + activity

export interface NoticedItem {
  id: string;
  severity: "high" | "medium" | "info";
  title: string;
  text: string;
  ask: string;
  fix: boolean;
}

/** How serious an observation is. Pure. */
export function severityOf(o: string): NoticedItem["severity"] {
  if (/stuck|down right now|breach|past the committed date|below target|SLA/i.test(o)) return "high";
  if (/nobody assigned|backlog is growing|one person holds|open for more than|watch/i.test(o)) return "medium";
  return "info";
}

/** The brain's observations as "What I noticed" (top 6). `fixable` says which have a stored fix. Pure. */
export function noticedItems(observations: string[], fixable: (o: string) => boolean = () => false): NoticedItem[] {
  const rank = { high: 0, medium: 1, info: 2 };
  return observations
    .map((o) => {
      const at = o.indexOf(": ");
      const scoped = at > 0 && at < 60;
      return {
        id: `n${shortHash(o.replace(/\d+/g, "#"))}`,
        severity: severityOf(o),
        title: o.length > 110 ? `${o.slice(0, 107)}…` : o,
        text: scoped ? `In ${o.slice(0, at)}.` : "",
        ask: `Tell me more: ${o}`,
        fix: fixable(o),
      };
    })
    .sort((a, b) => rank[a.severity] - rank[b.severity])
    .slice(0, 6);
}

/** An activity row's status on the page (What TARA did). Pure. */
export function activityStatus(a: { state: string; kind: string; title: string }): "done" | "waiting" | "failed" | "declined" {
  if (a.state === "failed") return "failed";
  if (a.state === "waiting" || a.state === "started") return "waiting";
  if (/^rejected|said no|cancelled/i.test(a.title)) return "declined";
  return "done";
}
