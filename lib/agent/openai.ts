/**
 * OpenAI over fetch (no SDK). SERVER-ONLY.
 *   chat()       — Chat Completions with tool calls; a user message may carry pictures.
 *   speak()      — text → speech (mp3) for TARA's voice.
 *   transcribe() — recorded speech → text (browsers without speech recognition).
 * Key: AI_API_KEY (OPENAI_API_KEY also read). Models: AI_MODEL (gpt-4o-mini), AI_VISION_MODEL (gpt-4o-mini; used
 * for a turn with a picture when AI_MODEL is text-only),
 * AI_TTS_MODEL (gpt-4o-mini-tts), AI_TTS_VOICE (nova — a woman's voice, like TARA), AI_STT_MODEL (whisper-1).
 */
export type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "auto" } };

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | ContentPart[] | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ToolDef {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

const API = "https://api.openai.com/v1";

export function aiKey(): string {
  return (process.env.AI_API_KEY || process.env.OPENAI_API_KEY || "").trim();
}

export function aiModel(): string {
  return (process.env.AI_MODEL || "gpt-4o-mini").trim();
}

/** Models that read pictures (image parts in a user message). */
const VISION_RE = /^(gpt-4o|gpt-4\.1|gpt-4\.5|gpt-4-turbo|gpt-5|chatgpt-4o|o1(?!-mini)|o3(?!-mini)|o4)/i;

/** The model for a turn that carries a picture: the configured one when it reads pictures, else a vision model. */
export function visionModel(): string {
  const m = aiModel();
  return VISION_RE.test(m) ? m : (process.env.AI_VISION_MODEL || "gpt-4o-mini").trim();
}

/** True when any message carries an image part. */
export function hasImages(messages: ChatMessage[]): boolean {
  return messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p && (p as ContentPart).type === "image_url"));
}

export class AiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function chat(messages: ChatMessage[], tools: ToolDef[], timeoutMs = 30_000): Promise<ChatMessage> {
  // a turn with a picture goes to a model that reads pictures
  const model = hasImages(messages) ? visionModel() : aiModel();
  const res = await fetch(`${API}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${needKey()}` },
    body: JSON.stringify({
      model,
      messages,
      tools,
      tool_choice: "auto",
      // one tool at a time, so one reply can't prepare the same card several times
      // (GPT chat models take this; other models are guarded in lib/agent/agent.ts)
      ...(/^gpt-/i.test(model) ? { parallel_tool_calls: false } : {}),
      temperature: 0.2,
    }),
    signal: AbortSignal.timeout(Math.max(5_000, timeoutMs)),
  }).catch((err: unknown) => {
    // a slow or unreachable AI service must not end in a bare 500 / proxy timeout
    const slow = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    console.error("[agent:openai:chat]", err);
    throw new AiError(slow ? "The AI service is slow right now. Please send that again." : "The AI service could not be reached. Try again.", 504);
  });
  await failIfBad(res, "chat");
  const data = (await res.json()) as { choices?: { message?: ChatMessage }[] };
  const msg = data.choices?.[0]?.message;
  if (!msg) throw new AiError("The AI service gave an empty answer.", 502);
  return msg;
}

/**
 * One answer as a JSON object, no tools (reports, summaries). The prompt must
 * ask for JSON. Throws AiError when the service fails or the answer isn't JSON.
 */
export async function completeJson(messages: ChatMessage[], timeoutMs = 90_000): Promise<unknown> {
  const res = await fetch(`${API}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${needKey()}` },
    body: JSON.stringify({ model: aiModel(), messages, response_format: { type: "json_object" }, temperature: 0.2 }),
    signal: AbortSignal.timeout(Math.max(5_000, timeoutMs)),
  }).catch((err: unknown) => {
    const slow = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    console.error("[agent:openai:json]", err);
    throw new AiError(slow ? "The AI service is slow right now. Please try again." : "The AI service could not be reached. Try again.", 504);
  });
  await failIfBad(res, "json");
  const data = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
  const text = data.choices?.[0]?.message?.content ?? "";
  try {
    return JSON.parse(text);
  } catch {
    throw new AiError("The AI service gave an answer that could not be read. Try again.", 502);
  }
}

async function failIfBad(res: Response, what: string): Promise<void> {
  if (res.ok) return;
  const detail = await res.text().catch(() => "");
  console.error(`[agent:openai:${what}] ${res.status}`, detail.slice(0, 500));
  if (res.status === 401) throw new AiError("The AI key was refused. Check AI_API_KEY on the server.", 502);
  if (res.status === 429) throw new AiError("The AI service is busy or out of credit. Try again in a minute.", 503);
  throw new AiError("The AI service did not answer. Try again.", 502);
}

function needKey(): string {
  const key = aiKey();
  if (!key) throw new AiError("The AI key is not set. Add AI_API_KEY to the server .env and restart.", 503);
  return key;
}

/** Speech (mp3) for `text`. */
export async function speak(text: string): Promise<ArrayBuffer> {
  const res = await fetch(`${API}/audio/speech`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${needKey()}` },
    body: JSON.stringify({
      model: (process.env.AI_TTS_MODEL || "gpt-4o-mini-tts").trim(),
      voice: (process.env.AI_TTS_VOICE || "nova").trim(),
      input: text.slice(0, 4000),
      instructions: "Warm, calm, confident and friendly. Speak naturally; with an Indian English or Hindi accent to match the text.",
      response_format: "mp3",
    }),
    signal: AbortSignal.timeout(60_000),
  });
  await failIfBad(res, "speech");
  return res.arrayBuffer();
}

/** Text of a recorded clip. `language` is an ISO code ("hi", "en") or empty for auto. */
export async function transcribe(audio: Blob, filename: string, language = ""): Promise<string> {
  const form = new FormData();
  form.append("file", audio, filename);
  form.append("model", (process.env.AI_STT_MODEL || "whisper-1").trim());
  if (language) form.append("language", language);
  const res = await fetch(`${API}/audio/transcriptions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${needKey()}` },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  await failIfBad(res, "transcribe");
  const data = (await res.json()) as { text?: string };
  return String(data.text ?? "").trim();
}
