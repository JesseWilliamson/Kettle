// Sends one chat turn and reads the reply's events as they arrive. Chat runs
// on an endpoint of its own that takes a short-lived token.
import { api } from "./api";
import { ChatEvent, type ChatGrant, type ChatTurn } from "./schema/chat";

let grant: ChatGrant | undefined;
async function currentGrant() {
  if (!grant || grant.expires - 60 < Date.now() / 1000) grant = await api.chatGrant();
  return grant;
}

function parse(line: string) {
  try {
    // An event from a newer server than this page is skipped.
    return ChatEvent.safeParse(JSON.parse(line)).data;
  } catch {}
}

export async function askChat(turn: ChatTurn, onEvent: (event: ChatEvent) => void, signal: AbortSignal): Promise<void> {
  let response: Response | undefined;
  // A rejected token never reaches the model, so one retry with a fresh grant is safe.
  for (let attempt = 0; attempt < 2; attempt++) {
    const { url, token } = await currentGrant();
    response = await fetch(url, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(turn),
      signal,
    });
    if (response.status !== 401) break;
    grant = undefined;
    if (attempt === 0) await response.body?.cancel().catch(() => {});
  }
  // Refused before it was read. If that is for its pictures, the message goes without them.
  if (response && turn.moments && [400, 413].includes(response.status)) {
    await response.body?.cancel().catch(() => {});
    return askChat({ ...turn, moments: undefined }, onEvent, signal);
  }
  if (!response?.body) throw Error("AI chat failed. Try again.");
  let ended = false;
  const emit = (line: string) => {
    const event = line.trim() ? parse(line) : undefined;
    if (!event) return;
    if (event.type === "done" || event.type === "error") ended = true;
    onEvent(event);
  };
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    lines.forEach(emit);
  }
  emit(buffer);
  if (!ended) onEvent({ type: "error", message: "The reply was cut off. Ask again." });
}
