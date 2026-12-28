// What stood on the whiteboard and the calculator of a chat while somebody talked,
// from one change to the next. States are kept and not pictures: what didn't change
// is the same object in all of them, so one costs next to nothing. The teacher sees
// some of them with the next message (moments.ts, shoot.ts). Until then they are
// only in this page's memory.
import type { Mark } from "@/lib/draw/pads";
import type { Box } from "@/lib/draw/place";
import type { Plot } from "@/lib/plot/state";

/** What was there so long has stood. Less is a slip of the pen, or the next letter. */
const STOOD_MS = 1_000;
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
  /** That change took away or altered something that had stood. */
  lost?: boolean;
  /** The teacher has it already: it went with a message. */
  seen?: boolean;
  /** The last picture that was made of it. */
  picture?: { part?: Box; scale: number; image: string };
};
/** A change: when it began and ended, what is no longer there as it was, and what was altered without losing anything. */
export type Step = { at: number; to: number; gone: readonly string[]; altered?: readonly string[] };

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

  function begin(look: Look, seen = false, at = Date.now()) {
    states = [{ on, at, till: Infinity, ...shared(look), ...(seen ? { seen } : {}) }];
    since.clear();
    thingsOn(look).forEach((e) => since.set(e.id, 0));
  }
  /** It looks like this now, and not by a step of theirs: with marks of the teacher's, or seen from elsewhere. */
  function is(look: Look) {
    const last = states.at(-1);
    if (last) states[states.length - 1] = { ...last, ...shared(look, last), picture: undefined };
    else begin(look, true);
  }
  function step(look: Look, { at, to, gone, altered = [] }: Step) {
    const last = states.at(-1);
    if (!last) return begin(look, false, to);
    last.till = at;
    last.lost = gone.some((id) => at - (since.get(id) ?? 0) >= STOOD_MS);
    for (const { id } of thingsOn(look)) if (!since.has(id)) since.set(id, to);
    // Anew from now on: else each step of a slider would count, and each letter of a formula.
    for (const id of [...gone, ...altered]) since.set(id, to);
    const next = shared(look, last);
    if (at - last.at < SEEN_MS && !last.lost && states.length > 1) states.pop();
    states.push({ on, at: to, till: Infinity, ...next });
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
type Kept = Record<Pad, States> & { sent?: Record<Pad, readonly State[]> };
const chats = new Map<string, Kept>();
export const statesOf = (key: string, on: Pad): readonly State[] => chats.get(key)?.[on].all() ?? [];

/** Somebody begins to talk in a chat, with this on its pads. `sent`: the teacher has it. */
export function keepStates(key: string, board: Look & { sent?: boolean }, plot: Look & { sent?: boolean }) {
  const kept: Kept = { board: createStates("board"), plot: createStates("plot") };
  if (board.scene) kept.board.begin({ scene: board.scene }, board.sent);
  if (plot.plot) kept.plot.begin({ plot: plot.plot }, plot.sent);
  chats.clear();
  chats.set(key, kept);
}
export const keepNoStates = () => chats.clear();

/** The person has changed something. */
export const stepped = (key: string, on: Pad, look: Look, step: Step) => chats.get(key)?.[on].step(look, step);
/** A pad looks like this now, and not by a step of theirs. */
export const looksLike = (key: string, on: Pad, look: Look) => chats.get(key)?.[on].is(look);
/** Something else was put on a pad. */
export const showsAnother = (key: string, on: Pad, look: Look) => chats.get(key)?.[on].begin(look);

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
