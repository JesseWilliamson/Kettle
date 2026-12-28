// The pictures that go with something that was said, of what stood on the
// whiteboard and the calculator meanwhile (states.ts), as moments.ts chooses them.
// They are made one at a time, while the pen is up and the page has nothing else to
// do, so that nothing stutters. A message hardly waits for them: what isn't ready
// stays away. A slider is held while somebody talks about it, and a picture between two
// of its steps isn't noticed, so on the calculator only 3D waits until it is let go.
import { api } from "@/lib/api";
import { atCalculator, handsOff } from "@/lib/draw/hands";
import { base64 } from "@/lib/draw/pack";
import { smallPng } from "@/lib/draw/small-png";
import { LEVELS, MOST_IMAGE, MOST_IMAGES, type Fidelity, type Moment } from "@/lib/schema/moments";
import type { Word } from "@/lib/schema/timeline";
import { choose, inPart, shots, type Shot } from "./moments";
import { keepStates, statesOf, type State } from "./states";

/** The longest that a message waits. */
const WAIT_MS = 250;
/** So long after the pen was lifted, it isn't between two strokes of a word any more. */
const LIFTED_MS = 300;
/** One in 3D takes longer, so the plot's own picture goes first (lib/plot/keep.ts). */
const SOLID_MS = 1_200;

/** Unknown until the account says so. Then nothing is painted, as they may have turned it off. */
let level: Fidelity | undefined;
export function setFidelity(next: Fidelity) {
  level = next;
  keepStates(next !== "off");
}
/** Somebody begins to talk. */
export const askFidelity = () =>
  void api.moments().then(
    ({ level }) => setFidelity(level),
    (e) => console.warn("moments", e),
  );

/** Left out on purpose, so not shown as it was before either. */
type Out = { board?: boolean; plot?: boolean };
function wanted(key: string, said: readonly Word[], out: Out): Shot[] {
  if (!level || level === "off" || !said.length) return [];
  const states = (["board", "plot"] as const).flatMap((on) => (out[on] ? [] : statesOf(key, on)));
  const { [level]: how } = LEVELS;
  return shots(choose(states, said, how), states, how);
}

const like = (a: Pick<Shot, "part" | "scale">, b: Pick<Shot, "part" | "scale">) => a.scale === b.scale && JSON.stringify(a.part) === JSON.stringify(b.part);
const ready = (shot: Shot) => !!shot.state.picture && like(shot.state.picture, shot);

async function paint({ state: { scene, plot }, part, scale }: Shot): Promise<string> {
  const canvas = plot ? await (await import("@/lib/plot/render")).paintAlone(plot, scale) : await (await import("@/lib/draw/render")).paintPart(inPart(scene!, part!), part!, scale);
  return base64(await smallPng(canvas));
}
const making = new WeakMap<State, { shot: Shot; done: Promise<void> }>();
function make(shot: Shot): Promise<void> {
  const { state, part, scale } = shot;
  const now = making.get(state);
  if (now && like(now.shot, shot)) return now.done;
  const done = paint(shot).then(
    (image) => void (state.picture = { part, scale, image }),
    (e) => console.warn("moments", e),
  );
  making.set(state, { shot, done });
  return done;
}

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const idle = () => new Promise<void>((done) => ("requestIdleCallback" in window ? requestIdleCallback(() => done(), { timeout: 200 }) : setTimeout(done, 30)));
/** Only the newest round goes on. */
let round = 0;
async function makeAll(list: readonly Shot[], lifted: number) {
  const mine = ++round;
  // What was taken back first: the rest may not get its turn.
  for (const shot of [...list].sort((a, b) => Number(!!b.state.lost) - Number(!!a.state.lost))) {
    if (ready(shot)) continue;
    await idle();
    const solid = shot.state.plot?.space;
    while (mine === round && (solid || !atCalculator()) && handsOff() < (solid ? SOLID_MS : lifted)) await sleep(50);
    if (mine !== round) return;
    await make(shot);
  }
}

/** They have probably finished: what will go along can be made. */
export function prepareMoments(key: string, said: readonly Word[], out: Out = {}) {
  const list = wanted(key, said, out);
  if (list.length) void makeAll(list, LIFTED_MS);
}

/** For the message that is being sent, with what was said in it. */
export async function takeMoments(key: string, said: readonly Word[], out: Out = {}): Promise<Moment[] | undefined> {
  const list = wanted(key, said, out);
  if (!list.every(ready)) await Promise.race([makeAll(list, 0), sleep(WAIT_MS)]);
  round++;
  let room = MOST_IMAGES;
  const moments = list.flatMap(({ state: { on, till, lost, moved, picture } }): Moment[] => {
    // One of the same state that shows less is better than none.
    if (!picture || picture.image.length > Math.min(room, MOST_IMAGE)) return [];
    room -= picture.image.length;
    const { part, image } = picture;
    return [{ at: Math.round(till), on, ...(lost ? { lost } : moved ? { moved } : {}), ...(part ? { part: [part.x, part.y, part.w, part.h] as const } : {}), image }];
  });
  return moments.length ? moments : undefined;
}
