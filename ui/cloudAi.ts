import { accountFetch } from "../account";

export const cloudAi =
  typeof document !== "undefined" &&
  document.querySelector<HTMLMetaElement>('meta[name="fillament-ai"]')?.content === "1";

export type ChatMessage = { role: "user" | "assistant"; content: string };
export type ChatEvent =
  | { type: "text"; text: string }
  | { type: "tool"; name: string; path?: string; query?: string }
  | { type: "edit"; path: string }
  | { type: "error"; message: string }
  | { type: "done"; edited: string[]; usd?: number };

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
let grant: { url: string; token: string; expires: number } | undefined;
async function chatGrant() {
  if (!grant || grant.expires - 60 < Date.now() / 1000) grant = await post("/v2/ai");
  return grant!;
}

export async function askCloud(
  input: { messages: ChatMessage[]; note?: string; attachments?: string[]; tools?: false },
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
) {
  const { url, token } = await chatGrant();
  const r = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal,
  });
  if (r.status === 401) grant = undefined;
  if (!r.body) throw Error("AI chat failed. Try again.");
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let finished = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line) as ChatEvent;
      if (event.type === "done") finished = true;
      onEvent(event);
    }
  }
  if (!finished) onEvent({ type: "error", message: "The reply was cut off. Ask again." });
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
