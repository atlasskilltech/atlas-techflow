/**
 * POST /agent-api/ask — ask_tara. Body { question, teamType? }.
 * TARA answers AS the person IntelligenceOS names (X-IntelligenceOS-User), with
 * only their own permissions: every change — a new ticket too, unless the person chose
 * "Just do it" on TARA's page and their role may — is prepared as a card in their TARA
 * chat (saved as "via IntelligenceOS") to confirm in TechTrack (deep link ?chat=<id>).
 */
import type { NextRequest } from "next/server";
import { appUrl, guard, json } from "@/lib/intos/api";
import { runAs } from "@/lib/intos/acting";
import { recordTurn } from "@/lib/intos/activity";
import { runAgent } from "@/lib/agent/agent";
import { AiError } from "@/lib/agent/openai";
import { appendMessage, createChat } from "@/lib/agent/chats";
import { executeAction } from "@/lib/agent/execute";
import { portalTickets } from "@/lib/agent/portal-tickets";
import type { AgentMessage } from "@/lib/agent/types";
import { justDoIt } from "@/lib/agent/page/adapter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const g = await guard(req, { scope: "ask", needUser: true });
  if ("response" in g) return g.response;
  const me = g.user!;
  const body = (await req.json().catch(() => ({}))) as { question?: unknown; teamType?: unknown; workspace?: unknown };
  const question = typeof body.question === "string" ? body.question.trim().slice(0, 4000) : "";
  if (!question) return json({ error: "Send the question in \"question\"." }, 400);
  const teamType = typeof body.teamType === "string" ? body.teamType : typeof body.workspace === "string" ? body.workspace : null;
  const started = Date.now();
  return runAs(me.id, async () => {
    try {
      const out = await runAgent({
        me,
        current: teamType ?? me.workspace ?? null,
        history: [{ role: "user", content: question }],
        portalTickets,
        ...((await justDoIt(me)) ? { save: (a: Parameters<typeof executeAction>[2]) => executeAction(req, me, a) } : {}),
      });
      recordTurn(me, out, { kind: "intos", ms: Date.now() - started });
      const waiting = out.proposals.filter((p) => !p.state);
      let chatId: string | null = null;
      // keep the conversation (and any card to confirm) in the person's own TARA chats
      try {
        chatId = await createChat(me.id, `IntelligenceOS: ${question}`);
        await appendMessage(chatId, { role: "user", content: question, via: "text" } as AgentMessage);
        await appendMessage(chatId, { role: "assistant", content: out.reply || "Done ✅", cards: out.proposals, facts: out.facts, links: out.links, via: "text" } as AgentMessage);
      } catch (err) {
        console.error("[agent-api:ask] chat not saved", err);
      }
      const base = appUrl(req);
      return json({
        agent: "TARA",
        answer: out.reply || "Done ✅",
        actions: out.proposals.map((p) => ({
          kind: p.kind,
          title: p.title,
          status: p.state === "done" ? "done" : p.state ?? "waiting_for_confirmation",
          teamType: p.workspace,
          log: p.logLabel,
          fields: p.fields,
        })),
        ...(out.options?.length ? { options: out.options } : {}),
        // entries found, as absolute links (a portal's own URL stays as it is)
        ...(out.links?.length ? { links: out.links.map((l) => ({ ...l, url: l.href.startsWith("/") ? `${base}${l.href}` : l.href })) } : {}),
        ...(waiting.length
          ? {
              needsConfirmation: true,
              note: "Open TechTrack and press Confirm on the card in TARA's chat (saved as an IntelligenceOS chat).",
              link: chatId && (teamType ?? me.workspace) ? `${base}/${encodeURIComponent(String(teamType ?? me.workspace))}/agent?chat=${encodeURIComponent(chatId)}` : base,
            }
          : {}),
        ...(chatId ? { chatId } : {}),
        // the number check on this answer (Agent Autonomy Standard v1, Phase 4)
        meta: { numbersChecked: out.numbersChecked ?? 0, unsupported: out.unsupported ?? [] },
      });
    } catch (err) {
      recordTurn(me, { proposals: [] }, { kind: "intos", ms: Date.now() - started, failed: true });
      if (err instanceof AiError) return json({ error: err.message }, err.status);
      console.error("[agent-api:ask]", err);
      return json({ error: "TARA couldn't answer just now. Try again." }, 500);
    }
  });
}
