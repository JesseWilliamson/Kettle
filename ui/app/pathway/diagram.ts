// Draws a pathway with Mermaid, which only lays the pieces out: the look and
// the states are ours (pathway.css).
import { mermaidSource } from "../../../pathways/mermaid";
import type { Pathway } from "./types";

export type Mermaid = {
  initialize(config: object): void;
  render(id: string, source: string): Promise<{ svg: string }>;
};

/** Label width before wrapping. Phones get narrower pieces, so the map needs less shrinking. */
const wrap = { wide: 150, narrow: 104 };
const config = (narrow: boolean) => ({
  startOnLoad: false,
  securityLevel: "strict",
  suppressErrorRendering: true,
  theme: "base",
  look: "classic",
  htmlLabels: true,
  fontFamily: "Inter Variable, Inter, system-ui, sans-serif",
  themeVariables: { fontSize: "14px", fontFamily: "Inter Variable, Inter, system-ui, sans-serif" },
  flowchart: {
    htmlLabels: true,
    curve: "basis",
    nodeSpacing: narrow ? 18 : 28,
    rankSpacing: narrow ? 34 : 40,
    padding: 14,
    wrappingWidth: narrow ? wrap.narrow : wrap.wide,
    useMaxWidth: false,
  },
});

export type Drawing = { svg: SVGSVGElement; width: number; height: number; nodes: SVGGElement[]; edges: { from: number; group: SVGGElement }[] };
/** Mermaid is large, so it is fetched only when a map is first drawn. */
export const loadMermaid = (): Promise<Mermaid> => import("mermaid").then((m) => m.default);

let drawings = 0;
let queue: Promise<unknown> = Promise.resolve();

/** Lays a pathway out and returns a fresh SVG for our own styles (pathway.css). */
export function draw(mermaid: Mermaid, pathway: Pick<Pathway, "pieces">, narrow: boolean): Promise<Drawing> {
  // One at a time: Mermaid's configuration is global.
  const run = queue.then(async () => {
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
