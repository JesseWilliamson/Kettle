// Where pages go in a reply. The text is cut at each [[i_…]] so that a page is
// a component of its own between pieces of Markdown: Markdown replaces its
// HTML as text streams in, which would reload a page inside it.
import type { DiagramRef } from "@/lib/schema/diagram";
import type { SketchRef } from "@/lib/schema/sketch";
import type { InteractiveEvent, InteractiveRef, Stage } from "@/lib/schema/interactive";

export type Entry = { id: string; title: string; state: Stage; version?: number };
export type Piece = { type: "text"; key: string; text: string } | { type: "page"; key: string; entry: Entry } | { type: "diagram"; key: string; diagram: DiagramRef } | { type: "sketch"; key: string; sketch: SketchRef };

const TOKEN = /\[\[([ids]_[A-Za-z0-9]{12})\]\]/g;
/** A token whose end hasn't arrived. */
const ARRIVING = /\[\[(?:[ids](?:_[A-Za-z0-9]*\]?)?)?$/;

/** The entries of a stored reply. */
export const entriesOf = (refs: InteractiveRef[] = []): Entry[] => refs.map(({ id, title, version }) => ({ id, title, version, state: "ready" }));
/** The entries after a stream event. */
export function withEvent(entries: Entry[] = [], { id, title, state, version }: InteractiveEvent): Entry[] {
  const entry = { id, title, state, ...(version ? { version } : {}) };
  return entries.some((e) => e.id === id) ? entries.map((e) => (e.id === id ? entry : e)) : [...entries, entry];
}

export function split(text: string, entries: Entry[], streaming = false, diagrams: DiagramRef[] = [], sketches: SketchRef[] = []): Piece[] {
  if (streaming) text = text.replace(ARRIVING, "");
  const pieces: Piece[] = [];
  const placed = new Set<string>();
  let from = 0;
  let n = 0;
  const say = (part: string) => {
    if (part.trim()) pieces.push({ type: "text", key: "text-" + n, text: part });
    n++;
  };
  // Tokens the reply has no page for, repeats, and any in a code block go.
  let plain = "";
  for (const m of text.matchAll(TOKEN)) {
    plain += text.slice(from, m.index);
    from = m.index + m[0].length;
    const entry = entries.find((e) => e.id === m[1] && e.state === "ready");
    const diagram = diagrams.find((d) => d.id === m[1]);
    const sketch = sketches.find((s) => s.id === m[1]);
    if (!(entry || diagram || sketch) || placed.has(m[1]) || (plain.match(/^ {0,3}(```|~~~)/gm)?.length ?? 0) % 2) continue;
    say(plain);
    plain = "";
    placed.add(m[1]);
    pieces.push(sketch ? { type: "sketch", key: sketch.id, sketch } : diagram ? { type: "diagram", key: diagram.id, diagram } : { type: "page", key: entry!.id, entry: entry! });
  }
  say(plain + text.slice(from));
  // Pages being made show where the reply has got to; a finished one that the
  // reply never placed goes at its end.
  for (const entry of entries) if (!placed.has(entry.id) && (streaming || entry.state === "ready")) pieces.push({ type: "page", key: streaming ? "making-" + entry.id : entry.id, entry: streaming && entry.state === "ready" ? { ...entry, state: "checking" } : entry });
  // A diagram shows as soon as it is there, and keeps its key when it is placed.
  for (const diagram of diagrams) if (!placed.has(diagram.id)) pieces.push({ type: "diagram", key: diagram.id, diagram });
  for (const sketch of sketches) if (!placed.has(sketch.id)) pieces.push({ type: "sketch", key: sketch.id, sketch });
  return pieces;
}
/** For copying a reply. */
export const withoutTokens = (text: string, entries: Entry[], diagrams: DiagramRef[] = [], sketches: SketchRef[] = []) =>
  text.replace(TOKEN, (_, id: string) => {
    const title = entries.find((e) => e.id === id)?.title;
    const drawn = diagrams.find((d) => d.id === id)?.title;
    const alt = sketches.find((s) => s.id === id)?.alt;
    if (alt) return `(Sketch: ${alt})`;
    return title ? `(Interactive page: ${title})` : drawn ? `(Diagram: ${drawn})` : "";
  });
