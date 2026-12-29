"use client";

import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Ellipsis,
  Library,
  NotebookPen,
  PanelLeft,
  Pencil,
  RotateCw,
  SquarePen,
  Trash2,
  Waypoints,
  X,
  MessageSquare,
} from "lucide-react";
import { cn } from "cn";
import { Logo } from "@/components/logo";
import { NoteRow } from "@/components/notes/note-row";
import { PathwayProgress } from "@/components/pathway/pathway-progress";
import { ReviewItem } from "@/components/review/review-item";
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
  SidebarBody,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarIcon,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarName,
  SidebarPanel,
  SidebarRibbon,
  SidebarTip,
  useSidebar,
} from "@/components/ui/sidebar";
import { ViewLink } from "@/components/view-link";
import { preferences } from "@/lib/account";
import type { ChatSummary } from "@/lib/api";
import { plural } from "@/lib/format";
import { mod } from "@/lib/keys";
import { isRow, mixed, useChatItems, useNoteItems, type Item } from "@/lib/library";
import { loadNotes, newNote, useNotes } from "@/lib/notes";
import { navigate, useRoute, type Target } from "@/lib/route";
import { startChat } from "@/lib/sessions";
import { deleteChat, loadChats, loadGraph, renameChat, useApp } from "@/lib/store";
import { AccountRow } from "./account-menu";
import { AtWork } from "./at-work";

export function AppSidebar() {
  const drawer = useSidebar().mode === "drawer";
  return (
    <Sidebar aria-label="Learnbetter" title="Menu">
      {drawer ? <Drawer /> : <Column />}
    </Sidebar>
  );
}

function Column() {
  const { close } = useSidebar();
  const folds = useFolds();
  return (
    <>
      <SidebarHeader>
        <span className="grid w-11 flex-none place-items-center">
          <SidebarTip name="Hide sidebar" aside={mod + "+Shift+S"}>
            <SidebarIcon onClick={close} aria-label="Hide sidebar">
              <PanelLeft />
            </SidebarIcon>
          </SidebarTip>
        </span>
        <Home />
      </SidebarHeader>
      <SidebarBody>
        <SidebarRibbon>
          <SidebarMenu className="gap-1">
            <Places />
          </SidebarMenu>
          <AccountRow />
        </SidebarRibbon>
        <SidebarPanel>
          <SidebarMenu className="flex-none flex-row justify-center gap-0.5 pt-2">
            <Begin />
            <FoldAll {...folds} />
          </SidebarMenu>
          <Lists {...folds} />
          <AtWork />
        </SidebarPanel>
      </SidebarBody>
    </>
  );
}
function Drawer() {
  const { close } = useSidebar();
  return (
    <>
      <SidebarHeader>
        <Home />
        <SidebarIcon className="w-10 justify-center px-0" onClick={close} aria-label="Close menu" title="Close menu">
          <X />
        </SidebarIcon>
      </SidebarHeader>
      <SidebarMenu className="flex-none px-2 pb-2">
        <Begin />
        <Places />
      </SidebarMenu>
      <Lists {...useFolds()} />
      <AtWork />
      <SidebarFooter>
        <AccountRow />
      </SidebarFooter>
    </>
  );
}

const Home = () => (
  <ViewLink
    to={{ view: "chat" }}
    onClick={useSidebar().closeDrawer}
    className="inline-flex h-10 items-center gap-1.5 rounded-sm px-2 -outline-offset-2 desk:h-7"
  >
    <Logo className="size-4" />
    <span>Learnbetter</span>
  </ViewLink>
);

const current = (on: boolean) => (on ? "page" : undefined);
/** A new chat and a new note. */
function Begin() {
  const route = useRoute();
  const { closeDrawer } = useSidebar();
  return (
    <>
      <SidebarMenuItem>
        <SidebarTip name="New chat" aside={mod + "+Shift+O"} side="bottom">
          <SidebarIcon
            onClick={() => {
              startChat();
              closeDrawer();
            }}
            aria-label="New chat"
            aria-current={current(route.view === "chat" && !route.chatId)}
          >
            <SquarePen />
            <SidebarName>New chat</SidebarName>
          </SidebarIcon>
        </SidebarTip>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarTip name="New note" side="bottom">
          <SidebarIcon
            onClick={() => {
              newNote();
              closeDrawer();
            }}
            aria-label="New note"
            aria-current={current(route.view === "note" && !route.noteId)}
          >
            <NotebookPen />
            <SidebarName>New note</SidebarName>
          </SidebarIcon>
        </SidebarTip>
      </SidebarMenuItem>
    </>
  );
}
/** The Library, the graph and today's review. */
function Places() {
  const { chats, notes } = useItems();
  const count = chats && notes ? chats.length + notes.length : 0;
  const nodes = useApp((s) => s.graph?.nodes.length ?? 0);
  return (
    <>
      <Place view="library" name="Library" icon={<Library />} count={count} of={plural(count, "item")} />
      <Place view="graph" name="Graph" icon={<Waypoints />} count={nodes} of={plural(nodes, "proposition")} />
      <ReviewItem />
    </>
  );
}
function Place({ view, name, icon, count, of }: { view: "library" | "graph"; name: string; icon: ReactNode; count: number; of: string }) {
  const route = useRoute();
  const { closeDrawer } = useSidebar();
  return (
    <SidebarMenuItem>
      <SidebarTip name={name} aside={count ? of : undefined}>
        <SidebarIcon asChild>
          <ViewLink to={{ view }} aria-label={count ? name + " " + of : name} aria-current={current(route.view === view)} onClick={closeDrawer}>
            {icon}
            <SidebarName count={count ? count.toLocaleString() : undefined}>{name}</SidebarName>
          </ViewLink>
        </SidebarIcon>
      </SidebarTip>
    </SidebarMenuItem>
  );
}

const foldedKey = "learnbetter:sidebar-folded";
const names = ["Recents", "Chats", "Notes"] as const;
type Name = (typeof names)[number];
type Folds = { folded: Name[]; /** Folds these, and unfolds the others. */ fold: (now: Name[]) => void };
/** Which lists are folded, kept in the browser. */
function useFolds(): Folds {
  const [folded, setFolded] = useState<Name[]>(() => {
    try {
      const list = JSON.parse(preferences.getItem(foldedKey) || "[]");
      return names.filter((name) => Array.isArray(list) && list.includes(name));
    } catch {
      return [];
    }
  });
  const fold = (now: Name[]) => {
    preferences.setItem(foldedKey, JSON.stringify(now));
    setFolded(now);
  };
  return { folded, fold };
}
function FoldAll({ folded, fold }: Folds) {
  const { recent } = useItems();
  // Without anything in it the list of recents isn't there.
  const open = names.some((name) => !folded.includes(name) && (name !== "Recents" || recent?.length));
  const name = open ? "Fold all" : "Unfold all";
  return (
    <SidebarMenuItem>
      <SidebarTip name={name} side="bottom">
        <SidebarIcon onClick={() => fold(open ? [...names] : [])} aria-label={name}>
          {open ? <ChevronsDownUp /> : <ChevronsUpDown />}
        </SidebarIcon>
      </SidebarTip>
    </SidebarMenuItem>
  );
}

function useItems() {
  const chats = useChatItems();
  const all = useNoteItems();
  const notes = useMemo(() => all?.filter((n) => !isRow(n)), [all]);
  const recent = useMemo(() => (chats && notes ? mixed(chats, notes) : undefined), [chats, notes]);
  return { chats, notes, recent };
}
/** How many rows a section shows; "View all" opens the rest in the Library. */
const few = 5;
function Lists({ folded, fold }: Folds) {
  const { chats, notes, recent } = useItems();
  const chatsError = useApp((s) => s.chatsError);
  const graphError = useApp((s) => s.graphError);
  const listError = useNotes((s) => s.listError);
  const folder = (title: Name) => {
    const open = !folded.includes(title);
    return { title, open, toggle: () => fold(open ? [...folded, title] : folded.filter((t) => t !== title)) };
  };
  return (
    <SidebarContent>
      {!!recent?.length && <Section {...folder("Recents")} items={recent} all={{ view: "library" }} marked />}
      <Section
        {...folder("Chats")}
        items={chats}
        all={{ view: "library", tab: "chats" }}
        empty="Your chats will appear here."
        error={chatsError}
        retry={loadChats}
      />
      <Section
        {...folder("Notes")}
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
  );
}

/** A folder of the tree. */
function Section({
  title,
  open,
  toggle,
  items,
  all,
  marked,
  empty,
  error,
  retry,
}: {
  title: Name;
  open: boolean;
  toggle: () => void;
  items?: Item[];
  /** Where "View all" goes. */
  all: Target;
  /** Chats and notes are together in it, so that an icon tells them apart. */
  marked?: boolean;
  empty?: string;
  error?: string;
  retry?: () => void;
}) {
  const route = useRoute();
  const { closeDrawer } = useSidebar();
  const active = route.view === "chat" ? route.chatId : route.view === "note" ? route.noteId : undefined;
  const id = "sidebar-" + title.toLowerCase();
  return (
    <section aria-labelledby={id}>
      <div className="group/menu-item relative">
        <h2>
          <SidebarMenuButton id={id} onClick={toggle} aria-expanded={open} aria-controls={open ? id + "-list" : undefined}>
            <ChevronRight
              aria-hidden="true"
              className={cn("size-3.5 stroke-[2.75] text-sidebar-faint transition-transform motion-reduce:transition-none", open && "rotate-90")}
            />
            {title}
          </SidebarMenuButton>
        </h2>
        {!!items?.length && (
          <SidebarMenuAction asChild className="px-2 text-xs">
            <ViewLink to={all} onClick={closeDrawer} aria-label={"View all " + title.toLowerCase()}>
              View all
            </ViewLink>
          </SidebarMenuAction>
        )}
      </div>
      {open && (
        // The line comes down from the middle of the chevron.
        <div id={id + "-list"} className="ml-[14.5px] border-l border-sidebar-border pl-1">
          {!items && !error && <Loading label={"Loading " + title.toLowerCase()} />}
          {error && <Failed error={error} retry={retry!} />}
          {items && !items.length && !error && <p className="py-1 pr-2 pl-[18px] text-xs text-sidebar-muted">{empty}</p>}
          {!!items?.length && (
            <SidebarMenu>
              {items.slice(0, few).map((item) =>
                item.kind === "chat" ? (
                  <ChatItem key={item.id} chat={item.chat} active={item.id === active} marked={marked} />
                ) : (
                  <NoteRow key={item.id} item={item} active={item.id === active} marked={marked} />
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
    className="grid gap-2.5 py-2 pr-2 pl-[18px] *:h-2.5 *:animate-pulse *:rounded-sm *:bg-sidebar-current"
    aria-label={label}
    role="status"
  >
    <i />
    <i className="w-[72%]" />
    <i className="w-[84%]" />
  </div>
);
const Failed = ({ error, retry }: { error: string; retry: () => void }) => (
  <div className="grid justify-items-start gap-1 py-1 pr-2 pl-[18px] text-xs text-sidebar-muted" role="alert">
    <span>{error}</span>
    <Button variant="link" size="text" className="text-xs font-normal max-desk:min-h-10" onClick={retry}>
      <RotateCw /> Try again
    </Button>
  </div>
);

function ChatItem({ chat, active, marked }: { chat: ChatSummary; active: boolean; marked?: boolean }) {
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
          className="h-10 rounded-sm border-brand bg-background pl-[17px] text-[length:inherit] text-foreground outline-none desk:h-[27px] desk:pointer-coarse:h-10"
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
    <SidebarMenuItem ref={item}>
      <SidebarMenuButton asChild className={marked ? "pl-2.5" : "pl-[18px]"}>
        <ViewLink
          to={{ view: "chat", chatId: chat.id }}
          aria-current={active ? "page" : undefined}
          title={name}
          onClick={closeDrawer}
        >
          {marked && <MessageSquare aria-hidden="true" className="size-[13px] opacity-70" />}
          <span className="min-w-0 flex-1 truncate">{name}</span>
          <PathwayProgress pathway={chat.pathway} />
        </ViewLink>
      </SidebarMenuButton>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <SidebarMenuAction aria-label={"Options for " + name}>
            <Ellipsis />
          </SidebarMenuAction>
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
