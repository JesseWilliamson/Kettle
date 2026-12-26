"use client";

// The pathway where the chat shows it: the strip under the header and the map
// in a floating window, or in a sheet where a window doesn't fit. In the
// conversation a line says when the map was made or changed.
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { VoiceIndicator } from "@/components/voice/voice-button";
import { progressText, relatedTo } from "@/lib/pathway";
import { fits, layout, setMapWindow, useMapWindow, type Size } from "@/lib/pathway-window";
import type { Piece } from "@/lib/schema/pathway";
import { navigate } from "@/lib/route";
import { useSession, type LocalMessage, type Session } from "@/lib/sessions";
import { useApp } from "@/lib/store";
import { closePad, useOpenPad } from "@/lib/thinkpad/pads";
import { ListButton, PathwayBody } from "./pathway-body";
import { PathwayStrip } from "./pathway-strip";
import { PathwayWindow } from "./pathway-window";

const OpenMap = createContext<() => void>(() => {});

/** The chat's messages with the pathway around them, if the chat has one. */
export function ChatPathway({ session, children }: { session: Session; children: ReactNode }) {
  const view = useSession(session);
  const nodes = useApp((s) => s.graph?.nodes);
  const saved = useMapWindow();
  const row = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState<Size>();
  const [drawing, setDrawing] = useState<Size>();
  const [sheet, setSheet] = useState(false);
  const [asList, setAsList] = useState(false);
  const [chosen, setChosen] = useState<{ chat: number; piece?: string }>();
  const { pathway, chatId, busy } = view;

  useLayoutEffect(() => {
    const el = row.current!;
    const measure = () => setArea({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const floats = !!area && fits(area);
  // The window opens by itself with the chat's map, until the person closes it.
  // It would lie over the thinkpad, so it makes way while that is open.
  const padOpen = useOpenPad() !== undefined;
  const open = floats ? !saved.closed && !padOpen : sheet;
  const setOpen = (open: boolean) => {
    if (open && padOpen) closePad();
    if (floats) setMapWindow({ closed: !open });
    else setSheet(open);
  };
  const show = () => {
    setOpen(true);
    if (floats) setMapWindow({ folded: false });
  };
  const select = (piece?: string) => setChosen({ chat: session.uid, piece });
  const toMessage = () => document.getElementById("message-" + session.uid)?.focus();
  const go = (piece: Piece) => {
    session.goTo(piece);
    select();
    // A sheet would hide the reply.
    setSheet(false);
    if (floats) toMessage();
  };

  const find = (id?: string | null) => pathway?.pieces.find((p) => p.id === id);
  const picked = chosen?.chat === session.uid ? find(chosen.piece) : undefined;
  const at = area && layout(saved, area, drawing, !!picked);
  const room = pathway && floats && open ? at?.room : undefined;
  const body = pathway && at && (
    <PathwayBody
      pathway={pathway}
      piece={picked}
      asList={asList}
      height={at.map}
      busy={busy}
      relatedTo={(piece) => {
        const asked = new Map(view.messages.flatMap((m) => (m.piece ? [[m.id, m.piece] as const] : [])));
        return relatedTo(piece, chatId ?? "", asked, nodes ?? []);
      }}
      onSelect={select}
      onDrawn={setDrawing}
      onGo={go}
      onMark={(piece, mark) => void session.mark(piece, mark)}
      onOpenProposition={(nodeId) => navigate({ view: "graph", nodeId })}
    />
  );
  const list = <ListButton asList={asList} onChange={setAsList} />;
  return (
    <OpenMap value={show}>
      {pathway && <PathwayStrip pathway={pathway} open={open} busy={busy} onToggle={() => setOpen(!open)} onGo={go} />}
      <div ref={row} className="relative flex min-h-0 flex-1">
        {pathway && floats && open && (
          <PathwayWindow
            title={pathway.topic}
            folded={!!saved.folded}
            style={at!.style}
            area={area}
            tools={list}
            onClose={() => {
              setOpen(false);
              toMessage();
            }}
            onEscape={toMessage}
          >
            {body}
          </PathwayWindow>
        )}
        <div className="flex min-w-0 flex-1 flex-col" style={{ paddingLeft: room?.left, paddingRight: room?.right }}>
          {children}
        </div>
      </div>
      {pathway && !floats && (
        <Sheet open={sheet} onOpenChange={setSheet}>
          <SheetContent className="w-full gap-0 border-0 sm:max-w-[440px] sm:border-l" showCloseButton={false} aria-describedby={undefined}>
            <header className="flex flex-none items-center gap-0.5 py-2.5 pr-2.5 pl-[18px]">
              <div className="min-w-0 flex-1">
                <SheetTitle className="text-base font-semibold wrap-anywhere">
                  <span className="sr-only">Map of </span>
                  {pathway.topic}
                </SheetTitle>
                <p className="text-[13px] text-muted-foreground">{progressText(pathway)}</p>
              </div>
              {/* The sheet covers the voice row. */}
              <VoiceIndicator covers className="mr-1" />
              {list}
              <SheetClose asChild>
                <Button variant="ghost" size="icon" aria-label="Close map" title="Close map">
                  <X />
                </Button>
              </SheetClose>
            </header>
            {body}
          </SheetContent>
        </Sheet>
      )}
    </OpenMap>
  );
}

/** Says in the conversation that the map was made or changed, and opens it. */
export function MessageMap({ message }: { message: LocalMessage }) {
  const show = useContext(OpenMap);
  if (!message.map) return null;
  return (
    <button
      className="inline-flex min-h-7 items-center gap-1 self-start text-left text-[13px] text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"
      onClick={show}
    >
      {message.map} <ChevronRight className="size-3.5" />
    </button>
  );
}
