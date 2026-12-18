"use client";

/**
 * TARA — the chat panel. A round button with her picture sits in the
 * bottom-right corner of every TechTrack page; it opens a chat that answers
 * from TechTrack's data and prepares entries (raise a ticket by talking).
 *
 *   - Every chat is SAVED on the server per user (/api/agent/chats): the
 *     history list reopens any earlier conversation, typed or spoken.
 *   - Pictures can be attached (button, paste or drop) — a screenshot of an
 *     error becomes a ticket. They are shrunk in the browser before upload.
 *   - The mic opens the voice screen (voice-mode.tsx): talk to her like a call.
 *   - A prepared change shows as a card and is saved only on Confirm.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ExternalLink, History, ImagePlus, Loader2, Mic, Plus, Send, Trash2, X } from "lucide-react";
import { useAuth } from "@/components/providers/auth";
import { useWorkspace } from "@/components/providers/workspace-store";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AGENT_AVATAR, AGENT_MEANING, AGENT_NAME } from "@/lib/agent/persona";
import { MAX_IMAGES, type AgentCard, type AgentLink, type AgentChatSummary, type AgentMessage } from "@/lib/agent/types";
import { VoiceMode, type VoiceApi } from "./voice-mode";

const OPEN_KEY = "techtrack.agent-open";
const chatKey = (uid: string) => `techtrack.agent-chat-id:${uid}`;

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

function greeting(name: string): AgentMessage {
  const first = name.split(/\s+/)[0] || "there";
  return {
    role: "assistant",
    content: `Hi ${first} 👋 I'm ${AGENT_NAME} — your ${AGENT_MEANING}. Tell me what you need (just describe an issue and I'll raise the ticket) — I'll do it for you in the portal.`,
  };
}

const SUGGESTIONS = ["🎫 Raise a ticket", "📋 What are my open work items?", "📊 How many tickets were done this month?", "🌐 Show my portal tickets"];

/** Shrink a picture to at most 1280px and JPEG, so a phone photo fits. */
async function shrinkImage(file: File): Promise<string | null> {
  if (!file.type.startsWith("image/")) return null;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * scale));
    c.height = Math.max(1, Math.round(img.height * scale));
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

export function AgentPanel({ workspace }: { workspace: string }) {
  const { user } = useAuth();
  const store = useWorkspace();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [voice, setVoice] = useState(false);
  const [chatId, setChatId] = useState("");
  const [msgs, setMsgs] = useState<AgentMessage[]>([]);
  const [text, setText] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [chats, setChats] = useState<AgentChatSummary[]>([]);
  const [viewer, setViewer] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const chatRef = useRef("");
  const uid = user?.id ?? "";
  const name = user?.name ?? "";

  const pickChat = useCallback(
    (id: string) => {
      chatRef.current = id;
      setChatId(id);
      try {
        if (id) sessionStorage.setItem(chatKey(uid), id);
        else sessionStorage.removeItem(chatKey(uid));
      } catch {}
    },
    [uid],
  );

  const loadChat = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/agent/chats/${encodeURIComponent(id)}`);
      if (!res.ok) return false;
      const data = (await res.json()) as { messages?: AgentMessage[] };
      pickChat(id);
      setMsgs(data.messages?.length ? data.messages : [greeting(name)]);
      return true;
    },
    [pickChat, name],
  );

  // Restore after mount: the chat this tab had open, else a fresh greeting.
  useEffect(() => {
    if (!uid) return;
    let saved = "";
    try {
      saved = sessionStorage.getItem(chatKey(uid)) ?? "";
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOpen(sessionStorage.getItem(OPEN_KEY) === "1");
    } catch {}
    setMsgs([greeting(name)]);
    if (saved) void loadChat(saved).then((ok) => !ok && pickChat(""));
  }, [uid, name, loadChat, pickChat]);

  useEffect(() => {
    try {
      sessionStorage.setItem(OPEN_KEY, open ? "1" : "0");
    } catch {}
    if (open) setTimeout(() => inputRef.current?.focus(), 50);
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [msgs, busy, open, showHistory]);

  const refreshChats = useCallback(async () => {
    const res = await fetch("/api/agent/chats");
    if (res.ok) setChats(((await res.json()) as { chats?: AgentChatSummary[] }).chats ?? []);
  }, []);

  const addFiles = async (files: FileList | File[]) => {
    const room = MAX_IMAGES - images.length;
    if (room <= 0) {
      toast.error(`Up to ${MAX_IMAGES} pictures per message.`);
      return;
    }
    const out: string[] = [];
    for (const f of Array.from(files).slice(0, room)) {
      const d = await shrinkImage(f);
      if (d) out.push(d);
    }
    if (out.length) setImages((cur) => [...cur, ...out].slice(0, MAX_IMAGES));
    else toast.error("Only pictures (PNG, JPEG, WebP, GIF) can be attached.");
  };

  /** One turn. Used by typing and by the voice screen. */
  const ask = useCallback(
    async (content: string, pics: string[], via: "text" | "voice"): Promise<{ reply: string; cards: AgentCard[] } | { error: string }> => {
      const q = content.trim();
      if (!q && !pics.length) return { error: "Say or type something." };
      setMsgs((m) => [...m, { role: "user", content: q, images: pics, via }]);
      setBusy(true);
      try {
        const res = await fetch("/api/agent", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chatId: chatRef.current, content: q, images: pics, via, workspace }),
        });
        const data = (await res.json().catch(() => ({}))) as { chatId?: string; reply?: string; proposals?: AgentCard[]; options?: string[]; links?: AgentLink[]; error?: string };
        if (!res.ok) {
          throw new Error(
            data.error ||
              (res.status === 502 || res.status === 503 || res.status === 504
                ? "TARA took too long to answer. Please send that again."
                : "TARA couldn't answer just now. Please send that again."),
          );
        }
        if (data.chatId) pickChat(data.chatId);
        const reply = data.reply || "Done ✅";
        const cards = data.proposals ?? [];
        const options = (data.options ?? []).filter((o) => typeof o === "string" && o.trim());
        // a ticket TARA created straight away: show it in the open log
        if (cards.some((c) => c.state === "done" && c.workspace === workspace)) void store.reload();
        const links = (data.links ?? []).filter((l) => l && typeof l.href === "string");
        setMsgs((m) => [...m, { role: "assistant", content: reply, cards, via, ...(options.length ? { options } : {}), ...(links.length ? { links } : {}) }]);
        return { reply, cards };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Something went wrong.";
        setMsgs((m) => [...m, { role: "assistant", content: `⚠️ ${msg}` }]);
        return { error: msg };
      } finally {
        setBusy(false);
      }
    },
    [pickChat, store, workspace],
  );

  const send = (content: string) => {
    if (busy) return;
    const pics = images;
    if (!content.trim() && !pics.length) return;
    setText("");
    setImages([]);
    void ask(content, pics, "text");
  };

  const setCard = useCallback(
    (token: string, patch: Partial<AgentCard>, follow?: string) =>
      setMsgs((m) => {
        const out = m.map((msg) =>
          msg.cards?.some((c) => c.token === token) ? { ...msg, cards: msg.cards.map((c) => (c.token === token ? { ...c, ...patch } : c)) } : msg,
        );
        return follow ? [...out, { role: "assistant" as const, content: follow }] : out;
      }),
    [],
  );

  const confirm = useCallback(
    async (card: AgentCard, via: "text" | "voice" = "text"): Promise<boolean> => {
      setConfirming(card.token);
      try {
        const res = await fetch("/api/agent/confirm", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token: card.token, chatId: chatRef.current, via }),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string; logKey?: string };
        if (!res.ok) throw new Error(data.error || "Could not save.");
        const verb = card.kind === "add" ? "Created" : card.kind === "update" ? "Updated" : "Deleted";
        setCard(card.token, { state: "done", logKey: data.logKey }, `✅ ${verb} in ${card.logLabel}.`);
        toast.success(`${verb} in ${card.logLabel}.`);
        if (card.workspace === workspace) void store.reload();
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not save.";
        setCard(card.token, { state: "error", note: msg });
        toast.error(msg);
        return false;
      } finally {
        setConfirming(null);
      }
    },
    [setCard, store, toast, workspace],
  );

  const cancel = useCallback(
    async (card: AgentCard, via: "text" | "voice" = "text") => {
      setCard(card.token, { state: "cancelled" }, "👍 Okay, I won't save that.");
      await fetch("/api/agent/cancel", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: card.token, chatId: chatRef.current, via }),
      }).catch(() => {});
    },
    [setCard],
  );

  const newChat = () => {
    pickChat("");
    setMsgs([greeting(name)]);
    setText("");
    setImages([]);
    setShowHistory(false);
  };

  const removeChat = async (id: string) => {
    const res = await fetch(`/api/agent/chats/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("Could not delete that chat.");
      return;
    }
    setChats((c) => c.filter((x) => x.id !== id));
    if (id === chatRef.current) newChat();
  };

  const voiceApi: VoiceApi = {
    messages: msgs,
    send: (content) => ask(content, [], "voice"),
    confirm: (card) => confirm(card, "voice"),
    cancel: (card) => cancel(card, "voice"),
  };

  if (!user) return null;

  return (
    <>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          aria-label={`Chat with ${AGENT_NAME}`}
          title={`Chat with ${AGENT_NAME}`}
          className="fixed bottom-5 right-[calc(var(--rail,0px)+1.25rem)] z-40 rounded-full ring-2 ring-primary shadow-lg shadow-black/30 transition-transform hover:scale-105"
        >
          <Face size={56} />
          <span className="absolute bottom-0.5 right-0.5 h-3.5 w-3.5 rounded-full border-2 border-surface bg-emerald-400" aria-hidden />
        </button>
      )}

      {open && (
        <section
          role="dialog"
          aria-label={AGENT_NAME}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) void addFiles(e.dataTransfer.files);
          }}
          className="fixed bottom-0 right-0 z-40 flex h-[100dvh] w-full flex-col overflow-hidden border border-border bg-surface shadow-2xl sm:bottom-5 sm:right-[calc(var(--rail,0px)+1.25rem)] sm:h-[min(680px,calc(100dvh-2.5rem))] sm:w-[420px] sm:rounded-2xl"
        >
          <header className="flex items-center gap-3 border-b border-border bg-navy px-4 py-3 text-white">
            <Face size={40} className="ring-2 ring-primary/70" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold" title={AGENT_MEANING}>{AGENT_NAME}</p>
              <p className="truncate text-[11px] text-emerald-200/70">TechTrack agent · works as you · chats saved</p>
            </div>
            <button
              onClick={() => {
                setShowHistory((v) => !v);
                void refreshChats();
              }}
              title="Saved chats"
              aria-label="Saved chats"
              className={cn("text-white/60 hover:text-white", showHistory && "text-white")}
            >
              <History className="h-4 w-4" />
            </button>
            <button onClick={newChat} title="New chat" aria-label="New chat" className="text-white/60 hover:text-white">
              <Plus className="h-4 w-4" />
            </button>
            <button onClick={() => setVoice(true)} title="Talk" aria-label="Talk" className="text-white/60 hover:text-white">
              <Mic className="h-4 w-4" />
            </button>
            <button onClick={() => setOpen(false)} title="Close" aria-label="Close" className="text-white/60 hover:text-white">
              <X className="h-5 w-5" />
            </button>
          </header>

          {showHistory ? (
            <div className="flex-1 overflow-y-auto p-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">💬 Saved chats</p>
              {chats.length === 0 ? <p className="text-sm text-muted">No saved chats yet.</p> : null}
              <ul className="space-y-1">
                {chats.map((c) => (
                  <li key={c.id} className={cn("group flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-surface-2", c.id === chatId && "bg-surface-2")}>
                    <button
                      className="min-w-0 flex-1 text-left"
                      onClick={() => {
                        void loadChat(c.id);
                        setShowHistory(false);
                      }}
                    >
                      <p className="truncate text-sm text-foreground">{c.title}</p>
                      <p className="text-[11px] text-muted">{when(c.updatedAt)}</p>
                    </button>
                    <button
                      onClick={() => void removeChat(c.id)}
                      title="Delete chat"
                      aria-label="Delete chat"
                      className="text-muted opacity-60 hover:text-red group-hover:opacity-100"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="flex-1 space-y-3 overflow-y-auto px-3 py-4">
              {msgs.map((m, i) => (
                <div key={m.id ?? `i${i}`} className={cn("flex gap-2", m.role === "user" ? "justify-end" : "justify-start")}>
                  {m.role === "assistant" && <Face size={26} className="mt-0.5" />}
                  <div className={cn("max-w-[85%] space-y-2", m.role === "user" && "flex flex-col items-end")}>
                    {m.images?.length ? (
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {m.images.map((src, k) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            key={k}
                            src={src}
                            alt="Attached picture"
                            onClick={() => setViewer(src)}
                            className="h-24 w-24 cursor-zoom-in rounded-lg border border-border object-cover"
                          />
                        ))}
                      </div>
                    ) : null}
                    {m.content && (
                      <div
                        className={cn(
                          "whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm",
                          m.role === "user" ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-surface-2 text-foreground",
                        )}
                      >
                        {m.content}
                        {m.via === "voice" ? <span className="ml-1.5 text-[10px] opacity-60">🎙️</span> : null}
                      </div>
                    )}
                    {m.links?.length ? (
                      <ul className="w-full divide-y divide-border overflow-hidden rounded-xl border border-border bg-background text-xs">
                        {m.links.map((l) => {
                          const inner = (
                            <>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium text-primary underline-offset-2 group-hover:underline">{l.title}</span>
                                {l.meta ? <span className="block truncate text-muted">{l.meta}</span> : null}
                              </span>
                              {l.status ? <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[10px] text-foreground">{l.status}</span> : null}
                              <ExternalLink className="h-3 w-3 shrink-0 text-muted" />
                            </>
                          );
                          return (
                            <li key={l.href}>
                              {l.href.startsWith("/") ? (
                                <Link href={l.href} className="group flex items-center gap-2 px-3 py-2 hover:bg-accent">
                                  {inner}
                                </Link>
                              ) : (
                                <a href={l.href} target="_blank" rel="noopener noreferrer" className="group flex items-center gap-2 px-3 py-2 hover:bg-accent">
                                  {inner}
                                </a>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                    {m.cards?.map((c) => (
                      <div key={c.token} className="w-full rounded-xl border border-border bg-background p-3 text-xs">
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
                        ) : c.state === "expired" ? (
                          <p className="mt-3 text-muted">Expired — ask TARA again</p>
                        ) : (
                          <>
                            {c.state === "error" && c.note ? <p className="mt-2 text-red">{c.note}</p> : null}
                            <div className="mt-3 flex gap-2">
                              <Button
                                size="sm"
                                variant={c.kind === "delete" ? "danger" : "primary"}
                                disabled={confirming === c.token}
                                onClick={() => void confirm(c)}
                              >
                                {confirming === c.token ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                                Confirm
                              </Button>
                              <Button size="sm" variant="outline" disabled={confirming === c.token} onClick={() => void cancel(c)}>
                                Cancel
                              </Button>
                            </div>
                          </>
                        )}
                      </div>
                    ))}
                    {m.options?.length && i === msgs.length - 1 && !busy ? (
                      <div className="flex flex-wrap gap-1.5">
                        {m.options.map((o) => (
                          <button
                            key={o}
                            onClick={() => send(o)}
                            className="rounded-full border border-primary/50 px-2.5 py-1 text-xs text-foreground hover:bg-accent"
                          >
                            {o}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
              {busy && (
                <div className="flex items-center gap-2 text-xs text-muted">
                  <Face size={26} />
                  <Loader2 className="h-4 w-4 animate-spin" /> TARA is thinking… 🤔
                </div>
              )}
              {msgs.length <= 1 && !busy && (
                <div className="flex flex-wrap gap-1.5 pl-8">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      onClick={() => send(s.replace(/^\S+\s/, ""))}
                      className="rounded-full border border-border px-2.5 py-1 text-xs text-foreground hover:border-primary/50 hover:bg-accent"
                    >
                      {s}
                    </button>
                  ))}
                  <button
                    onClick={() => setVoice(true)}
                    className="rounded-full border border-primary/50 px-2.5 py-1 text-xs text-foreground hover:bg-accent"
                  >
                    🎙️ Talk to me
                  </button>
                </div>
              )}
              <div ref={endRef} />
            </div>
          )}

          {!showHistory && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(text);
              }}
              className="border-t border-border p-3"
            >
              {images.length ? (
                <div className="mb-2 flex gap-2">
                  {images.map((src, k) => (
                    <div key={k} className="relative">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt="To send" className="h-14 w-14 rounded-md border border-border object-cover" />
                      <button
                        type="button"
                        onClick={() => setImages((cur) => cur.filter((_, j) => j !== k))}
                        aria-label="Remove picture"
                        className="absolute -right-1.5 -top-1.5 rounded-full bg-navy p-0.5 text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="flex items-end gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  hidden
                  onChange={(e) => {
                    if (e.target.files?.length) void addFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  onClick={() => fileRef.current?.click()}
                  aria-label="Attach a picture"
                  title="Attach a picture"
                >
                  <ImagePlus className="h-4 w-4" />
                </Button>
                <textarea
                  ref={inputRef}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onPaste={(e) => {
                    const files = Array.from(e.clipboardData.files ?? []).filter((f) => f.type.startsWith("image/"));
                    if (files.length) {
                      e.preventDefault();
                      void addFiles(files);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      send(text);
                    }
                  }}
                  rows={1}
                  placeholder={`Message ${AGENT_NAME}…`}
                  className="max-h-32 min-h-10 flex-1 resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary/60"
                />
                {text.trim() || images.length ? (
                  <Button type="submit" size="icon" disabled={busy} aria-label="Send">
                    <Send className="h-4 w-4" />
                  </Button>
                ) : (
                  <Button type="button" size="icon" onClick={() => setVoice(true)} aria-label="Talk" title="Talk">
                    <Mic className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </form>
          )}
        </section>
      )}

      {viewer ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4" onClick={() => setViewer(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={viewer} alt="Attached picture" className="max-h-full max-w-full rounded-lg" />
        </div>
      ) : null}

      {voice ? (
        <VoiceMode
          api={voiceApi}
          userName={name}
          onClose={() => setVoice(false)}
          onKeyboard={() => {
            setVoice(false);
            setOpen(true);
          }}
        />
      ) : null}
    </>
  );
}
