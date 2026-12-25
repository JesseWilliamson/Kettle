import { useEffect, useMemo, useRef, useState } from "react";
import { DropdownMenu } from "radix-ui";
import { Ellipsis, Library, PanelLeftClose, Pencil, RotateCw, Settings, SquarePen, Trash2, Waypoints, X } from "lucide-react";
import type { ChatSummary } from "./api";
import { href, navigate, useRoute } from "./route";
import { startChat } from "./sessions";
import { deleteChat, loadChats, renameChat, useApp, working } from "./store";
import { Spinner } from "./ui";

export const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";

export function Logo() {
  return (
    <svg className="fa-logo" viewBox="0 0 100 100" aria-hidden="true">
      <path
        transform="translate(1 3)"
        d="M40.8 39.3 C30.2 -6.4 69.3 -5.6 57.2 37.5 C88.2 4 116.6 39.3 64.3 48.9 C110 77 76.6 105.5 50 60.3 C25.5 108.7 -3.9 84.2 36.6 52.5 C-13 59.4 1.1 16 40.8 39.3Z"
      />
    </svg>
  );
}

const day = 86400000;
function groups(chats: ChatSummary[]) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const out: { label: string; chats: ChatSummary[] }[] = [];
  for (const chat of chats) {
    const t = Date.parse(chat.updatedAt) || 0;
    const label =
      t >= today ? "Today" : t >= today - day ? "Yesterday" : t >= today - 7 * day ? "Previous 7 days" : "Older";
    const last = out.at(-1);
    if (last?.label === label) last.chats.push(chat);
    else out.push({ label, chats: [chat] });
  }
  return out;
}

export function Sidebar({ onClose, drawer }: { onClose: () => void; drawer: boolean }) {
  const route = useRoute();
  const chats = useApp((s) => s.chats);
  const chatsError = useApp((s) => s.chatsError);
  const hidden = useApp((s) => s.hidden);
  const busy = useApp((s) => s.busy);
  const graph = useApp((s) => s.graph);
  const visible = useMemo(() => (chats || []).filter((c) => !hidden.includes(c.id)), [chats, hidden]);
  const active = route.view === "chat" ? route.chatId : undefined;
  const reading = working(graph);
  return (
    <nav className="fa-sidebar" aria-label="Fillament">
      <div className="fa-side-head">
        <a className="fa-brand" href="#/" onClick={() => drawer && onClose()}>
          <Logo />
          <span>Fillament</span>
        </a>
        <button
          className="fa-icon-btn"
          onClick={onClose}
          aria-label={drawer ? "Close menu" : "Hide sidebar"}
          title={drawer ? "Close menu" : "Hide sidebar (" + mod + "+Shift+S)"}
        >
          {drawer ? <X /> : <PanelLeftClose />}
        </button>
      </div>
      <div className="fa-side-nav">
        <button
          className="fa-nav-item fa-new-chat"
          onClick={() => {
            startChat();
            if (drawer) onClose();
          }}
          title={"New chat (" + mod + "+Shift+O)"}
          aria-current={route.view === "chat" && !route.chatId ? "page" : undefined}
        >
          <SquarePen />
          <span>New chat</span>
        </button>
        <a
          className="fa-nav-item"
          href={href({ view: "graph" })}
          aria-current={route.view === "graph" ? "page" : undefined}
          onClick={() => drawer && onClose()}
        >
          <Waypoints />
          <span>Graph</span>
          {graph && graph.nodes.length > 0 && (
            <small aria-label={graph.nodes.length + " propositions"}>{graph.nodes.length.toLocaleString()}</small>
          )}
        </a>
        <a
          className="fa-nav-item"
          href={href({ view: "sources" })}
          aria-current={route.view === "sources" ? "page" : undefined}
          onClick={() => drawer && onClose()}
        >
          <Library />
          <span>Sources</span>
          {reading ? (
            <small className="fa-reading" title="Adding to your graph">
              <Spinner />
              <span className="fa-sr">Adding to your graph</span>
            </small>
          ) : (
            graph &&
            graph.sources.length > 0 && (
              <small aria-label={graph.sources.length + " sources"}>{graph.sources.length.toLocaleString()}</small>
            )
          )}
        </a>
      </div>
      <div className="fa-side-chats">
        <h2 className="fa-sr">Chats</h2>
        {!chats && !chatsError && (
          <div className="fa-side-skeleton" aria-label="Loading chats" role="status">
            <i />
            <i />
            <i />
          </div>
        )}
        {chatsError && !chats && (
          <div className="fa-side-error" role="alert">
            <span>{chatsError}</span>
            <button className="fa-link-btn" onClick={() => void loadChats()}>
              <RotateCw /> Try again
            </button>
          </div>
        )}
        {chats && !visible.length && <p className="fa-side-hint">Your chats will appear here.</p>}
        <div className="fa-chat-list">
          {groups(visible).map((g, i) => (
            <section key={g.label} aria-labelledby={"fa-group-" + i}>
              <h3 className="fa-group-label" id={"fa-group-" + i}>
                {g.label}
              </h3>
              <ul>
                {g.chats.map((chat) => (
                  <ChatItem
                    key={chat.id}
                    chat={chat}
                    active={chat.id === active}
                    busy={busy.includes(chat.id)}
                    onOpen={() => drawer && onClose()}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
      <div className="fa-side-foot">
        <a
          className="fa-nav-item"
          href={href({ view: "settings", section: "account" })}
          aria-current={route.view === "settings" ? "page" : undefined}
          onClick={() => drawer && onClose()}
        >
          <Settings />
          <span>Settings</span>
        </a>
      </div>
    </nav>
  );
}

function ChatItem({ chat, active, busy, onOpen }: { chat: ChatSummary; active: boolean; busy: boolean; onOpen: () => void }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(chat.title);
  const input = useRef<HTMLInputElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    }
  }, [editing]);
  const finish = (save: boolean) => {
    setEditing(false);
    if (save) void renameChat(chat.id, title);
    requestAnimationFrame(() => link.current?.focus());
  };
  const name = chat.title || "New chat";
  return (
    <li className="fa-chat-item" data-active={active || undefined} data-editing={editing || undefined}>
      {editing ? (
        <input
          ref={input}
          className="fa-chat-rename"
          aria-label="Chat name"
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              finish(true);
            } else if (e.key === "Escape") {
              e.preventDefault();
              setTitle(chat.title);
              finish(false);
            }
          }}
        />
      ) : (
        <a
          ref={link}
          href={href({ view: "chat", chatId: chat.id })}
          aria-current={active ? "page" : undefined}
          title={name}
          onClick={onOpen}
        >
          <span>{name}</span>
          {busy && <Spinner label="Replying" />}
        </a>
      )}
      {!editing && (
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger className="fa-icon-btn fa-chat-more" aria-label={"Options for " + name}>
            <Ellipsis />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="fa-menu" align="start" sideOffset={4} collisionPadding={8}>
              <DropdownMenu.Item
                className="fa-menu-item"
                onSelect={() => {
                  setTitle(chat.title);
                  setEditing(true);
                }}
              >
                <Pencil /> Rename
              </DropdownMenu.Item>
              <DropdownMenu.Item
                className="fa-menu-item"
                data-danger
                onSelect={() =>
                  deleteChat(chat.id, () => {
                    if (active) navigate({ view: "chat" }, { replace: true });
                  })
                }
              >
                <Trash2 /> Delete
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}
    </li>
  );
}
