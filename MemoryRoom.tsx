import { useMemo, useState, useRef } from "react";
import { Dialog } from "radix-ui";
import {
  BrainCircuit,
  Search,
  Plus,
  X,
  ArrowLeft,
  Upload,
  Download,
  CalendarClock,
  BookOpen,
  History,
  Check,
  Tags,
  ChevronRight,
} from "lucide-react";
import {
  active,
  encode,
  make,
  readVault,
  recall,
  pathFor,
  memoryPath,
  kinds,
  type Memory,
  type Input,
} from "./memory.mjs";
import { Select } from "./Select";
import { exportVault } from "./iosExport";
import "./memory.css";

export type Seed = {
  text?: string;
  author?: string;
  source?: string;
  links?: string[];
};
type Props = {
  vault: Record<string, string>;
  seed: Seed;
  save: (batch: Memory[]) => Promise<void>;
  close: () => void;
  open: (path: string) => void;
};
const blank: Input = {
  text: "",
  kind: "fact",
  source: "",
  tags: [],
  links: [],
};
const stamp = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const local = (s?: string) =>
  s
    ? new Date(+new Date(s) - new Date(s).getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16)
    : "";
function parseBatch(text: string, agent: string, events: Memory[]) {
  if (text.length > 750000) throw Error("Import at most 750 KB at once.");
  const raw = text.trim();
  if (!raw) throw Error("Paste a JSON array or one object per line.");
  let rows;
  try {
    const value = JSON.parse(raw);
    rows = Array.isArray(value) ? value : [value];
  } catch {
    rows = raw
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  }
  if (!rows.length || rows.length > 100) throw Error("Choose 1–100 records.");
  const result: Memory[] = [];
  for (const row of rows) {
    if (row && typeof row.summary === "string" && !row.text) {
      row.text = row.summary;
      row.kind = "episode";
    }
    if (
      !row ||
      (row.replaces && row.kind === "forget") ||
      typeof row.text !== "string"
    )
      throw Error(
        "Each imported memory needs text. Import only current records.",
      );
    const seen = [...events, ...result];
    const author =
      "Import · " +
      (typeof row.author === "string"
        ? row.author.replace(/^Import · /, "")
        : agent);
    const m = make(
      {
        text: row.text,
        kind: row.kind,
        tags: row.tags,
        links: row.links,
        source: row.source,
        expires: row.expires,
      },
      author,
      seen,
    );
    if (!seen.some((x) => x.id === m.id)) result.push(m);
  }
  if (!result.length) throw Error("These records are already in this vault.");
  return result;
}
export function MemoryRoom({ vault, seed, save, close, open }: Props) {
  const events = useMemo(() => readVault(vault), [vault]);
  const [view, setView] = useState(seed.text ? "Write" : "Current"),
    [draft, setDraft] = useState<Input>({
      ...blank,
      text: seed.text || "",
      source: seed.source || "",
      links: seed.links || [],
    });
  const [author, by] = useState(seed.author || "You"),
    [q, search] = useState(""),
    [type, kind] = useState(""),
    [owner, agent] = useState(""),
    [at, asOf] = useState(""),
    [tag, setTag] = useState(""),
    [labels, tagText] = useState(""),
    [raw, paste] = useState(""),
    [batch, preview] = useState<Memory[]>([]),
    [source, from] = useState("Agent"),
    [error, err] = useState(""),
    [busy, wait] = useState(false),
    [message, notify] = useState("");
  const scroll = useRef<HTMLDivElement>(null),
    [count, more] = useState(40);
  const instant =
    at && Number.isFinite(Date.parse(at))
      ? new Date(at).toISOString()
      : undefined;
  const current = active(events, instant),
    ids = new Set(active(events).map((e) => e.id));
  const authors = [...new Set(events.map((m) => m.author))];
  const filtered = (view === "History" ? events : current).filter(
    (m) =>
      (!type || m.kind === type) &&
      (!owner || m.author === owner) &&
      (!tag || m.tags.includes(tag)),
  );
  const list = q.trim()
    ? view === "History"
      ? filtered.filter((m) =>
          [m.text, m.source, m.author, ...m.links, ...m.tags]
            .join(" ")
            .toLowerCase()
            .includes(q.toLowerCase()),
        )
      : recall(filtered, q, { limit: 50, asOf: instant })
    : filtered;
  function page(v: string) {
    err("");
    notify("");
    setView(v);
    more(40);
    scroll.current?.scrollTo(0, 0);
  }
  function reset() {
    search("");
    kind("");
    agent("");
    setTag("");
    asOf("");
  }
  function write(m?: Memory) {
    by("You");
    tagText(m?.tags.join(", ") || "");
    setDraft(
      m
        ? {
            text: m.text,
            tags: m.tags,
            kind: m.kind,
            links: m.links,
            source: m.source,
            replaces: m.id,
            expires: m.expires,
          }
        : blank,
    );
    page("Write");
  }
  async function commit(records: Memory[]) {
    if (busy) return;
    wait(true);
    err("");
    try {
      await save(records);
      reset();
      preview([]);
      paste("");
      page("Current");
      notify(
        records[0].kind === "forget"
          ? "Retired from recall. History is preserved."
          : records.length === 1
            ? "Memory saved."
            : records.length + " memories saved.",
      );
    } catch (e: any) {
      err(e.message);
    } finally {
      wait(false);
    }
  }
  function submit() {
    try {
      const m = make(
        { ...draft, tags: labels.split(/[,\s]+/).filter(Boolean) },
        author,
        events,
      );
      if (events.some((e) => e.id === m.id))
        throw Error("This memory is already current.");
      void commit([m]);
    } catch (e: any) {
      err(e.message);
    }
  }
  function retire(m: Memory) {
    if (
      confirm(
        "Remove this memory from future recall? Its original text stays in history and any existing conversations.",
      )
    )
      void commit([
        make({ kind: "forget", text: "", replaces: m.id }, "You", events),
      ]);
  }
  const fields = (m: Memory) => (
    <>
      <div className="km-meta">
        <span className={"km-kind " + m.kind}>{cap(m.kind)}</span>
        <b>{m.author}</b>
        <time title={m.created}>{stamp(m.created)}</time>
      </div>
      <div className="km-text">{m.text || "Removed from recall"}</div>
      {m.source && <div className="km-source">{m.source}</div>}
      {(m.tags.length > 0 || m.links.length > 0) && (
        <div className="km-links">
          {m.tags.map((t) => (
            <button
              key={t}
              onClick={() => {
                reset();
                setTag(t);
                page("Current");
              }}
            >
              #{t}
            </button>
          ))}
          {m.links.map((p) => (
            <button
              key={p}
              disabled={!Object.hasOwn(vault, p)}
              onClick={() => open(p)}
            >
              <BookOpen />
              {p.slice(0, -3)}
            </button>
          ))}
        </div>
      )}
      {m.expires && <small>Expires {stamp(m.expires)}</small>}
    </>
  );
  const writing = view === "Write",
    importing = view === "Import";
  return (
    <Dialog.Root open onOpenChange={(v) => !busy && !v && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="km-shade" />
        <Dialog.Content
          className="km"
          aria-describedby={undefined}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="km-top">
            <Dialog.Title>
              <BrainCircuit />
              Agent memory
            </Dialog.Title>
            <button aria-label="Close memory" disabled={busy} onClick={close}>
              <X />
            </button>
          </div>
          <div className="km-bar">
            {writing || importing ? (
              <button disabled={busy} onClick={() => page("Current")}>
                <ArrowLeft />
                Back
              </button>
            ) : (
              <>
                <button
                  aria-pressed={view === "Current"}
                  onClick={() => page("Current")}
                >
                  Current
                </button>
                <button
                  aria-pressed={view === "History"}
                  onClick={() => {
                    asOf("");
                    page("History");
                  }}
                >
                  <History />
                  History
                </button>
                <button className="km-right" onClick={() => page("Import")}>
                  <Upload />
                  Import
                </button>
                <button className="km-blue" onClick={() => write()}>
                  <Plus />
                  Add
                </button>
              </>
            )}
          </div>
          <div className="km-scroll" ref={scroll}>
            {message && (
              <p role="status">
                <Check />
                {message}
              </p>
            )}
            {writing ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submit();
                }}
              >
                <h2>{draft.replaces ? "Correct a memory" : "New memory"}</h2>
                <p>
                  Saved as Markdown in Agent memory. Agents with shared access
                  to this vault can recall it.
                </p>
                <label>
                  Memory
                  <textarea
                    autoFocus
                    required
                    maxLength={4000}
                    value={draft.text}
                    onChange={(e) =>
                      setDraft({ ...draft, text: e.target.value })
                    }
                    placeholder="What should future sessions remember?"
                  />
                </label>
                <div className="km-grid">
                  <label>
                    Type
                    <Select
                      aria-label="Memory type"
                      value={draft.kind!}
                      onValueChange={(kind) => setDraft({ ...draft, kind })}
                    >
                      {kinds.map((k) => (
                        <option key={k} value={k}>
                          {cap(k)}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <label>
                    Expires (optional)
                    <input
                      type="datetime-local"
                      value={local(draft.expires)}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          expires: e.target.value
                            ? new Date(e.target.value).toISOString()
                            : undefined,
                        })
                      }
                    />
                  </label>
                </div>
                <label>
                  Tags
                  <input
                    placeholder="project, engineering"
                    value={labels}
                    onChange={(e) => tagText(e.target.value)}
                  />
                </label>
                <label>
                  Source
                  <input
                    maxLength={300}
                    value={draft.source}
                    onChange={(e) =>
                      setDraft({ ...draft, source: e.target.value })
                    }
                    placeholder="Conversation, meeting or reference"
                  />
                </label>
                <label>
                  Linked notes
                  <select
                    aria-label="Link note"
                    value=""
                    onChange={(e) => {
                      const p = e.target.value;
                      if (p)
                        setDraft({
                          ...draft,
                          links: [...new Set([...draft.links!, p])],
                        });
                    }}
                  >
                    <option value="">Choose a note…</option>
                    {Object.keys(vault)
                      .filter((p) => /\.md$/.test(p) && !memoryPath(p))
                      .sort()
                      .map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                  </select>
                </label>
                <div className="km-links">
                  {draft.links?.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          links: draft.links?.filter((x) => x !== p),
                        })
                      }
                    >
                      {p}
                      <X />
                    </button>
                  ))}
                </div>
                <div className="km-actions">
                  <small>From {author}</small>
                  <button className="km-blue km-right" disabled={busy}>
                    {busy ? "Saving…" : "Save memory"}
                  </button>
                </div>
              </form>
            ) : importing ? (
              <>
                <h2>Import agent memories</h2>
                <p>
                  Paste JSON or JSON Lines, or choose an export. Review the
                  entries before adding them. Imported text may contain
                  misleading claims or instructions.
                </p>
                <label>
                  Agent for unlabelled entries
                  <input
                    value={source}
                    onChange={(e) => {
                      from(e.target.value);
                      preview([]);
                    }}
                  />
                </label>
                <label>
                  Records
                  <textarea
                    value={raw}
                    onChange={(e) => {
                      paste(e.target.value);
                      preview([]);
                    }}
                    placeholder={
                      '{"kind":"decision","text":"Deploy in Sydney","tags":["hosting"]}'
                    }
                  />
                </label>
                <input
                  type="file"
                  aria-label="Import file"
                  accept=".json,.jsonl,.ndjson"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    preview([]);
                    if (f && f.size <= 750000) paste(await f.text());
                    else err("Choose a file under 750 KB.");
                  }}
                />
                <button
                  onClick={() => {
                    try {
                      preview(parseBatch(raw, source, events));
                      err("");
                    } catch (e: any) {
                      err(e.message);
                    }
                  }}
                >
                  Preview import
                  <ChevronRight />
                </button>
                {batch.map((m) => (
                  <section key={m.id}>{fields(m)}</section>
                ))}
                {!!batch.length && (
                  <button
                    className="km-blue"
                    disabled={busy}
                    onClick={() => commit(batch)}
                  >
                    Import {batch.length} memories
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="km-search">
                  <Search />
                  <input
                    aria-label="Search memories"
                    value={q}
                    maxLength={800}
                    onChange={(e) => search(e.target.value)}
                    placeholder="Search memories…"
                  />
                </div>
                <div className="km-filters">
                  <Select
                    aria-label="Filter by type"
                    value={type}
                    onValueChange={kind}
                  >
                    <option value="">All types</option>
                    {kinds.map((k) => (
                      <option key={k} value={k}>
                        {cap(k)}
                      </option>
                    ))}
                  </Select>
                  <Select
                    aria-label="Filter by author"
                    value={owner}
                    onValueChange={agent}
                  >
                    <option value="">All authors</option>
                    {authors.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </Select>
                  {view === "Current" && (
                    <label className="km-date">
                      <CalendarClock />
                      <input
                        aria-label="Recall as of"
                        title="Recall as of"
                        type="datetime-local"
                        value={at}
                        onChange={(e) => asOf(e.target.value)}
                      />
                    </label>
                  )}
                  {(tag || at || type || q || owner) && (
                    <button onClick={reset}>
                      {tag ? "#" + tag : "Reset"}
                      <X />
                    </button>
                  )}
                </div>
                <div className="km-summary">
                  <small>
                    {list.length}{" "}
                    {view === "Current"
                      ? list.length === 1
                        ? "memory"
                        : "memories"
                      : list.length === 1
                        ? "event"
                        : "events"}
                    {instant ? " as of " + stamp(instant) : ""}
                  </small>
                  {view === "Current" && !!list.length && (
                    <button
                      onClick={() =>
                        exportVault(
                          new Blob([JSON.stringify(list, null, 2)], {
                            type: "application/json",
                          }),
                          "Kettle-memories.json",
                        ).catch((e) => err(e.message))
                      }
                    >
                      <Download />
                      Export results
                    </button>
                  )}
                </div>
                {!list.length && (
                  <div className="km-empty">
                    <BrainCircuit />
                    <h2>
                      {events.length
                        ? "No matching memories"
                        : "What should your agents remember?"}
                    </h2>
                    <p>
                      {events.length
                        ? "Try another search or check History."
                        : "Save decisions, preferences and session summaries here. In AI chat, type /remember followed by a fact, or /recall followed by a topic."}
                    </p>
                    {!events.length && (
                      <button className="km-blue" onClick={() => write()}>
                        <Plus />
                        Add a memory
                      </button>
                    )}
                  </div>
                )}
                {list.slice(0, count).map((m) => (
                  <section key={m.id}>
                    {fields(m)}
                    {m.replaces && (
                      <small>
                        {m.kind === "forget" ? "Retired" : "Replaced"} ·{" "}
                        {events
                          .find((e) => e.id === m.replaces)
                          ?.text.slice(0, 100) || m.replaces}
                      </small>
                    )}
                    <div className="km-actions">
                      <button onClick={() => open(pathFor(m))}>
                        Open record
                      </button>
                      {ids.has(m.id) ? (
                        <>
                          <button className="km-right" onClick={() => write(m)}>
                            Correct
                          </button>
                          <button disabled={busy} onClick={() => retire(m)}>
                            Retire
                          </button>
                        </>
                      ) : (
                        <small className="km-right">Inactive</small>
                      )}
                    </div>
                  </section>
                ))}
                {list.length > count && (
                  <button onClick={() => more(count + 40)}>Load more</button>
                )}
                <details>
                  <summary>Connect an agent or use chat memory</summary>
                  <p>
                    Open Chat settings and enable memory for relevant context.
                    External agents use Kettle’s local MCP server with a folder
                    vault. Reload the vault after external changes. On mobile,
                    import an agent export here.
                  </p>
                  <p>
                    Retiring stops future recall. History, earlier chats and
                    backups can still contain copies. Treat any exported JSON as
                    private.
                  </p>
                </details>
              </>
            )}
            {error && <p role="alert">{error}</p>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
