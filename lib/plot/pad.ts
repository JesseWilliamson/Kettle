// The plot on the open pad: its rows and view, what the worker makes of them,
// undo and redo, and the sliders that play. Everything a person changes goes
// through `change` or `look`.
import { createStore } from "zustand";
import { blockOf, folderOf, insert, listed, moved, step, type Place } from "./folders";
import { latexOf, snapped } from "./numbers";
import { nameLatex } from "./read";
import { sliderLine, type Reading } from "./sheet";
import { emptyPlot, isEmpty, isEmptyRow, maths, newId, nextColor, readPlot, SLIDER, START_BOX, type Axis, type AxisName, type Column, type Folder, type Maths, type Picture, type Plot, type Row, type Slider, type Table } from "./state";
import { between, homeOf, logsOf, numberAt, rescaled } from "./view";
import { Work } from "./work";

/** What a change is made of. */
type Change = Partial<Pick<Plot, "rows" | "settings" | "space">>;
/** What Undo goes back to: what was written, or else where the person looked. Neither takes the other with it. */
type Step = Change | Pick<Plot, "view">;
/** What goes on as one step, and what could be done again before it. */
type Going = { key: string; at: number; on: Step[] };
type History = { back: Step[]; on: Step[] };
/** Where the caret is to go: in a formula, or a cell of a table. `n` makes each time a new one. */
export type Focus = { id: string; at: "start" | "end" | "all"; cell?: [column: number, row: number]; n: number };
export type PadState = {
  plot: Plot;
  /** The row in hand: its curve stands out. */
  lead?: string;
  focus?: Focus;
  readings: Record<string, Reading>;
  /** Rows that take too long to draw. */
  wrong: Record<string, string>;
  /** The rows with something to draw, hidden ones too. */
  draws: ReadonlySet<string>;
  /** Too much is on it to be worked out. */
  stuck: boolean;
  playing: ReadonlySet<string>;
  /** How far the sliders go whose ends nobody has set, once a value was beyond the usual ones. */
  reach: Record<string, Slider>;
  canUndo: boolean;
  canRedo: boolean;
};

const MOST_STEPS = 200;
/** Typing and dragging become one step as long as they go on. */
const TOGETHER_MS = 1200;
const stepOf = ({ rows, settings, space }: Plot): Step => ({ rows, settings, space });
/** What a hand holds goes on for as long as it does. */
const inHand = (key: string) => key.startsWith("hand");
const alike = (a: Plot["view"], b: Plot["view"]) => a.x[0] === b.x[0] && a.x[1] === b.x[1] && a.y[0] === b.y[0] && a.y[1] === b.y[1] && a.ratio === b.ratio;
/** There is always a row to type in. */
const withRow = (plot: Plot): Plot => (plot.rows.length ? plot : { ...plot, rows: [maths("")] });
const still = matchMedia("(prefers-reduced-motion: reduce)");

export function createPad(initial: Plot, on: { /** The person changed something. */ changed(): void; /** There is something new to paint. */ drawn(): void }) {
  const store = createStore<PadState>(() => ({ plot: withRow(initial), readings: {}, wrong: {}, draws: new Set(), stuck: false, playing: new Set(), reach: {}, canUndo: false, canRedo: false }));
  const { getState: get, setState: set } = store;
  const work = new Work((read) => {
    if (read) {
      const old = get().readings;
      // Rows whose reading stays the same aren't shown anew.
      const readings = Object.fromEntries(Object.entries(work.readings).map(([id, r]) => [id, old[id] && JSON.stringify(old[id]) === JSON.stringify(r) ? old[id] : r]));
      const draws = work.draws();
      const known = get().draws;
      set({ readings, ...(draws.length !== known.size || draws.some((id) => !known.has(id)) ? { draws: new Set(draws) } : {}) });
    }
    if (read) catchUp();
    const wrong = Object.fromEntries(work.wrong);
    if (work.stuck !== get().stuck || JSON.stringify(wrong) !== JSON.stringify(get().wrong)) set({ wrong, stuck: work.stuck });
    on.drawn();
  });

  const history: History = { back: [], on: [] };
  let merging: Going | undefined;
  /** The same for the view, which can be moved while a slider plays. */
  let moving: Going | undefined;
  let count = 0;
  const steps = () => ({ canUndo: history.back.length > 0, canRedo: history.on.length > 0 });

  /** Keeps how it was, unless this goes on with what was being done. */
  function keep(step: Step, was: Going | undefined, key?: string): Going | undefined {
    const now = performance.now();
    const { on } = history;
    history.on = [];
    if (key && was?.key === key && (inHand(key) || now - was.at < TOGETHER_MS)) return { ...was, at: now };
    history.back.push(step);
    if (history.back.length > MOST_STEPS) history.back.shift();
    return key ? { key, at: now, on } : undefined;
  }
  /** What the person does. Changes with the same `merge` that follow each other are one step. */
  function change(next: Change | ((plot: Plot) => Change), merge?: string) {
    const { plot } = get();
    const made = seenAs(plot, { ...plot, ...(typeof next === "function" ? next(plot) : next) });
    // A slider that plays goes along with what a hand does meanwhile. By turns, every frame would be a step of its own.
    const along = merge === "play" && !!merging && merging.key !== merge && (inHand(merging.key) || performance.now() - merging.at < TOGETHER_MS);
    if (!along) {
      if (!merge || merging?.key !== merge) moving = undefined;
      merging = keep(stepOf(plot), merging, merge);
    }
    set({ plot: made, ...steps() });
    on.changed();
  }
  /** Moves the view. That is a step to undo, as in Desmos, if the person does it: `as` says what goes on with it.
      What may still be a click that shook isn't told: the teacher would hear of it, with a picture. */
  function look(next: Partial<Pick<Plot, "view" | "box">>, as?: string, mayBeClick = false) {
    const { plot } = get();
    if (as && next.view && !alike(next.view, plot.view)) {
      moving = keep({ view: plot.view }, moving, as);
      // What is typed after it is a step of its own, and a slider that plays still the same.
      if (merging?.key !== "play") merging = undefined;
    }
    set({ plot: { ...plot, ...next }, ...steps() });
    if (!mayBeClick) on.changed();
  }
  /** Takes back what is still going on, as if it had never been. */
  function forget(key: string) {
    const going = [merging, moving].find((g) => g?.key === key);
    const step = going && history.back.pop();
    if (!step) return;
    history.on = going.on;
    merging = moving = undefined;
    set({ plot: seenAs(get().plot, { ...get().plot, ...step }), ...steps() });
    on.changed();
  }
  function travel(from: "back" | "on", to: "back" | "on") {
    const step = history[from].pop();
    if (!step) return;
    pause();
    const { plot, lead } = get();
    if ("view" in step) cancelAnimationFrame(gliding);
    history[to].push("view" in step ? { view: plot.view } : stepOf(plot));
    merging = moving = undefined;
    const next = withRow(seenAs(plot, { ...plot, ...step }));
    set({ plot: next, lead: next.rows.some((r) => r.id === lead) ? lead : undefined, ...steps() });
    on.changed();
  }

  // Rows ----------------------------------------------------------------------------
  const rows = () => get().plot.rows;
  const find = (id: string) => rows().find((r) => r.id === id);
  const setRow = (id: string, next: Row, merge?: string) => change({ rows: rows().map((r) => (r.id === id ? next : r)) }, merge);
  function patch<T extends Row>(id: string, next: Partial<T>, merge?: string) {
    const row = find(id);
    if (row) setRow(id, { ...row, ...next } as Row, merge);
  }
  /** Rows after one of them, or at the end. */
  const put = (more: Row[], after?: string, merge?: string) => change((plot) => ({ rows: insert(plot.rows, more, after) }), merge);
  function focus(id: string, at: Focus["at"] = "end", cell?: Focus["cell"]) {
    const row = find(id);
    const folder = row && folderOf(rows(), row);
    if (folder?.closed) patch<Folder>(folder.id, { closed: undefined });
    set({ focus: { id, at, cell, n: ++count }, lead: id });
  }
  /** Puts rows after one of them, or at the end, in place of an empty one that is there. */
  function add(more: Row[], after?: string, merge?: string) {
    const all = rows();
    const at = after === undefined ? all.length - 1 : all.findIndex((r) => r.id === after);
    const instead = all[at]?.kind === "maths" && isEmptyRow(all[at]) ? all[at].id : undefined;
    change({ rows: insert(all, more, after ?? instead).filter((r) => r.id !== instead) }, merge);
  }
  const table = (cells: string[][], names = ["x_{1}", "y_{1}"]): Table => ({
    id: newId(),
    kind: "table",
    columns: names.map((latex, i) => ({ latex, cells: cells.map((row) => row[i] ?? ""), color: nextColor(rows()) })),
  });
  /** x₁ and y₁, or the next that are free. */
  function freeNames(count = 2) {
    const used = JSON.stringify(rows());
    let n = 1;
    while (used.includes(`x_{${n}}`) || used.includes(`x_${n}`) || used.includes(`y_{${n}}`) || used.includes(`y_${n}`)) n++;
    return Array.from({ length: count }, (_, i) => (i ? `${"yzwvuts"[i - 1]}_{${n}}` : `x_{${n}}`));
  }

  // Actions ---------------------------------------------------------------------------
  /** Those that wait until it is known what the ones before them did. */
  let due: { id: string; what: "acts" | "click"; merge?: string }[] = [];
  function catchUp() {
    while (due.length && work.fresh()) {
      const { id, what, merge } = due.shift()!;
      const { readings } = get();
      const doing = readings[id]?.[what];
      if (!doing?.length) continue;
      const to = new Map(doing.map((d) => [d.name, `${nameLatex(d.name)}=${d.latex}`]));
      const before = rows();
      const next = before.map((r) => {
        const latex = r.kind === "maths" && readings[r.id]?.name !== undefined ? to.get(readings[r.id].name!) : undefined;
        return latex === undefined || (r as Maths).latex === latex ? r : ({ ...r, latex } as Row);
      });
      // It may have asked for a random number that is the one there was.
      if (next.every((r, i) => r === before[i])) work.again();
      else change({ rows: next }, merge);
    }
  }
  /** Does what an action's row says, or what a click on a row's curve does. */
  function act(id: string, what: "acts" | "click" = "acts", merge?: string) {
    // One that takes longer than it is given doesn't pile up.
    if (due.length > 20 || (merge && due.some((d) => d.id === id))) return;
    due.push({ id, what, merge });
    catchUp();
  }

  // Sliders that play, and actions that go on ---------------------------------------------------------------------------------------------------------
  /** A row's slider with its ends out at the value. They stay there: under a hand that goes back they would shrink. */
  function reaching(row: Maths, value: number) {
    const { reach } = get();
    const slider = sliderOf(row, value, reach[row.id]);
    const { min, max } = reach[row.id] ?? SLIDER;
    if (!row.slider && (slider.min < min || slider.max > max)) set({ reach: { ...reach, [row.id]: slider } });
    return slider;
  }
  let frame = 0;
  let before = 0;
  const ways = new Map<string, { way: 1 | -1; /** Between its steps. */ at: number }>();
  function tick(now: number) {
    const { playing, readings } = get();
    const passed = Math.min(0.1, Math.max(0, (now - before) / 1000));
    before = now;
    const done: string[] = [];
    const again: string[] = [];
    const next = rows().map((row) => {
      if (!playing.has(row.id) || row.kind !== "maths") return row;
      if (row.every && readings[row.id]?.acts) {
        const at = (ways.get(row.id)?.at ?? row.every) + passed;
        if (at >= row.every) again.push(row.id);
        ways.set(row.id, { way: 1, at: at >= row.every ? Math.min(at - row.every, row.every) : at });
        return row;
      }
      const value = readings[row.id]?.slider;
      const name = readings[row.id]?.name;
      if (value === undefined || !name) return done.push(row.id), row;
      const { min, max, step, time = 4, once } = reaching(row, value);
      const own = ways.get(row.id) ?? { way: 1 as const, at: value >= max && once ? min : value };
      let at = own.at + (own.way * passed * (max - min)) / time;
      let { way } = own;
      if (at >= max) [at, way] = once ? [max, 1] : [2 * max - at, -1];
      else if (at <= min) [at, way] = [2 * min - at, 1];
      at = Math.min(max, Math.max(min, at));
      if (once && at >= max) done.push(row.id);
      ways.set(row.id, { way, at });
      return { ...row, latex: `${nameLatex(name)}=${latexOf(stepped(at, { min, max, step }))}` };
    });
    if (next.some((r, i) => r !== rows()[i])) change({ rows: next }, "play");
    again.forEach((id) => act(id, "acts", "play"));
    if (done.length) for (const id of done) play(id, false);
    if (get().playing.size) frame = requestAnimationFrame(tick);
  }
  function play(id: string, on = !get().playing.has(id)) {
    const playing = new Set(get().playing);
    if (on) {
      playing.add(id);
      // What was typed just before is a step of its own.
      merging = undefined;
    } else playing.delete(id);
    ways.delete(id);
    set({ playing });
    cancelAnimationFrame(frame);
    if (!playing.size) return;
    before = performance.now();
    frame = requestAnimationFrame(tick);
  }
  const pause = () => ((due = []), [...get().playing].forEach((id) => play(id, false)));

  // Moving the view by itself -----------------------------------------------------------
  let gliding = 0;
  function glide(to: Plot["view"], ms = 220, as?: string): void {
    made.halt?.();
    cancelAnimationFrame(gliding);
    if (still.matches) return look({ view: to }, as);
    const from = get().plot.view;
    let began: number | undefined;
    const go = (now: number) => {
      began ??= now;
      const t = Math.min(1, (now - began) / ms);
      look({ view: between(from, to, 1 - (1 - t) ** 3) }, as);
      if (t < 1) gliding = requestAnimationFrame(go);
    };
    gliding = requestAnimationFrame(go);
  }

  const made = {
    store,
    work,
    change,
    look(...next: Parameters<typeof look>) {
      cancelAnimationFrame(gliding);
      look(...next);
    },
    /** The view as it was before something that is still going on: a click that shook. */
    unlook: forget,
    glide: (to: Plot["view"]) => glide(to),
    home: () => (get().plot.space ? look({ box: START_BOX }) : glide(homeOf(get().plot.settings), 120, "home")),
    /** Shows more, above 1, or less about the middle. The canvas says how, as it knows what is covered. */
    zoom: undefined as ((by: number) => void) | undefined,
    /** Stops what the canvas is still doing after it was let go. */
    halt: undefined as (() => void) | undefined,
    /** Brings a row into sight in the list, if that is open. The list says how. */
    reveal: undefined as ((id: string) => void) | undefined,
    /** Stops a view that is on its way somewhere. */
    stay: () => cancelAnimationFrame(gliding),
    undo: () => travel("back", "on"),
    redo: () => travel("on", "back"),
    /** What follows is a step of its own. */
    settle: () => void (merging = moving = undefined),
    /** Another plot, from outside: nothing the person did. */
    show(plot?: Plot) {
      pause();
      cancelAnimationFrame(gliding);
      history.back = [];
      history.on = [];
      merging = moving = undefined;
      set({ plot: withRow(plot ? readPlot(plot) : emptyPlot()), lead: undefined, focus: undefined, reach: {}, ...steps() });
    },
    clear() {
      pause();
      change({ rows: [maths("")] });
      set({ lead: undefined });
    },
    isEmpty: () => isEmpty(get().plot),
    lead: (lead?: string) => get().lead !== lead && set({ lead }),
    focus,

    find,
    patch,
    setLatex(id: string, latex: string) {
      // Another number typed: how far the slider had to reach for the last one is over.
      const { [id]: reached, ...reach } = get().reach;
      if (reached) set({ reach });
      patch<Maths>(id, { latex }, "type " + id);
    },
    slide(id: string, value: number) {
      const { name, slider } = get().readings[id] ?? {};
      const row = find(id);
      if (!name || row?.kind !== "maths") return;
      if (slider !== undefined) reaching(row, slider);
      patch<Maths>(id, { latex: `${nameLatex(name)}=${latexOf(value)}` }, "slide " + id);
    },
    /** It wasn't meant: a finger that began on the slider scrolls the list. */
    unslide: (id: string) => forget("slide " + id),
    act,
    /** A point is taken: the sliders it goes with stop, or it would run away from the hand. */
    grasp(id: string) {
      const { readings, playing } = get();
      const names = readings[id]?.moves?.by.map((m) => typeof m === "object" && "slider" in m && m.slider) ?? [];
      for (const row of playing) if (names.includes(readings[row]?.name ?? "")) play(row, false);
    },
    setSlider: (id: string, slider: Slider) => patch<Maths>(id, { slider }),
    play,
    /** An empty row after this one, or at the end, with the caret in it. */
    addMaths(after?: string, latex = "") {
      const all = rows();
      const last = all.at(-1);
      if (!latex && after === undefined && last?.kind === "maths" && isEmptyRow(last)) return focus(last.id);
      const row = maths(latex, all);
      put([row], after);
      focus(row.id);
    },
    /** Writes an example, in place of the empty row. The caret stays out of it. */
    write(...latex: string[]) {
      const made: Row[] = [];
      for (const one of latex) made.push(maths(one, made));
      add(made, undefined, "example");
      if (latex[0].startsWith("z")) change({ space: true }, "example");
      set({ lead: made[0].id });
    },
    addSliders(names: readonly string[], after: string) {
      const made = names.map((name) => maths(`${nameLatex(name)}=1`, rows()));
      put(made, after);
    },
    addNote(after?: string) {
      const note: Row = { id: newId(), kind: "note", text: "" };
      add([note], after);
      focus(note.id);
    },
    addTable(cells: string[][] = [["", ""]], after?: string) {
      const made = table(cells, freeNames(Math.max(2, Math.min(8, ...cells.map((r) => r.length)))));
      add([made], after);
      focus(made.id, "end", [0, 0]);
    },
    /** A picture from lib/plot/pictures.ts, in the middle of what is seen and a good half of it. */
    addPicture(picture: Pick<Picture, "src" | "shape" | "name">, after?: string) {
      const { view, settings } = get().plot;
      const logs = logsOf(settings);
      const [x, y] = (["x", "y"] as const).map((k) => view[k].map((u) => numberAt(logs[k], u)));
      const [wide, high] = [x[1] - x[0], y[1] - y[0]];
      const short = (v: number) => latexOf(v, 2);
      /** On a number that reads well, a fortieth of what is seen at most beside the middle. */
      const middle = (s: number[], long: number) => latexOf(snapped((s[0] + s[1]) / 2, long / 40), 6);
      // Where a square isn't one, it keeps its shape on the screen and not in numbers.
      const even = !logs.x && !logs.y && Math.abs(view.ratio - 1) < 1e-6;
      const w = Math.min(0.55, (0.55 * (high / wide)) / picture.shape) * wide;
      const row: Picture = { id: newId(), kind: "picture", ...picture, x: middle(x, wide), y: middle(y, high), w: short(even ? w : wide * 0.5), ...(even ? {} : { h: short(high * 0.5) }) };
      add([row], after);
      if (get().plot.space) change({ space: false });
      set({ lead: row.id });
    },
    /** An empty folder, with the caret in its name. */
    addFolder(after?: string) {
      const folder: Folder = { id: newId(), kind: "folder", text: "" };
      add([folder], after);
      focus(folder.id);
    },
    /** Takes a folder away and leaves what is in it. */
    ungroup(id: string) {
      const first = rows()[rows().findIndex((r) => r.id === id) + 1];
      const left = rows().flatMap((r) => (r.id === id ? [] : r.in === id ? [without(r)] : [r]));
      change({ rows: left.length ? left : [maths("")] });
      if (first?.in === id) focus(first.id);
    },
    /** A curve through a table's points. `model` names what is to be found: letters that are taken get a number. */
    addFit(id: string, model: (x: string, name: (letter: string) => string) => string, column = 1) {
      const from = find(id);
      if (from?.kind !== "table") return;
      const [x, y] = [from.columns[0].latex, from.columns[column].latex];
      const taken = new Set(Object.values(get().readings).flatMap((r) => [r.name, ...(r.fit?.params ?? []).map((p) => p.name)].flatMap((n) => (n ? [nameLatex(n)] : []))));
      const name = (letter: string) => {
        let free = letter;
        for (let n = 1; taken.has(free); n++) free = `${letter}_{${n}}`;
        return free;
      };
      const row = maths(`${y}\\sim ${model(x, name)}`, [], { color: from.columns[column].color });
      put([row], id);
      set({ lead: row.id });
    },
    /** A folder goes with all that is in it. */
    remove(id: string, to: "before" | "after" | "none" = "none") {
      const all = rows();
      const gone = blockOf(all, id);
      if (!gone.length) return;
      const seen = listed(all);
      const at = seen.findIndex((r) => r.id === id);
      gone.forEach((r) => play(r.id, false));
      const left = all.filter((r) => !gone.includes(r));
      change({ rows: left.length ? left : [maths("")] });
      const now = listed(rows());
      const next = to === "none" ? undefined : now[to === "before" ? Math.max(0, at - 1) : Math.min(at, now.length - 1)];
      if (next) focus(next.id);
      else if (gone.some((r) => r.id === get().lead)) set({ lead: undefined });
    },
    duplicate(id: string) {
      const row = find(id);
      if (!row) return;
      if (row.kind === "folder") {
        const own = newId();
        const block = structuredClone(blockOf(rows(), id)).map((r): Row => (r.id === id ? { ...r, id: own } : { ...r, id: newId(), in: own }));
        const last = blockOf(rows(), id).at(-1)!;
        change((plot) => ({ rows: plot.rows.flatMap((r) => (r === last ? [r, ...block] : [r])) }));
        return focus(own);
      }
      const copy: Row = { ...structuredClone(row), id: newId() };
      if (copy.kind === "maths") copy.color = nextColor(rows());
      put([copy], id);
      focus(copy.id);
    },
    /** To another place in the list. */
    move(id: string, to: Place) {
      const next = moved(rows(), id, to);
      if (next.some((r, i) => r !== rows()[i])) change({ rows: next });
    },
    /** One place up or down: also into a folder and out of it. */
    step(id: string, by: 1 | -1) {
      const to = step(rows(), id, by);
      if (to) this.move(id, to);
    },
    column(id: string, at: number, next: Partial<Column>, merge?: string) {
      const row = find(id);
      if (row?.kind === "table") setRow(id, { ...row, columns: row.columns.map((c, i) => (i === at ? { ...c, ...next } : c)) }, merge);
    },
    /** The numbers along an axis: their steps, in parts of π, or powers of ten. Only what is given changes. */
    axis(name: AxisName, next: Partial<Axis>) {
      const { settings } = get().plot;
      const own = Object.fromEntries(Object.entries({ ...settings.axis?.[name], ...next }).filter(([, v]) => v)) as Axis;
      const axis = Object.fromEntries(Object.entries({ ...settings.axis, [name]: own }).filter(([, a]) => Object.keys(a).length));
      change({ settings: { ...settings, axis: Object.keys(axis).length ? axis : undefined } });
    },
    /** Other random numbers, in every row that has some. */
    shake: () => change((plot) => ({ settings: { ...plot.settings, seed: (plot.settings.seed ?? 0) + 1 } }), "shake"),
    /** How far each point is from a best fit, as points of their own: (x₁, y₁ − (m x₁ + b)). */
    addResiduals(id: string) {
      const row = find(id);
      const over = get().readings[id]?.fit?.over;
      if (row?.kind !== "maths" || !over) return;
      const [left, right] = row.latex.split(/\\sim|~/).map((side) => side.trim());
      put([maths(`\\left(${nameLatex(over)},${left}-\\left(${right}\\right)\\right)`, rows())], id);
    },
    /** Which of a table's columns, across and up, can be dragged: those that aren't worked out. */
    freeIn(id: string, column: number): [boolean, boolean] {
      const row = find(id);
      const drag = row?.kind === "table" ? row.columns[column]?.drag : undefined;
      const worked = get().readings[id]?.columns;
      return [!!drag && drag !== "y" && !worked?.[0], !!drag && drag !== "x" && !worked?.[column]];
    },
    /** Moves a point of a table by writing its cells. */
    dragCell(id: string, column: number, line: number, x: number, y: number) {
      const row = find(id);
      if (row?.kind !== "table") return;
      const free = this.freeIn(id, column);
      const write = (c: Column, v: number) => ({ ...c, cells: c.cells.map((cell, i) => (i === line ? latexOf(v) : cell)) });
      setRow(id, { ...row, columns: row.columns.map((c, i) => (i === 0 && free[0] ? write(c, x) : i === column && free[1] ? write(c, y) : c)) }, "drag " + id);
    },
    /** Moves a point by writing its numbers, or its sliders. */
    drag(id: string, x: number, y: number) {
      const moves = get().readings[id]?.moves;
      if (!moves) return;
      const to = [x, y];
      change((plot) => ({
        rows: plot.rows.map((row) => {
          if (row.kind === "picture" && row.id === id) return { ...row, ...Object.fromEntries((["x", "y"] as const).flatMap((k, i) => (moves.by[i] === "number" ? [[k, latexOf(to[i])]] : []))) };
          if (row.kind !== "maths") return row;
          if (row.id === id && moves.by.some((m) => m === "number")) {
            const inside = moves.by.map((m, i) => (m === "number" ? latexOf(to[i]) : m === "no" ? "" : "stays" in m ? (typeof m.stays === "string" ? nameLatex(m.stays) : latexOf(m.stays)) : nameLatex(m.slider)));
            return { ...row, latex: `${moves.name ? nameLatex(moves.name) + "=" : ""}\\left(${inside.join(",")}\\right)` };
          }
          const by = moves.by.findIndex((m) => typeof m === "object" && "slider" in m && get().readings[row.id]?.name === m.slider && get().readings[row.id]?.slider !== undefined);
          if (by < 0) return row;
          const [times, plus] = sliderLine(moves.by[by]);
          const value = allowed((to[by] - plus) / times, row.slider);
          reaching(row, value);
          return { ...row, latex: `${nameLatex(get().readings[row.id].name!)}=${latexOf(value)}` };
        }),
      }), "drag " + id);
    },
    close() {
      pause();
      cancelAnimationFrame(gliding);
      work.close();
    },
  };
  return made;
}
/** The same part of the plane, when an axis has become one of powers of ten or a plain one again. */
const seenAs = (before: Plot, now: Plot): Plot => (now.settings === before.settings ? now : { ...now, view: rescaled(now.view, logsOf(before.settings), logsOf(now.settings)) });
const without = ({ in: _, ...row }: Row) => row as Row;
export type Pad = ReturnType<typeof createPad>;

/** Where a slider can be that is taken along on the plot: between the ends that somebody gave it, and on its steps if it has some. */
const allowed = (v: number, slider?: Slider) => (!slider ? v : slider.step ? stepped(v, slider) : Math.min(slider.max, Math.max(slider.min, v)));
/** A slider as it is shown and as it plays. Ends that nobody has set go out to a value beyond them, as in Desmos: it would say another value, and lose it with the first touch. */
export const sliderOf = (row: Maths, value: number, reach: Slider = SLIDER): Slider => row.slider ?? { min: Math.min(reach.min, value), max: Math.max(reach.max, value) };
/** A value on the slider's steps, or on steps that read well for its length. */
export function stepped(v: number, { min, max, step }: Pick<Slider, "min" | "max" | "step">) {
  const by = step ?? 10 ** Math.floor(Math.log10((max - min) / 100));
  const from = step ? min : 0;
  return Math.min(max, Math.max(min, Number((from + Math.round((v - from) / by) * by).toPrecision(12))));
}
