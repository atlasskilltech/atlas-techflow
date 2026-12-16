"use client";

/**
 * Vincenzo Cassano — the chat panel. A round button with his picture sits in the
 * bottom-right corner of every TechTrack page; it opens a chat that answers
 * from TechTrack's data and prepares entries (raise a ticket by talking). A
 * prepared change shows as a card and is only saved when Confirm is pressed.
 * The conversation is kept per user in this browser tab (sessionStorage).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Loader2, RotateCcw, Send, X } from "lucide-react";
import { useAuth } from "@/components/providers/auth";
import { useWorkspace } from "@/components/providers/workspace-store";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AGENT_AVATAR, AGENT_NAME } from "@/lib/agent/persona";

interface Card {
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

interface Msg {
  role: "user" | "assistant";
  content: string;
  cards?: Card[];
}

const OPEN_KEY = "techtrack.agent-open";
const storeKey = (uid: string) => `techtrack.agent-chat:${uid}`;

function readChat(uid: string): Msg[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(storeKey(uid)) ?? "[]") as unknown;
    return Array.isArray(v) ? (v as Msg[]).slice(-60) : [];
  } catch {
    return [];
  }
}

function Face({ size = 36, className }: { size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={AGENT_AVATAR}
      alt={AGENT_NAME}
      width={size}
      height={size}
      className={cn("shrink-0 rounded-full object-cover object-top", className)}
      style={{ width: size, height: size }}
    />
  );
}

function greeting(name: string): Msg {
  const first = name.split(/\s+/)[0] || "there";
  return {
    role: "assistant",
    content: `Hi ${first}, I'm ${AGENT_NAME}. Ask me about your tickets, work items and team, or just tell me the problem and I'll raise a ticket for you — I'll ask what I need first.`,
  };
}

const SUGGESTIONS = ["Raise a ticket", "What are my open work items?", "How many tickets were done this month?", "Show my portal tickets"];

export function AgentPanel({ workspace }: { workspace: string }) {
  const { user } = useAuth();
  const store = useWorkspace();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const uid = user?.id ?? "";

  // Restore after mount (sessionStorage is browser-only).
  useEffect(() => {
    if (!uid) return;
    const saved = readChat(uid);
    setMsgs(saved.length ? saved : [greeting(user?.name ?? "")]);
    try {
      setOpen(sessionStorage.getItem(OPEN_KEY) === "1");
    } catch {}
  }, [uid, user?.name]);

  useEffect(() => {
    if (!uid || !msgs.length) return;
    try {
      sessionStorage.setItem(storeKey(uid), JSON.stringify(msgs.slice(-60)));
    } catch {}
  }, [msgs, uid]);

  useEffect(() => {
    try {
      sessionStorage.setItem(OPEN_KEY, open ? "1" : "0");
    } catch {}
    if (open) setTimeout(() => inputRef.current?.focus(), 50);
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [msgs, busy, open]);

  const send = useCallback(
    async (content: string) => {
      const q = content.trim();
      if (!q || busy) return;
      const next: Msg[] = [...msgs, { role: "user", content: q }];
      setMsgs(next);
      setText("");
      setBusy(true);
      try {
        const res = await fetch("/api/agent", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            workspace,
            // cards carry no text the model needs; their outcome is in the follow-up note
            messages: next.map((m) => ({ role: m.role, content: m.content })),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { reply?: string; proposals?: Card[]; error?: string };
        if (!res.ok) throw new Error(data.error || "Vincenzo couldn't answer just now.");
        setMsgs((m) => [...m, { role: "assistant", content: data.reply || "Done.", cards: data.proposals ?? [] }]);
      } catch (err) {
        setMsgs((m) => [...m, { role: "assistant", content: `⚠ ${err instanceof Error ? err.message : "Something went wrong."}` }]);
      } finally {
        setBusy(false);
      }
    },
    [busy, msgs, workspace],
  );

  const setCard = (token: string, patch: Partial<Card>, follow?: string) =>
    setMsgs((m) => {
      const out = m.map((msg) => (msg.cards?.some((c) => c.token === token) ? { ...msg, cards: msg.cards.map((c) => (c.token === token ? { ...c, ...patch } : c)) } : msg));
      return follow ? [...out, { role: "assistant" as const, content: follow }] : out;
    });

  const confirm = async (card: Card) => {
    setConfirming(card.token);
    try {
      const res = await fetch("/api/agent/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: card.token }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; logKey?: string };
      if (!res.ok) throw new Error(data.error || "Could not save.");
      const verb = card.kind === "add" ? "Created" : card.kind === "update" ? "Updated" : "Deleted";
      setCard(card.token, { state: "done", logKey: data.logKey }, `${verb}: ${card.title.replace(/^[^:]+:\s*/, "")} (${card.logLabel}).`);
      toast.success(`${verb} in ${card.logLabel}.`);
      if (card.workspace === workspace) void store.reload();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save.";
      setCard(card.token, { state: "error", note: msg });
      toast.error(msg);
    } finally {
      setConfirming(null);
    }
  };

  const reset = () => {
    setMsgs([greeting(user?.name ?? "")]);
    setText("");
  };

  if (!user) return null;

  return (
    <>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          aria-label={`Chat with ${AGENT_NAME}`}
          title={`Chat with ${AGENT_NAME}`}
          className="fixed bottom-5 right-5 z-40 rounded-full ring-2 ring-primary shadow-lg shadow-black/30 transition-transform hover:scale-105"
        >
          <Face size={56} />
          <span className="absolute bottom-0.5 right-0.5 h-3.5 w-3.5 rounded-full border-2 border-surface bg-emerald-400" aria-hidden />
        </button>
      )}

      {open && (
        <section
          role="dialog"
          aria-label={AGENT_NAME}
          className="fixed bottom-0 right-0 z-40 flex h-[100dvh] w-full flex-col overflow-hidden border border-border bg-surface shadow-2xl sm:bottom-5 sm:right-5 sm:h-[min(640px,calc(100dvh-2.5rem))] sm:w-[400px] sm:rounded-2xl"
        >
          <header className="flex items-center gap-3 border-b border-border bg-navy px-4 py-3 text-white">
            <Face size={40} className="ring-2 ring-primary/70" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{AGENT_NAME}</p>
              <p className="truncate text-[11px] text-emerald-200/70">TechTrack assistant · works as you</p>
            </div>
            <button onClick={reset} title="New chat" aria-label="New chat" className="text-white/60 hover:text-white">
              <RotateCcw className="h-4 w-4" />
            </button>
            <button onClick={() => setOpen(false)} title="Close" aria-label="Close" className="text-white/60 hover:text-white">
              <X className="h-5 w-5" />
            </button>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto px-3 py-4">
            {msgs.map((m, i) => (
              <div key={i} className={cn("flex gap-2", m.role === "user" ? "justify-end" : "justify-start")}>
                {m.role === "assistant" && <Face size={26} className="mt-0.5" />}
                <div className={cn("max-w-[85%] space-y-2", m.role === "user" && "items-end")}>
                  {m.content && (
                    <div
                      className={cn(
                        "whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm",
                        m.role === "user" ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-surface-2 text-foreground",
                      )}
                    >
                      {m.content}
                    </div>
                  )}
                  {m.cards?.map((c) => (
                    <div key={c.token} className="rounded-xl border border-border bg-background p-3 text-xs">
                      <p className="font-semibold text-foreground">{c.title}</p>
                      <p className="mb-2 text-muted">
                        {c.logLabel} · {c.workspaceName}
                      </p>
                      <dl className="grid grid-cols-[minmax(0,40%)_1fr] gap-x-2 gap-y-1">
                        {c.fields.map((f) => (
                          <div key={f.label} className="contents">
                            <dt className="truncate text-muted">{f.label}</dt>
                            <dd className="break-words text-foreground">{f.value}</dd>
                          </div>
                        ))}
                      </dl>
                      {c.state === "done" ? (
                        <p className="mt-3 flex items-center gap-1.5 font-medium text-emerald-500">
                          <Check className="h-3.5 w-3.5" /> Saved
                          {c.logKey ? (
                            <Link href={`/${c.workspace}/logs/${c.logKey}`} className="ml-auto underline">
                              Open log
                            </Link>
                          ) : null}
                        </p>
                      ) : c.state === "cancelled" ? (
                        <p className="mt-3 text-muted">Cancelled</p>
                      ) : (
                        <>
                          {c.state === "error" && c.note ? <p className="mt-2 text-red">{c.note}</p> : null}
                          <div className="mt-3 flex gap-2">
                            <Button size="sm" variant={c.kind === "delete" ? "danger" : "primary"} disabled={confirming === c.token} onClick={() => confirm(c)}>
                              {confirming === c.token ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                              Confirm
                            </Button>
                            <Button size="sm" variant="outline" disabled={confirming === c.token} onClick={() => setCard(c.token, { state: "cancelled" }, "Okay, I won't save that.")}>
                              Cancel
                            </Button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {busy && (
              <div className="flex items-center gap-2 text-xs text-muted">
                <Face size={26} />
                <Loader2 className="h-4 w-4 animate-spin" /> Vincenzo is thinking…
              </div>
            )}
            {msgs.length <= 1 && !busy && (
              <div className="flex flex-wrap gap-1.5 pl-8">
                {SUGGESTIONS.map((s) => (
                  <button key={s} onClick={() => send(s)} className="rounded-full border border-border px-2.5 py-1 text-xs text-foreground hover:border-primary/50 hover:bg-accent">
                    {s}
                  </button>
                ))}
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(text);
            }}
            className="flex items-end gap-2 border-t border-border p-3"
          >
            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send(text);
                }
              }}
              rows={1}
              placeholder={`Message ${AGENT_NAME}…`}
              className="max-h-32 min-h-10 flex-1 resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary/60"
            />
            <Button type="submit" size="icon" disabled={busy || !text.trim()} aria-label="Send">
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </section>
      )}
    </>
  );
}
