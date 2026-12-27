// What the page asks of the worker, and what that answers. One thing at a time:
// the page decides what comes next (work.ts).
import type { View } from "./curves";
import { Engine, type Built, type Drawn } from "./engine";
import { mistakeOf, type Reading } from "./sheet";
import type { Box } from "./solids";
import type { Spot } from "./spots";
import type { Plot } from "./state";

export type Ask =
  | { do: "read"; plot: Pick<Plot, "rows" | "space" | "settings"> }
  | { do: "flat"; id: string; view: View }
  | { do: "solid"; id: string; box: Box; detail: number }
  | { do: "spots"; id: string; shown: string[] }
  | { do: "value"; id: string; curve: number; at: number };
export type Answer =
  | { did: "read"; readings: Record<string, Reading>; versions: Record<string, number> }
  | { did: "flat"; drawn: Drawn[]; wrong?: string }
  | { did: "solid"; built: Built[]; wrong?: string }
  | { did: "spots"; spots: Spot[] }
  | { did: "value"; value?: number }
  /** A mistake of ours. */
  | { did: "nothing"; error: string };

export function answer(engine: Engine, ask: Ask): Answer {
  /** What is wrong with the row, for the person. */
  let wrong: string | undefined;
  const tried = <T>(run: () => T, otherwise: T) => {
    try {
      return run();
    } catch (e) {
      wrong = mistakeOf(e);
      return otherwise;
    }
  };
  try {
    switch (ask.do) {
      case "read":
        return { did: "read", readings: engine.read(ask.plot), versions: engine.versions(ask.plot) };
      case "flat":
        return { did: "flat", drawn: tried(() => engine.flat(ask.id, ask.view), []), wrong };
      case "solid":
        return { did: "solid", built: tried(() => engine.solid(ask.id, ask.box, ask.detail), []), wrong };
      case "spots":
        return { did: "spots", spots: tried(() => engine.spots(ask.id, new Set(ask.shown)), []) };
      case "value":
        return { did: "value", value: tried(() => engine.value(ask.id, ask.curve, ask.at), undefined) };
    }
  } catch (e) {
    return { did: "nothing", error: e instanceof Error ? (e.stack ?? e.message) : String(e) };
  }
}
/** What can be handed over instead of copied. The lines of the flat plot are kept, to find where they meet. */
export const handedOver = (a: Answer): Transferable[] =>
  a.did !== "solid"
    ? []
    : [...new Set(a.built.flatMap((b) => (b.as === "mesh" ? [b.mesh.at, b.mesh.normal, b.mesh.lines, b.mesh.index] : b.as === "trail" ? [b.trail.at, b.trail.starts] : [b.at])).map((all) => all.buffer as ArrayBuffer))];
