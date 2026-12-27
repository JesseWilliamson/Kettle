// Has what somebody writes by hand read while they talk with the teacher, so that
// it knows what stood there when they spoke, also when it is crossed out or
// erased by the time the message goes. Only in a voice conversation: a typed
// message brings the finished board as a picture, and nobody spoke meanwhile.
// After a pause, one at a time, and what changes in the meantime waits for the
// next. The model is asked by the server: lib/server/handwriting.ts.
import { ApiError, api } from "@/lib/api";
import { itemsOf, thingOf, type Thing } from "@/lib/draw/board";
import { drawings, type Mark } from "@/lib/draw/pads";
import { around, grown, holds, type Box } from "@/lib/draw/place";
import { isTeachers } from "@/lib/plot/hand";
import type { Change } from "@/lib/schema/timeline";
import { note } from "./log";
import { talkingIn } from "./pointer";

const PAUSE_MS = 1_500;
/** Around what has changed, for what it belongs to. */
const AROUND = 24;
/** Larger is no part any more: the picture that goes with the message says it. */
const MOST = { w: 1600, h: 1100 };
/** The budget is used up, or what may be read in an hour: it isn't asked again for so long. */
const REFUSED_MS = 10 * 60_000;

/** What was there when it was read last, and what was read. */
let before: { scene: readonly Mark[]; said?: string } | undefined;
let waiting: { ids: Set<string>; to: number } | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let reading = false;
let offUntil = 0;
/** Counts the messages: what is read of a board that went with one is no news. */
let sent = 0;

const own = (scene: readonly Mark[]) => scene.filter((e) => !isTeachers(e)).map((e) => ({ ...e }));

/** A conversation begins with what is on the board. */
export function readFrom(scene: readonly Mark[]) {
  before = { scene: own(scene) };
  waiting = undefined;
  offUntil = 0;
}
export function readNoMore() {
  clearTimeout(timer);
  before = waiting = undefined;
}
/** The person changed something on the board. */
export function mayRead(key: string, change: Change, scene: readonly Mark[]) {
  if (!before || talkingIn() !== key || Date.now() < offUntil) return;
  // Typed text and shapes say what they are.
  const byHand = new Set([...before.scene, ...scene].filter((e) => e.type === "freedraw").map((e) => e.id));
  const ids = change.ids.filter((id) => byHand.has(id));
  if (!ids.length) return;
  waiting ??= { ids: new Set(), to: 0 };
  ids.forEach((id) => waiting!.ids.add(id));
  waiting.to = Date.now();
  soon();
}
function soon() {
  clearTimeout(timer);
  timer = setTimeout(() => void read(), PAUSE_MS);
}
/** The pen is still at it. */
export function stillWriting(key: string) {
  if (waiting && talkingIn() === key) soon();
}

/** The part of the board to look at: what has changed, with the lines of writing it is in. */
export function partOf(was: readonly Thing[], now: readonly Thing[], ids: ReadonlySet<string>): Box | undefined {
  const changed = [...was, ...now].filter((t) => ids.has(t.id));
  // Also the line that something was erased from: the rest of it is what is left to read.
  const lines = [...itemsOf(was), ...itemsOf(now)].filter((item) => item.kind === "ink" && item.things.some((t) => ids.has(t.id)));
  const box = around([...changed, ...lines.map((l) => l.box)]);
  return box && grown(box, AROUND);
}

async function read() {
  const live = drawings.live();
  const key = talkingIn();
  if (reading || !waiting || !before) return;
  const { ids, to } = waiting;
  waiting = undefined;
  if (!live || live.key !== key || drawings.state(key).out) return;
  const last = before;
  const scene = own(live.scene());
  before = { scene, said: last.said };
  const [was, now] = [last.scene.map(thingOf), scene.map(thingOf)];
  const part = partOf(was, now, ids);
  if (!part || part.w > MOST.w || part.h > MOST.h) return;
  // Half a letter from the next line would be read as another one, so only what is whole.
  const old = last.scene.filter((_, i) => holds(part, was[i]));
  const fresh = scene.filter((_, i) => holds(part, now[i]));
  // Something that came and went between two looks.
  if (!old.length && !fresh.length) return;
  reading = true;
  const turn = sent;
  try {
    const { cutOut } = await import("@/lib/draw/render");
    const [then, after] = await Promise.all([old.length ? cutOut(old, part) : undefined, cutOut(fresh, part)]);
    const [had, has] = [new Set(was.map((t) => t.id)), new Set(now.map((t) => t.id))];
    const count = (n: number, what: string) => (n ? [`${n} ${n === 1 ? "stroke" : "strokes"} ${what}`] : []);
    const each = [...ids];
    const changes = [...count(each.filter((id) => has.has(id) && !had.has(id)).length, "drawn"), ...count(each.filter((id) => had.has(id) && !has.has(id)).length, "erased"), ...count(each.filter((id) => had.has(id) && has.has(id)).length, "moved or changed")];
    if (!changes.length) return;
    const { text, off } = await api.readHandwriting({ ...(then ? { before: then } : {}), after, changes: changes.join(", "), ...(last.said ? { last: last.said } : {}) });
    if (off) offUntil = Infinity;
    // It belongs to the message they are still saying, and not to the next one.
    else if (talkingIn() === key && sent === turn) {
      note(key, { at: to, on: "board", do: "read", ids: each.slice(0, 400), ...(text ? { was: text } : {}) });
      if (text && before) before.said = text;
    }
  } catch (e) {
    if (e instanceof ApiError && e.status === 429) offUntil = Date.now() + REFUSED_MS;
    else console.warn("handwriting", e);
  } finally {
    reading = false;
    if (waiting) soon();
  }
}
/** A message has gone, with the picture of what is there. */
export function messageSent() {
  sent++;
  waiting = undefined;
  const live = drawings.live();
  if (before) before = { scene: own(live && live.key === talkingIn() ? live.scene() : before.scene) };
}
