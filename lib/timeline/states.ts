// What stood on the whiteboard and the calculator of a chat since its last message,
// from one change to the next. States are kept and not pictures: what didn't change
// is the same object in all of them, so one costs next to nothing. If the next message
// is said aloud, the teacher sees some of them (moments.ts, shoot.ts). Until then they
// are only in this page's memory.
import type { Mark } from "@/lib/draw/pads";
import type { Box } from "@/lib/draw/place";
import type { Plot } from "@/lib/plot/state";

/** What was there so long has stood. Less is a slip of the pen, or the next letter. */
export const STOOD_MS = 1_000;
/** Nobody can have looked at less. */
const SEEN_MS = 250;
/** Somebody stopped to think or to talk. */
export const REST_MS = 1_500;
const MOST_STATES = 300;

export type Pad = "board" | "plot";
/** What is on one pad: the elements of the board, or the plot. */
export type Look = { scene?: readonly Mark[]; plot?: Plot };
export type State = Look & {
  on: Pad;
  /** When it had come to look like this, and when the next change began. */
  at: number;
  till: number;
  /** That change took away or altered something that had stood, and wasn't part of taking back what went just before. */
  lost?: boolean;
  /** Or else it moved something that had stood, or the calculator's view. */
  moved?: boolean;
  /** The teacher has it already: it went with a message. */
  seen?: boolean;
  /** The last picture that was made of it. */
  picture?: { part?: Box; scale: number; image: string };
};
/** A change: when it began and ended, what is no longer there as it was, what only moved, and what was altered without losing anything. */
export type Step = { at: number; to: number; gone: readonly string[]; moved?: readonly string[]; altered?: readonly string[] };

export const thingsOn = ({ scene, plot }: Look): readonly { id: string }[] => scene ?? plot?.rows ?? [];
/** The same elements as before where nothing changed, and copies of the others, as the engine changes its own in place. */
function shared({ scene, ...rest }: Look, before?: Look): Look {
  if (!scene) return rest;
  const known = new Map(before?.scene?.map((e) => [e.id, e as Mark & { version?: number }]));
  return {
    scene: scene.map((e) => {
      const old = known.get(e.id);
      return old && old.version === (e as typeof old).version ? old : { ...e };
    }),
  };
}

/** Keeps the states of one pad of a chat. */
export function createStates(on: Pad) {
  let states: State[] = [];
  /** Since when each thing is there as it is. */
  const since = new Map<string, number>();
  /** The last step took something back. */
  let taking = false;

  function begin(look: Look, seen = false, at = Date.now()) {
    states = [{ on, at, till: Infinity, ...shared(look), ...(seen ? { seen } : {}) }];
    since.clear();
    thingsOn(look).forEach((e) => since.set(e.id, 0));
  }
  /** It looks like this now, and not by a step of theirs: with marks of the teacher's, or seen from elsewhere. */
  function is(look: Look, seen = false) {
    const last = states.at(-1);
    if (last) states[states.length - 1] = { ...last, ...shared(look, last), picture: undefined };
    else begin(look, seen);
  }
  function step(look: Look, { at, to, gone, moved = [], altered = [] }: Step) {
    const last = states.at(-1);
    if (!last) return begin(look, false, to);
    const stood = (ids: readonly string[]) => ids.some((id) => at - (since.get(id) ?? 0) >= STOOD_MS);
    const takes = stood(gone);
    last.till = at;
    // Undo pressed ten times is one act, and what counts is how it was before the first.
    last.lost = takes && !(taking && at - last.at < STOOD_MS);
    last.moved = !takes && stood(moved);
    taking = takes;
    for (const { id } of thingsOn(look)) if (!since.has(id)) since.set(id, to);
    // Anew from now on: else each step of a slider would count, and each letter of a formula.
    for (const id of [...gone, ...moved, ...altered]) since.set(id, to);
    const next = shared(look, last);
    const glimpse = at - last.at < SEEN_MS && !last.lost && !last.moved && states.length > 1;
    if (glimpse) states.pop();
    // While a slider is dragged one stays every quarter of a second, for what is said meanwhile.
    states.push({ on, at: glimpse && on === "plot" ? last.at : to, till: Infinity, ...next });
    if (states.length <= MOST_STATES) return;
    const least = states.findIndex((s, i) => i && !s.lost && s.till - s.at < REST_MS);
    states.splice(least < 0 ? 1 : least, 1);
  }
  /** It has gone with a message. Gives what was kept until then. */
  function sent(): readonly State[] {
    const before = states;
    const last = before.at(-1);
    states = last ? [{ ...last, seen: true }] : [];
    return before;
  }
  /** That message wasn't taken, so the teacher has seen none of it. */
  function back(before: readonly State[]) {
    const last = before.at(-1);
    const [first, ...later] = states;
    if (last && first) states = [...before.slice(0, -1), { ...first, seen: last.seen }, ...later];
  }
  return { all: (): readonly State[] => states, begin, is, step, sent, back };
}
export type States = ReturnType<typeof createStates>;

// By chat ------------------------------------------------------------------------
/** Nobody works in more at once. */
const MOST_CHATS = 3;
type Kept = Record<Pad, States> & { sent?: Record<Pad, readonly State[]> };
const chats = new Map<string, Kept>();
let on = true;
/** Turned off in Settings, there is nothing to keep them for. */
export function keepStates(keep: boolean) {
  on = keep;
  if (!on) chats.clear();
}
export const statesOf = (key: string, pad: Pad): readonly State[] => chats.get(key)?.[pad].all() ?? [];

/** The ones of a chat, from when one of its pads is open. A note's drawing is nobody's to see. */
function kept(key: string): Kept | undefined {
  if (!on || !/^(c_|new\/)/.test(key)) return;
  const mine: Kept = chats.get(key) ?? { board: createStates("board"), plot: createStates("plot") };
  // The one that was worked in last is at the end.
  chats.delete(key);
  chats.set(key, mine);
  if (chats.size > MOST_CHATS) chats.delete(chats.keys().next().value!);
  return mine;
}
/** The person has changed something. */
export const stepped = (key: string, pad: Pad, look: Look, step: Step) => kept(key)?.[pad].step(look, step);
/** A pad looks like this now, and not by a step of theirs. `sent`: the teacher has it. */
export const looksLike = (key: string, pad: Pad, look: Look, sent?: boolean) => kept(key)?.[pad].is(look, sent);
/** Something else was put on a pad. */
export const showsAnother = (key: string, pad: Pad, look: Look) => kept(key)?.[pad].begin(look);

/** A message is being sent, with how the pads look now. */
export function statesSent(key: string) {
  const kept = chats.get(key);
  if (kept) kept.sent = { board: kept.board.sent(), plot: kept.plot.sent() };
}
/** It wasn't taken. */
export function giveStatesBack(key: string) {
  const kept = chats.get(key);
  if (!kept?.sent) return;
  for (const on of ["board", "plot"] as const) kept[on].back(kept.sent[on]);
  kept.sent = undefined;
}
export function moveStates(from: string, to: string) {
  const kept = chats.get(from);
  chats.delete(from);
  if (kept) chats.set(to, kept);
}
export function forgetStates(chatId: string) {
  for (const key of [...chats.keys()]) if (key.startsWith(chatId + "/")) chats.delete(key);
}
