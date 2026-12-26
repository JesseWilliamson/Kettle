"use client";

// The pathway where the chat shows it: the strip under the header, the panel
// beside the messages, and the map in the conversation. Which piece is open
// lives here, because all three can choose one.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { useMedia } from "@/components/graph/use-media";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { relatedTo } from "@/lib/pathway";
import type { Piece } from "@/lib/schema/pathway";
import { navigate } from "@/lib/route";
import { useSession, type LocalMessage, type Session } from "@/lib/sessions";
import { useApp } from "@/lib/store";
import { PathwayMap } from "./pathway-map";
import { PathwayPanel } from "./pathway-panel";
import { PathwayStrip } from "./pathway-strip";

const OpenPiece = createContext<(id?: string) => void>(() => {});

/** The chat's messages with the pathway around them, if the chat has one. */
export function ChatPathway({ session, children }: { session: Session; children: ReactNode }) {
  const view = useSession(session);
  const nodes = useApp((s) => s.graph?.nodes);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string>();
  const beside = useMedia("(min-width: 1180px)");
  const { pathway, chatId, busy } = view;
  // A new map opens beside the chat by itself: the reply it comes with usually
  // ends in a question, which scrolls the one in the conversation out of view.
  const [had, setHad] = useState(!!pathway);
  if (had !== !!pathway) {
    setHad(!!pathway);
    if (pathway && busy && beside) setOpen(true);
  }
  const go = (piece: Piece) => {
    session.goTo(piece);
    setSelected(undefined);
    // A sheet would hide the reply.
    if (!beside) setOpen(false);
  };
  const panel = pathway && open && (
    <PathwayPanel
      pathway={pathway}
      selected={selected}
      busy={busy}
      relatedTo={(piece) => {
        const asked = new Map(view.messages.flatMap((m) => (m.piece ? [[m.id, m.piece] as const] : [])));
        return relatedTo(piece, chatId ?? "", asked, nodes ?? []);
      }}
      onSelect={setSelected}
      onClose={() => setOpen(false)}
      onGo={go}
      onMark={(piece, mark) => void session.mark(piece, mark)}
      onOpenProposition={(nodeId) => navigate({ view: "graph", nodeId })}
    />
  );
  return (
    <OpenPiece
      value={(id) => {
        setSelected(id);
        setOpen(true);
      }}
    >
      {pathway && <PathwayStrip pathway={pathway} open={open} busy={busy} onToggle={() => setOpen(!open)} onGo={go} />}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
        {panel && beside && (
          <aside className="w-[420px] flex-none border-l" aria-label="Map">
            {panel}
          </aside>
        )}
      </div>
      {panel && !beside && (
        <Sheet open onOpenChange={setOpen}>
          <SheetContent className="w-full gap-0 border-0 sm:max-w-[440px] sm:border-l" showCloseButton={false} aria-describedby={undefined}>
            <SheetTitle className="sr-only">Map</SheetTitle>
            {panel}
          </SheetContent>
        </Sheet>
      )}
    </OpenPiece>
  );
}

/**
 * The map in the conversation. Only the latest one is drawn, and it stays up to
 * date; where the map changed before is a line that opens it.
 */
export function MessageMap({ message, session }: { message: LocalMessage; session: Session }) {
  const { pathway, messages } = useSession(session);
  const show = useContext(OpenPiece);
  const narrow = useMedia("(max-width: 639px)");
  if (!pathway || !message.map) return null;
  if (messages.findLast((m) => m.map)?.id !== message.id)
    return (
      <button
        className="inline-flex min-h-7 items-center gap-1 self-start text-left text-[13px] text-muted-foreground hover:text-foreground"
        onClick={() => show()}
      >
        {message.map} <ChevronRight className="size-3.5" />
      </button>
    );
  return (
    <KeepsEnd>
      <PathwayMap still pathway={pathway} narrow={narrow} onSelect={show} />
    </KeepsEnd>
  );
}

/** A frame whose content changes height, as the list gives way to the map,
    without moving a conversation away from its end. */
function KeepsEnd({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scroller = frame.current?.closest<HTMLElement>("[data-scroller]");
    if (!scroller) return;
    const box = frame.current!;
    let gap = 0;
    let height = 0;
    const measure = () => {
      gap = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      height = box.offsetHeight;
    };
    // Scrolling that a change of height caused comes before the observer.
    const scrolled = () => void (box.offsetHeight === height && measure());
    measure();
    const watch = new ResizeObserver(() => {
      if (gap < 80) scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight - gap;
      measure();
    });
    watch.observe(box);
    scroller.addEventListener("scroll", scrolled);
    return () => {
      watch.disconnect();
      scroller.removeEventListener("scroll", scrolled);
    };
  }, []);
  return (
    <div ref={frame} className="my-1 rounded-xl border bg-sidebar/60">
      {children}
    </div>
  );
}
