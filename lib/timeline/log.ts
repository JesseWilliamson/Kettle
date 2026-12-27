// What the person has done on the whiteboard and the calculator of a chat since
// their last message, and when. It goes with the next one, and is kept only as
// what the server writes into that message (lib/server/timeline.ts), so it is
// deleted with the chat. Nothing is sent before.
import type { Change, Timeline, Word } from "@/lib/schema/timeline";

/** More would be a whole evening: the oldest go first. */
const MOST = 400;
const MOST_POINTS = 30;
/** In characters, since a message has a limit: moving a full board names all that is on it. */
const MOST_SENT = 100_000;
const MOST_WORDS = 3_000;
/** So soon after the last one a change is part of it: the next stroke of a letter, */
const PART_MS = 700;
/** or the next letter of a formula and step of a slider. */
const CHANGING_MS = 2_000;

const logs = new Map<string, Change[]>();
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

export function note(key: string, change: Change) {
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
  } else if (before && gap(before) < CHANGING_MS && (change.do === before.do || (before.do === "add" && change.do === "change"))) {
    // What it was before the first of them stays.
    before.to = till;
  } else log.push({ ...change });
  if (log.length > MOST) log.splice(0, log.length - MOST);
  if (change.do === "point" && log.filter((c) => c.do === "point").length > MOST_POINTS)
    log.splice(
      log.findIndex((c) => c.do === "point"),
      1,
    );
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
