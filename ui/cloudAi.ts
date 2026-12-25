import { accountFetch } from "../account";
import type { Answer, Question } from "./app/teacher/types";

export const cloudAi =
  typeof document !== "undefined" &&
  document.querySelector<HTMLMetaElement>('meta[name="fillament-ai"]')?.content === "1";

export type ChatMessage = { role: "user" | "assistant"; content: string };

// A chat turn (cloud/GRAPH.md): the server keeps the history, so the client
// sends only the new message. A missing chatId starts a new chat.
// An answer to Claude's open question goes in place of text.
export type ChatTurn =
  | { chatId?: string; text: string; attachments?: string[] }
  | { chatId?: string; answer: Answer };
// The notes-era request: the client sent the history itself.
type LegacyTurn = { messages: ChatMessage[]; note?: string; attachments?: string[]; tools?: false };

// NDJSON events, in order: chat (first: the chat id, new or existing), then
// text and tool events, an optional question that ends the turn, an optional
// error, and done.
export type ChatEvent =
  | { type: "chat"; id: string; title: string }
  | { type: "text"; text: string }
  | { type: "tool"; name: string; label?: string; detail?: string; path?: string; query?: string }
  | { type: "question"; question: Question }
  | { type: "edit"; path: string }
  | { type: "error"; message: string }
  | { type: "done"; messageId?: string | null; usd?: number; edited?: string[] };

async function post(path: string, body: object = {}) {
  const r = await accountFetch(path, {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok)
    throw Error(
      data.error ||
        (r.status === 401 ? "Sign in again to continue." : "Couldn’t reach Fillament. Check your connection."),
    );
  return data;
}

// Chat runs on a separate streaming endpoint that takes a short-lived token.
export type ChatGrant = { url: string; token: string; expires: number };
let grant: ChatGrant | undefined;
export async function chatGrant(): Promise<ChatGrant> {
  if (!grant || grant.expires - 60 < Date.now() / 1000) grant = await post("/v2/ai");
  return grant!;
}

export async function askCloud(
  input: ChatTurn | LegacyTurn,
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
) {
  let r: Response | undefined;
  // A rejected token never reaches the model, so one retry with a fresh grant is safe.
  for (let attempt = 0; attempt < 2; attempt++) {
    const { url, token } = await chatGrant();
    r = await fetch(url, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal,
    });
    if (r.status !== 401) break;
    grant = undefined;
    if (attempt === 0) await r.body?.cancel().catch(() => {});
  }
  if (!r?.body) throw Error("AI chat failed. Try again.");
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let finished = false,
    failed = false;
  const emit = (line: string) => {
    if (!line.trim()) return;
    let event: ChatEvent;
    try {
      event = JSON.parse(line);
    } catch {
      return;
    }
    if (event.type === "done") finished = true;
    if (event.type === "error") failed = true;
    onEvent(event);
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    lines.forEach(emit);
  }
  emit(buffer);
  if (!finished && !failed) onEvent({ type: "error", message: "The reply was cut off. Ask again." });
}

export type Usage = {
  month: string;
  ai: {
    usd: number;
    budgetUsd: number;
    today: number;
    dailyTurns: number;
    turns: number;
    tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
  };
  mcp: { today: number; daily: number; month: number };
  storage: { bytes: number; limitBytes: number; files: number; fileLimit: number };
  agents: { count: number; limit: number };
};
export const loadUsage = (): Promise<Usage> => post("/v2/usage");
