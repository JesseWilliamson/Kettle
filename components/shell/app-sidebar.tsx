"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ChevronRight,
  Ellipsis,
  Library,
  NotebookPen,
  PanelLeftClose,
  Pencil,
  RotateCw,
  SquarePen,
  Trash2,
  Waypoints,
  X,
} from "lucide-react";
import { cn } from "cn";
import { ItemIcon } from "@/components/library/item-parts";
import { Logo } from "@/components/logo";
import { NoteRow } from "@/components/notes/note-row";
import { Spinner } from "@/components/spinner";
import { PathwayProgress } from "@/components/pathway/pathway-progress";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { ViewLink } from "@/components/view-link";
import { preferences } from "@/lib/account";
import type { ChatSummary } from "@/lib/api";
import { mod } from "@/lib/keys";
import { mixed, useChatItems, useNoteItems, type Item } from "@/lib/library";
import { loadNotes, newNote, useNotes } from "@/lib/notes";
import { navigate, useRoute, type Target } from "@/lib/route";
import { startChat } from "@/lib/sessions";
import { deleteChat, loadChats, loadGraph, renameChat, useApp, working } from "@/lib/store";
import { AccountRow } from "./account-menu";

export function AppSidebar() {
  const { mode, close, closeDrawer } = useSidebar();
  const drawer = mode === "drawer";
  return (
    <Sidebar aria-label="Fillament" title="Menu">
      <SidebarHeader>
        <ViewLink
          to={{ view: "chat" }}
          onClick={closeDrawer}
          className="inline-flex items-center gap-[9px] rounded-sm py-1 pr-1.5 pl-0.5 text-[15px] font-[650] tracking-[-0.01em]"
        >
          <Logo />
          <span>Fillament</span>
        </ViewLink>
        <Button
          variant="ghost"
          size="icon"
          onClick={close}
          aria-label={drawer ? "Close menu" : "Hide sidebar"}
          title={drawer ? "Close menu" : "Hide sidebar (" + mod + "+Shift+S)"}
        >
          {drawer ? <X /> : <PanelLeftClose />}
        </Button>
      </SidebarHeader>
      <Lists />
      <SidebarFooter>
        <AccountRow />
      </SidebarFooter>
    </Sidebar>
  );
}

const current = (on: boolean) => (on ? "page" : undefined);
function NewChat() {
  const route = useRoute();
  const { closeDrawer } = useSidebar();
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        onClick={() => {
          startChat();
          closeDrawer();
        }}
        title={"New chat (" + mod + "+Shift+O)"}
        aria-current={current(route.view === "chat" && !route.chatId)}
      >
        <SquarePen />
        New chat
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/** How many rows a section shows; "View all" opens the rest in the Library. */
const few = 5;
function Lists() {
  const route = useRoute();
  const { closeDrawer } = useSidebar();
  const graph = useApp((s) => s.graph);
  const chats = useChatItems();
  const notes = useNoteItems();
  const chatsError = useApp((s) => s.chatsError);
  const graphError = useApp((s) => s.graphError);
  const listError = useNotes((s) => s.listError);
  const recent = useMemo(() => (chats && notes ? mixed(chats, notes) : undefined), [chats, notes]);
  const count = (chats?.length ?? 0) + (notes?.length ?? 0);
  return (
    <>
      <SidebarMenu className="flex-none gap-px px-2 pb-2">
        <NewChat />
        <SidebarMenuItem>
          <SidebarMenuButton
            onClick={() => {
              newNote();
              closeDrawer();
            }}
            aria-current={current(route.view === "note" && !route.noteId)}
          >
            <NotebookPen />
            New note
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton asChild>
            <ViewLink to={{ view: "library" }} aria-current={current(route.view === "library")} onClick={closeDrawer}>
              <Library />
              <span>Library</span>{" "}
              {working(graph) ? (
                <SidebarMenuBadge title="Adding to your graph">
                  <Spinner className="size-[13px] text-brand" />
                  <span className="sr-only">Adding to your graph</span>
                </SidebarMenuBadge>
              ) : (
                !!chats &&
                !!notes &&
                count > 0 && (
                  <SidebarMenuBadge aria-label={count + (count === 1 ? " item" : " items")}>
                    {count.toLocaleString()}
                  </SidebarMenuBadge>
                )
              )}
            </ViewLink>
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton asChild>
            <ViewLink to={{ view: "graph" }} aria-current={current(route.view === "graph")} onClick={closeDrawer}>
              <Waypoints />
              <span>Graph</span>{" "}
              {!!graph?.nodes.length && (
                <SidebarMenuBadge aria-label={graph.nodes.length + " propositions"}>
                  {graph.nodes.length.toLocaleString()}
                </SidebarMenuBadge>
              )}
            </ViewLink>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
      <SidebarContent>
        {!!recent?.length && <Section title="Recents" items={recent} all={{ view: "library" }} />}
        <Section
          title="Chats"
          items={chats}
          all={{ view: "library", tab: "chats" }}
          empty="Your chats will appear here."
          error={chatsError}
          retry={loadChats}
        />
        <Section
          title="Notes"
          items={notes}
          all={{ view: "library", tab: "notes" }}
          empty="Notes you write and files you import will appear here."
          error={listError || graphError}
          retry={() => {
            if (listError) void loadNotes();
            if (graphError) void loadGraph();
          }}
        />
      </SidebarContent>
    </>
  );
}

const foldedKey = "fillament:sidebar-folded";
const folded = (): string[] => {
  try {
    const list = JSON.parse(preferences.getItem(foldedKey) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
function Section({
  title,
  items,
  all,
  empty,
  error,
  retry,
}: {
  title: string;
  items?: Item[];
  /** Where "View all" goes. */
  all: Target;
  empty?: string;
  error?: string;
  retry?: () => void;
}) {
  const route = useRoute();
  const { closeDrawer } = useSidebar();
  const busy = useApp((s) => s.busy);
  const active = route.view === "chat" ? route.chatId : route.view === "note" ? route.noteId : undefined;
  const id = "sidebar-" + title.toLowerCase();
  const [open, setOpen] = useState(() => !folded().includes(title));
  const toggle = () => {
    const others = folded().filter((t) => t !== title);
    preferences.setItem(foldedKey, JSON.stringify(open ? [...others, title] : others));
    setOpen(!open);
  };
  return (
    <section aria-labelledby={id} className="pb-1.5">
      <div className="mt-2 mb-0.5 flex h-7 items-center justify-between gap-2 max-sm:h-10">
        <h2 className="flex h-full min-w-0 flex-1">
          <button
            type="button"
            id={id}
            onClick={toggle}
            aria-expanded={open}
            aria-controls={open ? id + "-list" : undefined}
            className="flex h-full min-w-0 flex-1 items-center gap-1 rounded-sm px-2.5 text-left text-[11.5px] font-medium text-faint hover:text-foreground"
          >
            {title}
            <ChevronRight
              aria-hidden="true"
              className={cn("size-3 transition-transform motion-reduce:transition-none", open && "rotate-90")}
            />
          </button>
        </h2>
        {!!items?.length && (
          <ViewLink
            to={all}
            onClick={closeDrawer}
            aria-label={"View all " + title.toLowerCase()}
            className="flex h-full flex-none items-center rounded-sm px-2.5 text-[11.5px] text-faint hover:text-foreground"
          >
            View all
          </ViewLink>
        )}
      </div>
      {open && (
        <div id={id + "-list"}>
          {!items && !error && <Loading label={"Loading " + title.toLowerCase()} />}
          {error && <Failed error={error} retry={retry!} />}
          {items && !items.length && !error && <p className="mx-2.5 my-1.5 text-[13px] text-faint">{empty}</p>}
          {!!items?.length && (
            <SidebarMenu>
              {items.slice(0, few).map((item) =>
                item.kind === "chat" ? (
                  <ChatItem key={item.id} chat={item.chat} active={item.id === active} busy={busy.includes(item.id)} />
                ) : (
                  <NoteRow key={item.id} item={item} active={item.id === active} />
                ),
              )}
            </SidebarMenu>
          )}
        </div>
      )}
    </section>
  );
}

const Loading = ({ label }: { label: string }) => (
  <div
    className="grid gap-2.5 px-2.5 py-2 *:h-3 *:animate-pulse *:rounded-sm *:bg-secondary"
    aria-label={label}
    role="status"
  >
    <i />
    <i className="w-[72%]" />
    <i className="w-[84%]" />
  </div>
);
const Failed = ({ error, retry }: { error: string; retry: () => void }) => (
  <div className="mx-2.5 my-1.5 grid justify-items-start gap-1.5 text-[13px] text-muted-foreground" role="alert">
    <span>{error}</span>
    <Button variant="link" size="text" className="text-[13px]" onClick={retry}>
      <RotateCw /> Try again
    </Button>
  </div>
);

function ChatItem({
  chat,
  active,
  busy,
}: {
  chat: ChatSummary;
  active: boolean;
  busy: boolean;
}) {
  const { closeDrawer } = useSidebar();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(chat.title);
  const input = useRef<HTMLInputElement>(null);
  const item = useRef<HTMLLIElement>(null);
  const refocus = useRef(false);
  // Before anything else can take the focus: a frame later could pull it out of
  // a menu or a box opened since.
  useLayoutEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    } else if (refocus.current) item.current?.querySelector("a")?.focus();
    refocus.current = false;
  }, [editing]);
  const finish = (save: boolean, byKey = false) => {
    // Clicking elsewhere has already moved the focus.
    refocus.current = byKey;
    setEditing(false);
    if (save) void renameChat(chat.id, title);
  };
  if (editing)
    return (
      <SidebarMenuItem>
        <Input
          ref={input}
          aria-label="Chat name"
          className="h-[34px] rounded-md border-brand bg-background px-[9px] text-[13.5px] outline-none"
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== "Escape") return;
            e.preventDefault();
            finish(e.key === "Enter", true);
          }}
        />
      </SidebarMenuItem>
    );
  const name = chat.title || "New chat";
  return (
    <SidebarMenuItem ref={item} data-active={active || undefined}>
      <SidebarMenuButton asChild className="h-[34px] pr-[34px] font-normal">
        <ViewLink
          to={{ view: "chat", chatId: chat.id }}
          aria-current={active ? "page" : undefined}
          title={name}
          onClick={closeDrawer}
        >
          <ItemIcon kind="chat" />
          <span className="min-w-0 flex-1 truncate opacity-88 in-aria-[current=page]:opacity-100">{name}</span>
          {!busy && <PathwayProgress pathway={chat.pathway} />}
          {busy && <Spinner label="Replying" className="size-3 text-brand" />}
        </ViewLink>
      </SidebarMenuButton>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="absolute top-[3px] right-[3px] size-7 opacity-0 group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 group-data-active/menu-item:opacity-100 data-[state=open]:opacity-100 max-sm:top-1 max-sm:size-8 [@media(hover:none)]:opacity-100"
            aria-label={"Options for " + name}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" collisionPadding={8}>
          <DropdownMenuItem
            onSelect={() => {
              setTitle(chat.title);
              setEditing(true);
            }}
          >
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onSelect={() =>
              deleteChat(chat.id, () => {
                if (active) navigate({ view: "chat" }, { replace: true });
              })
            }
          >
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}
