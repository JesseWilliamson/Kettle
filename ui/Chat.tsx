import filamentPrompt from "../ai/Kettle.md?raw";
import { useContext, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  History,
  Check,
  ChevronDown,
  Copy,
  FileText,
  Network,
  ListChecks,
  ListFilter,
  Plus,
  Settings2,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { Bot, BlobSettings, BlobContext, companionName } from "./Bot";
import { Button } from "./button";
import "./chat.css";
import { describe } from "./connections";
import { ChatHistory } from "./ChatHistory";
import { newChatId, type ChatBook } from "./chatBook";
import { title } from "../vault";
import { useChatGPT, ChatGPTSettings, ManageUsage } from "./chatgpt";
import { useAgent } from "./acp";

export type Turn = {
  q: string;
  answer?: string;
  note?: string;
  model: string;
  error?: boolean;
  paths?: string[][];
  chatContext?: string;
};
const limit = 18000;
const stop = new Set(
  "what why how where who which when would should can could did have does tell this that the about from are was and for you these those there then were here please with note explain".split(
    " ",
  ),
);
function terms(s: string) {
  return [
    ...new Set(
      (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
        .filter((w) => w.length > 2 && !stop.has(w))
        .map((w) => w.replace(/s$/, "")),
    ),
  ];
}
function localAnswer(q: string, source: string) {
  if (
    /\b(use (?:kettle|filament|slate)|shortcuts?|command palette|(?:kettle|filament|slate) help)\b/i.test(
      q,
    )
  )
    return "Try Ctrl P for commands, Ctrl O to find a note, Ctrl G for the graph and Ctrl E for reading view. Use ⌘ on Mac. On mobile, open More for quick actions.";
  if (!source.trim())
    return "I can find passages, pull out key sentences and list tasks. Attach the open note below, then ask again. For freeform chat, choose a model under Chat settings.";
  if (/\b(tasks?|to[ -]?dos?|checklist|action items?)\b/i.test(q)) {
    const tasks = source
      .split(/\r?\n/)
      .filter((x) => /^\s*[-*+]\s+\[ \]/.test(x));
    return tasks.length
      ? tasks
          .slice(0, 25)
          .map((x) => "☐ " + x.replace(/^\s*[-*+]\s+\[ \]\s*/, ""))
          .join("\n") +
          (tasks.length > 25 ? "\n… and " + (tasks.length - 25) + " more" : "")
      : "I couldn’t find any unchecked Markdown tasks in the attached text.";
  }
  const lines = source
    .replace(/^---\r?\n[\s\S]*?\n---\r?\n/, (frontmatter) =>
      frontmatter.replace(/[^\n]/g, ""),
    )
    .split(/\r?\n/);
  if (/\b(outline|headings?)\b/i.test(q)) {
    const headings = lines.filter((x) => /^#{1,6}\s/.test(x));
    return headings.length
      ? headings
          .slice(0, 40)
          .map((x) =>
            x.replace(
              /^(#+)\s/,
              (_, h: string) => "  ".repeat(h.length - 1) + "• ",
            ),
          )
          .join("\n")
      : "This note has no Markdown headings.";
  }
  const summary =
    /\b(summar\w+|key (points|ideas)|highlights?|main (ideas?|points?)|overview|tldr)\b/i.test(
      q,
    );
  const query = terms(q);
  const fragments = lines
    .flatMap((line, i) =>
      line.split(/(?<=[.!?])\s+/).map((text) => ({
        text: text
          .replace(/^[-*># ]+/, "")
          .replace(
            /!?\[\[([^\]]+)\]\]/g,
            (_, link: string) => link.split("|").at(-1) ?? link,
          )
          .replace(/!?\[([^\]]+)\]\([^)]+\)/g, "$1")
          .replace(/(\*\*|__|~~|==)(.+?)\1/g, "$2")
          .trim(),
        line: i + 1,
      })),
    )
    .filter((x) => x.text.length > 2);
  const freq = new Map<string, number>();
  const rows = fragments.map((x, i) => {
    const words = terms(x.text);
    for (const w of words) freq.set(w, 1 + (freq.get(w) ?? 0));
    return { ...x, words, i };
  });
  const picks = rows
    .map((row) => ({
      ...row,
      score:
        row.words.reduce(
          (sum, w) =>
            sum +
            (summary ? Math.log(1 + freq.get(w)!) : query.includes(w) ? 1 : 0),
          0,
        ) / Math.sqrt(Math.max(5, row.words.length)),
    }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .sort((a, b) => a.i - b.i);
  return picks.length
    ? (summary ? "Key passages" : "Closest matches") +
        "\n\n" +
        picks
          .map(
            (r) =>
              "L" +
              r.line +
              "  " +
              r.text.slice(0, 600) +
              (r.text.length > 600 ? "…" : ""),
          )
          .join("\n\n")
    : "I couldn’t match that question to a passage. Try a word from the note, or switch to Ollama for a generated answer.";
}

async function generate(
  model: string,
  question: string,
  source: string,
  history: Turn[],
  signal: AbortSignal,
  pairingToken: string,
) {
  const remote = model.startsWith("openai:");
  const response = await fetch(
    remote ? "http://127.0.0.1:11435/chat" : "http://127.0.0.1:11434/api/chat",
    {
      method: "POST",
      signal,
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: {
        "Content-Type": "application/json",
        ...(remote ? { Authorization: "Bearer " + pairingToken } : {}),
      },
      body: JSON.stringify({
        model: remote ? model.slice("openai:".length) : model,
        ...(remote ? {} : { stream: false }),
        messages: [
          ...(remote
            ? []
            : [
                {
                  role: "system",
                  content:
                    filamentPrompt +
                    "\nYou have no tools. You can only see supplied messages and explicitly attached excerpts. Do not claim to have searched, modified or linked the vault.",
                },
              ]),
          ...history.flatMap((t) => [
            { role: "user", content: t.q },
            { role: "assistant", content: t.answer?.slice(0, 2500) },
          ]),
          {
            role: "user",
            content: source
              ? JSON.stringify({ question, attachedNote: source })
              : question,
          },
        ],
      }),
    },
  );
  if (remote && !response.ok) {
    if (response.status === 401 || response.status === 403)
      throw new Error(
        "Check your pairing token and allowed origin in the local OpenAI bridge.",
      );
    if (response.status === 429)
      throw new Error(
        "OpenAI usage limit reached. Check your API quota or try again later.",
      );
    throw new Error(
      "OpenAI bridge returned HTTP " +
        response.status +
        ". Check the model and bridge configuration.",
    );
  }
  if (!response.ok)
    throw new Error(
      response.status === 404
        ? "Model unavailable. Check the model name with ollama list."
        : "Ollama returned HTTP " +
            response.status +
            ". Check its server settings.",
    );
  const answer = (await response.json())?.message?.content;
  if (typeof answer !== "string" || !answer.trim())
    throw new Error(
      remote
        ? "OpenAI returned an empty reply."
        : "Ollama returned an empty reply. Try a different local model.",
    );
  return answer;
}

export function Chat({
  book,
  threadId,
  selectChat,
  forgetChat,
  note,
  explore,
  replay,
  connect,
  content,
  close,
  move,
}: {
  book: ChatBook;
  threadId: string;
  selectChat: (id: string) => void;
  forgetChat: (id: string) => void;
  note: string;
  explore: (root: string) => string[][];
  replay: (root: string, paths: string[][], preview?: boolean) => void;
  connect: (root: string, end: string) => boolean;
  content: string;
  close: () => void;
  move?: React.ReactNode;
}) {
  const nickname = companionName(useContext(BlobContext).look).trim();
  const [linkResults, setLinkResults] = useState<Record<number, string>>({});
  const [showHistory, historyVisible] = useState(false);
  const [turns, setTurns] = useState<Turn[]>(
    () => book.threads.get(threadId)?.turns || [],
  );
  const [draft, setDraft] = useState(
    () => book.threads.get(threadId)?.draft || "",
  );
  useEffect(
    () => book.save(threadId, turns, draft),
    [book, threadId, turns, draft],
  );
  const [ollamaModel, setModel] = useState("");
  const [provider, setProvider] = useState<
    "device" | "openai" | "acp" | "chatgpt"
  >("device");
  const openAI = provider === "openai";
  const acp = provider === "acp";
  const agent = useAgent();
  const chatGPT = provider === "chatgpt";
  const gpt = useChatGPT(chatGPT);
  // Partial chunks are transient. Persist the completed turn only.
  const [stream, setStream] = useState("");
  const [openAIModel, setOpenAIModel] = useState("gpt-4.1-mini");
  const [pairingToken, setPairingToken] = useState("");
  const model = chatGPT
    ? "ChatGPT" + (gpt.valid ? " · " + gpt.model.slug : "")
    : acp
      ? "ACP · " + (agent.agent?.name || "Choose agent")
      : openAI
        ? "openai:" + openAIModel
        : ollamaModel;
  const [settings, configure] = useState(false);
  const [attachment, attach] = useState("");
  const [state, animate] = useState<"idle" | "thinking" | "talking">("idle");
  const [copied, copy] = useState(-1);
  const [copyError, fail] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const pending = useRef<AbortController | null>(null);
  const thinking = state === "thinking";
  const included = !!note && !!content && attachment === note;
  const valid = chatGPT
    ? gpt.valid
    : acp
      ? !!agent.agent && !agent.operation
      : openAI
        ? /^[a-zA-Z0-9._:-]+$/.test(openAIModel) &&
          /^[!-~]+$/.test(pairingToken) &&
          !/^sk-/i.test(pairingToken)
        : !model ||
          (/^[\w./:-]+$/.test(model) && !/cloud|^openai:/i.test(model));
  const name = note.split("/").pop()?.replace(/\.md$/i, "");
  useEffect(() => {
    attach("");
  }, [note]);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (state === "talking") {
      const id = setTimeout(() => animate("idle"), 3200);
      return () => clearTimeout(id);
    }
  }, [state]);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [turns, settings, showHistory, stream]);
  useEffect(() => {
    if (copied >= 0 || copyError) {
      const id = setTimeout(() => {
        copy(-1);
        fail(false);
      }, 1800);
      return () => clearTimeout(id);
    }
  }, [copied, copyError]);
  function openThread(k: string) {
    historyVisible(false);
    configure(false);
    selectChat(k);
  }
  function create() {
    openThread(newChatId());
  }
  function stop() {
    pending.current?.abort();
    pending.current = null;
    animate("idle");
    setStream("");
    setTurns((old) =>
      old.map((t) =>
        t.answer
          ? t
          : {
              ...t,
              error: true,
              answer: stream ? stream + "\n\nStopped." : "Stopped.",
            },
      ),
    );
  }
  function findConnections() {
    if (!note || pending.current) return;
    const paths = explore(note);
    setTurns((old) => [
      ...old,
      {
        note,
        q: "Find connections",
        model: "Local graph",
        paths,
        answer: describe(paths),
      },
    ]);
    animate("talking");
  }
  async function send(value: string) {
    const q = value.trim();
    if (note && /^find connections[.!?]?$/i.test(q)) {
      setDraft("");
      findConnections();
      return;
    }
    if (!q || !valid || pending.current) return;
    if (included) replay(note, [], false);
    const controller = new AbortController();
    pending.current = controller;
    const current: Turn = {
      q,
      model,
      chatContext: chatGPT ? gpt.context : undefined,
      note: included ? note : undefined,
    };
    const source = included ? content.slice(0, limit) : "";
    const history: Turn[] = [];
    for (const t of turns.slice(-4).reverse()) {
      if (
        t.error ||
        !t.answer ||
        t.chatContext !== current.chatContext ||
        t.model !== model ||
        t.note !== current.note
      )
        break;
      history.unshift(t);
    }
    setDraft("");
    configure(false);
    animate("thinking");
    setTurns([...turns, current]);
    editor.current?.focus();
    const timeout = setTimeout(() => controller.abort(), acp ? 600000 : 120000);
    let result: Turn;
    try {
      const answer = chatGPT
        ? await gpt.send(q, source, history, controller.signal)
        : acp
          ? await agent.send(q, source, controller.signal, setStream)
          : model
            ? await generate(
                model,
                q,
                source,
                history,
                controller.signal,
                pairingToken,
              )
            : localAnswer(q, source);
      result = { ...current, answer };
    } catch (error) {
      result = {
        ...current,
        error: true,
        answer: chatGPT
          ? controller.signal.aborted
            ? "ChatGPT timed out. Check your usage before retrying."
            : error instanceof Error
              ? error.message
              : "ChatGPT request failed."
          : controller.signal.aborted
            ? acp
              ? "The agent timed out. Check the agent and try again."
              : openAI
                ? "OpenAI bridge timed out. Usage may still be billed."
                : "Ollama timed out. Try a smaller model."
            : error instanceof TypeError
              ? openAI
                ? "Couldn’t reach the OpenAI bridge. Start the local bridge on port 11435 and check browser permissions."
                : "Couldn’t reach Ollama. Check the local service and browser permissions in Chat settings."
              : error instanceof Error
                ? error.message
                : "Couldn’t generate a reply.",
      };
    } finally {
      clearTimeout(timeout);
    }
    if (pending.current !== controller) return;
    pending.current = null;
    setStream("");
    setTurns([...turns, result]);
    animate(result.error ? "idle" : "talking");
  }
  const suggestions = [
    { Icon: ListFilter, text: "Summarise this note" },
    { Icon: ListChecks, text: "List open tasks" },
    { Icon: FileText, text: "Show the outline" },
  ];
  return (
    <section
      className="slate-chat"
      aria-label="AI chat"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          if (showHistory) historyVisible(false);
          else if (settings) configure(false);
          else if (thinking) stop();
          else close();
        }
      }}
    >
      <div className="sc-header">
        <Sparkles />
        <strong>{nickname || "AI chat"}</strong>
        <i />
        {move}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Chat history"
          title="Chat history"
          aria-expanded={showHistory}
          onClick={() => {
            configure(false);
            historyVisible(!showHistory);
          }}
        >
          <History />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title="New chat"
          aria-label="New chat"
          onClick={create}
        >
          <Plus />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title="Chat settings"
          aria-label="Chat settings"
          aria-expanded={settings}
          onClick={() => {
            historyVisible(false);
            configure(!settings);
          }}
        >
          <Settings2 />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title="Close chat"
          aria-label="Close chat"
          onClick={close}
        >
          <X />
        </Button>
      </div>
      {book.problem && <small role="alert">{book.problem}</small>}
      {showHistory ? (
        <ChatHistory
          active={threadId}
          items={book.items()}
          select={openThread}
          rename={book.rename}
          remove={forgetChat}
          create={create}
        />
      ) : settings ? (
        <div className="sc-settings">
          <h3>Chat settings</h3>
          <details>
            <summary>Customise blob</summary>
            <BlobSettings />
          </details>
          <div
            role="group"
            aria-label="Chat provider"
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 6,
              marginBlock: 12,
            }}
          >
            <Button
              variant="outline"
              size="sm"
              aria-pressed={provider === "device"}
              className={provider === "device" ? "active" : ""}
              disabled={thinking}
              onClick={() => {
                setProvider("device");
                setPairingToken("");
              }}
            >
              On device
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-pressed={openAI}
              className={openAI ? "active" : ""}
              disabled={thinking}
              onClick={() => setProvider("openai")}
            >
              OpenAI
            </Button>
            {gpt.available && (
              <Button
                variant="outline"
                size="sm"
                aria-pressed={chatGPT}
                className={chatGPT ? "active" : ""}
                disabled={thinking}
                onClick={() => {
                  setProvider("chatgpt");
                  setPairingToken("");
                  attach("");
                }}
              >
                ChatGPT
              </Button>
            )}
            {agent.available && (
              <Button
                variant="outline"
                size="sm"
                aria-pressed={acp}
                className={acp ? "active" : ""}
                disabled={thinking}
                onClick={() => {
                  setProvider("acp");
                  setPairingToken("");
                }}
              >
                ACP
              </Button>
            )}
          </div>
          {chatGPT ? (
            <ChatGPTSettings client={gpt} thinking={thinking} />
          ) : acp ? (
            <>
              <h4>Agent Client Protocol</h4>
              <p>
                Choose a trusted executable or JSON profile. The agent starts in
                your vault folder or a temporary folder.
              </p>
              <div className="sc-agent">
                <span>{agent.agent?.name || "No agent selected"}</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={agent.choose}
                  disabled={thinking || !!agent.operation}
                >
                  {agent.operation === "choose"
                    ? "Choosing…"
                    : agent.agent
                      ? "Change agent"
                      : "Choose agent"}
                </Button>
                {agent.agent && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={agent.disconnect}
                    disabled={thinking || !!agent.operation}
                  >
                    {agent.operation === "disconnect"
                      ? "Disconnecting…"
                      : "Disconnect"}
                  </Button>
                )}
              </div>
              {agent.error && <p role="alert">{agent.error}</p>}
              <p>
                Agents run with your permissions. They can access other files
                and use paid services. Kettle Notes sends your message and up to
                18,000 characters of an attached note.
              </p>
              <p>
                Each chat has its own session. Disconnect ends all sessions.
              </p>
            </>
          ) : openAI ? (
            <>
              <p>
                OpenAI API usage incurs charges. When you send a message, your
                local bridge forwards your question, up to four previous
                exchanges with the same context and the first 18,000 characters
                of an attached note to OpenAI.
              </p>
              <label>
                OpenAI model
                <input
                  value={openAIModel}
                  maxLength={96}
                  disabled={thinking}
                  onChange={(e) => setOpenAIModel(e.target.value.trim())}
                />
              </label>
              <p>
                Set your API key only in the local bridge environment. Enter the
                bridge’s temporary pairing token below. Kettle Notes holds it in
                memory until you switch providers or end this session.
              </p>
              <label>
                Pairing token
                <input
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={pairingToken}
                  disabled={thinking}
                  maxLength={512}
                  placeholder="From your local bridge"
                  onChange={(e) => {
                    const token = e.target.value.trim();
                    setPairingToken(/^sk-/i.test(token) ? "" : token);
                  }}
                />
              </label>
              {!valid && (
                <p role="alert">
                  Enter a model name and the pairing token from your bridge on
                  port 11435.
                </p>
              )}
            </>
          ) : (
            <>
              <p>
                Built-in mode finds passages and tasks on this device. For
                generative chat, run Ollama and enter a locally installed model
                from <code>ollama list</code>.
              </p>
              <label>
                Ollama model
                <input
                  autoFocus
                  placeholder="Leave blank for built-in mode"
                  value={model}
                  maxLength={96}
                  onChange={(e) => setModel(e.target.value.trim())}
                  disabled={thinking}
                />
              </label>
              {!valid && (
                <p role="alert">
                  Use a local model name, for example llama3.2.
                </p>
              )}
              <p>
                Kettle Notes sends your question, up to four prior exchanges
                with the same context and the first 18,000 characters of an
                attached note to 127.0.0.1 on port 11434. Use a local model with
                cloud access disabled. Your browser and Ollama must allow this
                app’s origin.
              </p>
            </>
          )}
          {!acp && (
            <p>
              Chat history and drafts stay on this device for this vault.
              Replies may include note text. Delete conversations in Chat
              history. {openAI && "Pairing tokens stay in memory."}
            </p>
          )}
          <Button
            variant="outline"
            disabled={!valid}
            onClick={() => configure(false)}
          >
            Done
          </Button>
        </div>
      ) : (
        <>
          <div
            ref={scroll}
            className={"sc-body" + (!turns.length ? " sc-intro" : "")}
          >
            <div className="sc-mascot">
              <Bot state={state === "idle" && draft ? "listening" : state} />
            </div>
            {!turns.length ? (
              <div className="sc-welcome">
                <h2>How can I help?</h2>
                <p>
                  {model
                    ? "Ask a question or attach an open note."
                    : "Find key passages and tasks in your notes."}
                </p>
                {note && content && (
                  <div className="sc-suggestions">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={findConnections}
                      title="Trace local wiki links without sending note contents"
                    >
                      <Network />
                      Find connections
                    </Button>
                    {suggestions.map(({ Icon, text }) => (
                      <Button
                        key={text}
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          if (!included) attach(note);
                          setDraft(text);
                          editor.current?.focus();
                        }}
                      >
                        <Icon />
                        {text}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div role="log" aria-label="Conversation" aria-live="polite">
                {turns.map((turn, i) => (
                  <div className="sc-turn" key={i}>
                    <div className="sc-question">
                      {turn.note && (
                        <small>
                          <FileText />
                          <span>{turn.note}</span>
                        </small>
                      )}
                      {turn.q}
                    </div>
                    <div className="sc-response">
                      <Sparkles />
                      <span>{turn.model || "Kettle"}</span>
                      <i />
                      {turn.answer && !turn.error && (
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label="Copy reply"
                          title="Copy reply"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(turn.answer!);
                              copy(i);
                            } catch {
                              fail(true);
                            }
                          }}
                        >
                          {copied === i ? <Check /> : <Copy />}
                        </Button>
                      )}
                    </div>
                    <div className="sc-answer">
                      {turn.answer || stream || "Thinking…"}
                    </div>
                    {turn.paths && turn.note && (
                      <div className="graph-actions">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => replay(turn.note!, turn.paths!)}
                        >
                          <Network />
                          Replay path
                        </Button>
                        {turn.paths.find((p) => p.length === 3) && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={linkResults[i] === "Link added"}
                            title={"Append a link to " + turn.note}
                            onClick={() => {
                              const end = turn.paths!.find(
                                (p) => p.length === 3,
                              )![2];
                              if (
                                window.confirm(
                                  "Append a wiki link to " +
                                    end +
                                    " in " +
                                    turn.note +
                                    "?",
                                )
                              )
                                setLinkResults({
                                  ...linkResults,
                                  [i]: connect(turn.note!, end)
                                    ? "Link added"
                                    : "Unable to link these notes",
                                });
                            }}
                          >
                            {linkResults[i] ||
                              "Link to " +
                                title(
                                  turn.paths.find((p) => p.length === 3)![2],
                                )}
                          </Button>
                        )}
                      </div>
                    )}
                    {turn.error &&
                      turn.chatContext &&
                      /usage|limit|quota|429/i.test(turn.answer || "") && (
                        <ManageUsage />
                      )}
                    {turn.error && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setDraft(turn.q);
                          editor.current?.focus();
                        }}
                      >
                        Edit question
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          {copyError && (
            <small role="alert">Select the reply to copy it manually.</small>
          )}
          <div className="sc-bottom">
            <div className="sc-composer">
              {included && (
                <Button
                  variant="ghost"
                  size="xs"
                  className="sc-file"
                  title={note}
                  aria-label="Detach note"
                  onClick={() => attach("")}
                >
                  <FileText />
                  <span>
                    {name}
                    {content.length > limit ? " · first 18k" : ""}
                  </span>
                  <X />
                </Button>
              )}
              <textarea
                ref={editor}
                aria-label={"Message " + (nickname || "Kettle")}
                rows={2}
                maxLength={4000}
                placeholder={
                  included
                    ? "Ask about this note…"
                    : "Ask " + (nickname || "Kettle") + "…"
                }
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    void send(draft);
                  }
                }}
              />
              <div className="sc-tools">
                {note && turns.length > 0 && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={thinking}
                    aria-label="Find connections"
                    title="Find connections"
                    onClick={findConnections}
                  >
                    <Network />
                  </Button>
                )}
                {!included && note && content && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Attach current note"
                    title={"Attach " + name}
                    onClick={() => attach(note)}
                  >
                    <FileText />
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="sc-model"
                  onClick={() => configure(true)}
                >
                  <span>
                    {openAI ? "OpenAI · " + openAIModel : model || "Built-in"}
                  </span>
                  <ChevronDown />
                </Button>
                <i />
                <Button
                  className="sc-send"
                  size="icon-sm"
                  aria-label={thinking ? "Stop generating" : "Send message"}
                  disabled={!thinking && (!draft.trim() || !valid)}
                  onClick={() => (thinking ? stop() : void send(draft))}
                >
                  {thinking ? <Square fill="currentColor" /> : <ArrowUp />}
                </Button>
              </div>
            </div>
            <small>
              {chatGPT
                ? gpt.valid
                  ? "Using ChatGPT plan"
                  : "Connect ChatGPT in Chat settings"
                : acp
                  ? "ACP · Provider charges may apply"
                  : model
                    ? openAI
                      ? "OpenAI · API charges apply"
                      : "Ollama · Verify generated answers"
                    : "Extractive mode · No model connected"}
            </small>
          </div>
        </>
      )}
    </section>
  );
}
