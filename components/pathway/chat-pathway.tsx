"use client";

// The pathway where the chat shows it: the strip under the header, the map in
// the reply that started it, and the large map in a dialog, or a sheet on a
// phone. The strip, the map and the lines about changes all open that one.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, X } from "lucide-react";
import { useMedia } from "@/components/graph/use-media";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { relatedTo } from "@/lib/pathway";
import { MAPPED_OUT, type Piece } from "@/lib/schema/pathway";
import { navigate } from "@/lib/route";
import { useSession, type LocalMessage, type Session } from "@/lib/sessions";
import { useApp } from "@/lib/store";
import { PathwayBody } from "./pathway-body";
import { PathwayMap } from "./pathway-map";
import { PathwayStrip } from "./pathway-strip";

const usePhone = () => useMedia("(max-width: 767px)");
const OpenMap = createContext<(piece?: string) => void>(() => {});

/** The chat's messages with the pathway around them, if the chat has one. */
export function ChatPathway({ session, children }: { session: Session; children: ReactNode }) {
  const view = useSession(session);
  const nodes = useApp((s) => s.graph?.nodes);
  const phone = usePhone();
  // The chat whose map is open, and the piece whose details are.
  const [shown, setShown] = useState<{ chat: number; piece?: string }>();
  // Where the focus goes when it closes.
  const back = useRef<HTMLElement | null>(null);
  const { pathway, chatId, busy } = view;
  const open = !!pathway && shown?.chat === session.uid;
  const select = (piece?: string) => setShown({ chat: session.uid, piece });
  const close = () => setShown(undefined);
  const show = (piece?: string) => {
    back.current = document.activeElement as HTMLElement | null;
    // Beside the large map there is room for the current piece as well.
    select(piece ?? (phone ? undefined : (pathway?.current ?? pathway?.next ?? undefined)));
  };
  const go = (piece: Piece) => {
    session.goTo(piece);
    // The map would hide the reply. On a phone the keyboard would, too.
    if (!phone) back.current = document.getElementById("message-" + session.uid);
    close();
  };

  const Title = phone ? SheetTitle : DialogTitle;
  const Close = phone ? SheetClose : DialogClose;
  const body = pathway && (
    <PathwayBody
      pathway={pathway}
      piece={pathway.pieces.find((p) => p.id === shown?.piece)}
      sheet={phone}
      title={
        <Title className="text-base leading-normal font-semibold wrap-anywhere">
          <span className="sr-only">Map of </span>
          {pathway.topic}
        </Title>
      }
      close={
        <Close asChild>
          <Button variant="ghost" size="icon" aria-label="Close map" title="Close map">
            <X />
          </Button>
        </Close>
      }
      busy={busy}
      relatedTo={(piece) => {
        const asked = new Map(view.messages.flatMap((m) => (m.piece ? [[m.id, m.piece] as const] : [])));
        return relatedTo(piece, chatId ?? "", asked, nodes ?? []);
      }}
      onSelect={select}
      onGo={go}
      onMark={(piece, mark) => void session.mark(piece, mark)}
      onOpenProposition={(nodeId) => navigate({ view: "graph", nodeId })}
    />
  );
  const content = {
    showCloseButton: false,
    "aria-describedby": undefined,
    onOpenAutoFocus: (e: Event) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).focus();
    },
    onCloseAutoFocus: (e: Event) => {
      e.preventDefault();
      back.current?.focus({ preventScroll: true });
    },
  };
  return (
    <OpenMap value={show}>
      {pathway && <PathwayStrip pathway={pathway} busy={busy} onOpen={() => show()} onGo={go} />}
      {children}
      {phone ? (
        <Sheet open={open} onOpenChange={close}>
          <SheetContent className="w-full gap-0 border-0 sm:max-w-[440px] sm:border-l" {...content}>
            {body}
          </SheetContent>
        </Sheet>
      ) : (
        <Dialog open={open} onOpenChange={close}>
          <DialogContent
            className="flex h-[min(780px,calc(100dvh-64px))] flex-col gap-0 overflow-hidden rounded-xl p-0 motion-reduce:animate-none sm:max-w-[min(1180px,calc(100%-64px))]"
            {...content}
          >
            {body}
          </DialogContent>
        </Dialog>
      )}
    </OpenMap>
  );
}

/**
 * The map in the reply that started the pathway, always as it is now. Where a
 * later reply changed it, a line says so and opens it.
 */
export function MessageMap({ message, session }: { message: LocalMessage; session: Session }) {
  const { pathway, messages } = useSession(session);
  const show = useContext(OpenMap);
  if (!pathway || !message.map) return null;
  // A pathway can be replaced by another. One reply can also start and change it.
  const start = messages.findLast((m) => m.map?.startsWith(MAPPED_OUT)) ?? messages.find((m) => m.map);
  if (start?.id !== message.id)
    return (
      <button
        className="inline-flex min-h-7 items-center gap-1 self-start text-left text-[13px] text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"
        aria-haspopup="dialog"
        onClick={() => show()}
      >
        {message.map} <ChevronRight className="size-3.5" />
      </button>
    );
  return (
    <MapFrame>{(narrow) => <PathwayMap still pathway={pathway} narrow={narrow} onSelect={show} />}</MapFrame>
  );
}

/** Says whether the column is narrow: the window can be wide and the column not.
    Its content can change height, as when the map is drawn, without moving a
    conversation away from its end. */
function MapFrame({ children }: { children: (narrow: boolean) => ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState<boolean>();
  useLayoutEffect(() => {
    const box = frame.current!;
    const measure = () => setNarrow(box.clientWidth < 640);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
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
      {narrow !== undefined && children(narrow)}
    </div>
  );
}
