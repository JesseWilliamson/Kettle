// Draws a pathway with Mermaid, which only lays the pieces out. Its source is
// written here from the pathway's data; Claude never writes Mermaid. The look
// and the states are ours (components/pathway/pathway.css) and put on the
// drawing itself, so progress never redraws the map.
import type { MermaidConfig } from "mermaid";
import type { Pathway } from "./schema/pathway";

/**
 * Text that Mermaid can only read as text. Anything but letters, digits and
 * spaces becomes a character code, so no title can end its label, start
 * Markdown or HTML, or add a statement.
 */
export const escapeLabel = (text: string) =>
  text
    .replace(/\p{Cs}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[^\p{L}\p{M}\p{N} ]/gu, (c) => "#" + c.codePointAt(0) + ";");

/**
 * Pieces are named p0, p1, … by position, so an id such as "end" or "click"
 * can't be read as syntax.
 */
export function mermaidSource(pathway: Pick<Pathway, "pieces">) {
  const at = new Map(pathway.pieces.map((p, i) => [p.id, "p" + i]));
  const lines = ["flowchart TD"];
  pathway.pieces.forEach((p, i) => lines.push(`  p${i}["${escapeLabel(p.title)}"]`));
  for (const p of pathway.pieces)
    for (const need of p.needs) if (at.has(need)) lines.push(`  ${at.get(need)} --> ${at.get(p.id)}`);
  return lines.join("\n");
}

/** Label width before wrapping. A narrow place gets narrower pieces, so the map needs less shrinking. */
const wrap = { wide: 150, narrow: 84 };
const config = (narrow: boolean): MermaidConfig => ({
  startOnLoad: false,
  securityLevel: "strict",
  suppressErrorRendering: true,
  theme: "base",
  look: "classic",
  fontFamily: "Inter Variable, Inter, system-ui, sans-serif",
  themeVariables: { fontSize: "14px", fontFamily: "Inter Variable, Inter, system-ui, sans-serif" },
  flowchart: {
    curve: "basis",
    nodeSpacing: narrow ? 10 : 28,
    rankSpacing: narrow ? 34 : 40,
    padding: narrow ? 8 : 14,
    minNodeWidth: narrow ? 72 : 120,
    wrappingWidth: narrow ? wrap.narrow : wrap.wide,
    useMaxWidth: false,
  },
});

export type Drawing = { svg: SVGSVGElement; width: number; height: number; nodes: SVGGElement[]; edges: { from: number; group: SVGGElement }[] };

let drawings = 0;
let queue: Promise<unknown> = Promise.resolve();

/** Lays a pathway out and returns a fresh SVG for our own styles. */
export function draw(pathway: Pick<Pathway, "pieces">, narrow: boolean): Promise<Drawing> {
  // One at a time: Mermaid's configuration is global.
  const run = queue.then(async () => {
    // Mermaid is large, so it is fetched only when a map is first drawn.
    const { default: mermaid } = await import("mermaid");
    // Pieces are sized by their text, so measure it in the font it is shown in.
    await document.fonts?.ready;
    mermaid.initialize(config(narrow));
    const { svg: markup } = await mermaid.render("pathway-" + ++drawings, mermaidSource(pathway));
    return read(markup, pathway.pieces.length);
  });
  queue = run.catch(() => {});
  return run;
}
function read(markup: string, count: number): Drawing {
  const found = new DOMParser().parseFromString(markup, "text/html").querySelector("svg");
  if (!found) throw Error("Mermaid drew nothing");
  const svg = document.importNode(found, true);
  svg.querySelectorAll("style, script").forEach((s) => s.remove());
  const [, , width, height] = (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  if (!(width > 0 && height > 0)) throw Error("Mermaid drew an empty map");
  for (const name of ["style", "width", "height", "role", "aria-roledescription", "font-family", "font-size"]) svg.removeAttribute(name);
  const nodes: SVGGElement[] = [];
  svg.querySelectorAll<SVGGElement>("g.node").forEach((g) => {
    const i = Number(/^p(\d+)$/.exec(g.dataset.id ?? "")?.[1] ?? -1);
    if (i >= 0 && i < count) nodes[i] = g;
  });
  if (nodes.length !== count || [...nodes].some((g) => !g?.querySelector("rect"))) throw Error("Mermaid left pieces out");
  const edges = [...svg.querySelectorAll<SVGGElement>("g.edge")].map((group) => ({
    from: Number(/^L_p(\d+)_/.exec(group.dataset.id ?? "")?.[1] ?? -1),
    group,
  }));
  return { svg, width, height, nodes, edges };
}

/** Changes only when the map's shape does, not with progress. */
export const shapeOf = (pathway: Pick<Pathway, "pieces">) => JSON.stringify(pathway.pieces.map((p) => [p.id, p.title, p.needs]));
