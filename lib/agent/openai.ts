/**
 * OpenAI Chat Completions with tool calls, over fetch (no SDK). SERVER-ONLY.
 * Key: AI_API_KEY (OPENAI_API_KEY also read). Model: AI_MODEL (default gpt-4o-mini).
 */
export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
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

export function aiKey(): string {
  return (process.env.AI_API_KEY || process.env.OPENAI_API_KEY || "").trim();
}

export function aiModel(): string {
  return (process.env.AI_MODEL || "gpt-4o-mini").trim();
}

export class AiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function chat(messages: ChatMessage[], tools: ToolDef[]): Promise<ChatMessage> {
  const key = aiKey();
  if (!key) throw new AiError("The AI key is not set. Add AI_API_KEY to the server .env and restart.", 503);
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: aiModel(), messages, tools, tool_choice: "auto", temperature: 0.2 }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error(`[agent:openai] ${res.status}`, detail.slice(0, 500));
    if (res.status === 401) throw new AiError("The AI key was refused. Check AI_API_KEY on the server.", 502);
    if (res.status === 429) throw new AiError("The AI service is busy or out of credit. Try again in a minute.", 503);
    throw new AiError("The AI service did not answer. Try again.", 502);
  }
  const data = (await res.json()) as { choices?: { message?: ChatMessage }[] };
  const msg = data.choices?.[0]?.message;
  if (!msg) throw new AiError("The AI service gave an empty answer.", 502);
  return msg;
}
