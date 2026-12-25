"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Ellipsis,
  Library,
  PanelLeftClose,
  Pencil,
  RotateCw,
  Settings,
  SquarePen,
  Trash2,
  Waypoints,
  X,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { Spinner } from "@/components/spinner";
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
import type { ChatSummary } from "@/lib/api";
import { mod } from "@/lib/keys";
import { progressText } from "@/lib/pathway";
import { navigate, useRoute } from "@/lib/route";
import { startChat } from "@/lib/sessions";
import { deleteChat, loadChats, renameChat, useApp, working } from "@/lib/store";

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

export function AppSidebar() {
  const route = useRoute();
  const { mode, close, closeDrawer } = useSidebar();
  const drawer = mode === "drawer";
  const graph = useApp((s) => s.graph);
  const current = (on: boolean) => (on ? "page" : undefined);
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
      <SidebarMenu className="flex-none gap-px px-2 pt-0.5 pb-2">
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
        <SidebarMenuItem>
          <SidebarMenuButton asChild>
            <ViewLink to={{ view: "sources" }} aria-current={current(route.view === "sources")} onClick={closeDrawer}>
              <Library />
              <span>Sources</span>{" "}
              {working(graph) ? (
                <SidebarMenuBadge title="Adding to your graph">
                  <Spinner className="size-[13px] text-brand" />
                  <span className="sr-only">Adding to your graph</span>
                </SidebarMenuBadge>
              ) : (
                !!graph?.sources.length && (
                  <SidebarMenuBadge aria-label={graph.sources.length + " sources"}>
                    {graph.sources.length.toLocaleString()}
                  </SidebarMenuBadge>
                )
              )}
            </ViewLink>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
      <SidebarContent>
        <History active={route.view === "chat" ? route.chatId : undefined} />
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild>
              <ViewLink
                to={{ view: "settings", section: "account" }}
                aria-current={current(route.view === "settings")}
                onClick={closeDrawer}
              >
                <Settings />
                <span>Settings</span>
              </ViewLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

function History({ active }: { active?: string }) {
  const chats = useApp((s) => s.chats);
  const error = useApp((s) => s.chatsError);
  const hidden = useApp((s) => s.hidden);
  const busy = useApp((s) => s.busy);
  const visible = useMemo(() => (chats || []).filter((c) => !hidden.includes(c.id)), [chats, hidden]);
  return (
    <>
      <h2 className="sr-only">Chats</h2>
      {!chats && !error && (
        <div
          className="grid gap-2.5 px-2.5 py-2 *:h-3 *:animate-pulse *:rounded-sm *:bg-secondary"
          aria-label="Loading chats"
          role="status"
        >
          <i />
          <i className="w-[72%]" />
          <i className="w-[84%]" />
        </div>
      )}
      {error && !chats && (
        <div className="mx-2.5 my-1.5 grid justify-items-start gap-1.5 text-[13px] text-muted-foreground" role="alert">
          <span>{error}</span>
          <Button variant="link" size="text" className="text-[13px]" onClick={() => void loadChats()}>
            <RotateCw /> Try again
          </Button>
        </div>
      )}
      {chats && !visible.length && (
        <p className="mx-2.5 my-1.5 text-[13px] text-faint">Your chats will appear here.</p>
      )}
      {groups(visible).map((group, i) => (
        <section key={group.label} aria-labelledby={"chats-" + i}>
          <h3 className="mx-2.5 mt-3 mb-1 text-[11.5px] font-medium text-faint" id={"chats-" + i}>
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

function ChatItem({ chat, active, busy }: { chat: ChatSummary; active: boolean; busy: boolean }) {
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
      <SidebarMenuButton asChild className="h-[34px] gap-2 pr-[34px] font-normal">
        <ViewLink
          to={{ view: "chat", chatId: chat.id }}
          aria-current={active ? "page" : undefined}
          title={name}
          onClick={closeDrawer}
        >
          <span className="min-w-0 flex-1 truncate opacity-88 in-aria-[current=page]:opacity-100">{name}</span>
          {chat.pathway && !busy && (
            <span className="flex-none text-xs text-muted-foreground tabular-nums" title={progressText(chat.pathway)}>
              {chat.pathway.shown} of {chat.pathway.total}
            </span>
          )}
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
