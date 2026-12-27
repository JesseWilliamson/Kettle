// Works a plot out: reads its rows, and makes the shapes of each for what is
// in view. It runs in a worker (worker.ts), and has nothing of the page in it.
import { TooMuch, within } from "./compile";
import { graph, level, line, path, region, type Path, type View } from "./curves";
import { powered } from "./powers";
import { PLACE, readSheet, type Entry, type Flat, type Reading, type Sheet, type Solid } from "./sheet";
import { body, level as solidLevel, placed, sheet, surface, trail, type Box, type Mesh, type Trail } from "./solids";
import { spots, type Curve, type Spot } from "./spots";
import type { Plot } from "./state";
import { logsOf, type Logs } from "./view";

/** What is painted on the flat plot. `column` is the table's column it belongs to. */
export type Drawn = { column?: number; /** Which of the row’s curves it is from, if there are several. */ n?: number } & (
  | { as: "line"; path: Path; /** A graph, whose points can be asked for by its number. */ graph?: { curve: number; across: "x" | "y" }; /** Dashed whatever the row's line is: the edge isn't part of it. */ dashed?: boolean; /** Which side of it is shaded. */ shade?: "up" | "down" | "left" | "right" | "axis" }
  | { as: "inside"; path: Path }
  | { as: "points"; at: number[][] }
  | { as: "picture"; at: number[][] }
  | { as: "lines"; path: Path; closed?: boolean; arrow?: boolean }
);
/** What is painted in the box. */
export type Built = { column?: number; n?: number } & ({ as: "mesh"; mesh: Mesh; /** It is all that is in it, and is seen through. */ filled?: boolean } | { as: "trail"; trail: Trail; arrow?: boolean; closed?: boolean } | { as: "points"; at: Float32Array });

/** The steps one row may take each time it is drawn: a second or two, for the few that need them all. */
const BUDGET = 5e6;

export class Engine {
  private sheet: Sheet = { entries: [], scope: [] };
  private rows = new Map<string, Entry>();
  /** The curves as they were drawn last, to find where they meet. */
  private curves = new Map<string, Curve[]>();
  private view?: View;
  /** Axes of powers: everything on the flat plot is in powers of ten there. */
  private logs: Logs = { x: false, y: false };

  private turn = 0;
  read(plot: Pick<Plot, "rows" | "space" | "settings">): Record<string, Reading> {
    this.sheet = readSheet(plot, ++this.turn);
    this.logs = logsOf(plot.settings);
    this.rows = new Map(this.sheet.entries.map((e) => [e.row.id, e]));
    for (const id of this.curves.keys()) if (!this.rows.has(id)) this.curves.delete(id);
    return Object.fromEntries(this.sheet.entries.map((e) => [e.row.id, e.reading]));
  }
  /** For each row with something to draw: another number once that is something else, also through a row it uses. */
  versions({ space, settings }: Pick<Plot, "space" | "settings">): Record<string, number> {
    const own = ({ row, flat }: Entry) =>
      JSON.stringify([flat.map((f) => f.as), row.kind === "maths" ? [row.latex, row.ranges, row.logs] : row.kind === "table" ? row.columns.map((c) => [c.latex, c.cells, c.joined]) : row.kind === "picture" ? [row.x, row.y, row.w, row.h, row.shape] : 0]);
    return Object.fromEntries(
      this.drawable(space).map((id) => {
        const from = new Set([this.rows.get(id)!]);
        // Those it uses, and those they use: a set can grow while it is walked through.
        for (const one of from) one.uses.forEach((u) => from.add(u));
        return [id, hash([space, settings.degrees, settings.seed, !space && JSON.stringify(logsOf(settings)), ...[...from].map(own)].join("\n"))];
      }),
    );
  }
  /** The rows with something to draw, in order. */
  drawable(space: boolean) {
    return this.sheet.entries.filter((e) => (space ? e.solid : e.flat).length).map((e) => e.row.id);
  }

  /** Throws a Mistake when it takes too long. */
  flat(id: string, view: View): Drawn[] {
    const entry = this.rows.get(id);
    if (!entry) return [];
    this.view = view;
    const { scope } = this.sheet;
    const curves: Curve[] = [];
    const several = entry.flat.length > 1 && !entry.column;
    const one = (plain: Flat, i: number): Drawn[] => {
      const flat: Flat = powered(plain, this.logs);
      const column = entry.column && { column: entry.column[i] };
      switch (flat.as) {
        case "graph": {
          const { f, across, rel } = flat;
          const made = graph(f, across, view, scope);
          curves.push({ path: made, f: across === "x" ? (s) => s[1] - f(s) : (s) => s[0] - f(s), graph: { f, across } });
          const above = rel === ">" || rel === ">=";
          return [{ as: "line", path: made, graph: { curve: curves.length - 1, across }, ...(rel ? { dashed: rel === "<" || rel === ">", shade: across === "x" ? (above ? "up" : "down") : above ? "right" : "left" } : {}) }];
        }
        case "path": {
          const made = path(flat, view, scope);
          curves.push({ path: made });
          return [{ as: "line", path: made }];
        }
        case "level": {
          const made = level(flat.f, view, scope);
          curves.push({ path: made, f: flat.f });
          return [{ as: "line", path: made }];
        }
        case "region": {
          const { inside, edges } = region(flat.all, view, scope);
          edges.forEach((e, k) => curves.push({ path: e.path, f: flat.all[k].f }));
          return [{ as: "inside", path: inside }, ...edges.map((e): Drawn => ({ as: "line", path: e.path, dashed: e.strict }))];
        }
        case "area":
          return [{ as: "line", path: graph(inPlace(flat.f, flat.at), "x", view, scope, [flat.from, flat.to]), shade: this.logs.y ? "down" : "axis" }];
        case "picture":
          return [flat];
        case "points":
          return [{ as: "points", at: flat.at, ...column }];
        case "lines":
          return [{ as: "lines", path: line(flat.at, flat.closed), ...(flat.closed ? { closed: true } : {}), ...(flat.arrow ? { arrow: true } : {}), ...column }];
      }
    };
    const drawn = within(BUDGET, () =>
      entry.flat.flatMap((plain, i): Drawn[] => {
        const made = one(plain, i);
        return several ? made.map((d) => ({ ...d, n: i })) : made;
      }),
    );
    this.curves.set(id, curves);
    return drawn;
  }
  /** Where the curves of a row turn and meet the axes and the other rows that are shown. */
  spots(id: string, shown: ReadonlySet<string>): Spot[] {
    const { view } = this;
    if (!view) return [];
    const others = [...this.curves].flatMap(([row, curves]) => (row !== id && shown.has(row) ? curves : []));
    return spots(this.curves.get(id) ?? [], others, view, this.sheet.scope, this.logs);
  }
  /** The exact height of a graph at one place, to read off while it is traced. */
  value(id: string, curve: number, at: number): number | undefined {
    const graph = this.curves.get(id)?.[curve]?.graph;
    if (!graph) return;
    const { scope } = this.sheet;
    scope[PLACE[graph.across]] = at;
    const v = within(BUDGET, () => graph.f(scope));
    return Number.isFinite(v) ? v : undefined;
  }

  /** `detail` from 0, quick, to 1. What is too much to draw finely is drawn coarsely. */
  solid(id: string, box: Box, detail: number): Built[] {
    try {
      return this.build(id, box, detail);
    } catch (e) {
      if (!detail || !(e instanceof TooMuch)) throw e;
      return this.build(id, box, 0);
    }
  }
  private build(id: string, box: Box, detail: number): Built[] {
    const entry = this.rows.get(id);
    if (!entry) return [];
    const { scope } = this.sheet;
    const several = entry.solid.length > 1 && !entry.column;
    const parts = entry.solid.filter((s) => s.as === "surface" || s.as === "sheet" || s.as === "level" || s.as === "body").length;
    const one = (solid: Solid, i: number): Built => {
      const column = entry.column && { column: entry.column[i] };
      switch (solid.as) {
        case "surface":
          return { as: "mesh", mesh: surface(solid.f, box, scope, detail, parts) };
        case "sheet":
          return { as: "mesh", mesh: sheet(solid, box, scope, detail, parts) };
        case "level":
          return { as: "mesh", mesh: solidLevel(solid.f, box, scope, detail, parts) };
        case "body":
          return { as: "mesh", mesh: body(solid.all, box, scope, detail, parts), filled: true };
        case "path":
          return { as: "trail", trail: trail(solid, box, scope) };
        case "points":
          return { as: "points", at: placed(solid.at, box).at, ...column };
        case "lines":
          return { as: "trail", trail: placed(solid.at, box, solid.closed), ...(solid.arrow ? { arrow: true } : {}), ...(solid.closed ? { closed: true } : {}), ...column };
      }
    };
    return within(BUDGET, () => entry.solid.map((solid, i): Built => ({ ...one(solid, i), ...(several ? { n: i } : {}) })));
  }
}

/** 53 bits of a text (cyrb53, in the public domain): the same in every worker. */
function hash(text: string) {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

/** A function of the place `at` as one of x. */
const inPlace = (f: (s: number[]) => number, at: number) => (s: number[]) => {
  s[at] = s[0];
  return f(s);
};
