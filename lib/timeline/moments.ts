// Which of what stood on the two pads the teacher should see: what somebody took
// back, what was there when they began a sentence, and each step. Then where to
// look, and how closely. Nothing of the page is in it; the pictures are made in shoot.ts.
import { itemsOf, thingOf, type Thing } from "@/lib/draw/board";
import type { Mark } from "@/lib/draw/pads";
import { around, grown, meets, type Box } from "@/lib/draw/place";
import { isEmpty } from "@/lib/plot/state";
import { MOST_SIDE, type Level } from "@/lib/schema/moments";
import type { Word } from "@/lib/schema/timeline";
import { plotChanges, rowsGone } from "./plot";
import { REST_MS, thingsOn, type Look, type State } from "./states";

/** The calculator takes a third of a second for one in 3D. */
const MOST_SOLID = 2;

/** Which things differ between two states of a pad. Most are the same objects in both, at the beginning. */
export function between(a: Look, b: Look): string[] {
  const [x, y] = [thingsOn(a), thingsOn(b)];
  let same = 0;
  while (same < x.length && x[same] === y[same]) same++;
  const before = new Map(x.slice(same).map((e) => [e.id, e]));
  const now = y.slice(same).filter((e) => before.get(e.id) !== e);
  y.slice(same).forEach((e) => before.delete(e.id));
  return [...now.map((e) => e.id), ...before.keys()];
}

/** When each sentence began: after a full stop, or after silence. */
export const sentences = (said: readonly Word[]) => said.filter((w, i) => !i || /[.?!]$/.test(said[i - 1].text) || w.at - said[i - 1].at > 1_400).map((w) => w.at);

/** It only got one thing more, or a formula was gone on with. A slider that moved is another plot. */
function grew(a: State, b: State): boolean {
  if (a.lost || a.moved || between(a, b).length > 1) return false;
  return !a.plot || !b.plot || !rowsGone(a.plot, b.plot, plotChanges(a.plot, b.plot)).length;
}

type Found = { state: State; worth: number; value?: number };
/**
 * The states to show, in order. The newest of each pad isn't among them, as it
 * goes with the message anyway. What is gone later says most, then what stood when
 * a sentence began, then the end of a step.
 */
export function choose(states: readonly State[], said: readonly Word[], level: Level): State[] {
  const begins = level.steps ? sentences(said) : [];
  const found: Found[] = [];
  for (const on of ["board", "plot"] as const) {
    const own = states.filter((s) => s.on === on);
    const now = own.at(-1);
    if (!now) continue;
    let last = own[0].at;
    const list = own.slice(0, -1).flatMap((state): Found[] => {
      const { scene, plot, at, till, lost, moved, seen } = state;
      // The calculator would have to load what it needs for 3D.
      if (seen || !(scene?.length || (plot && !isEmpty(plot))) || (plot?.space && !now.plot?.space)) return [];
      const worth = (lost ? 4 : moved ? 2 : 0) + (begins.some((t) => t >= at && t < till) ? 2 : 0) + (till - at >= REST_MS ? 1 : 0) + (till - last >= level.every ? 1 : 0);
      if (worth) last = till;
      return worth ? [{ state, worth }] : [];
    });
    // Of two that hardly differ, the later one has all of the earlier, unless something was lost.
    for (let i = list.length - 1; i >= 0; i--) if (grew(list[i].state, list[i + 1]?.state ?? now)) list.splice(i, 1);
    found.push(...list);
  }
  found.sort((a, b) => a.state.till - b.state.till);

  /** The one before or after it on the same pad. */
  function beside(i: number, by: 1 | -1): Found | undefined {
    let k = i + by;
    while (found[k] && found[k].state.on !== found[i].state.on) k += by;
    return found[k];
  }
  /** Far from the others and unlike them is worth more. */
  function valueOf(i: number) {
    const { state, worth } = found[i];
    const near = [beside(i, -1), beside(i, 1)].flatMap((f) => (f ? [f.state] : []));
    const apart = Math.min(30_000, ...near.map((s) => Math.abs(s.till - state.till)));
    const unlike = Math.min(12, ...near.map((s) => between(s, state).length));
    return worth + apart / 10_000 + unlike / 6;
  }
  function keep(most: number, which: (state: State) => boolean) {
    for (let list; (list = found.filter((f) => which(f.state))).length > most; ) {
      for (const f of list) f.value ??= valueOf(found.indexOf(f));
      const i = found.indexOf(list.reduce((least, f) => (f.value! < least.value! ? f : least)));
      for (const f of [beside(i, -1), beside(i, 1)]) if (f) f.value = undefined;
      found.splice(i, 1);
    }
  }
  keep(MOST_SOLID, (s) => !!s.plot?.space);
  keep(level.most, () => true);
  return found.map((f) => f.state);
}

// What to show of them -----------------------------------------------------------
/** A picture to make. `part`: of the whiteboard, in its units. */
export type Shot = { state: State; part?: Box; scale: number };
/** Around what was worked on, in the units of the board. */
const AROUND = 60;
/** The longest side of a picture has so many pixels if it can: a word on its own would be a speck. */
const SMALLEST = 320;
/** Capitals under this many pixels get hard to read. */
const LEGIBLE = 16;
const tokensOf = (w: number, h: number) => Math.ceil(w / 28) * Math.ceil(h / 28);
const upTo = (list: number[], share: number): number | undefined => [...list].sort((a, b) => a - b)[Math.floor(list.length * share)];

const things = new WeakMap<Mark, Thing>();
/** Kept, as an element of a state never changes. */
function thingIn(e: Mark): Thing {
  let thing = things.get(e);
  if (!thing) things.set(e, (thing = thingOf(e)));
  return thing;
}
/** What of a state is seen in a part of the board. */
export const inPart = (scene: readonly Mark[], part: Box) => scene.filter((e) => meets(thingIn(e), part));

/**
 * Where to look, and how closely. Of the board only what was worked on, since all
 * of it is in the picture that goes with the message, and the same part for as many
 * as can be read that way: then they can be compared.
 */
export function shots(chosen: readonly State[], states: readonly State[], level: Level): Shot[] {
  const own = states.filter((s) => s.on === "board");
  const board = chosen.filter((s) => s.on === "board");
  const worked = board.map((state, i) => {
    const before = board[i - 1] ?? own[0];
    const after = own[own.indexOf(state) + 1];
    return new Set([...between(before, state), ...((state.lost || state.moved) && after ? between(state, after) : [])]);
  });
  const ids = new Set(worked.flatMap((w) => [...w]));
  // Laid out once with every version of everything, since that takes a while on a full board.
  const ever = [...new Set([...board, ...own.slice(-1)].flatMap((s) => s.scene ?? []))].map(thingIn);
  const items = itemsOf(ever).filter((item) => item.things.some((t) => ids.has(t.id)));
  const boxes = new Map<string, Box[]>();
  const add = (id: string, box: Box) => void boxes.set(id, [...(boxes.get(id) ?? []), box]);
  for (const t of ever) if (ids.has(t.id)) add(t.id, t);
  // A letter with the line it is in.
  for (const item of items) if (item.kind === "ink") for (const t of item.things) add(t.id, item.box);

  const written = upTo(items.flatMap((i) => (i.kind === "ink" ? i.parts.map((p) => p.box.h).filter((h) => h > 6) : [])), 0.75);
  const typed = upTo(items.flatMap((i) => (i.text?.size ? [i.text.size * 0.7] : [])), 0.25);
  const wanted = Math.min(2, level.letters / Math.max(12, Math.min(written ?? 40, typed ?? 40)));
  const least = (wanted * LEGIBLE) / level.letters;
  const scaleOf = ({ w, h }: Box) => {
    const long = Math.max(w, h);
    let scale = Math.max(wanted, Math.min(1.5, SMALLEST / long));
    while (long * scale > MOST_SIDE || tokensOf(w * scale, h * scale) > level.tokens) scale *= 0.97;
    return scale;
  };

  const out: Shot[] = [];
  let group: { state: State; box: Box }[] = [];
  const close = () => {
    const part = around(group.map((g) => g.box));
    if (part) out.push(...group.map(({ state }) => ({ state, part, scale: scaleOf(part) })));
    group = [];
  };
  board.forEach((state, i) => {
    const all = around([...worked[i]].flatMap((id) => boxes.get(id) ?? []));
    if (!all) return;
    const box = grown(all, AROUND);
    if (group.length && scaleOf(around([...group.map((g) => g.box), box])!) < least) close();
    group.push({ state, box });
  });
  close();
  out.push(...chosen.flatMap((state) => (state.on === "plot" ? [{ state, scale: level.plot }] : [])));
  return out.sort((a, b) => a.state.till - b.state.till);
}
