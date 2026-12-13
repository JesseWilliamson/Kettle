import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  Check,
  History,
  MonitorSmartphone,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import "./history.css";

type Item = {
  id: string;
  title: string;
  updated: number;
  preview: string;
  count: number;
  searchText?: string;
};
type Props = {
  items: Item[];
  active: string;
  select: (id: string) => void;
  rename: (id: string, title: string) => void;
  remove: (id: string) => void;
  create: () => void;
};
type Action = { id: string; kind: "delete" | "rename" };
const time = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});
const date = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
});

export function ChatHistory({
  items,
  active,
  select,
  rename,
  remove,
  create,
}: Props) {
  const [query, setQuery] = useState("");
  const [action, setAction] = useState<Action | null>(null);
  const [draft, setDraft] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (matchMedia("(pointer:fine)").matches) search.current?.focus();
  }, []);
  const today = new Date();
  function midnight(daysAgo: number) {
    return new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - daysAgo,
    ).getTime();
  }
  const [start, yesterday, week] = [0, 1, 7].map(midnight);
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = items
    .filter((item) => {
      if (!terms.length) return true;
      const text = [item.title, item.preview, item.searchText]
        .join(" ")
        .toLocaleLowerCase();
      return terms.every((term) => text.includes(term));
    })
    .sort((a, b) => b.updated - a.updated);
  const group = (n: number) =>
    n >= start
      ? "Today"
      : n >= yesterday
        ? "Yesterday"
        : n >= week
          ? "Past week"
          : "Earlier";
  function changeQuery(value: string) {
    setQuery(value);
    setAction(null);
    if (list.current) list.current.scrollTop = 0;
  }
  function finish() {
    setAction(null);
    search.current?.focus({ preventScroll: true });
  }
  function keys(e: KeyboardEvent<HTMLDivElement>) {
    if (e.nativeEvent.isComposing) return;
    const node = e.target as HTMLElement;
    if (e.key === "Escape") {
      if (action) finish();
      else if (query) {
        changeQuery("");
        search.current?.focus();
      } else return;
    } else if (node === search.current || node.matches(".sc-history-open")) {
      if (e.key === "Enter" && node === search.current) {
        if (matches[0]) select(matches[0].id);
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const buttons = Array.from(
          list.current?.querySelectorAll<HTMLButtonElement>(
            ".sc-history-open",
          ) ?? [],
        );
        const i = buttons.findIndex((button) => button === node);
        const next =
          e.key === "ArrowDown"
            ? Math.min(i + 1, buttons.length - 1)
            : i === -1
              ? buttons.length - 1
              : i - 1;
        (buttons[next] ?? search.current)?.focus();
      } else return;
    } else return;
    e.stopPropagation();
    e.preventDefault();
  }
  return (
    <div
      className="sc-history"
      role="region"
      aria-label="Chat history"
      onKeyDown={keys}
    >
      <div className="sc-history-search">
        <Search aria-hidden />
        <input
          type="search"
          ref={search}
          aria-label="Search chats"
          placeholder="Search chats"
          value={query}
          onChange={(e) => changeQuery(e.target.value)}
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              changeQuery("");
              search.current?.focus();
            }}
          >
            <X />
          </button>
        )}
      </div>
      <div className="sc-history-list" ref={list}>
        {!matches.length && (
          <div className="sc-history-empty" role="status">
            {items.length ? <Search /> : <History />}
            <strong>
              {items.length ? "No matching chats" : "No chats yet"}
            </strong>
            {items.length ? (
              <button
                type="button"
                onClick={() => {
                  changeQuery("");
                  search.current?.focus();
                }}
              >
                Show all chats
              </button>
            ) : (
              <button type="button" onClick={create}>
                <Plus />
                Start a new chat
              </button>
            )}
          </div>
        )}
        {matches.map((item, index) => {
          const { id, updated, preview, count } = item;
          const title = item.title || "Untitled chat";
          let snippet = preview;
          if (terms.length && item.searchText) {
            const missing = terms.find(
              (term) =>
                ![title, preview].join(" ").toLocaleLowerCase().includes(term),
            );
            if (missing) {
              const offset = Math.max(
                0,
                item.searchText.toLocaleLowerCase().indexOf(missing) - 15,
              );
              snippet =
                (offset ? "…" : "") +
                item.searchText
                  .slice(offset, offset + 150)
                  .replace(/\s+/g, " ");
            }
          }
          const heading = group(updated);
          const validDate =
            Number.isFinite(updated) && Math.abs(updated) <= 8.64e15;
          const mode = action?.id === id ? action.kind : null;
          const edit = () => {
            setDraft(title);
            setAction({ id, kind: "rename" });
          };
          const confirm = () => setAction({ id, kind: "delete" });
          return (
            <div key={id}>
              {(!index || group(matches[index - 1].updated) !== heading) && (
                <h3>{heading}</h3>
              )}
              {mode === "rename" ? (
                <form
                  className="sc-history-edit"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!draft.trim()) return;
                    rename(id, draft.trim());
                    finish();
                  }}
                >
                  <input
                    type="text"
                    value={draft}
                    aria-label="Chat title"
                    autoFocus
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setDraft(e.target.value)}
                    maxLength={100}
                  />
                  <button
                    aria-label="Save title"
                    type="submit"
                    disabled={!draft.trim()}
                  >
                    <Check />
                  </button>
                  <button aria-label="Cancel" type="button" onClick={finish}>
                    <X />
                  </button>
                </form>
              ) : mode === "delete" ? (
                <div className="sc-history-confirm" role="alert">
                  <div>Delete “{title}”? This can’t be undone.</div>
                  <button type="button" autoFocus onClick={finish}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="sc-history-danger"
                    onClick={() => {
                      remove(id);
                      finish();
                    }}
                  >
                    Delete chat
                  </button>
                </div>
              ) : (
                <div className="sc-history-row" data-current={active === id}>
                  <button
                    type="button"
                    className="sc-history-open"
                    title={title}
                    aria-label={title}
                    aria-current={active === id ? "true" : undefined}
                    onKeyDown={(e) => {
                      if (e.key === "F2" || e.key === "Delete") {
                        e.preventDefault();
                        e.stopPropagation();
                        if (e.key === "F2") edit();
                        else confirm();
                      }
                    }}
                    onClick={() => select(id)}
                  >
                    <strong dir="auto">{title}</strong>
                    <span dir="auto">
                      {!count
                        ? "Draft" + (preview ? " · " + preview : "")
                        : snippet ||
                          count +
                            " " +
                            (count === 1 ? "exchange" : "exchanges")}
                    </span>
                  </button>
                  <time
                    dateTime={
                      validDate ? new Date(updated).toISOString() : undefined
                    }
                    title={new Date(updated).toLocaleString()}
                  >
                    {validDate
                      ? (updated >= yesterday ? time : date).format(updated)
                      : ""}
                  </time>
                  <div className="sc-history-actions">
                    <button
                      type="button"
                      aria-label={"Rename " + title}
                      title="Rename chat"
                      onClick={edit}
                    >
                      <Pencil />
                    </button>
                    <button
                      type="button"
                      aria-label={"Delete " + title}
                      title="Delete chat"
                      onClick={confirm}
                    >
                      <Trash2 />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="sc-history-local">
        <MonitorSmartphone aria-hidden />
        Chat history stays on this device
      </div>
    </div>
  );
}
