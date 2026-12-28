// What the person has done on the whiteboard and the calculator of a chat since
// their last message, and when. It goes with the next one, and is kept only as
// what the server writes into that message (lib/server/timeline.ts), so it is
// deleted with the chat. Nothing is sent before.
import { VIEW, type Change, type Timeline, type Word } from "@/lib/schema/timeline";
import { STOOD_MS } from "./states";

/** More would be a whole evening: the oldest go first. */
const MOST = 400;
const MOST_POINTS = 30;
/** Somebody may look around for minutes. The list is kept with the chat, so the last few places are enough. */
const MOST_VIEWS = 8;
/** In characters, since a message has a limit: moving a full board names all that is on it. */
const MOST_SENT = 100_000;
const MOST_WORDS = 3_000;
/** So soon after the last one a change is part of it: the next stroke of a letter, */
const PART_MS = 700;
/** or the next letter of a formula. A slider that rests for a second has stopped there (STOOD_MS). */
const CHANGING_MS = 2_000;
/** Where a slider turns back is told so many times on end. One that plays goes to and fro for minutes. */
const MOST_TURNS = 3;

const logs = new Map<string, Change[]>();
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/** The number that a slider is set to, or NaN. */
const numberIn = (text?: string) => Number(/=\s*(-?[\d.]+)\$$/.exec(text ?? "")?.[1] ?? NaN);
/** The furthest that a slider has come in a change, and how often it turned before. */
const furthest = new WeakMap<Change, { now?: string; at: number; turns: number }>();
/** It goes on. Gives a change of its own when a slider goes back a good way from where it had come to. */
function goOn(before: Change, change: Change, till: number): Change | undefined {
  const far = furthest.get(before) ?? { now: before.now, at: before.to ?? before.at, turns: 0 };
  const [from, most, now] = [before.was, far.now, change.now].map(numberIn);
  const back = (most - from) * (most - now) > 0;
  if (back && Math.abs(most - now) > Math.abs(most - from) / 4 && far.turns < MOST_TURNS) {
    Object.assign(before, { now: far.now, to: far.at });
    const next = { ...change, at: far.at, to: till, was: far.now };
    furthest.set(next, { now: change.now, at: till, turns: far.turns + 1 });
    return next;
  }
  if (!back) furthest.set(before, { ...far, now: change.now, at: till });
  // What it was before the first of them stays.
  before.to = till;
  if (before.do === "change" && change.now) before.now = change.now;
}

/** `anew`: it shows something else now, and isn't only gone on with. */
export function note(key: string, change: Change, anew = false) {
  const log = logs.get(key) ?? [];
  logs.set(key, log);
  const last = log.findLast((c) => c.do !== "read" && c.do !== "point");
  const gap = (since?: Change) => (since?.on === change.on ? change.at - (since.to ?? since.at) : Infinity);
  // Two rows that an action or two sliders change by turns are two changes, not hundreds.
  const before = log.findLast((c) => c.on === change.on && c.do !== "read" && c.do !== "point" && same(c.ids, change.ids));
  const till = change.to ?? change.at;
  if (last && change.on === "board" && change.do === "add" && last.do === "add" && gap(last) < PART_MS) {
    last.to = till;
    last.ids = [...last.ids, ...change.ids].slice(0, 400);
  } else if (last && change.on === "board" && change.do === "remove" && last.do === "remove" && gap(last) < STOOD_MS) {
    // Undo pressed ten times, or the eraser going on.
    last.to = till;
    last.ids = [...last.ids, ...change.ids].slice(0, 400);
    if (change.was && !last.was?.includes(change.was)) last.was = [last.was, change.was].filter(Boolean).join(", ").slice(0, 400);
  } else if (before && gap(before) < (anew ? STOOD_MS : CHANGING_MS) && (change.do === before.do || (before.do === "add" && change.do === "change"))) {
    const next = goOn(before, change, till);
    if (next) log.push(next);
  } else log.push({ ...change });
  if (log.length > MOST) log.splice(0, log.length - MOST);
  const atMost = (most: number, which: (c: Change) => boolean) => void (which(change) && log.filter(which).length > most && log.splice(log.findIndex(which), 1));
  atMost(MOST_POINTS, (c) => c.do === "point");
  atMost(MOST_VIEWS, (c) => c.ids[0] === VIEW);
}

/** For the message that is being sent. `out`: what is left out isn't told, not as words either. */
export function takeTimeline(key: string, said: readonly Word[] = [], out: { board?: boolean; plot?: boolean } = {}): { timeline?: Timeline } {
  let changes = (logs.get(key) ?? []).filter((c) => !out[c.on]);
  logs.set(key, []);
  while (changes.length && JSON.stringify(changes).length > MOST_SENT) changes = changes.slice(Math.ceil(changes.length / 2));
  const words = said.slice(-MOST_WORDS).map(({ text, at }) => ({ text: text.slice(0, 200), at: Math.round(at) }));
  return changes.length ? { timeline: { changes, ...(words.length ? { said: words } : {}) } } : {};
}
/** A message with it wasn't taken. */
export function giveTimelineBack(key: string, timeline?: Timeline) {
  if (timeline?.changes) logs.set(key, [...timeline.changes, ...(logs.get(key) ?? [])]);
}
export function moveTimeline(from: string, to: string) {
  logs.set(to, logs.get(from) ?? []);
  logs.set(from, []);
}
export function forgetTimeline(chatId: string) {
  for (const key of [...logs.keys()]) if (key.startsWith(chatId + "/")) logs.delete(key);
}
