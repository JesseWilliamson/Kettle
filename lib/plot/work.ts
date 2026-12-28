// Decides what the worker does next. It does one thing at a time, and what is
// wanted most is chosen only when it is free: so the newest view always comes
// first, and nothing has to be taken back. Until new shapes are there, the page
// shows the old ones moved to the new view.
import type { Answer, Ask } from "./ask";
import type { View } from "./curves";
import type { Built, Drawn } from "./engine";
import { asDrawn } from "./folders";
import type { Reading } from "./sheet";
import type { Box } from "./solids";
import type { Spot } from "./spots";
import { axisStep } from "./numbers";
import type { Plot, Row, Settings } from "./state";
import { logsOf } from "./view";

export type Wanted = Pick<Plot, "rows" | "space" | "settings"> & {
  /** What is seen of the flat plot. Not until it has been measured. */
  view?: View;
  box: Box;
  /** The row whose points worth knowing are shown. */
  lead?: string;
};
type Flat = { version: number; view: View; drawn: Drawn[] };
type Solid = { version: number; box: Box; detail: number; built: Built[] };
type Spots = { of: string; key: string; /** The rows they were found on, as they were. */ on: string; at: Spot[] };
type Helper = { postMessage(ask: Ask): void; terminate(): void; onmessage: ((e: { data: Answer }) => void) | null; onerror: ((e: any) => void) | null };

/** More is drawn than is seen, by this share of it at each side: there is something to show while it is moved. */
const MARGIN = 0.25;
/** A row that takes longer than this waits until the view has rested. */
const SLOW_MS = 300;
const REST_MS = 220;
/** The rows' budgets of steps end long before this. */
const STUCK_MS = 12_000;
const MOST_FAILURES = 3;
/** How finely a surface is drawn while things change. */
const QUICK = 0.35;

const start = (): Helper => new Worker(new URL("./worker.ts", import.meta.url), { name: "Plot" }) as unknown as Helper;
const same = (a: Box, b: Box) => (["x", "y", "z"] as const).every((k) => a[k][0] === b[k][0] && a[k][1] === b[k][1]) && String(a.steps) === String(b.steps);
const wider = ({ x, y, px, py }: View, by: number): View => ({ x: [x[0] - by * (x[1] - x[0]), x[1] + by * (x[1] - x[0])], y: [y[0] - by * (y[1] - y[0]), y[1] + by * (y[1] - y[0])], px, py });
const holds = (a: View, b: View) => a.x[0] <= b.x[0] && a.x[1] >= b.x[1] && a.y[0] <= b.y[0] && a.y[1] >= b.y[1];
/** The stage makes a new view each time it asks, also of what hasn't moved. */
const isView = (a?: View, b?: View) => a === b || (!!a && !!b && holds(a, b) && holds(b, a) && a.px === b.px && a.py === b.py);
const close = (a: number, b: number) => Math.abs(a / b - 1) < 1e-9;
/** All that the maths depends on: not the colours. */
const said = ({ rows, space, settings }: Wanted) =>
  JSON.stringify([space, settings.degrees, settings.seed, logsOf(settings), rows.map((r) => (r.kind === "maths" ? [r.id, r.latex, r.ranges, r.logs, r.drag, worded(r.label), r.tint, r.click] : r.kind === "table" ? [r.id, r.columns.map((c) => [c.latex, c.cells, c.joined, c.drag, worded(c.label), c.tint])] : r.kind === "picture" ? [r.id, r.x, r.y, r.w, r.h, r.shape, r.click] : 0))]);
/** A label, if there is something to work out in it. */
const worded = (label?: string) => (label?.includes("{") ? label : 0);
/** What the worker needs of them: not the pictures themselves. */
const told = (rows: readonly Row[]) => rows.map((r) => (r.kind === "picture" ? { ...r, src: "" } : r));
/** With the steps of its numbers, where the person has set them: the lines on a surface go by them. */
const stepped = ({ x, y, z }: Box, { axis }: Settings): Box => ({ x, y, z, ...(axis ? { steps: ([x, y, z] as const).map((s, i) => axisStep((s[1] - s[0]) / 7, axis[(["x", "y", "z"] as const)[i]]).step) } : {}) });
const isHidden = (r: Row) => (r.kind === "maths" || r.kind === "picture" ? !!r.hidden : r.kind === "table" && r.columns.slice(1).every((c) => c.hidden));

/** Whether there is anything of it in the box. */
const isThere = (b: Built) => (b.as === "mesh" ? b.mesh.index : b.as === "trail" ? b.trail.at : b.at).length > 0;

export class Work {
  readings: Record<string, Reading> = {};
  readonly flat = new Map<string, Flat>();
  readonly solid = new Map<string, Solid>();
  /** Rows that can be read, but not drawn. */
  readonly wrong = new Map<string, string>();
  private spots?: Spots;
  /** All of it is too much to read, or the worker doesn't start. */
  stuck = false;

  private wanted?: Wanted;
  private helper?: Helper;
  private asked?: { ask: Ask; at: number; key: string };
  private watch?: ReturnType<typeof setTimeout>;
  private timer?: ReturnType<typeof setTimeout>;
  /** What is wanted, and what was read last, as text. */
  private text = "";
  private read?: { text: string; space: boolean };
  private versions: Record<string, number> = {};
  /** What is drawn at the moment. */
  private target?: View;
  /** How long each takes while things change: not the fine triangles of a surface, whose quick ones are there much sooner. */
  private took = new Map<string, number>();
  private turn = 0;
  private drawnAt = new Map<string, number>();
  private moved = 0;
  private questions: { ask: Ask & { do: "value" }; done: (v?: number) => void }[] = [];
  private waiting: (() => void)[] = [];
  private failures = 0;
  /** Rows, as they were, that the worker didn't come back from. */
  private readonly lost = new Set<number>();
  private closed = false;

  constructor(
    /** Something new can be shown: also new readings, when `read`. */
    private readonly changed: (read: boolean) => void,
    /** `once` is for a picture: exactly what is seen, finely, and without waiting for it to rest. */
    private readonly once = false,
    private readonly make: () => Helper = start,
  ) {}

  want(next: Wanted) {
    const last = this.wanted;
    this.wanted = next;
    if (!last || last.rows !== next.rows || last.space !== next.space || last.settings !== next.settings) {
      const text = said(next);
      if (text !== this.text) {
        this.moved = performance.now();
        if (this.failures <= MOST_FAILURES) this.stuck = false;
      }
      this.text = text;
    }
    if (!last || !isView(last.view, next.view) || !same(last.box, next.box)) this.moved = performance.now();
    this.pump();
  }
  /** The rows with something to draw, hidden ones too. */
  draws(): string[] {
    return Object.keys(this.versions);
  }
  /** Whether the readings are of the rows as they are now. */
  fresh() {
    return !this.stuck && this.read?.text === this.text;
  }
  /** Reads the same rows once more: random numbers in actions are others then. */
  again() {
    this.read = undefined;
    this.pump();
  }
  /** The points worth knowing of the row that leads, unless the rows have changed since. */
  worthKnowing(): readonly Spot[] {
    const { wanted, spots } = this;
    return wanted?.lead !== undefined && spots?.of === wanted.lead && spots.on === this.shown().on ? spots.at : [];
  }
  /** The exact height of a graph at one place. */
  value(id: string, curve: number, at: number): Promise<number | undefined> {
    return new Promise((done) => {
      // Only the latest is still of use.
      this.questions.splice(0).forEach((q) => q.done());
      this.questions.push({ ask: { do: "value", id, curve, at }, done });
      this.pump();
    });
  }
  /** Once all that is wanted is there. */
  done(): Promise<void> {
    return new Promise((done) => {
      this.waiting.push(done);
      this.pump();
    });
  }
  close() {
    this.closed = true;
    this.stop();
    clearTimeout(this.timer);
    this.questions.splice(0).forEach((q) => q.done());
  }

  private stop() {
    clearTimeout(this.watch);
    this.helper?.terminate();
    this.helper = undefined;
    this.asked = undefined;
  }
  private pump() {
    if (this.asked || this.closed) return;
    clearTimeout(this.timer);
    const next = this.next();
    if (typeof next === "number") this.timer = setTimeout(() => this.pump(), next);
    else if (next) this.send(next);
    else this.waiting.splice(0).forEach((done) => done());
  }
  private send(ask: Ask) {
    if (!this.helper) {
      this.helper = this.make();
      this.helper.onmessage = ({ data }) => this.take(data);
      this.helper.onerror = (e) => this.fail(e?.message ?? "it didn’t start");
    }
    this.asked = { ask, at: performance.now(), key: this.text };
    this.watch = setTimeout(() => this.fail("no answer"), STUCK_MS);
    this.helper.postMessage(ask);
  }

  /** The rows whose curves can meet, and all that decides where they do. */
  private shown() {
    const ids = asDrawn(this.wanted!.rows).filter((r) => r.id in this.versions && !isHidden(r)).map((r) => r.id);
    return { ids, on: ids.map((id) => id + this.versions[id]).join() };
  }
  /** What to ask now, how long to wait before looking again, or nothing. */
  private next(): Ask | number | undefined {
    const { wanted, text, read } = this;
    if (!wanted || this.stuck) return;
    const { rows, space, settings, view } = wanted;
    const box = stepped(wanted.box, settings);
    const rested = this.once ? Infinity : performance.now() - this.moved;
    // Nothing to show meanwhile: that doesn't wait, or it would stay away for as long as it is zoomed.
    const bare = (id: string) => space && !this.wrong.has(id) && !this.solid.get(id)?.built.some(isThere);
    const slow = (id: string) => rested < REST_MS && (this.took.get(id) ?? 0) > SLOW_MS && !bare(id);
    const hidden = new Set(asDrawn(rows).filter(isHidden).map((r) => r.id));
    const ids = Object.keys(this.versions).filter((id) => !hidden.has(id) && !this.lost.has(this.versions[id]));
    // What was read is shown before more is read, or a slider that plays would never be seen to move.
    const due = read?.space === space && (space || view) ? ids.filter((id) => (space ? this.solid : this.flat).get(id)?.version !== this.versions[id] && !slow(id)) : [];
    if (read?.text !== text && !due.length) return { do: "read", plot: { rows: told(rows), space, settings } };
    const question = this.questions[0];
    if (question) return question.ask;

    let waits = false;
    /** The one that was drawn the longest time ago. */
    const oldest = (all: string[]) => {
      let first: string | undefined;
      for (const id of all) {
        if (slow(id)) waits = true;
        else if (first === undefined || (this.drawnAt.get(id) ?? 0) < (this.drawnAt.get(first) ?? 0)) first = id;
      }
      return first;
    };
    const later = () => Math.max(1, REST_MS - rested + 1);
    if (space) {
      const detail = rested < REST_MS ? QUICK : 1;
      const id = oldest(
        ids.filter((id) => {
          const made = this.solid.get(id);
          return !made || made.version !== this.versions[id] || !same(made.box, box) || made.detail < detail;
        }),
      );
      if (id !== undefined) return { do: "solid", id, box, detail };
      return waits || (detail < 1 && ids.length) ? later() : undefined;
    }
    if (!view) return;
    // While it is only moved, what is there serves until its edge comes close.
    const serves = this.target && close(this.target.px, view.px) && close(this.target.py, view.py) && holds(this.target, wider(view, MARGIN * 0.3));
    if (this.once ? this.target !== view : !serves) this.target = this.once ? view : wider(view, MARGIN);
    const { target } = this;
    const id = oldest(due.length ? due : ids.filter((id) => this.flat.get(id)?.version !== this.versions[id] || this.flat.get(id)?.view !== target));
    if (id !== undefined) return { do: "flat", id, view: target! };
    const { lead } = wanted;
    const finding = lead !== undefined && ids.includes(lead);
    if (waits || (finding && rested < REST_MS)) return later();
    if (!finding) return;
    const { ids: shown, on } = this.shown();
    const key = [lead, on, target!.x, target!.y].join();
    if (this.spots?.key === key) return;
    this.finding = { of: lead, key, on };
    return { do: "spots", id: lead, shown };
  }
  private finding?: Omit<Spots, "at">;

  private take(answer: Answer) {
    const { asked } = this;
    if (!asked) return;
    clearTimeout(this.watch);
    this.asked = undefined;
    this.failures = 0;
    const { ask, at, key } = asked;
    const ms = performance.now() - at;
    if (answer.did === "nothing") {
      console.error("plot", answer.error);
      this.leave(ask, "This can’t be worked out.");
    } else if (answer.did === "read" && ask.do === "read") {
      this.read = { text: key, space: ask.plot.space };
      this.readings = answer.readings;
      for (const [id, version] of Object.entries(answer.versions)) if (version !== this.versions[id] && !this.lost.has(version)) this.wrong.delete(id);
      this.versions = answer.versions;
      for (const all of [this.flat, this.solid, this.wrong, this.took, this.drawnAt]) for (const id of all.keys()) if (!(id in this.versions)) all.delete(id);
      this.changed(true);
    } else if (answer.did === "value") {
      const at = this.questions.findIndex((q) => q.ask === ask);
      if (at >= 0) this.questions.splice(at, 1)[0].done(answer.value);
    } else if (answer.did === "spots" && ask.do === "spots") {
      this.spots = { ...this.finding!, at: answer.spots };
      this.changed(false);
    } else if (ask.do === "flat" || ask.do === "solid") {
      const version = this.versions[ask.id];
      if (answer.did === "flat" && ask.do === "flat") this.flat.set(ask.id, { version, view: ask.view, drawn: answer.drawn });
      if (answer.did === "solid" && ask.do === "solid") this.solid.set(ask.id, { version, box: ask.box, detail: ask.detail, built: answer.built });
      const wrong = "wrong" in answer ? answer.wrong : undefined;
      const news = wrong !== this.wrong.get(ask.id);
      if (wrong) this.wrong.set(ask.id, wrong);
      else this.wrong.delete(ask.id);
      if (ask.do === "flat" || ask.detail < 1) this.took.set(ask.id, ms);
      this.drawnAt.set(ask.id, ++this.turn);
      this.changed(news);
    }
    this.pump();
  }
  /** Leaves one thing be until it is something else. */
  private leave(ask: Ask, wrong: string) {
    if (ask.do === "read") this.stuck = true;
    else if (ask.do === "value") this.questions.splice(0).forEach((q) => q.done());
    else if (ask.do === "spots") this.spots = { ...this.finding!, at: [] };
    else {
      this.wrong.set(ask.id, wrong);
      this.lost.add(this.versions[ask.id]);
    }
    this.changed(true);
  }
  private fail(why: string) {
    const { asked } = this;
    console.warn("plot: started again,", why);
    this.stop();
    if (asked) this.leave(asked.ask, "This takes too long to work out.");
    if (++this.failures > MOST_FAILURES) this.stuck = true;
    // The new one has to read it all first.
    this.read = undefined;
    this.pump();
  }
}
