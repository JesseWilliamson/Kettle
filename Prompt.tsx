import { preferences as scopedStorage } from "./account";
import { useState, useMemo, useRef } from "react";
import {
  Search,
  SquareTerminal,
  Bookmark,
  Brush,
  FilePlus,
  FileText,
  Trash2,
  Settings2,
  Keyboard,
  LayoutGrid,
  PanelsTopLeft,
  History,
  Download,
  Pin,
  Copy,
  Link,
  Network,
  PanelLeft,
  PanelRight,
  X,
  Plus,
  Folders,
  NotebookTabs,
  CalendarDays,
  ScanSearch,
  ArrowUp,
  ArrowDown,
  CornerDownLeft,
  File,
  ChevronRight,
  type LucideIcon,
} from "lucide-react";
import { Button } from "./ui/button";
import { fuzzy } from "./Notes";
import "./prompt.css";

type Modifiers = Pick<
  MouseEvent,
  "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "button"
>;
export type PromptItem = [string, (event: Modifiers) => void, string?];
const mac = /Mac|iPad|iPhone/.test(navigator.platform);
const historyKey = "slate.recent-commands";
function readHistory(): string[] {
  try {
    const values = JSON.parse(scopedStorage.getItem(historyKey) || "[]");
    if (Array.isArray(values))
      return values.filter((v) => typeof v === "string").slice(0, 100);
  } catch {}
  return [];
}
function highlight(value: string, query: string) {
  if (!query) return value;
  const normalize = (s: string) =>
    s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const name = normalize(value),
    term = normalize(query);
  const start = name.indexOf(term);
  if (start >= 0)
    return (
      <>
        {value.slice(0, start)}
        <b>{value.slice(start, start + term.length)}</b>
        {value.slice(start + term.length)}
      </>
    );
  let pos = 0;
  const parts = [];
  for (const c of term) {
    if (c === " ") continue;
    const next = name.indexOf(c, pos);
    if (next < 0) return value;
    parts.push(value.slice(pos, next), <b key={next}>{value[next]}</b>);
    pos = next + 1;
  }
  return [...parts, value.slice(pos)];
}

const commandIcons: [RegExp, LucideIcon][] = [
  [/bookmark/i, Bookmark],
  [/theme|appearance/i, Brush],
  [/copy path|link/i, Link],
  [/base/i, LayoutGrid],
  [/canvas/i, PanelsTopLeft],
  [/hotkey|binding/i, Keyboard],
  [/graph/i, Network],
  [/recovery|reopen/i, History],
  [/copy|duplicate/i, Copy],
  [/export|download/i, Download],
  [/settings|plugin/i, Settings2],
  [/delete/i, Trash2],
  [/left sidebar/i, PanelLeft],
  [/right sidebar/i, PanelRight],
  [/vault|folder/i, Folders],
  [/daily note/i, CalendarDays],
  [/new note|create .*note/i, FilePlus],
  [/tab/i, NotebookTabs],
  [/search|find/i, Search],
  [/new/i, Plus],
  [/note/i, FileText],
];
function SuggestionIcon({
  name,
  mode,
  pinned,
  recent,
  path,
}: {
  name: string;
  mode: string;
  pinned: boolean;
  recent: boolean;
  path?: string;
}) {
  const Icon =
    mode === "Commands"
      ? pinned
        ? Pin
        : recent
          ? History
          : commandIcons.find(([match]) => match.test(name))?.[1] ||
            ChevronRight
      : mode === "Templates"
        ? Copy
        : path === "Unresolved link"
          ? File
          : FileText;
  return <Icon className="suggestion-icon" aria-hidden />;
}
function PromptHints({
  notes,
  commands,
}: {
  notes: boolean;
  commands: boolean;
}) {
  return (
    <div className="prompt-instructions" aria-hidden>
      <span>
        <kbd>
          <ArrowUp />
        </kbd>
        <kbd>
          <ArrowDown />
        </kbd>{" "}
        Navigate
      </span>
      {notes ? (
        <>
          <span>
            <kbd>{mac ? "⌘" : "Ctrl"} ↵</kbd> New tab
          </span>
          <span>
            <kbd>{mac ? "⌘ ⌥" : "Ctrl Alt"} ↵</kbd> Split right
          </span>
          <span>
            <kbd>Shift ↵</kbd> Create
          </span>
        </>
      ) : (
        <>
          <span>
            <kbd>
              <CornerDownLeft />
            </kbd>{" "}
            {commands ? "Run command" : "Insert"}
          </span>
          <span>
            <kbd>Esc</kbd> Close
          </span>
        </>
      )}
    </div>
  );
}
export function Prompt({
  mode,
  items,
  query,
  setQuery,
  shortcut,
  pinned,
  close,
  create,
}: {
  mode: string;
  items: PromptItem[];
  query: string;
  setQuery: (s: string) => void;
  pinned: string[];
  shortcut: (s: string) => string | undefined;
  close: () => void;
  create: (s: string, tab: boolean) => void;
}) {
  const commands = mode === "Commands",
    notes = mode === "Open note";
  const [index, select] = useState(0);
  const [recent] = useState(readHistory);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const term = query.trim();
  const { matches, total } = useMemo(() => {
    const order = new Map(
      Array.from(new Set([...pinned, ...recent])).map((name, i) => [name, i]),
    );
    const results = items
      .map((item) => {
        const [name, , path] = item;
        const score = term
          ? Math.max(
              fuzzy(term, name),
              notes && path ? fuzzy(term, path + name) - 50 : -Infinity,
            )
          : 0;
        return { item, score, rank: order.get(name) ?? Infinity };
      })
      .filter((row) => Number.isFinite(row.score))
      .sort(
        (a, b) =>
          b.score - a.score ||
          (commands
            ? a.rank - b.rank ||
              a.item[0].localeCompare(b.item[0], undefined, {
                numeric: true,
                sensitivity: "base",
              })
            : 0),
      );
    return { matches: results.slice(0, 100), total: results.length };
  }, [items, term, commands, notes, recent, pinned]);
  function update(value: string) {
    setQuery(value);
    select(0);
    if (list.current) list.current.scrollTop = 0;
  }
  function choose(
    i: number,
    event: React.KeyboardEvent | React.MouseEvent,
    forceCreate = false,
  ) {
    const { ctrlKey, metaKey, altKey, shiftKey } = event;
    const button = "button" in event ? event.button : 0;
    const row = matches[i];
    if (notes && (forceCreate || !row)) {
      if (term) create(term, ctrlKey || metaKey || button === 1);
      return;
    }
    if (!row) return;
    const [name, run] = row.item;
    if (commands) {
      try {
        scopedStorage.setItem(
          historyKey,
          JSON.stringify(
            [name, ...recent.filter((n) => n !== name)].slice(0, 100),
          ),
        );
      } catch {}
    }
    close();
    setTimeout(() => run({ ctrlKey, metaKey, altKey, shiftKey, button }), 0);
  }
  function keyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      choose(index, e, notes && e.shiftKey);
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      return;
    }
    const count = matches.length;
    if (!count || !list.current) return;
    const key = e.key.toLowerCase();
    const rows = list.current.children;
    let next = index;
    if (
      e.ctrlKey &&
      !e.altKey &&
      !e.metaKey &&
      !e.shiftKey &&
      (key === "p" || key === "n")
    )
      next += key === "p" ? -1 : 1;
    else if (e.altKey || e.ctrlKey || e.shiftKey || e.metaKey) return;
    else if (key === "arrowdown") next++;
    else if (key === "arrowup") next--;
    else if (key === "home") next = 0;
    else if (key === "end") next = count - 1;
    else if (key === "pageup" || key === "pagedown") {
      const page = Math.max(
        1,
        Math.floor(
          list.current.clientHeight / (rows[index]?.clientHeight || 32),
        ) - 1,
      );
      next = Math.max(
        0,
        Math.min(count - 1, index + (key === "pageup" ? -page : page)),
      );
    } else return;
    e.preventDefault();
    next = (next + count) % count;
    select(next);
    rows[next]?.scrollIntoView({ block: "nearest" });
  }
  const placeholder = commands
    ? "Select a command..."
    : notes
      ? "Find or create a note..."
      : "Select a template...";
  return (
    <>
      <div className="prompt-input-container">
        {commands ? <SquareTerminal aria-hidden /> : <Search aria-hidden />}
        <input
          ref={input}
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-label={placeholder}
          aria-controls="prompt-results"
          aria-activedescendant={matches[index] ? "opt" + index : undefined}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          type="text"
          className="prompt-input"
          placeholder={placeholder}
          value={query}
          onChange={(e) => update(e.target.value)}
          onKeyDown={keyDown}
        />
        <Button
          variant="ghost"
          size="icon"
          tabIndex={-1}
          className="prompt-clear"
          aria-label={query ? "Clear search" : "Close"}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (!query) return close();
            update("");
            input.current?.focus();
          }}
        >
          <X aria-hidden />
        </Button>
      </div>
      {matches.length > 0 && (
        <div className="prompt-section" aria-hidden>
          <span>
            {term
              ? "Search results"
              : commands
                ? "Commands"
                : notes
                  ? "Files"
                  : "Templates"}
          </span>
          <span>
            {matches.length}
            {total > matches.length ? "+" : ""}
          </span>
        </div>
      )}
      <div
        ref={list}
        className="results prompt-results"
        id="prompt-results"
        role="listbox"
        aria-label={mode}
      >
        {matches.map(({ item: [name, , path] }, i) => (
          <button
            type="button"
            tabIndex={-1}
            role="option"
            aria-selected={index === i}
            id={"opt" + i}
            key={name + i}
            title={commands ? shortcut(name) : undefined}
            className={
              "suggestion-item mod-complex" +
              (index === i ? " active is-selected" : "")
            }
            onMouseMove={(e) => {
              // Scrolling or opening the palette under a stationary pointer
              // can dispatch a mousemove without any physical movement.
              if (e.movementX || e.movementY) select(i);
            }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => choose(i, e)}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                choose(i, e);
              }
            }}
          >
            <SuggestionIcon
              mode={mode}
              name={name}
              path={path}
              pinned={pinned.includes(name)}
              recent={recent.includes(name)}
            />
            <div className="suggestion-content">
              <div className="suggestion-title">{highlight(name, term)}</div>
              {notes && path && (
                <div className="suggestion-note">
                  {highlight(path.replace(/\/$/, ""), term)}
                </div>
              )}
            </div>
            {commands &&
              shortcut(name)
                ?.split(" / ")
                .slice(0, 2)
                .map((k) => (
                  <kbd key={k} className="suggestion-hotkey">
                    {k}
                  </kbd>
                ))}
          </button>
        ))}
        {!matches.length && (
          <div className="suggestion-empty" role="status">
            <ScanSearch aria-hidden />
            {commands
              ? "No commands found."
              : notes
                ? "No notes found. Enter to create a new one."
                : "No results found."}
          </div>
        )}
      </div>
      <PromptHints notes={notes} commands={commands} />
    </>
  );
}
