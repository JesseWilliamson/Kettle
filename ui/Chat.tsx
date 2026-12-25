import { TaskHandoff } from "./TaskHandoff";
import { webChat } from "./chatMode";
import {
  askCloud,
  cloudAi,
  loadUsage,
  type ChatMessage,
  type Usage,
} from "./cloudAi";
import type { Citation } from "./research";
import { timeQuery } from "../relevance.mjs";
import { RequestChain, type Step } from "./RequestChain";
import { active, readVault, recall, memoryPath, pathFor } from "../memory.mjs";
import type { Seed } from "../MemoryRoom";
import { useMemo } from "react";
import { registerTutor } from "../StudyTutor";
import { droppedPaths, attachmentParts, vaultReader } from "./noteContext";
import {
  editCommand,
  parseEdits,
  applyNoteEdit,
  type NoteEdit,
} from "./noteEdits";
import { useContext, useEffect, useRef, useState } from "react";
import {
  GraduationCap,
  ArrowUp,
  History,
  Check,
  Copy,
  FileText,
  Network,
  PenLine,
  ListChecks,
  Library,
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
import { SwitchBot, BotSettings, permitted, botLabel, type Bots } from "./bots";

export type Turn = {
  q: string;
  answer?: string;
  note?: string;
  attachments?: string[];
  vaultSources?: string[];
  chain?: Step[];
  citations?: Citation[];
  direct?: boolean;
  recalled?: string[];
  contextPaths?: string[];
  edits?: Pick<NoteEdit, "path" | "status">[];
  model: string;
  error?: boolean;
  paths?: string[][];
  chatContext?: string;
  scope?: string;
};
// Commands that work without Claude, on any vault.
const local = /^\/(remember|recall|append|replace)\b/i;
const unavailable =
  "Claude works with your synced notes. Sign in and switch to My notes to chat.";
const turnNotes = (t: Turn) => t.attachments ?? (t.note ? [t.note] : []);

export function Chat({
  openSource,
  onMemory,
  onStudy,
  bots,
  vault,
  book,
  threadId,
  selectChat,
  forgetChat,
  note: activeNote,
  explore,
  replay,
  connect,
  content,
  applyEdit,
  cloudSync,
  close,
  move,
}: {
  openSource: (path: string) => void;
  onMemory: (s: Seed) => void;
  onStudy: () => void;
  bots: Bots;
  vault: Record<string, string>;
  book: ChatBook;
  threadId: string;
  selectChat: (id: string) => void;
  forgetChat: (id: string) => void;
  note: string;
  explore: (
    root: string,
    allowed: (key: string) => boolean,
    color: string,
  ) => string[][];
  replay: (
    root: string,
    paths: string[][],
    preview?: boolean,
    color?: string,
  ) => void;
  connect: (root: string, end: string, color: string) => boolean;
  content: string;
  applyEdit: (path: string, before: string, after: string) => boolean;
  /** Present for synced account notes: enables Claude, which edits on the server. */
  cloudSync?: () => Promise<boolean>;
  close: () => void;
  move?: React.ReactNode;
}) {
  const globalLook = useContext(BlobContext);
  const botId = book.threads.get(threadId)?.botId || "default";
  const bot = bots.list.find((p) => p.id === botId);
  const look = bot?.look || globalLook.look;
  const nickname = bot?.name || companionName(look).trim();
  const restricted = !bot || !!(bot.tags.length || bot.folders.length);
  const scope = botId + ":" + bot?.revision;
  const allowed = (key: string) => !memoryPath(key) && canSee(key);
  const canSee = (key: string) =>
    /\.md$/i.test(key) &&
    Object.hasOwn(vault, key) &&
    permitted(bot, key, vault[key]);
  const latestVault = useRef(vault);
  latestVault.current = vault;
  const fresh = useRef(new Set<number>());
  const records = useMemo(() => readVault(vault), [vault]);
  const note = allowed(activeNote) ? activeNote : "";
  const [creating, creatingSet] = useState(false);
  function chooseBot(id: string) {
    if (!id) {
      if (!bot) return;
      historyVisible(false);
      creatingSet(true);
      configure(true);
      return;
    }
    creatingSet(false);
    historyVisible(false);
    if (id === botId) return;
    attach([]);
    if (turns.length || draft) {
      const next = newChatId();
      if (settings) book.setup.add(next);
      book.assign(next, id);
      openThread(next);
    } else book.assign(threadId, id);
  }
  const [linkResults, setLinkResults] = useState<Record<number, string>>({});
  const [showHistory, historyVisible] = useState(false);
  const [turns, setTurns] = useState<Turn[]>(
    () => book.threads.get(threadId)?.turns || [],
  );
  const [draft, setDraft] = useState(
    () => book.threads.get(threadId)?.draft || "",
  );
  useEffect(() => {
    book.save(threadId, turns, draft);
  }, [book, threadId, turns, draft]);
  // Claude runs on the server against synced account notes. Elsewhere chat
  // keeps its local commands: /read, /search, /graph, /append and /replace.
  const claude = cloudAi && !!cloudSync;
  const [usage, setUsage] = useState<Usage>();
  // Partial chunks are transient. Persist the completed turn only.
  const [stream, setStream] = useState("");
  const model = "Claude";
  const [settings, configure] = useState(() => book.setup.has(threadId));
  useEffect(() => {
    book.setup.delete(threadId);
  }, [book, threadId]);
  const [attachments, attach] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [dropNotice, notifyDrop] = useState("");
  const [state, animate] = useState<"idle" | "thinking" | "talking">("idle");
  const [copied, copy] = useState(-1);
  const [copyError, fail] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const pending = useRef<AbortController | null>(null);
  const thinking = state === "thinking";
  useEffect(() => {
    if (claude && !thinking) loadUsage().then(setUsage, () => {});
  }, [claude, thinking]);
  const attached = attachments.filter(allowed);
  const included = attached.includes(note);
  const parts = attachmentParts(vault, attached);
  const valid = !!bot && claude;
  useEffect(() => {
    if (!valid) return;
    return registerTutor(threadId, {
      label: (nickname || "Default bot") + " · Claude",
      version: scope,
      allowed: ({ vault: source, path, question, answer }) =>
        bots.current() &&
        latestVault.current === source &&
        allowed(path) &&
        permitted(bot, path, question) &&
        permitted(bot, path, answer),
      send: async (input, signal) => {
        if (pending.current)
          throw Error("Wait for this chat to finish responding.");
        let text = "",
          failure = "";
        await askCloud(
          { messages: [{ role: "user", content: input }], tools: false },
          (e) => {
            if (e.type === "text") text += e.text;
            else if (e.type === "error") failure = e.message;
          },
          signal,
        );
        if (!text) throw Error(failure || "Claude returned an empty reply.");
        return text;
      },
    });
  });
  const name = note.split("/").pop()?.replace(/\.md$/i, "");
  useEffect(() => {
    attach([]);
    notifyDrop("");
    if (pending.current) stop();
  }, [scope]);
  useEffect(() => {
    if (attached.length !== attachments.length) attach(attached);
  }, [vault, scope, attachments]);
  function addNotes(paths: string[]) {
    if (!bots.current() || thinking) return;
    const additions = paths.filter(allowed);
    const combined = [...new Set([...attached, ...additions])];
    if (combined.length && !attachmentParts(vault, combined).size) {
      notifyDrop("Too many notes to attach. Try fewer at once.");
      return;
    }
    notifyDrop(
      paths.length !== additions.length
        ? "Skipped excluded or unavailable files."
        : "",
    );
    attach(combined);
    editor.current?.focus();
  }
  function noteDrag(e: React.DragEvent, drop = false) {
    if (
      settings ||
      showHistory ||
      !e.dataTransfer.types.includes("application/x-slate-path")
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = thinking ? "none" : "copy";
    setDragging(!drop && !thinking);
    if (drop) addNotes(droppedPaths(e.dataTransfer));
  }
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
    const next = newChatId();
    if (bot && botId !== "default") book.assign(next, botId);
    openThread(next);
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
    if (!note || !bots.current() || pending.current) return;
    fresh.current.add(turns.length);
    const paths = explore(note, allowed, look.color);
    setTurns((old) => [
      ...old,
      {
        note,
        scope,
        q: "Find connections",
        model: "Local graph",
        paths,
        chain: [
          {
            label: "Find connections",
            detail: note,
            paths: [...new Set(paths.flat())],
          },
        ],
        answer: describe(paths),
      },
    ]);
    animate("talking");
  }
  async function send(value: string) {
    if (!bots.current() || !bot) return;
    const q = value.trim();
    if (activeNote && /^find connections[.!?]?$/i.test(q)) {
      if (!note) return;
      setDraft("");
      findConnections();
      return;
    }
    const lookup = /^\/(read|search|graph)\b/i.test(q);
    if (!q || (!valid && !lookup && !local.test(q)) || pending.current) return;
    fresh.current.add(turns.length);
    const remember = q.match(/^\/remember\s+([\s\S]+)/i);
    if (remember) {
      onMemory({
        text: remember[1],
        author: "You",
        source: "Chat · " + (nickname || "Default bot"),
      });
      setDraft("");
      return;
    }
    const direct = q.match(/^\/recall(?:\s+([\s\S]+))?$/i);
    const asOf = direct ? timeQuery(direct[1] || "").asOf : undefined;
    const searchMemory = (text: string, limit = 4) =>
      recall(
        active(records, asOf).filter(
          (m) =>
            canSee(pathFor(m)) &&
            m.links.every(allowed) &&
            permitted(bot, pathFor(m), m.text),
        ),
        text.slice(0, 800),
        { limit, asOf },
      );
    const found = direct ? searchMemory(direct[1] || "", 8) : [];
    if (direct) {
      setDraft("");
      setTurns([
        ...turns,
        {
          q,
          scope,
          model: "On device",
          chain: [
            {
              label: asOf
                ? "Memory as of " + asOf.slice(0, 10)
                : "Recall memory",
              detail:
                found.length + (found.length === 1 ? " match" : " matches"),
            },
          ],
          recalled: found.map(pathFor),
          contextPaths: found.map(pathFor),
          answer: found.length
            ? found
                .map(
                  (m) =>
                    m.text +
                    "  ·  " +
                    m.author +
                    " · " +
                    m.created.slice(0, 10),
                )
                .join("\n\n")
            : "No matching memories available to this bot.",
        },
      ]);
      return;
    }
    if (included) replay(note, [], false, look.color);
    notifyDrop("");
    const controller = new AbortController();
    pending.current = controller;
    const current: Turn = {
      q,
      scope,
      direct: lookup,
      model: lookup ? "On device" : model,
      attachments: lookup ? [] : attached,
    };
    const history: Turn[] = [];
    for (const t of turns.slice(-4).reverse()) {
      if (
        t.direct ||
        t.recalled ||
        (t.scope ?? "default:") !== scope ||
        t.contextPaths?.some((path) => !allowed(path)) ||
        turnNotes(t).some((path) => !allowed(path)) ||
        t.error ||
        !t.answer ||
        t.model !== model ||
        JSON.stringify(turnNotes(t)) !== JSON.stringify(attached)
      )
        break;
      history.unshift(t);
    }
    setDraft("");
    configure(false);
    animate("thinking");
    setTurns([...turns, current]);
    if (!lookup) editor.current?.focus();
    const timeout = setTimeout(() => controller.abort(), 300000);
    let result: Turn;
    try {
      function trace(step: Step) {
        if (pending.current !== controller) return;
        if (step.nodes?.length) {
          const paths = new Map<string, string[]>();
          for (const n of step.nodes)
            paths.set(n.path, [...(paths.get(n.via) || []), n.path]);
          replay(
            step.nodes[0].path,
            [...paths.values()].slice(1),
            false,
            look.color,
          );
        }
        current.chain = [...(current.chain || []), step];
        setTurns([...turns, { ...current }]);
      }
      const command = lookup ? undefined : editCommand(q, attached);
      if (!command && !lookup && attached.length)
        trace({ label: "Read attachments", paths: attached });
      if (claude && !lookup && !command) {
        // Claude searches, reads and edits notes itself on the server.
        await cloudSync?.();
        controller.signal.throwIfAborted();
        const messages: ChatMessage[] = [
          ...history.flatMap((t) => [
            { role: "user" as const, content: t.q },
            { role: "assistant" as const, content: t.answer! },
          ]),
          { role: "user", content: q },
        ];
        let text = "",
          failure = "";
        const edits = new Set<string>();
        await askCloud(
          { messages, note, attachments: attached },
          (e) => {
            if (pending.current !== controller) return;
            if (e.type === "text") setStream((text += e.text));
            else if (e.type === "tool")
              trace({
                label:
                  e.name === "search_notes"
                    ? "Search notes"
                    : e.name === "read_note"
                      ? "Read note"
                      : e.name === "list_notes"
                        ? "List notes"
                        : "Edit note",
                detail: e.query || e.path,
                paths: e.path && e.name === "read_note" ? [e.path] : undefined,
              });
            else if (e.type === "edit") edits.add(e.path);
            else if (e.type === "error") failure = e.message;
          },
          controller.signal,
        );
        if (edits.size) {
          current.edits = [...edits].map((path) => ({
            path,
            status: "Edited" as const,
          }));
          void cloudSync?.();
        }
        if (failure && !text) throw Error(failure);
        if (failure) text += "\n\n" + failure;
        trace({ label: "Result ready" });
        result = { ...current, answer: text || "Done." };
      } else {
        const reader = lookup
          ? vaultReader(vault, allowed, q, [], note, trace)
          : undefined;
        let answer =
          command ||
          reader?.direct() ||
          reader?.localGraph ||
          (lookup ? "No result." : unavailable);
        if (reader) current.vaultSources = [...reader.used];
        current.contextPaths = [
          ...new Set([
            ...attached,
            ...(current.vaultSources || []),
            ...history.flatMap((t) => t.contextPaths || []),
          ]),
        ];
        const shared = reader?.excerpts ?? new Map<string, string[]>();
        attached.forEach((path, i) =>
          shared.set(path, [parts.excerpts[i], ...(shared.get(path) || [])]),
        );
        const changes = lookup ? undefined : parseEdits(answer, vault, shared);
        if (changes) {
          if (!bots.current() || latestVault.current !== vault)
            throw Error(
              "The vault or bot changed. Ask again to edit the latest notes.",
            );
          const done = changes.map((item) =>
            allowed(item.path)
              ? applyNoteEdit(item, applyEdit)
              : {
                  ...item,
                  status:
                    "Couldn’t edit. The note changed or has unsaved changes." as const,
                },
          );
          current.edits = done.map(({ path, status }) => ({ path, status }));
          const paths = done
            .filter((d) => d.status === "Edited")
            .map((d) => d.path);
          answer = done.some((d) => d.status === "Edited")
            ? "Edited " +
              paths.join(", ") +
              "." +
              (paths.length < done.length
                ? " Some edits couldn’t be made."
                : "")
            : "Couldn’t make the edit. The note changed or has unsaved changes. Ask again.";
        }
        trace({ label: "Result ready" });
        result = { ...current, answer };
      }
    } catch (error) {
      result = {
        ...current,
        error: true,
        answer: controller.signal.aborted
          ? "Stopped."
          : error instanceof Error && !(error instanceof TypeError)
            ? error.message
            : "Couldn’t reach Claude. Check your connection.",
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
    <BlobContext.Provider
      value={{
        look,
        change: (next) => {
          if (!bot) return;
          if (botId === "default") globalLook.change(next);
          else bots.put({ ...bot, look: next });
        },
      }}
    >
      <section
        className={"slate-chat" + (dragging ? " sc-dragging" : "")}
        onDragOver={noteDrag}
        onDrop={(e) => noteDrag(e, true)}
        onDragLeave={(e) => {
          if (
            !(e.relatedTarget instanceof Node) ||
            !e.currentTarget.contains(e.relatedTarget)
          )
            setDragging(false);
        }}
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
          <SwitchBot
            bots={bots}
            bot={bot}
            look={globalLook.look}
            choose={chooseBot}
            disabled={thinking}
          />
          <i />
          {move}
          {!webChat && <TaskHandoff />}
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
              creatingSet(false);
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
        {bots.error && <small role="alert">{bots.error}</small>}
        {book.problem && <small role="alert">{book.problem}</small>}
        {showHistory ? (
          <ChatHistory
            active={threadId}
            items={book.items().map((t) => {
              const p = bots.list.find((b) => b.id === t.botId);
              const label = p ? botLabel(p, globalLook.look) : "Deleted bot";
              return {
                ...t,
                searchText: label + " " + t.searchText,
                preview:
                  t.botId === "default" ? t.preview : label + " · " + t.preview,
              };
            })}
            select={openThread}
            rename={book.rename}
            remove={forgetChat}
            create={create}
          />
        ) : settings ? (
          <div className="sc-settings">
            <h3>Chat settings</h3>
            <div className="km-chat">
              <button onClick={() => onMemory({})}>Manage memory</button>
              <p>
                Use /graph for links and backlinks, /read Note for text, or
                /search topic. Use /recall topic for local memories.
              </p>
            </div>
            {bot && (
              <>
                <BotSettings
                  key={botId + String(creating)}
                  bot={bot}
                  bots={bots}
                  v={vault}
                  fallback={globalLook.look}
                  look={look}
                  choose={chooseBot}
                  initial={creating}
                />
                <details>
                  <summary>Customise blob</summary>
                  <BlobSettings
                    key={botId}
                    hideName={botId !== "default" || !!bot.name}
                  />
                </details>
              </>
            )}
            {claude ? (
              <p>
                Claude (Opus 5.6) searches, reads and edits your synced notes on
                the server, so it always sees the whole vault. Edits apply
                directly and sync to your devices; earlier versions stay in File
                recovery. Bot exclusions don’t apply to Claude. Limits and spend
                are in Settings → Usage &amp; limits.
              </p>
            ) : (
              <p>{unavailable}</p>
            )}
            <p>
              Drag notes from tabs or Files into chat. Use /append text or
              /replace old =&gt; new on attached notes, even without Claude.
            </p>
            <p>
              Chat history and drafts stay on this device for this vault.
              Replies may include note text. Delete conversations in Chat
              history.
            </p>
            {valid && (
              <Button
                variant="outline"
                onClick={() => {
                  configure(false);
                  onStudy();
                }}
              >
                <GraduationCap />
                Study with this bot
              </Button>
            )}
            <Button variant="outline" onClick={() => configure(false)}>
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
                    {claude
                      ? "Ask about your notes, or ask Claude to change them."
                      : unavailable}
                  </p>
                  <div className="km-quick">
                    {note && (
                      <>
                        {suggestions.slice(0, 2).map(({ Icon, text }, i) => (
                          <button
                            aria-label={text}
                            key={text}
                            onClick={() => {
                              if (!included) addNotes([note]);
                              setDraft(text);
                              editor.current?.focus();
                            }}
                          >
                            <Icon />
                            {i ? "Open tasks" : "Summarise"}
                          </button>
                        ))}
                        <button onClick={() => send("/read")}>
                          <FileText />
                          Read note
                        </button>
                        <button onClick={() => send("/graph")}>
                          <Network />
                          Explore links
                        </button>
                      </>
                    )}
                    <button onClick={() => onMemory({})}>
                      <Library />
                      Memory
                    </button>
                    <button onClick={onStudy}>
                      <GraduationCap />
                      Study
                    </button>
                  </div>
                  {note && content && (
                    <div className="sc-suggestions">
                      {valid && (
                        <Button variant="ghost" size="sm" onClick={onStudy}>
                          <GraduationCap />
                          Study with this bot
                        </Button>
                      )}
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
                            if (!included) addNotes([note]);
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
                        {turnNotes(turn).map((path) => (
                          <small key={path}>
                            <FileText />
                            <span>{path}</span>
                          </small>
                        ))}
                        {turn.q}
                      </div>
                      <div className="sc-response">
                        <Sparkles />
                        <span>{turn.model || "Fillament"}</span>
                        <i />
                        {turn.answer && !turn.error && (
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label="Copy reply"
                            title="Copy reply"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(
                                  turn.answer!,
                                );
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
                      {!!turn.chain?.length && (
                        <RequestChain
                          steps={turn.chain}
                          color={look.color}
                          live={fresh.current.has(turns.indexOf(turn))}
                          busy={!turn.answer}
                        />
                      )}
                      <div className="sc-answer">
                        {turn.answer ||
                          stream ||
                          (turn.chain?.length ? "" : "Thinking…")}
                      </div>
                      {!!turn.citations?.length && (
                        <details className="sc-verified">
                          <summary>
                            Matched quotes ({turn.citations.length})
                          </summary>
                          {turn.citations.map((c, i) => (
                            <div key={i}>
                              <button
                                type="button"
                                className="sc-cite"
                                disabled={!canSee(c.path)}
                                title="Open source"
                                onClick={() => openSource(c.path)}
                              >
                                [{i + 1}]{" "}
                                {memoryPath(c.path) ? "Agent memory" : c.path}
                              </button>
                              {canSee(c.path) &&
                                !vault[c.path]
                                  .replace(/\s+/g, " ")
                                  .includes(c.quote) && (
                                  <small>
                                    Source changed since this answer
                                  </small>
                                )}
                              <blockquote>{c.quote}</blockquote>
                            </div>
                          ))}
                        </details>
                      )}
                      {!!turn.recalled?.length && (
                        <details className="sc-sources">
                          <summary>
                            Memory sources ({turn.recalled.length})
                          </summary>
                          {turn.recalled.map((p) => (
                            <div key={p}>
                              {records.find((m) => pathFor(m) === p)?.source ||
                                p}
                            </div>
                          ))}
                        </details>
                      )}
                      {turn.answer && !turn.error && !turn.recalled && (
                        <button
                          className="km-save"
                          onClick={() =>
                            onMemory({
                              text: turn.answer!.slice(0, 4000),
                              author: (nickname || "Fillament bot").slice(
                                0,
                                90,
                              ),
                              source: (
                                "Chat · " + (turn.model || "On device")
                              ).slice(0, 260),
                              links: (turn.contextPaths || [])
                                .filter(
                                  (k) => !memoryPath(k) && k.endsWith(".md"),
                                )
                                .slice(0, 16),
                            })
                          }
                        >
                          Save to memory
                        </button>
                      )}
                      {!!turn.vaultSources?.length && (
                        <details className="sc-sources">
                          <summary>
                            Vault sources ({turn.vaultSources.length})
                          </summary>
                          {turn.vaultSources.map((path) => (
                            <div key={path}>{path}</div>
                          ))}
                        </details>
                      )}
                      {turn.edits?.map((item) => (
                        <div className="sc-edit" key={item.path}>
                          <button
                            type="button"
                            className="sc-cite"
                            disabled={!canSee(item.path)}
                            onClick={() => openSource(item.path)}
                          >
                            <PenLine /> {item.path}
                          </button>
                          <span role="status">{item.status}</span>
                        </div>
                      ))}
                      {turn.paths &&
                        turn.note &&
                        (turn.scope ?? "default:") === scope &&
                        turn.paths.every((path) => path.every(allowed)) &&
                        allowed(turn.note) && (
                          <div className="graph-actions">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                bots.current() &&
                                replay(
                                  turn.note!,
                                  turn.paths!,
                                  true,
                                  look.color,
                                )
                              }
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
                                      [i]:
                                        bots.current() &&
                                        connect(turn.note!, end, look.color)
                                          ? "Link added"
                                          : "Unable to link these notes",
                                    });
                                }}
                              >
                                {linkResults[i] ||
                                  "Link to " +
                                    title(
                                      turn.paths.find(
                                        (p) => p.length === 3,
                                      )![2],
                                    )}
                              </Button>
                            )}
                          </div>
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
              {!bot ? (
                <small className="kb-notice" role="status">
                  Bot unavailable. Switch bots to start a new chat.
                </small>
              ) : activeNote && !note ? (
                <small className="kb-notice" role="status">
                  Current note excluded by this bot
                </small>
              ) : null}
              {dropNotice && <small role="status">{dropNotice}</small>}
              <div className="sc-composer">
                {!!attached.length && (
                  <div className="sc-files">
                    {attached.map((path) => (
                      <Button
                        key={path}
                        variant="ghost"
                        size="xs"
                        className="sc-file"
                        title={path}
                        aria-label={
                          attached.length === 1
                            ? "Detach note"
                            : "Detach " + path
                        }
                        onClick={() => {
                          attach(attached.filter((p) => p !== path));
                          notifyDrop("");
                        }}
                      >
                        <FileText />
                        <span>
                          {path.replace(/\.md$/i, "")}
                          {vault[path].length > parts.size ? " · excerpt" : ""}
                        </span>
                        <X />
                      </Button>
                    ))}
                  </div>
                )}
                <textarea
                  ref={editor}
                  aria-label={"Message " + (nickname || "Fillament")}
                  rows={2}
                  maxLength={4000}
                  placeholder={
                    !claude
                      ? "Use /read, /search, /append or /replace…"
                      : attached.length
                        ? attached.length === 1
                          ? "Ask about this note…"
                          : "Ask about these notes…"
                        : "Ask " + (nickname || "Fillament") + "…"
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
                  {!included && note && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Attach current note"
                      title={"Attach " + name}
                      onClick={() => addNotes([note])}
                    >
                      <FileText />
                    </Button>
                  )}
                  <>
                    <i />
                    <Button
                      className="sc-send"
                      size="icon-sm"
                      aria-label={thinking ? "Stop generating" : "Send message"}
                      disabled={
                        !thinking &&
                        (!draft.trim() ||
                          (!valid && !draft.trim().startsWith("/")))
                      }
                      onClick={() => (thinking ? stop() : void send(draft))}
                    >
                      {thinking ? <Square fill="currentColor" /> : <ArrowUp />}
                    </Button>
                  </>
                </div>
              </div>
              <small>
                {!claude
                  ? "Claude needs your synced notes"
                  : usage
                    ? "Claude · $" +
                      usage.ai.usd.toFixed(2) +
                      " of $" +
                      usage.ai.budgetUsd.toFixed(2) +
                      " this month"
                    : "Claude · Edits apply directly"}
              </small>
            </div>
          </>
        )}
      </section>
    </BlobContext.Provider>
  );
}
