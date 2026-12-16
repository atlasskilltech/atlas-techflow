"use client";

/**
 * Vincenzo's voice screen: Vincenzo himself, talking (talking-avatar.tsx). Tap him (or "Start
 * talking") and speak; Vincenzo answers aloud and listens again, like a call.
 * Everything said is saved in the same chat as typed messages.
 *
 *   Listening — the browser's speech recognition where there is one, else the
 *               microphone is recorded and turned into text on the server.
 *   Speaking  — Vincenzo's own voice from the server (OpenAI TTS), else the
 *               browser's voice. Tapping while he talks stops him and listens.
 *   Cards     — a prepared ticket shows here too; say "confirm" / "haan" or
 *               "cancel" / "nahi", or press the buttons. Nothing is saved without it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Keyboard, Languages, Loader2, MessageSquareText, Mic, Square, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { AGENT_AVATAR, AGENT_NAME } from "@/lib/agent/persona";
import { speakable, type AgentCard, type AgentMessage } from "@/lib/agent/types";
import { TalkingAvatar, type AvatarState } from "./talking-avatar";

type Lang = "auto" | "en" | "hi";
const LANGS: { id: Lang; label: string; bcp: string }[] = [
  { id: "auto", label: "Auto (Hindi / English)", bcp: "en-IN" },
  { id: "en", label: "English", bcp: "en-IN" },
  { id: "hi", label: "हिन्दी (Hindi)", bcp: "hi-IN" },
];
const LANG_KEY = "techtrack.agent-voice-lang";

/* Minimal typings for the Web Speech API (not in TypeScript's DOM lib everywhere). */
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SRCtor = new () => SpeechRecognitionLike;
function recognitionCtor(): SRCtor | null {
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const YES = /^(yes|yeah|yep|ok(ay)?|confirm(ed)?|haan?|ha|ji|ji haan|kar do|karo|save( it)?|done|theek hai|thik hai|bilkul|go ahead)[.! ]*$/i;
const NO = /^(no|nope|cancel|nahi|nahin|mat karo|rehne do|stop|don'?t)[.! ]*$/i;

function greetingNow(): string {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export interface VoiceApi {
  messages: AgentMessage[];
  send: (content: string, via: "voice") => Promise<{ reply: string; cards: AgentCard[] } | { error: string }>;
  confirm: (card: AgentCard, via: "voice") => Promise<boolean>;
  cancel: (card: AgentCard, via: "voice") => Promise<void>;
}

export function VoiceMode({ api, userName, onClose, onKeyboard }: { api: VoiceApi; userName: string; onClose: () => void; onKeyboard: () => void }) {
  const [state, setState] = useState<AvatarState>("idle");
  const [lang, setLang] = useState<Lang>("auto");
  const [heard, setHeard] = useState("");
  const [said, setSaid] = useState("");
  const [error, setError] = useState("");
  const [showLog, setShowLog] = useState(false);
  const [active, setActive] = useState(false); // a conversation is going (listen again after each reply)

  const activeRef = useRef(false);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRef = useRef<{ rec: MediaRecorder; stream: MediaStream } | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const levelBuf = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const apiRef = useRef(api);
  useEffect(() => {
    apiRef.current = api;
  }, [api]);

  useEffect(() => {
    try {
      const v = localStorage.getItem(LANG_KEY) as Lang | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (v && LANGS.some((l) => l.id === v)) setLang(v);
    } catch {}
  }, []);

  const pending = [...api.messages].reverse().flatMap((m) => m.cards ?? []).find((c) => !c.state);

  /** How loud Vincenzo is right now (drives his mouth and the rings). */
  const level = useCallback(() => {
    const a = analyserRef.current;
    if (!a) return 0.35 + Math.random() * 0.25;
    if (!levelBuf.current) levelBuf.current = new Uint8Array(new ArrayBuffer(a.frequencyBinCount));
    a.getByteFrequencyData(levelBuf.current);
    let sum = 0;
    for (const v of levelBuf.current) sum += v;
    return Math.min(1, sum / levelBuf.current.length / 110);
  }, []);

  const stopSpeaking = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    try {
      window.speechSynthesis?.cancel();
    } catch {}
  }, []);

  const stopListening = useCallback(() => {
    try {
      recRef.current?.abort();
    } catch {}
    recRef.current = null;
    if (mediaRef.current) {
      const m = mediaRef.current;
      mediaRef.current = null;
      m.rec.onstop = null;
      if (m.rec.state !== "inactive") m.rec.stop();
      m.stream.getTracks().forEach((t) => t.stop());
    }
  }, []);

  /** Say `text` aloud; resolves when finished (or stopped). */
  const speak = useCallback(
    async (text: string) => {
      const words = speakable(text);
      if (!words) return;
      setState("speaking");
      try {
        const res = await fetch("/api/agent/speak", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text: words }),
        });
        if (!res.ok) throw new Error("no server voice");
        const url = URL.createObjectURL(await res.blob());
        await new Promise<void>((resolve) => {
          const audio = new Audio(url);
          audioRef.current = audio;
          try {
            const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (Ctx) {
              audioCtxRef.current ??= new Ctx();
              const src = audioCtxRef.current.createMediaElementSource(audio);
              const an = audioCtxRef.current.createAnalyser();
              an.fftSize = 128;
              src.connect(an);
              an.connect(audioCtxRef.current.destination);
              analyserRef.current = an;
              levelBuf.current = null;
            }
          } catch {
            analyserRef.current = null;
          }
          const done = () => {
            URL.revokeObjectURL(url);
            analyserRef.current = null;
            resolve();
          };
          audio.onended = done;
          audio.onerror = done;
          audio.onpause = done;
          void audio.play().catch(done);
        });
      } catch {
        // the browser's own voice
        await new Promise<void>((resolve) => {
          const synth = window.speechSynthesis;
          if (!synth) return resolve();
          const u = new SpeechSynthesisUtterance(words);
          u.lang = /[ऀ-ॿ]/.test(words) || lang === "hi" ? "hi-IN" : "en-IN";
          u.rate = 1.02;
          u.onend = () => resolve();
          u.onerror = () => resolve();
          synth.speak(u);
        });
      }
    },
    [lang],
  );

  const listenRef = useRef<() => void>(() => {});

  /** One thing the person said: a yes / no to a waiting card, or a message to Vincenzo. */
  const handleUtterance = useCallback(
    async (text: string) => {
      const said = text.trim();
      if (!said) {
        setState("idle");
        if (activeRef.current) listenRef.current();
        return;
      }
      setHeard(said);
      setError("");
      const waiting = [...apiRef.current.messages].reverse().flatMap((m) => m.cards ?? []).find((c) => !c.state);
      if (waiting && YES.test(said)) {
        setState("thinking");
        const ok = await apiRef.current.confirm(waiting, "voice");
        const line = ok ? "Done, it's saved." : "Sorry, it couldn't be saved. Please check the card.";
        setSaid(line);
        await speak(line);
      } else if (waiting && NO.test(said)) {
        await apiRef.current.cancel(waiting, "voice");
        const line = "Okay, I won't save that.";
        setSaid(line);
        await speak(line);
      } else {
        setState("thinking");
        setSaid("");
        const out = await apiRef.current.send(said, "voice");
        if ("error" in out) {
          setError(out.error);
          setState("idle");
          activeRef.current = false;
          setActive(false);
          return;
        }
        setSaid(out.reply);
        await speak(out.reply);
      }
      setState("idle");
      if (activeRef.current) listenRef.current();
    },
    [speak],
  );

  const listen = useCallback(() => {
    stopSpeaking();
    stopListening();
    setError("");
    setHeard("");
    const Ctor = recognitionCtor();
    const bcp = LANGS.find((l) => l.id === lang)?.bcp ?? "en-IN";
    if (Ctor) {
      const rec = new Ctor();
      rec.lang = bcp;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      let finalText = "";
      rec.onresult = (e) => {
        let interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText += r[0].transcript;
          else interim += r[0].transcript;
        }
        setHeard((finalText + " " + interim).trim());
      };
      rec.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          setError("Microphone access is blocked. Allow the microphone for this site and try again.");
          activeRef.current = false;
          setActive(false);
        } else if (e.error !== "no-speech" && e.error !== "aborted") {
          setError("I couldn't hear that clearly. Tap to try again.");
        }
      };
      rec.onend = () => {
        if (recRef.current !== rec) return; // stopped on purpose
        recRef.current = null;
        if (finalText.trim()) void handleUtterance(finalText);
        else {
          setState("idle");
          activeRef.current = false; // nothing said: pause the conversation
          setActive(false);
        }
      };
      recRef.current = rec;
      setState("listening");
      try {
        rec.start();
      } catch {
        setState("idle");
      }
      return;
    }
    // No speech recognition in this browser: record, then the server writes it down.
    void (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const rec = new MediaRecorder(stream);
        const chunks: Blob[] = [];
        rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        rec.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          mediaRef.current = null;
          const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
          if (blob.size < 2000) return handleUtterance("");
          setState("thinking");
          const form = new FormData();
          form.append("audio", blob, "speech");
          form.append("language", lang === "auto" ? "" : lang);
          const res = await fetch("/api/agent/transcribe", { method: "POST", body: form });
          const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
          if (!res.ok) {
            setError(data.error || "I couldn't hear that.");
            setState("idle");
            return;
          }
          void handleUtterance(data.text ?? "");
        };
        mediaRef.current = { rec, stream };
        rec.start();
        setState("listening");
      } catch {
        setError("Microphone access is blocked. Allow the microphone for this site and try again.");
        setState("idle");
        activeRef.current = false;
        setActive(false);
      }
    })();
  }, [handleUtterance, lang, stopListening, stopSpeaking]);
  useEffect(() => {
    listenRef.current = listen;
  }, [listen]);

  /** The big button / tapping Vincenzo. */
  const toggle = () => {
    if (state === "speaking") {
      stopSpeaking(); // barge in
      activeRef.current = true;
      setActive(true);
      listen();
      return;
    }
    if (state === "listening") {
      if (mediaRef.current) {
        mediaRef.current.rec.stop(); // recorder: stop = send
        return;
      }
      activeRef.current = false;
      setActive(false);
      try {
        recRef.current?.stop(); // speech recognition: stop = send what was heard
      } catch {}
      return;
    }
    if (state === "thinking") return;
    activeRef.current = true;
    setActive(true);
    listen();
  };

  const endCall = useCallback(() => {
    activeRef.current = false;
    setActive(false);
    stopListening();
    stopSpeaking();
    setState("idle");
  }, [stopListening, stopSpeaking]);

  // Esc closes, Space talks (when not typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        endCall();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [endCall, onClose]);

  // stop everything when the screen closes
  useEffect(() => () => endCall(), [endCall]);

  const cycleLang = () => {
    const i = LANGS.findIndex((l) => l.id === lang);
    const next = LANGS[(i + 1) % LANGS.length].id;
    setLang(next);
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {}
  };

  const first = userName.split(/\s+/)[0] || "";
  const statusLine =
    state === "listening" ? "Listening… tap when you're done" : state === "thinking" ? "Thinking…" : state === "speaking" ? "Speaking… tap to interrupt" : "Tap Vincenzo to start talking";

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[radial-gradient(1200px_800px_at_50%_35%,#0f2b33_0%,#081420_55%,#050b14_100%)] text-white">
      <header className="flex items-center gap-3 px-5 py-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={AGENT_AVATAR} alt="" className="h-9 w-9 rounded-full object-cover object-top ring-2 ring-teal-400/60" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold tracking-wide">{AGENT_NAME}</p>
          <p className="text-[11px] text-white/55">{LANGS.find((l) => l.id === lang)?.label}</p>
        </div>
        <button onClick={() => setShowLog((v) => !v)} title="Conversation" aria-label="Conversation" className={cn("rounded-md p-2 text-white/70 hover:text-white", showLog && "bg-white/10 text-white")}>
          <MessageSquareText className="h-5 w-5" />
        </button>
        <button onClick={cycleLang} title="Language" aria-label="Language" className="rounded-md p-2 text-white/70 hover:text-white">
          <Languages className="h-5 w-5" />
        </button>
        <button
          onClick={() => {
            endCall();
            onClose();
          }}
          title="Close"
          aria-label="Close"
          className="rounded-md p-2 text-white/70 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col items-center px-4">
          <div className="relative w-full max-w-[520px] flex-1" style={{ minHeight: 240 }}>
            <TalkingAvatar state={state} level={level} onClick={toggle} />
          </div>
          <div className="mb-2 w-full max-w-xl space-y-2 text-center" aria-live="polite">
            <p className="text-sm font-medium text-teal-300">{statusLine}</p>
            {heard ? (
              <p className="text-base text-white/90">“{heard}”</p>
            ) : !said ? (
              <>
                <p className="text-lg font-semibold">
                  {greetingNow()}
                  {first ? `, ${first}` : ""}! 👋
                </p>
                <p className="text-sm text-white/60">
                  Ask me anything in Hindi or English — “Mere open tickets kitne hain?”, “Raise a ticket: CRM lead export fails”.
                </p>
              </>
            ) : null}
            {said ? <p className="mx-auto max-h-32 overflow-y-auto whitespace-pre-wrap text-sm text-white/75">{said}</p> : null}
            {error ? <p className="text-sm text-red-300">{error}</p> : null}
          </div>
          {pending ? (
            <div className="mb-3 w-full max-w-md rounded-xl border border-teal-400/30 bg-white/5 p-3 text-left text-xs">
              <p className="font-semibold">{pending.title}</p>
              <p className="mb-2 text-white/50">
                {pending.logLabel} · {pending.workspaceName}
              </p>
              <dl className="grid max-h-36 grid-cols-[minmax(0,40%)_1fr] gap-x-2 gap-y-1 overflow-y-auto">
                {pending.fields.map((f) => (
                  <div key={f.label} className="contents">
                    <dt className="truncate text-white/50">{f.label}</dt>
                    <dd className="break-words">{f.value}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-3 flex items-center gap-2">
                <button
                  onClick={() => void handleUtterance("confirm")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-500 px-3 py-1.5 font-medium text-[#04211c] hover:bg-teal-400"
                >
                  <Check className="h-3.5 w-3.5" /> Confirm
                </button>
                <button onClick={() => void handleUtterance("cancel")} className="rounded-lg border border-white/20 px-3 py-1.5 hover:bg-white/10">
                  Cancel
                </button>
                <span className="ml-auto text-white/45">or say “confirm”</span>
              </div>
            </div>
          ) : null}
        </div>

        {showLog ? (
          <aside className="absolute inset-y-0 right-0 z-10 w-full max-w-sm overflow-y-auto border-l border-white/10 bg-[#07111c]/95 p-4 sm:static">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-white/50">Conversation (saved)</p>
            <div className="space-y-2 text-sm">
              {api.messages.map((m, i) => (
                <div key={i} className={cn("rounded-lg px-3 py-2", m.role === "user" ? "ml-6 bg-teal-500/20" : "mr-6 bg-white/5")}>
                  <p className="whitespace-pre-wrap break-words">{m.content || (m.images?.length ? "🖼️ Picture" : "")}</p>
                  {m.via === "voice" ? <p className="mt-0.5 text-[10px] text-white/40">🎙️ spoken</p> : null}
                </div>
              ))}
            </div>
          </aside>
        ) : null}
      </div>

      <footer className="flex items-center justify-center gap-4 pb-8 pt-2">
        <button
          onClick={() => {
            endCall();
            onKeyboard();
          }}
          title="Type instead"
          aria-label="Type instead"
          className="flex h-14 w-14 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/15"
        >
          <Keyboard className="h-5 w-5" />
        </button>
        <button
          onClick={toggle}
          disabled={state === "thinking"}
          className={cn(
            "inline-flex h-16 min-w-[190px] items-center justify-center gap-2 rounded-full px-7 text-base font-semibold shadow-lg transition-colors disabled:opacity-70",
            state === "listening" ? "bg-red-500 text-white hover:bg-red-400" : "bg-teal-500 text-[#04211c] hover:bg-teal-400",
          )}
        >
          {state === "thinking" ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" /> Thinking…
            </>
          ) : state === "listening" ? (
            <>
              <Square className="h-4 w-4" /> Done talking
            </>
          ) : state === "speaking" ? (
            <>
              <Mic className="h-5 w-5" /> Interrupt
            </>
          ) : (
            <>
              <Mic className="h-5 w-5" /> {active ? "Talk" : "Start talking"}
            </>
          )}
        </button>
        <button
          onClick={() => {
            endCall();
            onClose();
          }}
          title="End"
          aria-label="End"
          className="flex h-14 w-14 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-red-500/80 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>
      </footer>
    </div>
  );
}
