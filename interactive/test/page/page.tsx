// A stand-in for the chat: messages, a box to write in, and pages in replies.
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { marked } from "marked";
import { InteractiveContext, ReplyWithPages, type InteractiveApp } from "../../client/Interactive.tsx";
import { entriesOf, withEvent, type Entry } from "../../client/split.ts";
import { takeUsed } from "../../client/used.ts";
import type { InteractiveRef } from "../../types.ts";
import "../../client/interactive.css";

const params = new URLSearchParams(location.search);
type Message = { id: string; role: string; text: string; interactives?: InteractiveRef[]; entries?: Entry[]; streaming?: boolean };
const post = async (path: string, body: object) => {
  const r = await fetch(path, { method: "POST", body: JSON.stringify(body) });
  if (!r.ok) throw Error((await r.json()).error);
  return r;
};
const json = (path: string, body: object) => post(path, body).then((r) => r.json());

function Chat() {
  const [chatId, setChatId] = useState(params.get("chat") ?? undefined);
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">(params.get("theme") === "light" ? "light" : "dark");
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => void (document.documentElement.dataset.theme = theme), [theme]);
  useEffect(() => {
    if (chatId && !messages.length) void json("/v2/chats/get", { chatId }).then((c) => setMessages(c.messages));
  }, []);
  async function send(text: string) {
    if (busy || !text.trim()) return;
    setBusy(true);
    const id = "local" + messages.length;
    const change = (fn: (m: Message) => Message) => setMessages((all) => all.map((m) => (m.id === id ? fn(m) : m)));
    setMessages((all) => [...all, { id: id + "u", role: "user", text }, { id, role: "assistant", text: "", entries: [], streaming: true }]);
    const used = chatId ? takeUsed(chatId) : [];
    const r = await post("/chat", { ...(chatId ? { chatId } : {}), text, ...(used.length ? { interactives: used } : {}) });
    const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
    let rest = "";
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      const lines = (rest + part.value).split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        const event = JSON.parse(line);
        if (event.type === "chat") {
          setChatId(event.id);
          params.set("chat", event.id), history.replaceState(null, "", "?" + params);
        }
        if (event.type === "text") change((m) => ({ ...m, text: m.text + event.text }));
        if (event.type === "interactive") change((m) => ({ ...m, entries: withEvent(m.entries, event) }));
      }
    }
    change((m) => ({ ...m, streaming: false }));
    setBusy(false);
  }
  const latest = useRef(send);
  latest.current = send;
  const app = useMemo<InteractiveApp>(
    () => ({
      chatId,
      loaderUrl: params.get("loader") ?? (document.querySelector("meta[name=loader]") as HTMLMetaElement)?.content,
      look: { theme, brand: "#339cff" },
      get: (page) => json("/v2/interactives/get", page),
      saveState: (page, state) => json("/v2/interactives/state", { ...page, state }),
      feedback: (page, vote, reason) => json("/v2/interactives/feedback", { ...page, vote, reason }),
      send: busy ? undefined : (text) => void latest.current(text),
    }),
    [chatId, theme, busy],
  );
  return (
    <InteractiveContext value={app}>
      <main>
        {messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="user">
              {m.text}
            </div>
          ) : (
            <article key={m.id} aria-label="Reply" aria-busy={!!m.streaming}>
              <ReplyWithPages text={m.text} entries={m.entries ?? entriesOf(m.interactives)} streaming={!!m.streaming} markdown={(text) => <div dangerouslySetInnerHTML={{ __html: marked.parse(text) as string }} />} />
            </article>
          ),
        )}
        <button type="button" className="ia-btn" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
          Change theme
        </button>
      </main>
      <form onSubmit={(e) => (e.preventDefault(), void send(box.current!.value), (box.current!.value = ""))}>
        <textarea ref={box} aria-label="Message" placeholder="teach me herd immunity" onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), e.currentTarget.form!.requestSubmit())} />
      </form>
    </InteractiveContext>
  );
}
createRoot(document.getElementById("root")!).render(<Chat />);
