"use client";

// What a note shows from elsewhere: pictures, drawings, other notes, pieces of
// the graph, chats and what was made in them, pages of other sites.
import dynamic from "next/dynamic";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import type { Node } from "prosemirror-model";
import { AppWindow, Captions, ExternalLink, FileText, ImageOff, Link2, Maximize2, MessageSquare, PenLine, RotateCw, SquareDashed } from "lucide-react";
import { Spinner } from "@/components/spinner";
import { Statement } from "@/components/statement";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ViewLink } from "@/components/view-link";
import { api, type Chat, type Note } from "@/lib/api";
import { useThemed } from "@/lib/draw/theme";
import { schema } from "@/lib/editor/schema";
import { hostOf } from "@/lib/editor/text";
import { when } from "@/lib/format";
import { interactiveUrl } from "@/lib/account";
import { useNotes } from "@/lib/notes";
import { isDatabaseId } from "@/lib/schema/database";
import { noteAt } from "@/lib/schema/notes";
import { lookup, requestNodes, useApp } from "@/lib/store";
import { allow, embedPage, framed, isAllowed } from "./frames";
import { isDrawing, isPicture, usePicture } from "./pictures";
import type { Setting } from "./views";

const { nodes } = schema;
const Still = dynamic(() => import("./still").then((m) => m.Still), { ssr: false });
const DiagramCard = dynamic(() => import("@/components/diagram/diagram").then((m) => m.DiagramCard), { ssr: false });
const SketchFigure = dynamic(() => import("@/components/sketch/sketch").then((m) => m.SketchFigure), { ssr: false });
const DatabaseBlock = dynamic(() => import("@/components/database/database"), { ssr: false });
const Interactive = dynamic(() => import("@/components/interactive/interactive").then((m) => m.Page), { ssr: false });

type Props = { node: Node; change: (attrs: object) => void; setting: Setting };
/** What can't be shown leaves the rest of the note alone. */
class Safe extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  render = () => (this.state.broken ? <Gone icon={<SquareDashed />} again={() => this.setState({ broken: false })}>This couldn’t be shown</Gone> : this.props.children);
}
export const renderEmbed: Setting["embed"] = (node, change, setting) => <Safe>{show(node, change, setting)}</Safe>;
const show: Setting["embed"] = (node, change, setting) => {
  const props = { node, change, setting };
  if (node.type === nodes.bit) return <Bit node={node} />;
  if (node.type === nodes.frame) return node.attrs.look === "card" ? <Card {...props} /> : <Frame {...props} />;
  const { target } = node.attrs as { target: string };
  if (isPicture(target) || isDrawing(target)) return <Picture {...props} />;
  if (isDatabaseId(target) as boolean) return <DatabaseBlock id={target} noteId={setting.noteId} still={setting.still} />;
  const made = /^(c_[0-9A-Za-z]{12})\/([dis]_[0-9A-Za-z]{12})$/.exec(target);
  if (made) return <FromChat chatId={made[1]} id={made[2]} />;
  if (/^c_[0-9A-Za-z]{12}$/.test(target)) return <ChatCard id={target} />;
  if (/^n_\w{4,40}$/.test(target)) return <Piece id={target} />;
  if (/\.(png|jpe?g|gif|webp|svg|bmp|avif|heic|pdf|mp3|mp4|mov|wav)$/i.test(target.split("|")[0])) return <Gone icon={<ImageOff />}>{target.split("/").at(-1)} wasn’t imported</Gone>;
  return <NoteInside target={target} depth={setting.depth ?? 0} />;
};

const card = "rounded-lg border bg-raised";
const Gone = ({ icon, children, again }: { icon: ReactNode; children: ReactNode; again?: () => void }) => (
  <div className={cn(card, "flex min-h-12 items-center gap-2.5 border-dashed px-3.5 py-2 text-[13.5px] text-muted-foreground [&>svg]:size-4 [&>svg]:flex-none")}>
    {icon} <span className="min-w-0 flex-1 truncate">{children}</span>
    {again && (
      <Button variant="ghost" size="sm" onClick={again}>
        <RotateCw /> Try again
      </Button>
    )}
  </div>
);
const Waiting = ({ height = 48 }: { height?: number }) => (
  <div className={cn(card, "grid place-items-center text-muted-foreground")} style={{ height }}>
    <Spinner label="Loading" />
  </div>
);
/** True once it is about to be seen. */
function useNear() {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !box.current) return;
    const watch = new IntersectionObserver((seen) => seen.some((s) => s.isIntersecting) && setNear(true), { rootMargin: "600px" });
    watch.observe(box.current);
    return () => watch.disconnect();
  });
  return [box, near] as const;
}
/** Buttons over something, seen when it is pointed at or selected. */
const Tools = ({ children }: { children: ReactNode }) => (
  <div className="ne-tools absolute top-2 right-2 z-2 flex gap-0.5 rounded-[10px] border border-input bg-popover p-0.5 shadow-soft print:hidden" data-own>
    {children}
  </div>
);
const Tool = ({ name, children, ...props }: { name: string; children: ReactNode; onClick?: () => void; "aria-pressed"?: boolean }) => (
  <Button type="button" variant="ghost" size="icon" className="size-8 rounded-md aria-pressed:bg-accent pointer-coarse:size-11 [&_svg]:size-4" aria-label={name} title={name} {...props}>
    {children}
  </Button>
);

/** Something as wide as one makes it, by its sides. */
function Sized({ width, onWidth, editable, children, className }: { width: number | null; onWidth: (width: number | null) => void; editable: boolean; children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState<number | null>(null);
  const shown = now ?? width;
  const most = () => box.current!.parentElement!.clientWidth;
  const press = (side: 1 | -1) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button) return;
    e.preventDefault();
    e.stopPropagation();
    const [start, from] = [e.clientX, box.current!.offsetWidth];
    let to = from;
    const move = (e: PointerEvent) => setNow((to = Math.round(Math.max(80, Math.min(most(), from + (e.clientX - start) * side * 2)))));
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      setNow(null);
      if (to !== from) onWidth(to >= most() - 4 ? null : to);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };
  const key = (e: React.KeyboardEvent) => {
    const by = e.key === "ArrowRight" ? 40 : e.key === "ArrowLeft" ? -40 : 0;
    if (!by) return;
    e.preventDefault();
    const to = Math.max(80, Math.min(most(), box.current!.offsetWidth + by));
    onWidth(to >= most() - 4 ? null : to);
  };
  return (
    <div ref={box} className={cn("group/size relative mx-auto max-w-full", className)} style={{ width: shown ?? undefined }}>
      {children}
      {editable &&
        ([-1, 1] as const).map((side) => (
          <button
            key={side}
            type="button"
            tabIndex={side > 0 ? 0 : -1}
            className={cn("ne-side absolute top-0 grid h-full w-4 touch-none cursor-ew-resize place-items-center pointer-coarse:w-8", side > 0 ? "right-0" : "left-0")}
            aria-label={side > 0 ? "Width. Arrow keys change it" : undefined}
            aria-hidden={side < 0 || undefined}
            onPointerDown={press(side)}
            onKeyDown={key}
          >
            <span className="h-12 max-h-[60%] w-1.5 rounded-full border border-black/40 bg-white/90" />
          </button>
        ))}
    </div>
  );
}
function Caption({ value, onChange, editable, open }: { value: string; onChange: (value: string) => void; editable: boolean; open: boolean }) {
  const [text, setText] = useState(value);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => setText(value), [value]);
  useEffect(() => void (open && field.current?.focus()), [open]);
  if (!editable) return value ? <p className="px-2 pt-1.5 text-center text-[13.5px] text-muted-foreground">{value}</p> : null;
  if (!value && !open) return null;
  return (
    <input
      ref={field}
      className="mt-1 block w-full bg-transparent px-2 py-0.5 text-center text-[13.5px] text-muted-foreground outline-none! placeholder:text-faint max-sm:text-base"
      placeholder="Caption"
      aria-label="Caption"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onChange(text)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter" || e.key === "Escape") (e.preventDefault(), e.currentTarget.blur());
      }}
    />
  );
}

function Picture({ node, change, setting }: Props) {
  const { target, caption, width } = node.attrs;
  const drawn = isDrawing(target);
  const [box, near] = useNear();
  const { url, drawing, state, again } = usePicture(target, near);
  const themed = useThemed(drawn ? url : undefined, drawing ?? {}, "--background");
  const shown = drawn ? themed : url;
  const [captioning, setCaptioning] = useState(false);
  const [large, setLarge] = useState(false);
  const editable = !setting.still;
  const draw = () => setting.ui.setState({ drawing: { id: target, pos: -1 } });
  return (
    <div ref={box} className="py-1.5">
      {state === "missing" ? (
        <Gone icon={<ImageOff />} again={again}>{drawn ? "This drawing" : "This picture"} couldn’t be loaded</Gone>
      ) : !shown ? (
        <Waiting height={180} />
      ) : (
        <Sized width={width} onWidth={(width) => change({ width })} editable={editable} className={width ? undefined : "w-fit"}>
          <img className={cn("block rounded-md", width ? "w-full" : "max-h-[70dvh] max-w-full")} src={shown} alt={caption || (drawn ? "Drawing" + (drawing?.text ? ": " + drawing.text.slice(0, 200) : "") : "Picture")} draggable={false} onDoubleClick={drawn && editable ? draw : () => setLarge(true)} />
          <Tools>
            {drawn && editable && <Tool name="Edit drawing" onClick={draw}><PenLine /></Tool>}
            {editable && <Tool name="Caption" onClick={() => setCaptioning(true)}><Captions /></Tool>}
            <Tool name="View large" onClick={() => setLarge(true)}><Maximize2 /></Tool>
          </Tools>
          {state === "unstored" && (
            <p className="absolute inset-x-2 bottom-2 flex items-center justify-between gap-2 rounded-md bg-popover py-1 pr-1 pl-3 text-[13px] text-danger shadow-soft" role="alert">
              Not stored yet
              <Button variant="ghost" size="sm" onClick={again}><RotateCw /> Try again</Button>
            </p>
          )}
        </Sized>
      )}
      <Caption value={caption} open={captioning} editable={editable} onChange={(caption) => (change({ caption }), setCaptioning(false))} />
      {large && (
        <Dialog open onOpenChange={setLarge}>
          <DialogContent className="flex h-[calc(100dvh-32px)] items-center justify-center bg-background p-4 sm:max-w-[min(1400px,calc(100%-2rem))]" aria-describedby={undefined}>
            <DialogTitle className="sr-only">{caption || "Picture"}</DialogTitle>
            <img className="max-h-full max-w-full object-contain" src={shown} alt={caption} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

// From Learnbetter -----------------------------------------------------------------------
/** Notes that are shown inside others, asked for once and again when they change. */
const inside = new Map<string, { at: string; note: Promise<Note> }>();
function NoteInside({ target, depth }: { target: string; depth: number }) {
  const list = useNotes((s) => s.list);
  const found = list && noteAt(list, target);
  const here = useNotes((s) => (found ? s.docs[found.id] : undefined));
  const [note, setNote] = useState<Note | null>();
  const [box, near] = useNear();
  const part = target.split("#")[1];
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!found || !near) return;
    let kept = inside.get(found.id);
    if (kept?.at !== found.updatedAt) inside.set(found.id, (kept = { at: found.updatedAt, note: api.note(found.id) }));
    let current = true;
    kept.note.then(
      (n) => current && setNote(n),
      () => current && (inside.delete(found.id), setNote(null)),
    );
    return () => void (current = false);
  }, [found?.id, found?.updatedAt, near]);
  if (list && !found) return <Gone icon={<FileText />}>There is no note “{target.split("#")[0]}”</Gone>;
  const text = here?.load === "ready" ? here.text : note?.text;
  // A note in a note in a note is only named.
  const deep = depth >= 2;
  return (
    <div ref={box} className={cn(card, "my-1 overflow-hidden")} role="group" aria-label={found?.name ?? "Note"}>
      {found ? (
        <ViewLink to={{ view: "note", noteId: found.id }} className="flex min-h-11 items-center gap-2 px-4 py-2 text-[14px] font-[560] hover:underline">
          {found.icon ? <span aria-hidden="true">{found.icon}</span> : <FileText className="size-4 text-muted-foreground" aria-hidden="true" />}
          <span className="min-w-0 truncate">{found.name}{part && <span className="text-muted-foreground"> › {part}</span>}</span>
        </ViewLink>
      ) : (
        <Waiting />
      )}
      {!deep && found && (note === null ? <p className="px-4 pb-3 text-[13.5px] text-danger">Couldn’t load it</p> : text !== undefined && (
        <Long open={open} onOpen={() => setOpen(true)}>
          <Still id={found.id} text={text} part={part} depth={depth + 1} embed={renderEmbed} />
        </Long>
      ))}
    </div>
  );
}
/** Shows the beginning of something long, and the rest when asked. */
function Long({ open, onOpen, children }: { open: boolean; onOpen: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);
  useEffect(() => {
    const watch = new ResizeObserver(() => box.current && setCut(box.current.scrollHeight > box.current.clientHeight + 8));
    watch.observe(box.current!.firstElementChild!);
    return () => watch.disconnect();
  }, []);
  return (
    <div className="relative px-4 pb-3">
      <div ref={box} className={cn("overflow-hidden", !open && "max-h-[420px]")}>
        <div>{children}</div>
      </div>
      {cut && !open && (
        <div className="absolute inset-x-0 bottom-0 flex justify-center bg-linear-to-t from-raised to-transparent pt-14 pb-2">
          <Button variant="outline" size="sm" onClick={onOpen}>Show all</Button>
        </div>
      )}
    </div>
  );
}
function Piece({ id }: { id: string }) {
  const node = useApp((s) => (void s.cacheVersion, s.index?.nodes.get(id) ?? s.cache.get(id)));
  useEffect(() => requestNodes([id]), [id]);
  if (lookup(id) === null) return <Gone icon={<SquareDashed />}>This isn’t in your graph any more</Gone>;
  if (!node) return <Waiting />;
  return (
    <ViewLink to={{ view: "graph", nodeId: id }} className={cn(card, "my-1 flex gap-3 px-4 py-3 hover:bg-accent")}>
      <span className="mt-[7px] size-2 flex-none rounded-full bg-brand" aria-hidden="true" />
      <span className="min-w-0">
        <span className="block text-[14.5px] font-[560]">{node.name}</span>
        <span className="block text-[14px] text-muted-foreground"><Statement text={node.statement} /></span>
      </span>
    </ViewLink>
  );
}
function ChatCard({ id }: { id: string }) {
  const chats = useApp((s) => s.chats);
  const chat = chats?.find((c) => c.id === id);
  if (chats && !chat) return <Gone icon={<MessageSquare />}>This chat isn’t here any more</Gone>;
  return (
    <ViewLink to={{ view: "chat", chatId: id }} className={cn(card, "my-1 flex min-h-12 items-center gap-3 px-4 py-2.5 hover:bg-accent")}>
      <MessageSquare className="size-4 flex-none text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate text-[14.5px] font-[530]">{chat?.title || "Chat"}</span>
      {chat && <span className="flex-none text-[12.5px] text-faint">{when(chat.updatedAt)}</span>}
    </ViewLink>
  );
}
const chatsRead = new Map<string, Promise<Chat>>();
export const readChat = (id: string) => {
  let chat = chatsRead.get(id);
  if (!chat) {
    chatsRead.set(id, (chat = api.chat(id)));
    chat.catch(() => chatsRead.delete(id));
    setTimeout(() => chatsRead.delete(id), 60_000);
  }
  return chat;
};
export const madeIn = (chat: Chat) => ({
  diagrams: chat.messages.flatMap((m) => m.diagrams ?? []),
  sketches: chat.messages.flatMap((m) => m.sketches ?? []),
  pages: chat.messages.flatMap((m) => m.interactives ?? []),
});
function FromChat({ chatId, id }: { chatId: string; id: string }) {
  const [box, near] = useNear();
  const [made, setMade] = useState<ReturnType<typeof madeIn>>();
  const [failed, setFailed] = useState<"gone" | "error">();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!near) return;
    let current = true;
    setFailed(undefined);
    readChat(chatId).then((chat) => current && setMade(madeIn(chat)), (e) => current && setFailed(e.status === 404 ? "gone" : "error"));
    return () => void (current = false);
  }, [chatId, near, tries]);
  // The newest version of it.
  const newest = <T extends { id: string; version: number }>(all: T[]) => all.filter((a) => a.id === id).sort((a, b) => b.version - a.version)[0];
  const [diagram, sketch, page] = made ? [newest(made.diagrams), newest(made.sketches), newest(made.pages)] : [];
  return (
    <div ref={box} className="my-1.5" data-own>
      {failed ? (
        <Gone icon={<MessageSquare />} again={failed === "error" ? () => setTries(tries + 1) : undefined}>{failed === "gone" ? "The chat with this isn’t here any more" : "Couldn’t load this"}</Gone>
      ) : !made ? (
        <Waiting height={240} />
      ) : diagram ? (
        <DiagramCard data={diagram} />
      ) : sketch ? (
        <SketchFigure data={sketch} />
      ) : page && interactiveUrl ? (
        <Interactive id={page.id} version={page.version} title={page.title} />
      ) : (
        <Gone icon={<MessageSquare />}>This isn’t in the chat any more</Gone>
      )}
    </div>
  );
}

// From other sites -----------------------------------------------------------------------
function As({ look, change, url }: { look?: "frame" | "card"; change: Props["change"]; url: string }) {
  return (
    <>
      {look && framed(url) && (
        <Tool name={look === "frame" ? "Show as a card" : "Show the page"} onClick={() => (look === "card" && allow(url), change({ look: look === "frame" ? "card" : "frame" }))}>
          {look === "frame" ? <Link2 /> : <AppWindow />}
        </Tool>
      )}
      <Button variant="ghost" size="icon" className="size-8 rounded-md pointer-coarse:size-11 [&_svg]:size-4" aria-label="Open in a new tab" title="Open in a new tab" asChild>
        <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink /></a>
      </Button>
    </>
  );
}
function Card({ node, change, setting }: Props) {
  const { url, title } = node.attrs;
  return (
    <div className="relative my-1">
      <a href={url} target="_blank" rel="noopener noreferrer" className={cn(card, "flex min-h-14 flex-col justify-center px-4 py-2.5 hover:bg-accent")}>
        <span className="truncate text-[14.5px] font-[530]">{title || hostOf(url)}</span>
        <span className="truncate text-[12.5px] text-muted-foreground">{url.replace(/^https?:\/\/(www\.)?/, "")}</span>
      </a>
      {!setting.still && <Tools><As look="card" change={change} url={url} /></Tools>}
    </div>
  );
}
function Frame({ node, change, setting }: Props) {
  const { url, title, width } = node.attrs;
  const [box, near] = useNear();
  const [ok, setOk] = useState(() => isAllowed(url));
  const [size, setSize] = useState<{ w: number; h: number }>();
  const [failed, setFailed] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const to = framed(url);
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || typeof e.data !== "string" || e.data.length > 200) return;
      try {
        const { k, w, h } = JSON.parse(e.data);
        if (k === "failed") setFailed(true);
        else if (k === "shown" && w > 0 && h > 0) setSize({ w: Math.min(w, 8000), h: Math.min(h, 8000) });
      } catch {}
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, []);
  if (!to) return <Card node={node} change={change} setting={setting} />;
  const { picture, video, name } = to;
  if (!ok || failed)
    return (
      <div className={cn(card, "my-1 flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 py-2 pr-2 pl-4")}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14.5px] font-[530]">{title || (picture ? "Picture" : name)}</span>
          <span className="block truncate text-[12.5px] text-muted-foreground">{failed ? "Couldn’t be loaded · " : ""}{url.replace(/^https?:\/\/(www\.)?/, "")}</span>
        </span>
        <Button variant="outline" size="sm" className="pointer-coarse:h-11" onClick={() => (allow(url), setFailed(false), setOk(true))}>
          {failed ? "Try again" : "Show"}
        </Button>
        <As change={change} url={url} />
      </div>
    );
  return (
    <div ref={box} className="py-1.5">
      <Sized width={width ?? (picture && size ? size.w : null)} onWidth={(width) => change({ width })} editable={!setting.still}>
        <div className={cn("overflow-hidden rounded-lg", !picture && "border bg-secondary")} style={{ aspectRatio: picture ? (size ? `${size.w} / ${size.h}` : "3 / 2") : video ? "16 / 9" : undefined, height: picture || video ? undefined : 480 }}>
          {near && (
            <iframe
              ref={frame}
              className="block size-full border-0"
              title={title || name}
              src={embedPage(to)}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation"
              allow="fullscreen; picture-in-picture; encrypted-media"
              referrerPolicy="no-referrer"
            />
          )}
        </div>
        <Tools><As look="frame" change={change} url={url} /></Tools>
      </Sized>
      {title && <p className="px-2 pt-1.5 text-center text-[13.5px] text-muted-foreground">{title}</p>}
    </div>
  );
}
/** In the middle of a line there is only its name. */
const Bit = ({ node }: { node: Node }) => <span className="rounded-[5px] bg-secondary px-1.5 text-[0.9em] text-muted-foreground" title={node.attrs.raw}>{node.attrs.words || "Picture"}</span>;
