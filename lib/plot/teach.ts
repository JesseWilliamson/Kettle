// The teacher's changes on this page: what the server made of them (hand.ts)
// goes onto the chat's calculator. Open, each is one step to undo there. Closed,
// it is put with the chat's plot, and is a step to undo once it opens.
import { currentAppearance } from "@/lib/appearance";
import { chatPad, drawings } from "@/lib/draw/pads";
import { openPad, panelNow } from "@/lib/draw/panel";
import { getRoute } from "@/lib/route";
import { plots } from "./drafts";
import { HIGH, isBare, join, MOST_PLOT, viewWith, withoutPictures, withPicture, type CalculatorRef, type CalculatorTurn, type Patch } from "./hand";
import type { Pad } from "./pad";
import { emptyPlot, isEmpty, readPlot, type Plot } from "./state";

/** Longer than the view takes to get where it is to be. */
const GLIDE_MS = 400;

type Place = Pick<Plot, "view" | "box">;
/** What is known of a chat's calculator while a reply is on its way, by pad. */
type Lesson = {
  /** Where the person looked when they sent, or where the teacher has taken them since. */
  place: string;
  missed: Set<string>;
  /** Changes made while it was closed, from before the first to after the last. */
  made: Plot[];
  /** It was brought up once; whoever closes it then wants it closed. */
  opened?: boolean;
};
const lessons = new Map<string, Lesson>();
const placeOf = ({ view, box }: Place) => JSON.stringify([view.x, view.y, view.ratio, box.x, box.y, box.z]);
const lesson = (key: string, plot: Plot) => {
  const now = lessons.get(key) ?? { place: placeOf(plot), missed: new Set<string>(), made: [] };
  lessons.set(key, now);
  return now;
};
const padOf = (key: string): Pad | undefined => {
  const live = plots.live();
  return live?.key === key ? live.pad : undefined;
};
const plotOf = (key: string): Plot => padOf(key)?.store.getState().plot ?? plots.newest(key).plot ?? emptyPlot();

/** The calculator as it is now, for the message that is being sent. */
export function calculatorNow(key: string): { calculator?: CalculatorTurn } {
  const plot = plotOf(key);
  const before = lessons.get(key);
  const missed = [...(before?.missed ?? [])];
  lessons.set(key, { place: placeOf(plot), missed: new Set(), made: before?.made ?? [] });
  if (isEmpty(plot)) return missed.length ? { calculator: { missed } } : {};
  // Left out means left out: not as words either.
  if (plots.state(key).out) return { calculator: { out: true, ...(missed.length ? { missed } : {}) } };
  const sent = { ...plot, rows: withoutPictures(plot.rows) };
  const large = JSON.stringify(sent).length > MOST_PLOT;
  return { calculator: { ...(large ? { large: true } : { plot: sent }), accent: currentAppearance().accent, ...(missed.length ? { missed } : {}) } };
}

/** The new chat has its id. */
export function moveLesson(from: string, to: string) {
  const now = lessons.get(from);
  lessons.delete(from);
  if (now) lessons.set(to, now);
}

const measured = () => {
  const graph = document.querySelector<HTMLElement>("[data-graph]");
  return graph?.clientWidth && graph.clientHeight ? graph.clientHeight / graph.clientWidth : HIGH;
};
/** Where the patch wants the person to look, unless they are looking around themselves. */
function look(now: Lesson, plot: Plot, { view, box }: Patch, high: number): Partial<Place> {
  if (!view && !box) return {};
  if (now.place !== placeOf(plot)) {
    now.missed.add("view");
    return {};
  }
  const to = { ...(view ? { view: viewWith(plot.view, view, high) } : {}), ...(box ? { box: { ...plot.box, ...box } } : {}) };
  now.place = placeOf({ ...plot, ...to });
  return to;
}

const turns = new Map<string, Promise<void>>();
/** Puts a change of the teacher's on a chat's calculator, after those before it. */
export function teach(key: string, patch: Patch) {
  const next = (turns.get(key) ?? Promise.resolve()).then(() => apply(key, patch)).catch((e) => console.error("plot", e));
  turns.set(key, next);
}
async function apply(key: string, patch: Patch) {
  const pad = padOf(key);
  if (!pad) {
    await plots.read(key);
    return applyClosed(key, patch);
  }
  const { plot } = pad.store.getState();
  const now = lesson(key, plot);
  const { rows, space, missed, put } = join(plot, patch);
  missed.forEach((id) => now.missed.add(id));
  const to = look(now, plot, patch, measured());
  patch.gone.forEach((r) => pad.play(r.id, false));
  plots.quietly(GLIDE_MS, key);
  if (put.length || rows.length !== plot.rows.length || space !== plot.space) {
    pad.settle();
    pad.change({ rows, space });
    pad.settle();
  }
  if (to.box) pad.look({ box: to.box });
  if (to.view) pad.glide(to.view);
  bringUp(key, now);
  if (to.view) await new Promise((done) => setTimeout(done, GLIDE_MS));
}

async function applyClosed(key: string, patch: Patch) {
  const plot = plotOf(key);
  const now = lesson(key, plot);
  const { rows, space, missed } = join(plot, patch);
  missed.forEach((id) => now.missed.add(id));
  const next: Plot = { ...plot, rows, space, ...look(now, plot, patch, HIGH) };
  // What was done before by the person starts it anew.
  now.made = now.made.at(-1) === plot ? [...now.made, next] : [plot, next];
  plots.quietly(GLIDE_MS, key);
  plots.changed(key, next);
  const from = plots.ahead(key)!;
  from.making = import("./render")
    .then(({ renderPlot }) => renderPlot(next))
    .then(
      (draft) => plots.made(from, next, draft),
      (e) => console.error("plot", e),
    );
  bringUp(key, now);
}

/** It opened with what was done while it was closed: that can be undone now, step by step. */
plots.onOpen((key) => {
  const now = lessons.get(key);
  const pad = padOf(key);
  if (!now?.made.length || !pad) return;
  const { made } = now;
  // The person has gone on since.
  if (JSON.stringify(made.at(-1)) !== JSON.stringify(pad.store.getState().plot)) return void (now.made = []);
  plots.quietly(GLIDE_MS, key);
  pad.show(made[0]);
  for (const { rows, space } of made.slice(1)) {
    pad.settle();
    pad.change({ rows, space });
  }
  pad.settle();
  const { view, box } = made.at(-1)!;
  pad.look({ view, box });
});

/** Shows the calculator beside the chat, once in a reply. It takes no focus, and nothing that is in use makes way for it. */
function bringUp(key: string, now: Lesson) {
  if (now.opened) return;
  now.opened = true;
  const { side, open, tool } = panelNow();
  const route = getRoute();
  if (!side || (open && tool === "plot") || route.view !== "chat" || chatPad(route.chatId) !== key) return;
  const drawing = drawings.state(key);
  if (open && (drawing.draft || drawing.marked)) return;
  openPad("plot", false);
}

/** The calculator as a reply left it. Its pictures aren't stored there: those that are gone since are left out. */
export async function taughtPlot(chatId: string | undefined, ref: CalculatorRef): Promise<Plot> {
  const key = chatPad(chatId);
  await plots.read(key);
  const plot = readPlot(ref.plot);
  const { rows } = plotOf(key);
  return { ...plot, rows: plot.rows.map((r) => withPicture(r, rows)).filter((r) => !isBare(r)) };
}
/** From a reply: the calculator as it is, when what the reply left there still is, and otherwise as the reply left it. */
export async function openTaught(chatId: string | undefined, ref: CalculatorRef) {
  const key = chatPad(chatId);
  const plot = await taughtPlot(chatId, ref);
  const there = new Set(plotOf(key).rows.map((r) => r.id));
  if (plot.rows.every((r) => there.has(r.id))) return openPad("plot");
  const [{ continuePlot }, { renderPlot }] = await Promise.all([import("@/lib/draw/reopen"), import("./render")]);
  const sent = await renderPlot(plot);
  if (sent) await continuePlot(chatId, { id: "", images: [] }, { sent });
}
