"use client";

// Choosing what to put in a note: another note, a piece of the graph, something
// from a chat, an address, a picture, a drawing.
import dynamic from "next/dynamic";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Node } from "prosemirror-model";
import { AppWindow, ChartSpline, Link2, MessageSquare, PenTool, RectangleHorizontal, Shapes, SquareKanban } from "lucide-react";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useMedia } from "@/components/graph/use-media";
import { failure, type NoteDrawing } from "@/lib/api";
import { api } from "@/lib/api";
import { clearDraft, latestDraft, type PadDraft } from "@/lib/draw/pads";
import { safeHref, schema } from "@/lib/editor/schema";
import { useNotes } from "@/lib/notes";
import { loadDatabases, useDatabases } from "@/lib/databases";
import { ensureGraph, useApp } from "@/lib/store";
import { madeIn, readChat } from "./embeds";
import type { NoteEditor } from "./engine";
import { Float } from "./float";
import { allow, framed } from "./frames";
import { Choices, optionId, useChoice } from "./list";
import { PickerBox, useUI } from "./overlays";
import { newId, store, takePicture } from "./pictures";
import type { Choice } from "./ui";

const { nodes } = schema;
const Whiteboard = dynamic(() => import("@/components/draw/editor"), { ssr: false, loading: () => <div className="grid size-full place-items-center"><Spinner label="Loading" /></div> });
const embed = (target: string) => nodes.embed.create({ target });

export function Inserts({ editor }: { editor: NoteEditor }) {
  const insert = useUI(editor, (s) => s.insert);
  const drawing = useUI(editor, (s) => s.drawing);
  return (
    <>
      {insert === "link" ? <AddressField editor={editor} /> : insert && <Find key={insert} editor={editor} what={insert} />}
      {drawing && <Drawing editor={editor} {...drawing} />}
      <AddressChoice editor={editor} />
    </>
  );
}

/** Puts blocks where the cursor is, or at a place between blocks. */
export function put(editor: NoteEditor, all: Node[], pos: number | null = null) {
  if (pos === null) return editor.putIn(all);
  editor.change((tr) => tr.insert(Math.min(pos, tr.doc.content.size), all));
}
const close = (editor: NoteEditor) => editor.ui.setState({ insert: null });

function Find({ editor, what }: { editor: NoteEditor; what: "note" | "graph" | "chat" | "database" }) {
  const notes = useNotes((s) => s.list);
  const graph = useApp((s) => s.graph);
  const chats = useApp((s) => s.chats);
  const databases = useDatabases((s) => s.list);
  const [chat, setChat] = useState<{ id: string; title: string }>();
  const [made, setMade] = useState<ReturnType<typeof madeIn>>();
  const [from] = useState(() => editor.view.state.selection.from);
  useEffect(() => void (what === "graph" && ensureGraph()), [what]);
  useEffect(() => void (what === "database" && loadDatabases().catch((e) => toast(failure(e), { tone: "error" }))), [what]);
  useEffect(() => {
    if (!chat) return;
    readChat(chat.id).then((c) => setMade(madeIn(c)), () => setMade({ diagrams: [], sketches: [], pages: [] }));
  }, [chat]);
  const at = () => editor.rect(from);
  const add = (target: string) => () => put(editor, [embed(target)]);
  const leave = () => {
    close(editor);
    editor.view.focus();
  };
  const choices = useMemo((): Choice[] => {
    if (what === "note") return (notes ?? []).filter((n) => n.id !== editor.id).map((n) => ({ id: n.id, label: n.name, icon: n.icon ?? <Link2 />, words: n.also?.join(" "), run: add(n.id) }));
    if (what === "database") return (databases ?? []).map((d) => ({ id: d.id, label: d.name || notes?.find((n) => n.links?.includes(d.id))?.name || "Untitled", icon: <SquareKanban />, run: add(d.id) }));
    if (what === "graph") return (graph?.nodes ?? []).map((n) => ({ id: n.id, label: n.name, icon: <span className="size-2 rounded-full bg-brand" />, words: n.statement, run: add(n.id) }));
    if (!chat) return (chats ?? []).map((c) => ({ id: c.id, label: c.title || "New chat", icon: <MessageSquare />, run: () => setChat({ id: c.id, title: c.title }) }));
    const one = <T extends { id: string; title?: string }>(all: T[], icon: React.ReactNode, name: string) =>
      [...new Map(all.map((a) => [a.id, a])).values()].map((a): Choice => ({ id: a.id, label: a.title || name, icon, run: add(chat.id + "/" + a.id) }));
    return [{ id: chat.id, label: "The chat itself", icon: <MessageSquare />, run: add(chat.id) }, ...(made ? [...one(made.diagrams, <ChartSpline />, "Diagram"), ...one(made.pages, <AppWindow />, "Interactive page"), ...one(made.sketches, <Shapes />, "Sketch")] : [])];
  }, [what, notes, graph, chats, chat, made, databases]);
  const label = what === "note" ? "Notes" : what === "database" ? "Databases" : what === "graph" ? "Your graph" : chat ? "From this chat" : "Chats";
  // Choosing a chat goes on to what is in it.
  const step = what === "chat" && !chat;
  return <PickerBox key={label} at={at} label={label} choices={choices} stays={step} onLeave={leave} />;
}

const full = (href: string) => safeHref(/^[a-z][a-z\d+.-]*:/i.test(href.trim()) ? href : "https://" + href.trim());
function AddressField({ editor }: { editor: NoteEditor }) {
  const [href, setHref] = useState("");
  const [from] = useState(() => editor.view.state.selection.from);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  const url = /\.\w|localhost/.test(href) ? full(href) : "";
  const good = /^https?:/i.test(url);
  const leave = () => (close(editor), editor.view.focus());
  return (
    <Float at={() => editor.rect(from)} onLeave={leave} role="dialog" aria-label="Video or page">
      <form
        className="flex w-[min(380px,calc(100vw-18px))] items-center gap-1 p-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!good) return;
          close(editor);
          allow(url);
          put(editor, [frameOf(url)]);
        }}
      >
        <input ref={field} className="h-8 min-w-0 flex-1 bg-transparent px-2 text-[13.5px] outline-none placeholder:text-faint max-sm:text-base" placeholder="Paste a link to a video or page" aria-label="Address" inputMode="url" value={href} onChange={(e) => setHref(e.target.value)} />
        <Button size="sm" type="submit" className="pointer-coarse:h-10" disabled={!good}>
          Add
        </Button>
      </form>
    </Float>
  );
}
const frameOf = (url: string) => nodes.frame.create({ url, look: framed(url) ? "frame" : "card" });

/** After an address was pasted alone on a line: a link, or more. Writing on keeps the link. */
function AddressChoice({ editor }: { editor: NoteEditor }) {
  const address = useUI(editor, (s) => s.address);
  const selection = useUI(editor, (s) => (s.address ? s.version && editor.view.state.selection.from : 0));
  const id = useId();
  const done = () => editor.ui.setState({ address: null });
  const turn = (look: "card" | "frame") => () => {
    const { url, from } = address!;
    done();
    if (look === "frame") allow(url);
    editor.change((tr) => {
      const $at = tr.doc.resolve(from);
      return tr.replaceWith($at.before(), $at.after(), [nodes.frame.create({ url, look }), ...($at.after() >= tr.doc.content.size ? [nodes.paragraph.create()] : [])]);
    });
    editor.view.focus();
  };
  const to = address && framed(address.url);
  const choices: Choice[] = address
    ? [
        { id: "link", label: "Link", icon: <Link2 />, run: done },
        { id: "card", label: "Card", icon: <RectangleHorizontal />, run: turn("card") },
        ...(to ? [{ id: "frame", label: to.picture ? "Picture" : to.video ? "Video" : "Page", icon: <AppWindow />, run: turn("frame") }] : []),
      ]
    : [];
  const { current, setAt, key } = useChoice(choices, address?.url ?? "");
  const here = !!address && selection === address.to;
  useEffect(() => {
    if (address && !here) done();
  }, [address, here]);
  useLayoutEffect(() => {
    if (!here) return;
    editor.menuKey = (e) => (e.key === "Escape" ? (done(), true) : !e.ctrlKey && !e.metaKey && !e.altKey && key(e));
    const { dom } = editor.view;
    dom.setAttribute("aria-controls", id);
    dom.setAttribute("aria-activedescendant", optionId(id, current));
    return () => {
      editor.menuKey = null;
      dom.removeAttribute("aria-controls");
      dom.removeAttribute("aria-activedescendant");
    };
  });
  if (!here) return null;
  return (
    <Float at={() => editor.rect(address.from)} onLeave={done}>
      <Choices id={id} label="Show it as" choices={choices} current={current} onHover={setAt} />
    </Float>
  );
}

// Pictures ----------------------------------------------------------------------------
/** Puts chosen, pasted or dropped pictures in. */
export async function addPictures(editor: NoteEditor, files: File[], pos: number | null) {
  const pictures = files.filter((f) => f.type.startsWith("image/"));
  if (pictures.length < files.length) toast("Only pictures go into a note. Import other files in your Library.");
  // Where they go is kept while they are read.
  const all: Node[] = [];
  for (const file of pictures)
    try {
      all.push(embed(await takePicture(file)));
    } catch (e) {
      toast((e as Error).message, { tone: "error" });
    }
  if (all.length && !editor.view.isDestroyed) put(editor, all, pos);
}
export function PictureInput({ editor, open }: { editor: NoteEditor; open: React.RefObject<() => void> }) {
  const input = useRef<HTMLInputElement>(null);
  open.current = () => input.current?.click();
  return <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/heic" multiple hidden aria-label="Choose pictures" onChange={(e) => (void addPictures(editor, [...e.target.files!], null), (e.target.value = ""))} />;
}

// Drawings ------------------------------------------------------------------------------
function Drawing({ editor, id }: { editor: NoteEditor; id?: string }) {
  const [draft, setDraft] = useState<PadDraft | null | undefined>(id ? undefined : null);
  const [busy, setBusy] = useState(false);
  const phone = useMedia("(max-width: 639px)");
  const key = "note/" + editor.id;
  const leave = () => {
    editor.ui.setState({ drawing: null });
    clearDraft(key);
    editor.view.focus();
  };
  useEffect(() => {
    if (!id) return;
    let current = true;
    Promise.all([api.noteDrawing(id), import("@/lib/draw/render")])
      .then(([{ scene }, { open }]) => open(new Blob([Uint8Array.from(atob(scene), (c) => c.charCodeAt(0))])))
      .then((draft) => current && setDraft(draft))
      .catch((e) => current && (toast("Couldn’t open the drawing. " + failure(e), { tone: "error" }), leave()));
    return () => void (current = false);
  }, [id]);
  const save = async () => {
    setBusy(true);
    const now = await latestDraft(key);
    // Nothing was changed, or nothing drawn.
    if (!now?.packed) {
      setBusy(false);
      if (now) return void toast("This drawing is too large to keep.", { tone: "error" });
      return leave();
    }
    const { picture, packed, accent, custom, text } = now;
    const drawing: NoteDrawing = { scene: packed, ...(accent ? { accent } : {}), ...(custom ? { custom } : {}), ...(text ? { text } : {}) };
    const made = "draw_" + newId();
    store(made, new Blob([Uint8Array.from(atob(picture.src.split(",")[1]), (c) => c.charCodeAt(0))], { type: "image/png" }), drawing);
    if (id)
      editor.change((tr) => {
        tr.doc.descendants((n, pos) => {
          if (n.type === nodes.embed && n.attrs.target === id) tr.setNodeAttribute(pos, "target", made);
        });
      });
    else put(editor, [embed(made)]);
    leave();
  };
  return (
    <Dialog open onOpenChange={(open) => open || leave()}>
      <DialogContent
        className="flex h-[calc(100dvh-32px)] flex-col gap-0 overflow-hidden p-0 max-sm:h-dvh max-sm:max-w-none max-sm:rounded-none max-sm:border-0 sm:max-w-[min(1200px,calc(100%-2rem))]"
        showCloseButton={false}
        aria-describedby={undefined}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <header className="flex flex-none items-center gap-2 border-b py-2 pr-2.5 pl-4">
          <DialogTitle className="flex flex-1 items-center gap-2 text-[15px]"><PenTool className="size-4 text-muted-foreground" /> Drawing</DialogTitle>
          <Button variant="ghost" size="sm" className="pointer-coarse:h-11" onClick={leave}>Cancel</Button>
          <Button size="sm" className="pointer-coarse:h-11" disabled={busy || draft === undefined} onClick={() => void save()}>{busy && <Spinner />} Done</Button>
        </header>
        <div className="min-h-0 flex-1">{draft !== undefined && <Whiteboard padKey={key} draft={draft ?? undefined} covers={!phone} />}</div>
      </DialogContent>
    </Dialog>
  );
}
