// The teacher's hand on the person's whiteboard. The server works out what the
// teacher asked for (lib/server/whiteboard.ts) and sends the marks to add and to
// take away. Here they join what is on the board now: a mark moves along with
// what it is about, isn't made when that is gone, and gives way to what the
// person has written meanwhile. The person's own elements are never touched.
import { z } from "zod";
import { isTeachers } from "@/lib/plot/hand";
import { thingOf, type Frame, type Made, type Thing } from "./board";
import type { Mark } from "./pads";
import { around, covers, grown, placeFor, type Box } from "./place";

/** An element as the engine keeps it, without what restoring it adds. */
const Element = z.custom<Mark & { customData?: Made }>((v) => typeof v === "object" && v !== null && typeof (v as Mark).id === "string" && isTeachers(v as Mark));
export type TeachersMark = z.infer<typeof Element>;
const Where = z.object({ id: z.string(), x: z.number(), y: z.number() });

export const BoardPatch = z.object({
  /** What each step made. `on` is what it is about and where that was; what is `placed` just needs room. */
  put: z.array(z.object({ marks: z.array(Element), on: z.array(Where).optional(), placed: z.literal(true).optional() })),
  /** The teacher's own marks that it took away, and where they were. */
  gone: z.array(Where),
  /** What should be seen: ids of elements. `go` even if they are in sight. */
  look: z.array(z.string()).optional(),
  go: z.literal(true).optional(),
});
export type BoardPatch = z.infer<typeof BoardPatch>;

/** On a stored reply: the whiteboard as the teacher left it. */
export const BoardRef = z.object({
  /** The drawing with what the person had on it. */
  base: z.string().optional(),
  /** The teacher's marks. Their formulas are set again when they are shown. */
  marks: z.array(Element),
  /** Those that this reply made. */
  fresh: z.array(z.string()),
  shows: z.string(),
});
export type BoardRef = z.infer<typeof BoardRef>;
export const BoardEvent = z.object({ type: z.literal("board"), ref: BoardRef, patch: BoardPatch });

/** What goes with each message: the whiteboard as it is now. */
export type BoardTurn = {
  things?: Thing[];
  /** Of the picture that was sent last, or goes along now. */
  frame?: Frame;
  /** The part of it that is on the screen. */
  seen?: [x: number, y: number, w: number, h: number];
  large?: true;
  out?: true;
  /** How many of the teacher's marks weren't made, because the person had changed what they were about. */
  missed?: number;
};
/** In characters, as JSON. */
export const MOST_BOARD = 150_000;

const same = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2;
const shifted = (m: TeachersMark, dx: number, dy: number): TeachersMark => (dx || dy ? { ...m, x: m.x + dx, y: m.y + dy } : m);

/** What to add to a board and what to take off it. `scene` is without what was deleted, `known` what the server knew of. */
export function join(scene: readonly Mark[], patch: BoardPatch, known: ReadonlySet<string>, seen?: Box): { add: TeachersMark[]; gone: string[]; missed: number } {
  const now = new Map(scene.map((e) => [e.id, thingOf(e)]));
  const add: TeachersMark[] = [];
  const gone: string[] = [];
  let missed = 0;
  for (const { marks, on = [], placed } of patch.put) {
    if (marks.some((m) => now.has(m.id))) continue;
    const there = on.map((was) => ({ was, is: now.get(was.id) ?? add.map(thingOf).find((t) => t.id === was.id) }));
    if (there.length && !there.some(({ is }) => is)) {
      missed++;
      continue;
    }
    const first = there.find(({ is }) => is);
    let [dx, dy] = first ? [first.is!.x - first.was.x, first.is!.y - first.was.y] : [0, 0];
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2) [dx, dy] = [0, 0];
    if (placed) {
      const things = [...now.values()].filter((t) => !known.has(t.id));
      const box = around(marks.map(thingOf))!;
      if (things.some((t) => covers(t, grown(box, 4)))) {
        const to = placeFor(box, "below", box, [...now.values(), ...add.map(thingOf)], seen)!;
        [dx, dy] = [to.x - box.x, to.y - box.y];
      }
    }
    add.push(...marks.map((m) => shifted(m, dx, dy)));
  }
  for (const was of patch.gone) {
    const is = now.get(was.id);
    if (is && same(is, was)) gone.push(was.id);
    else if (is) missed++;
  }
  return { add, gone, missed };
}

/** Out of sight and out of the way, or back. The person's own are left as they are. */
export function hide<E extends Mark>(e: E, hidden: boolean): Partial<E> | undefined {
  const { opacity = 100, customData = {} } = e as E & { opacity?: number; customData?: Partial<Made> };
  if (!isTeachers(e) || hidden === (customData.hidden !== undefined)) return;
  const { hidden: before, ...rest } = customData;
  return (hidden ? { opacity: 0, locked: true, customData: { ...rest, hidden: opacity } } : { opacity: before, locked: false, customData: rest }) as unknown as Partial<E>;
}
export const isHidden = (e: Mark) => isTeachers(e) && (e as { customData?: Partial<Made> }).customData?.hidden !== undefined;
