"use client";

// The signed-in app in the browser: the sidebar and the current view.
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { RotateCw } from "lucide-react";
import { Peek } from "@/components/database/peek";
import { ChatView } from "@/components/chat/chat-view";
import { Toaster } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { SidebarProvider, useSidebar } from "@/components/ui/sidebar";
import { Spinner } from "@/components/spinner";
import { VoiceAnnouncer } from "@/components/voice/talk";
import { preferences } from "@/lib/account";
import { applyAppearance } from "@/lib/appearance";
import { recoverChanges } from "@/lib/databases";
import { loadNotes, renewFresh, useNotes } from "@/lib/notes";
import { offered, useMind } from "@/lib/mind";
import { usePdf } from "@/lib/pdf/status";
import { followOldLink, useRoute, type Route } from "@/lib/route";
import { sessionFor, startChat } from "@/lib/sessions";
import { loadChats, loadGraph, loadUsage, useApp } from "@/lib/store";
import { isVoiceShortcut, voice } from "@/lib/voice";
import { AppSidebar } from "./app-sidebar";
import { AtWorkAnnouncer } from "./at-work";
import { SessionLock } from "./session-lock";
import { ViewHeader } from "./view-header";

const load = {
  graph: () => import("@/components/graph/graph-view"),
  library: () => import("@/components/library/library-view"),
  note: () => import("@/components/notes/note-view"),
  settings: () => import("@/components/settings/settings-view"),
};
/** Stands in for a view whose code is still on its way. */
const Coming = () => (
  <section className="flex flex-col" aria-busy="true">
    <ViewHeader />
    <p className="flex animate-in justify-center p-16 text-muted-foreground delay-200 duration-150 fill-mode-backwards fade-in">
      <Spinner label="Loading" />
    </p>
  </section>
);
const GraphView = dynamic(load.graph, { loading: Coming });
const LibraryView = dynamic(load.library, { loading: Coming });
const NoteView = dynamic(load.note, { loading: Coming });
const SettingsView = dynamic(load.settings, { loading: Coming });
/** Only the app on one's own computer begins with choosing a model. */
const Welcome = process.env.DESKTOP_SITE === "1" ? dynamic(() => import("@/components/desktop/welcome"), { loading: Coming }) : undefined;
/** There an account is something extra: without it the app goes on. */
const Trouble = process.env.DESKTOP_SITE === "1" ? dynamic(() => import("@/components/desktop/trouble")) : undefined;
const PdfDialogs = dynamic(() => import("@/components/library/pdf-dialogs"));

const sidebarKey = "learnbetter:sidebar";

followOldLink();
applyAppearance();

export default function App() {
  const [hidden, setHidden] = useState(() => preferences.getItem(sidebarKey) === "hidden");
  useEffect(() => {
    void loadChats();
    void loadGraph();
    void loadNotes();
    void loadUsage();
    recoverChanges();
    return loadAhead();
  }, []);
  return (
    // The frame is as tall as the window; only what is inside it scrolls.
    <SidebarProvider
      className="relative overflow-clip"
      open={!hidden}
      onOpenChange={(open) => {
        setHidden(!open);
        preferences.setItem(sidebarKey, open ? "shown" : "hidden");
      }}
    >
      <a
        className="fixed top-2 left-2 z-200 -translate-y-[160%] rounded-lg border border-input bg-popover px-3.5 py-2 font-semibold text-popover-foreground focus:translate-y-0"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        Skip to content
      </a>
      <Shortcuts />
      <AppSidebar />
      <main
        id="main"
        tabIndex={-1}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col outline-none [&>section]:min-h-0 [&>section]:flex-1"
      >
        {Trouble ? <Trouble /> : <SignedOutBanner />}
        <CurrentView />
      </main>
      <Peek />
      <Toaster />
      <VoiceAnnouncer />
      <AtWorkAnnouncer />
      <PdfQuestions />
      {!Trouble && <SessionLock />}
    </SidebarProvider>
  );
}

/** Loads the other views while there is nothing else to do, one after the
    other, so that each opens at once. Not for those who asked to save data. */
function loadAhead() {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 200));
  let left: (() => Promise<unknown>)[] = [...Object.values(load), () => import("@/components/notes/editor/note-editor")];
  const next = () => {
    const view = left.shift();
    // What can't be loaded now is asked for again when it is opened.
    if (view) idle(() => void view().then(next, () => {}));
  };
  const timer = setTimeout(next, 1000);
  return () => {
    clearTimeout(timer);
    left = [];
  };
}

/** Loaded when there is something to ask. */
const PdfQuestions = () => usePdf((s) => !!s.ask) && <PdfDialogs />;

function CurrentView() {
  const route = useRoute();
  const [later, setLater] = useState(false);
  useMind();
  usePageTitle(route);
  if (Welcome && !offered.length && !later && route.view === "chat" && !route.chatId) return <Welcome leave={() => setLater(true)} />;
  switch (route.view) {
    case "chat":
      // A new chat keeps its view, and its focus, when it gets an id.
      return <ChatView key={sessionFor(route.chatId).uid} chatId={route.chatId} messageId={route.messageId} />;
    case "graph":
      return <GraphView nodeId={route.nodeId} />;
    case "library":
      return <LibraryView tab={route.tab} />;
    case "note":
      return <CurrentNote noteId={route.noteId} />;
    case "settings":
      return <SettingsView section={route.section} />;
  }
}

/** Keeps its view, and the focus, when a new note gets an address. */
function CurrentNote({ noteId }: { noteId?: string }) {
  const fresh = useNotes((s) => s.fresh);
  const id = noteId ?? fresh;
  useEffect(() => {
    if (noteId === fresh) renewFresh();
  }, [noteId, fresh]);
  return <NoteView key={id} id={id} />;
}

const titles = { graph: "Graph", library: "Library", settings: "Settings" };
function usePageTitle(route: Route) {
  const chatId = route.view === "chat" ? route.chatId : undefined;
  const chat = useApp((s) => s.chats?.find((c) => c.id === chatId)?.title);
  const noteId = route.view === "note" ? route.noteId : undefined;
  const note = useNotes((s) => s.list?.find((n) => n.id === noteId)?.name);
  const file = useApp((s) => (noteId ? s.index?.sources.get(noteId)?.name : undefined));
  const name =
    route.view === "chat"
      ? chatId
        ? chat || "Chat"
        : "New chat"
      : route.view === "note"
        ? noteId
          ? note || file || "Note"
          : "New note"
        : titles[route.view];
  useEffect(() => {
    document.title = name + " · Learnbetter";
  }, [name]);
}

function Shortcuts() {
  const { toggle, closeDrawer } = useSidebar();
  const route = useRoute();
  useEffect(closeDrawer, [route]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isVoiceShortcut(e)) {
        e.preventDefault();
        if (!e.repeat) voice.shortcut();
        return;
      }
      if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== "o" && key !== "s") return;
      e.preventDefault();
      if (key === "o") startChat();
      else toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return null;
}

function SignedOutBanner() {
  if (!useApp((s) => s.signedOut)) return null;
  return (
    <div
      className="flex flex-none flex-wrap items-center justify-center gap-x-3.5 gap-y-2 border-b border-warn/40 bg-[color-mix(in_srgb,var(--warn)_14%,var(--background))] px-3.5 py-2 text-[13.5px]"
      role="alert"
    >
      <span>Your session ended. Reload the page to sign in again.</span>
      <Button variant="outline" size="sm" onClick={() => location.reload()}>
        <RotateCw /> Reload
      </Button>
    </div>
  );
}
