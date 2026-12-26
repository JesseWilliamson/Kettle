// Which moments of a drawing are worth sending with the finished one. A
// moment is kept when work stops for a while after something was added, and
// just before finished work is erased or rewritten, since that shows a changed
// mind. choose() then picks the few that differ most. Nothing here goes by a
// timer alone, and nothing here touches the editor or the DOM.

/** The parts of an Excalidraw element that matter here. */
export type Mark = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  points?: readonly (readonly [number, number])[];
  text?: string;
  originalText?: string;
};
export type Moment = {
  scene: readonly Mark[];
  /** Milliseconds of work since the first mark. */
  at: number;
  kind: "step" | "erased";
};
export type SavedMoments = { moments: Moment[]; scene: readonly Mark[]; at: number };
export type Chosen = { scene: readonly Mark[]; at: number; change?: "erased" };

/** Pictures sent besides the finished one, at most. */
export const MAX_EARLIER = 4;
const MAX_MOMENTS = 24;
// Amounts of work, in canvas pixels of line.
const STEP = 100;
const ERASED = 50;
/** A mark undone sooner than this was a slip, not a changed mind. */
const SLIP_MS = 3000;
/** Time away from the canvas counts as at most this much work. */
const MAX_GAP_MS = 60_000;
const MOVED = 40;
/** A step is worth a picture when this share of the work separates it from the others. */
const WORTH = 0.2;

/** How much there is to a mark: the length of its lines, about. */
export function ink(m: Mark): number {
  if (m.points && m.points.length) {
    let length = 0;
    for (let i = 1; i < m.points.length; i++)
      length += Math.hypot(m.points[i][0] - m.points[i - 1][0], m.points[i][1] - m.points[i - 1][1]);
    return Math.max(8, length);
  }
  if (m.type === "text") return Math.max(20, m.width * 2);
  return Math.max(8, 2 * (Math.abs(m.width) + Math.abs(m.height)));
}
const words = (m: Mark) => m.originalText ?? m.text ?? "";
const resized = (a: Mark, b: Mark) => {
  const size = (m: Mark) => Math.abs(m.width) + Math.abs(m.height);
  return Math.abs(size(a) - size(b)) > 0.2 * Math.max(size(a), size(b), 40);
};
const total = (scene: readonly Mark[]) => scene.reduce((n, m) => n + ink(m), 0);
const index = (scene: readonly Mark[]) => new Map(scene.map((m) => [m.id, m]));

/** How much work separates two states: added, removed, changed and moved. */
export function distance(a: readonly Mark[], b: readonly Mark[]): number {
  const other = index(b);
  let n = 0;
  for (const m of a) {
    const now = other.get(m.id);
    if (!now) n += ink(m);
    else if (now !== m) {
      if (words(m) !== words(now) || resized(m, now)) n += Math.max(ink(m), ink(now));
      else if (Math.hypot(m.x - now.x, m.y - now.y) > MOVED) n += ink(now) / 2;
    }
    other.delete(m.id);
  }
  for (const m of other.values()) n += ink(m);
  return n;
}
/** Work in `before` that `after` no longer has. Text that only grew is still there. */
export function lost(
  before: readonly Mark[],
  after: readonly Mark[],
  counts: (m: Mark) => boolean = () => true,
): number {
  const now = index(after);
  let n = 0;
  for (const m of before) {
    const later = now.get(m.id);
    const gone = !later || (m.type === "text" && !words(later).startsWith(words(m).trimEnd()));
    if (gone && counts(m)) n += ink(m);
  }
  return n;
}

export class Moments {
  private moments: Moment[];
  private scene: readonly Mark[];
  private at: number;
  private born: Record<string, number>;
  private last = 0;

  constructor(saved?: SavedMoments) {
    this.moments = saved ? [...saved.moments] : [];
    this.scene = saved?.scene ?? [];
    this.at = saved?.at ?? 0;
    // Whatever was there when the draft was put away had been left standing.
    this.born = Object.fromEntries(this.scene.map((m) => [m.id, this.at - SLIP_MS]));
  }
  save(): SavedMoments {
    return { moments: [...this.moments], scene: this.scene, at: this.at };
  }

  /** The canvas after a change: nothing is mid-stroke or being typed. */
  settle(scene: readonly Mark[], now: number) {
    if (this.scene.length || scene.length) this.at += this.last ? Math.min(now - this.last, MAX_GAP_MS) : 0;
    this.last = now;
    if (!this.scene.length && !this.moments.length) this.at = 0;
    const before = this.scene;
    const settled = (m: Mark) => this.at - (this.born[m.id] ?? this.at) >= SLIP_MS;
    if (lost(before, scene, settled) >= ERASED) this.keep({ scene: before, at: this.at, kind: "erased" });
    for (const m of scene) this.born[m.id] ??= this.at;
    this.scene = scene;
  }
  /** Work has stopped for a moment. */
  pause() {
    const before = this.moments.at(-1)?.scene ?? [];
    if (distance(before, this.scene) >= STEP) this.keep({ scene: this.scene, at: this.at, kind: "step" });
  }

  private keep(moment: Moment) {
    const last = this.moments.at(-1);
    // Rubbing out one stroke after another: the state before the first says it all.
    if (
      moment.kind === "erased" &&
      last?.kind === "erased" &&
      !lost(moment.scene, last.scene) &&
      distance(moment.scene, last.scene) === lost(last.scene, moment.scene)
    )
      return;
    if (last && distance(last.scene, moment.scene) === 0) {
      this.moments[this.moments.length - 1] = { ...last, kind: moment.kind === "erased" ? "erased" : last.kind };
      return;
    }
    this.moments.push(moment);
    if (this.moments.length <= MAX_MOMENTS) return;
    // Full: drop the step that says least beyond the one before it.
    let drop = 0;
    let least = Infinity;
    this.moments.forEach((m, i) => {
      const gain = distance(this.moments[i - 1]?.scene ?? [], m.scene) + (m.kind === "erased" ? 1e6 : 0);
      if (gain < least) [least, drop] = [gain, i];
    });
    this.moments.splice(drop, 1);
  }

  /**
   * The states to send, in order, the current one last: first those with work
   * that was given up, then those furthest from every state already chosen.
   * One that hardly differs from a chosen one is left out.
   */
  choose(max = MAX_EARLIER): Chosen[] {
    if (!this.scene.length) return [];
    const whole = Math.max(total(this.scene), ...this.moments.map((m) => total(m.scene)));
    const rest = this.moments.map((m) => ({ ...m, given: m.kind === "erased" ? lost(m.scene, this.scene) : 0 }));
    const picked: (typeof rest)[number][] = [];
    while (picked.length < max && rest.length) {
      let best = -1;
      let value = 0;
      rest.forEach((m, i) => {
        const near = Math.min(...[[], this.scene, ...picked.map((p) => p.scene)].map((s) => distance(s, m.scene)));
        const erased = m.given >= ERASED;
        if (near < (erased ? ERASED : Math.max(STEP, WORTH * whole))) return;
        const gain = near + (erased ? whole : 0);
        if (gain > value) [value, best] = [gain, i];
      });
      if (best < 0) break;
      picked.push(...rest.splice(best, 1));
    }
    return [
      ...picked
        .sort((a, b) => a.at - b.at)
        .map((m) => ({ scene: m.scene, at: m.at, ...(m.given >= ERASED ? { change: "erased" as const } : {}) })),
      { scene: this.scene, at: this.at },
    ];
  }
}

/** Text typed on the canvas, line by line from the top, left to right. */
export function typedText(scene: readonly Mark[], max = 4000): string {
  return scene
    .filter((m) => m.type === "text" && words(m).trim())
    .sort((a, b) => (Math.abs(a.y - b.y) > Math.min(a.height, b.height) / 2 ? a.y - b.y : a.x - b.x))
    .map((m) => words(m).trim())
    .join("\n")
    .slice(0, max)
    .toWellFormed();
}
