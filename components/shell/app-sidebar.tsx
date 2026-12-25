"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Ellipsis,
  House,
  Library,
  MessageSquare,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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

const day = 86400000;
/** The history under "Today", "Yesterday" and so on. */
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

const modeKey = "fillament:sidebar-mode";
const modes = [
  { value: "home", label: "Home", icon: House },
  { value: "chats", label: "Chats", icon: MessageSquare },
] as const;

export function AppSidebar() {
  const { mode, close, closeDrawer } = useSidebar();
  const drawer = mode === "drawer";
  const [showing, setShowing] = useState(() => (preferences.getItem(modeKey) === "chats" ? "chats" : "home"));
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
      <Tabs
        value={showing}
        onValueChange={(value) => {
          setShowing(value);
          preferences.setItem(modeKey, value);
        }}
        className="min-h-0 flex-1 gap-0"
      >
        <TabsList aria-label="Sidebar" className="h-auto! flex-none gap-1 bg-transparent px-2 pt-0.5 pb-2">
          {modes.map(({ value, label, icon: Icon }) => (
            <TabsTrigger
              key={value}
              value={value}
              title={label}
              className="h-[34px] flex-none gap-2 border-0! px-2.5 text-[13.5px] text-muted-foreground transition-none hover:bg-sidebar-accent focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-ring data-[state=active]:bg-secondary! data-[state=active]:shadow-none! max-sm:h-10 max-sm:px-3 [&_svg]:size-[17px]!"
            >
              <Icon aria-hidden="true" />
              <span className={showing === value ? undefined : "sr-only"}>{label}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="home" tabIndex={-1} className="flex min-h-0 flex-col">
          <Home />
        </TabsContent>
        <TabsContent value="chats" tabIndex={-1} className="flex min-h-0 flex-col">
          <SidebarMenu className="flex-none px-2 pb-2">
            <NewChat />
          </SidebarMenu>
          <SidebarContent>
            <History />
          </SidebarContent>
        </TabsContent>
      </Tabs>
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

/** How many rows a section shows before "View all". */
const few = 5;
function Home() {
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

const heading = "mx-2.5 mt-3 mb-1 text-[11.5px] font-medium text-faint";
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
  return (
    <section aria-labelledby={id} className="pb-1.5">
      <h2 className={heading} id={id}>
        {title}
      </h2>
      {!items && !error && <Loading label={"Loading " + title.toLowerCase()} />}
      {error && <Failed error={error} retry={retry!} />}
      {items && !items.length && !error && <p className="mx-2.5 my-1.5 text-[13px] text-faint">{empty}</p>}
      {!!items?.length && (
        <SidebarMenu>
          {items.slice(0, few).map((item) =>
            item.kind === "chat" ? (
              <ChatItem key={item.id} chat={item.chat} active={item.id === active} busy={busy.includes(item.id)} icon />
            ) : (
              <NoteRow key={item.id} item={item} active={item.id === active} />
            ),
          )}
          {items.length > few && (
            <SidebarMenuItem>
              <SidebarMenuButton asChild className="h-[34px] font-normal text-muted-foreground">
                <ViewLink to={all} onClick={closeDrawer} aria-label={"View all " + title.toLowerCase()}>
                  <Ellipsis /> View all
                </ViewLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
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

/** Every chat, by date. */
function History() {
  const route = useRoute();
  const active = route.view === "chat" ? route.chatId : undefined;
  const chats = useApp((s) => s.chats);
  const error = useApp((s) => s.chatsError);
  const hidden = useApp((s) => s.hidden);
  const busy = useApp((s) => s.busy);
  const visible = useMemo(() => (chats || []).filter((c) => !hidden.includes(c.id)), [chats, hidden]);
  return (
    <>
      <h2 className="sr-only">Chats</h2>
      {!chats && !error && <Loading label="Loading chats" />}
      {error && !chats && <Failed error={error} retry={() => void loadChats()} />}
      {chats && !visible.length && (
        <p className="mx-2.5 my-1.5 text-[13px] text-faint">Your chats will appear here.</p>
      )}
      {groups(visible).map((group, i) => (
        <section key={group.label} aria-labelledby={"chats-" + i}>
          <h3 className={heading} id={"chats-" + i}>
            {group.label}
          </h3>
          <SidebarMenu>
            {group.chats.map((chat) => (
              <ChatItem key={chat.id} chat={chat} active={chat.id === active} busy={busy.includes(chat.id)} />
            ))}
          </SidebarMenu>
        </section>
      ))}
    </>
  );
}

function ChatItem({
  chat,
  active,
  busy,
  icon = false,
}: {
  chat: ChatSummary;
  active: boolean;
  busy: boolean;
  /** Shows what it is, among things that aren't chats. */
  icon?: boolean;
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
      <SidebarMenuButton asChild className={cn("h-[34px] pr-[34px] font-normal", !icon && "gap-2")}>
        <ViewLink
          to={{ view: "chat", chatId: chat.id }}
          aria-current={active ? "page" : undefined}
          title={name}
          onClick={closeDrawer}
        >
          {icon && <ItemIcon kind="chat" />}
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
