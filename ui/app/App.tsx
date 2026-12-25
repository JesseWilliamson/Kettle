import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { RotateCw } from "lucide-react";
import { accountId, preferences } from "../../account";
import { BlobContext, readLook } from "../Bot";
import { setAppearance, useAppearance } from "./appearance";
import { ChatView } from "./ChatView";
import { GraphView } from "./GraphView";
import { useRoute } from "./route";
import { sessionFor, startChat } from "./sessions";
import { SettingsView } from "./SettingsView";
import { Shell, type SidebarMode } from "./shell";
import { Logo, Sidebar } from "./Sidebar";
import { SourcesView } from "./SourcesView";
import { loadChats, loadGraph, loadUsage, useApp } from "./store";
import { Toasts, narrowQuery, useMedia } from "./ui";

const sidebarKey = "fillament:sidebar";

export function App() {
  if (!accountId) return <Unavailable />;
  return <Signed />;
}

function Signed() {
  const route = useRoute();
  const narrow = useMedia(narrowQuery);
  const [hidden, setHidden] = useState(() => preferences.getItem(sidebarKey) === "hidden");
  const [drawer, setDrawer] = useState(false);
  const appearance = useAppearance();
  const signedOut = useApp((s) => s.signedOut);
  const chats = useApp((s) => s.chats);
  const mode: SidebarMode = narrow ? "drawer" : hidden ? "hidden" : "open";
  const hide = (value: boolean) => {
    setHidden(value);
    preferences.setItem(sidebarKey, value ? "hidden" : "shown");
  };
  useEffect(() => {
    void loadChats();
    void loadGraph();
    void loadUsage();
  }, []);
  useEffect(() => setDrawer(false), [route]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "o") {
        e.preventDefault();
        startChat();
      } else if (key === "s") {
        e.preventDefault();
        if (narrow) setDrawer((d) => !d);
        else hide(!hidden);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useEffect(() => {
    const name =
      route.view === "chat"
        ? route.chatId
          ? chats?.find((c) => c.id === route.chatId)?.title || "Chat"
          : "New chat"
        : route.view === "graph"
          ? "Graph"
          : route.view === "sources"
            ? "Sources"
            : "Settings";
    document.title = name + " · Fillament";
  }, [route, chats]);
  const session = route.view === "chat" ? sessionFor(route.chatId) : undefined;
  return (
    <BlobContext.Provider
      value={{ look: readLook(appearance.blob), change: (look) => setAppearance({ blob: JSON.stringify(look) }) }}
    >
      <Shell.Provider value={{ sidebar: mode, showSidebar: () => (narrow ? setDrawer(true) : hide(false)) }}>
        <a
          className="fa-skip"
          href="#fa-main"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById("fa-main")?.focus();
          }}
        >
          Skip to content
        </a>
        <div className="fa-app" data-sidebar={mode}>
          {mode === "open" && <Sidebar drawer={false} onClose={() => hide(true)} />}
          {mode === "drawer" && (
            <Dialog.Root open={drawer} onOpenChange={setDrawer}>
              <Dialog.Portal>
                <Dialog.Overlay className="fa-overlay fa-drawer-overlay" />
                <Dialog.Content className="fa-drawer" aria-describedby={undefined}>
                  <Dialog.Title className="fa-sr">Menu</Dialog.Title>
                  <Sidebar drawer onClose={() => setDrawer(false)} />
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          )}
          <main id="fa-main" className="fa-main" tabIndex={-1}>
            {signedOut && (
              <div className="fa-banner" role="alert">
                <span>Your session ended. Reload the page to sign in again.</span>
                <button className="fa-btn fa-btn-small" onClick={() => location.reload()}>
                  <RotateCw /> Reload
                </button>
              </div>
            )}
            {route.view === "chat" && session && (
              <ChatView key={session.uid} chatId={route.chatId} messageId={route.messageId} />
            )}
            {route.view === "graph" && <GraphView nodeId={route.nodeId} />}
            {route.view === "sources" && <SourcesView sourceId={route.sourceId} />}
            {route.view === "settings" && <SettingsView section={route.section} />}
          </main>
        </div>
        <Toasts />
      </Shell.Provider>
    </BlobContext.Provider>
  );
}

/** Outside the account site (no signed-in account) there is nothing to show. */
function Unavailable() {
  return (
    <main className="fa-unavailable">
      <Logo />
      <h1>Fillament</h1>
      <p>Sign in to chat with Claude and build your knowledge graph.</p>
      <a className="fa-btn fa-btn-primary" href="https://fillament.xyz">
        Open Fillament
      </a>
    </main>
  );
}
