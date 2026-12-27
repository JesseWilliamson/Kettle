// The teacher's marks on this page: what the server made of them (hand.ts) goes
// onto the chat's whiteboard. Open, each change is one step to undo there.
// Closed, it is put with the chat's drawing, and is undone the same way once the
// whiteboard opens. The counterpart for the calculator is lib/plot/teach.ts.
import { holdsMaths } from "@/lib/maths/find";
import { loadTypesetter } from "@/lib/maths/load";
import { api } from "@/lib/api";
import { isTeachers } from "@/lib/plot/hand";
import { thingOf } from "./board";
import { join, MOST_BOARD, type BoardPatch, type BoardRef, type BoardTurn, type TeachersMark } from "./hand";
import { bringUp } from "./hands";
import { around, grown, meets } from "./place";
import { chatPad, drawings, type Mark, type PadDraft } from "./pads";
import { openPad } from "./panel";

/** What is known of a chat's whiteboard while a reply is on its way, by pad. */
type Lesson = {
  /** The elements that the server was told of. */
  known: Set<string>;
  missed: number;
  /** The board while it was closed, from before the first change to after the last. */
  made: (readonly Mark[])[];
};
const lessons = new Map<string, Lesson>();
const lesson = (key: string) => {
  const now = lessons.get(key) ?? { known: new Set<string>(), missed: 0, made: [] };
  lessons.set(key, now);
  return now;
};
const liveOn = (key: string) => {
  const live = drawings.live();
  return live?.key === key && live.ready() ? live : undefined;
};
const sceneOf = (key: string): readonly Mark[] => liveOn(key)?.scene() ?? drawings.state(key).draft?.scene ?? [];

/** The whiteboard as it is now, for the message that is being sent. */
export function boardNow(key: string): { board?: BoardTurn } {
  const scene = sceneOf(key);
  const before = lessons.get(key);
  const { draft, out } = drawings.state(key);
  const missed = before?.missed ? { missed: before.missed } : {};
  const known = new Set(out ? [] : scene.map((e) => e.id));
  lessons.set(key, { known, missed: 0, made: before?.made ?? [] });
  if (!scene.length) return before?.missed ? { board: missed } : {};
  // Left out means left out: not as words either.
  if (out) return { board: { out: true, ...missed } };
  const things = scene.map(thingOf);
  if (JSON.stringify(things).length > MOST_BOARD) return { board: { large: true, ...missed } };
  const seen = liveOn(key)?.seen();
  return { board: { things, ...(draft?.frame ? { frame: draft.frame } : {}), ...(seen ? { seen: [seen.x, seen.y, seen.w, seen.h] } : {}), ...missed } };
}
/** The new chat has its id. */
export function moveBoardLesson(from: string, to: string) {
  const now = lessons.get(from);
  lessons.delete(from);
  if (now) lessons.set(to, now);
}

const turns = new Map<string, Promise<void>>();
/** Puts what the teacher did on a chat's whiteboard, after what came before it. */
export function teachBoard(key: string, patch: BoardPatch) {
  const next = (turns.get(key) ?? Promise.resolve()).then(() => apply(key, patch)).catch((e) => console.error("whiteboard", e));
  turns.set(key, next);
}
async function apply(key: string, patch: BoardPatch) {
  const now = lesson(key);
  const live = drawings.live()?.key === key ? await liveSoon(key) : undefined;
  if (live) {
    // Nothing gets between the person's pen and the board.
    await live.idle();
    if (liveOn(key) !== live) return apply(key, patch);
    const { add, gone, missed } = join(live.scene(), patch, now.known, live.seen());
    now.missed += missed;
    if (add.length || gone.length) live.put(add, gone);
    if (bringUp(key, "draw")) live.look(patch.look ?? [], !!patch.go);
    return;
  }
  await drawings.read(key);
  const scene = sceneOf(key);
  const { add, gone, missed } = join(scene, patch, now.known);
  now.missed += missed;
  if (add.length || gone.length) {
    const next = [...scene.filter((e) => !gone.includes(e.id)), ...add];
    const { render, restored } = await import("./render");
    const all = restored(next) as unknown as readonly Mark[];
    // What was done before by the person starts it anew.
    now.made = now.made.at(-1) && same(now.made.at(-1)!, scene) ? [...now.made, all] : [scene, all];
    drawings.drawn(key, await render(all), false, true);
  }
  bringUp(key, "draw");
}
const same = (a: readonly Mark[], b: readonly Mark[]) => a.length === b.length && a.every((e, i) => e.id === b[i].id && e.x === b[i].x && e.y === b[i].y);
/** What was made while the whiteboard was closed and is still as it was left, step by step, for its Undo. */
export function madeBefore(key: string, scene: readonly Mark[]): (readonly Mark[])[] {
  const now = lessons.get(key);
  const made = now?.made ?? [];
  if (now) now.made = [];
  return made.length && same(made.at(-1)!, scene) ? made : [];
}

// The card in a reply ---------------------------------------------------------------------
const NEAR = 90;
/** The board as the reply left it. `near`: only what is around what it made. */
export async function boardOf(chatId: string | undefined, ref: BoardRef, near = false): Promise<PadDraft | undefined> {
  const [{ render, restored, open }] = await Promise.all([import("./render"), holdsMaths(JSON.stringify(ref.marks.map((m) => m.originalText))) ? loadTypesetter() : undefined]);
  let theirs: readonly Mark[] = [];
  if (ref.base && chatId) {
    try {
      theirs = (await open(await api.drawing(chatId, ref.base, "scene"))).scene.filter((e) => !isTeachers(e));
    } catch (e) {
      // It was deleted, or the connection is gone: the marks are still worth seeing.
      console.warn("whiteboard", e);
    }
  }
  const { set } = await import("./set");
  let scene = [...theirs, ...(restored(ref.marks.map(set)) as unknown as Mark[])];
  if (near) scene = closeTo(scene, new Set(ref.fresh));
  return render(scene);
}
/** Without what is far from what was just made: marks would be too small to see. */
function closeTo(scene: Mark[], fresh: ReadonlySet<string>): Mark[] {
  const things = new Map(scene.map((e) => [e.id, thingOf(e)]));
  const about = new Set(scene.flatMap((e) => (fresh.has(e.id) ? [e.id, ...((e as TeachersMark).customData?.on ?? [])] : [])));
  let near = [...things.values()].filter((t) => about.has(t.id));
  if (!near.length) return scene;
  // Then what belongs to that, such as the numbers at the sides of a triangle.
  for (const far of [NEAR, NEAR / 2]) {
    const all = grown(around(near)!, far);
    near = [...things.values()].filter((t) => meets(t, all));
  }
  const shown = new Set(near.map((t) => t.id));
  return scene.filter((e) => shown.has(e.id));
}

/** From a reply: the whiteboard as it is, when what the reply left there still is, and otherwise as the reply left it. */
export async function openTaughtBoard(chatId: string | undefined, ref: BoardRef) {
  const key = chatPad(chatId);
  await drawings.read(key);
  const there = new Set(sceneOf(key).map((e) => e.id));
  if (ref.marks.every((m) => there.has(m.id))) {
    openPad("draw");
    const wanted = ref.fresh.length ? ref.fresh : [...there];
    return void liveSoon(key).then((live) => live?.look(wanted, true, true));
  }
  const sent = await boardOf(chatId, ref);
  if (sent) await (await import("./reopen")).continueDrawing(chatId, { id: "", images: [] }, sent, true);
}
/** The open whiteboard of a chat, once it has loaded. */
async function liveSoon(key: string) {
  for (let i = 0; i < 100; i++) {
    const live = liveOn(key);
    if (live?.ready()) return live;
    await new Promise((done) => setTimeout(done, 80));
  }
}
