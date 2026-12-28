// What changes on the whiteboard, from one state of it to the next.
import { thingOf, type Thing } from "@/lib/draw/board";
import type { Mark } from "@/lib/draw/pads";
import { isTeachers } from "@/lib/plot/hand";
import type { Change } from "@/lib/schema/timeline";

type Element = Mark & { version?: number };
type Known = Map<string, { version?: number; thing: Thing }>;
const blank = (e: Mark) => !!e.isDeleted || (e.type === "text" && !(e.originalText ?? e.text ?? "").trim());
const nameOf = (t: Thing) => (isTeachers(t) ? "a mark of yours" : t.t === "freedraw" ? "handwriting" : t.text ? `“${t.text.replace(/\s+/g, " ").slice(0, 200)}”` : t.t);
/** What it is, apart from where. */
const look = ({ x: _x, y: _y, ties: _ties, ...rest }: Thing) => JSON.stringify(rest);

export function watchBoard() {
  let known: Known = new Map();
  function read(scene: readonly Element[]): Known {
    const now: Known = new Map();
    for (const e of scene) {
      if (blank(e)) continue;
      const before = known.get(e.id);
      now.set(e.id, before && before.version === e.version && e.version !== undefined ? before : { version: e.version, thing: thingOf(e) });
    }
    return now;
  }
  return {
    /** This is how it is, and no change of the person's. */
    know(scene: readonly Element[]) {
      known = read(scene);
    },
    /** What the person has done since. Several of one kind come as one. */
    see(scene: readonly Element[], at = Date.now()): Change[] {
      const before = known;
      known = read(scene);
      const by = new Map<Change["do"], { ids: string[]; was: Set<string> }>();
      /** The top left corner of what was moved, as it was. */
      let place: [number, number] | undefined;
      const add = (kind: Change["do"], id: string, was?: string) => {
        const now = by.get(kind) ?? { ids: [], was: new Set<string>() };
        by.set(kind, now);
        now.ids.push(id);
        if (was) now.was.add(was);
      };
      for (const [id, now] of known) {
        const old = before.get(id);
        if (!old) add("add", id);
        else if (old !== now) {
          if (look(old.thing) !== look(now.thing)) add("change", id, old.thing.text !== now.thing.text ? nameOf(old.thing) : undefined);
          else if (old.thing.x !== now.thing.x || old.thing.y !== now.thing.y) {
            add("move", id);
            const { x, y } = old.thing;
            place = place ? [Math.min(place[0], x), Math.min(place[1], y)] : [x, y];
          }
        }
      }
      for (const [id, { thing }] of before) if (!known.has(id)) add("remove", id, nameOf(thing));
      return [...by].map(([kind, { ids, was }]) => ({ at, on: "board" as const, do: kind, ids: ids.slice(0, 400), ...(was.size ? { was: [...was].join(", ").slice(0, 400) } : {}), ...(kind === "move" ? { place } : {}) }));
    },
  };
}
