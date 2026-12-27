// Which piece comes next, and how demanding its question is (cloud/PRACTICE.md).
// Plain rules over plain data, so that they can be tested and explained. The
// model only writes the question.
import { LIKELY } from "./evidence";
import { formsFor, type Demand, type FormId, type Place } from "./forms";

export type Result = "right" | "half" | "wrong";
/** What choosing has to know about a proposition. */
export type Candidate = {
  id: string;
  /** The chance that they could do it in full now. Unset when nobody knows: it is in their notes and was never asked. */
  chance?: number;
  /** They have never shown it: it came up as missing, or was only explained. */
  unshown?: "gap" | "told";
  /** When it was last asked, in practice or in a chat, in ms. */
  asked?: number;
  /** When their memory of it falls below 90 %, in ms. */
  fades?: number;
  /** Misses in a row, up to the latest answer. */
  missed: number;
  /** What is known of it rests on short questions only. */
  short?: boolean;
  /** The latest answer in practice. */
  latest?: { demand: Demand; result: Result };
  /** The chats and notes it came from. */
  topics: string[];
  /** What it rests on, and how many rest on it. */
  rests: string[];
  carries: number;
};
/**
 * A question of the session so far: the piece it was about, or the one it went
 * wrong for, and the others it needed.
 */
export type Turn = { id: string; demand: Demand; result?: Result; also?: string[] };
/**
 * Why a piece is next. again: missed a few questions ago. under: `for` rests on
 * it. whole: known from short questions only, and here it can be asked in full.
 * new: in their notes, never asked. ahead: nothing is due. chosen: the one they
 * want to practise. near: it is connected with `for`, which is that one.
 */
export const whys = ["again", "under", "whole", "missed", "gap", "told", "new", "fading", "ahead", "chosen", "near"] as const;
export type Why = (typeof whys)[number];
export type Choice = { id: string; demand: Demand; forms: FormId[]; why: Why; for?: string };

const HOUR = 60 * 60 * 1000;
/** Nothing is asked again before this, however low it is. */
export const REST = 12 * HOUR;
/** More likely lost than not. */
const LOST = 0.5;
/** A missed piece returns after this many others, or this few when the session is about to end. */
const APART = 3;
const APART_AT_END = 2;
/** It is asked at most this often in a session. */
const TIMES = 3;
/** Every third question may be about something never asked, so that a large import doesn't crowd out what fades. */
const NEW_EVERY = 3;
/** Another topic is preferred over the weakest piece when it is about as weak. */
const AS_WEAK = 0.2;

const down: Record<Demand, Demand> = { solve: "combine", combine: "tell", tell: "use", use: "explain", explain: "recall", recall: "recall" };
/** Where the whole can be done, it comes right after the first new case. */
const up: Record<Place, Record<Demand, Demand>> = {
  touch: { recall: "explain", explain: "use", use: "tell", tell: "combine", combine: "solve", solve: "solve" },
  keys: { recall: "explain", explain: "use", use: "solve", tell: "solve", combine: "solve", solve: "solve" },
};

/** Whether it may be asked now without anybody asking for it. */
export const isReady = (piece: Candidate, { place, now }: { place: Place; now: number }) =>
  now >= readyAt(piece, place);
/** When that will be, in ms: rested, and faded unless nobody knows how well they know it. */
export function readyAt(piece: Candidate, place: Place) {
  const open = piece.chance === undefined || piece.unshown || (place === "keys" && piece.short);
  return Math.max(piece.asked === undefined ? 0 : piece.asked + REST, open ? 0 : (piece.fades ?? 0));
}

/** The last two answers were both wrong. */
const struggling = (turns: Turn[]) => turns.length > 1 && turns.slice(-2).every((t) => t.result === "wrong");

/** How demanding the next question about a piece is. */
export function demandFor(piece: Candidate, place: Place, turns: Turn[] = []): Demand {
  const here = turns.findLast((t) => t.id === piece.id && t.result);
  const latest = here ?? piece.latest;
  const chance = piece.chance ?? 0;
  let demand: Demand;
  if (!here && place === "keys" && piece.short && chance >= LOST) demand = "solve";
  else if (latest) {
    demand = latest.result === "wrong" ? down[latest.demand] : latest.result === "half" ? latest.demand : up[place][latest.demand];
    // It went well once, and is more likely lost than not by now.
    if (!here && latest.result === "right" && chance < LOST) demand = latest.demand;
  } else if (piece.unshown || chance < LOST) demand = "recall";
  else demand = chance < LIKELY ? "explain" : "use";
  return struggling(turns) ? down[demand] : demand;
}

const weakest = (a: Candidate, b: Candidate) =>
  (a.chance ?? 0) - (b.chance ?? 0) || b.carries - a.carries || (a.asked ?? 0) - (b.asked ?? 0) || a.id.localeCompare(b.id);
const share = (a: Candidate, b?: Candidate) => !!b && a.topics.some((t) => b.topics.includes(t));

export function choose(
  pieces: Candidate[],
  {
    turns,
    place,
    now,
    left = Infinity,
    ahead = false,
    focus,
  }: {
    turns: Turn[];
    place: Place;
    now: number;
    /** Questions left in the session, this one included. */
    left?: number;
    /** They want to practise although nothing is due: go on with what has rested, then with the rest. */
    ahead?: boolean;
    /** The one piece this session is about; the others are its neighbours. */
    focus?: string;
  },
): Choice | undefined {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const last = turns.at(-1);
  const pick = (piece: Candidate, why: Why, rest: Partial<Choice> = {}): Choice => {
    const demand = demandFor(piece, place, turns);
    return { id: piece.id, demand, forms: formsFor(demand, place), why, ...rest };
  };
  const times = (id: string) => turns.filter((t) => t.id === id || t.also?.includes(id)).length;
  /** Missed here and not made good since, longest ago first. */
  const missed = [...new Set(turns.map((t) => t.id))]
    .map((id) => ({ id, at: turns.findLastIndex((t) => t.id === id) }))
    .filter(({ id, at }) => turns[at].result === "wrong" && byId.has(id) && times(id) < TIMES)
    .sort((a, b) => a.at - b.at);
  const others = (at: number) => turns.length - 1 - at;
  const again = (apart: number) => {
    const back = missed.find(({ at }) => others(at) >= apart);
    return back && pick(byId.get(back.id)!, "again");
  };

  if (focus) {
    const piece = byId.get(focus);
    if (!piece) return;
    const enough = times(focus) >= TIMES;
    if (last?.id !== focus && !enough) return pick(piece, "chosen");
    // What it rests on first.
    const under = (p: Candidate) => piece.rests.includes(p.id);
    const near = pieces.filter((p) => p.id !== focus && !times(p.id)).sort((a, b) => Number(under(b)) - Number(under(a)) || weakest(a, b))[0];
    return near ? pick(near, under(near) ? "under" : "near", { for: focus }) : enough ? undefined : pick(piece, "chosen");
  }

  const soon = again(left <= missed.length ? APART_AT_END : APART);
  if (soon) return soon;

  const lacking = new Set(missed.map((m) => m.id));
  /** Whether it rests, near or far, on something just missed. */
  const waits = (piece: Candidate, seen = new Set<string>()): boolean =>
    piece.rests.some((id) => {
      if (lacking.has(id)) return true;
      const under = byId.get(id);
      if (!under || seen.has(id)) return false;
      seen.add(id);
      return waits(under, seen);
    });
  const open = pieces.filter((p) => !times(p.id) && !waits(p));
  const due = open.filter((p) => isReady(p, { place, now }));
  const known = due.filter((p) => p.chance !== undefined).sort(weakest);
  const fresh = due.filter((p) => p.chance === undefined).sort(weakest);

  const before = last && byId.get(last.id);
  /** The first, or another about as weak that comes from elsewhere than the last question. */
  const mixed = (list: Candidate[]) =>
    list.find((p) => !share(p, before) && (p.chance ?? 0) <= (list[0].chance ?? 0) + AS_WEAK) ?? list[0];
  /** What has to be asked before a piece, because it rests on it and has probably gone. */
  const foundation = (piece: Candidate, seen = new Set([piece.id])): Candidate | undefined => {
    const under = known.filter((p) => piece.rests.includes(p.id) && p.chance! < LOST && !seen.has(p.id))[0];
    if (!under) return;
    seen.add(under.id);
    return foundation(under, seen) ?? under;
  };

  const first = fresh.length && (!known.length || (turns.length + 1) % NEW_EVERY === 0) ? mixed(fresh) : mixed(known);
  if (first) {
    const under = foundation(first);
    return under ? pick(under, "under", { for: first.id }) : pick(first, reason(first, place));
  }
  // Rather one that was missed than none, but never the same twice in a row.
  const back = again(1);
  if (back || !ahead || !open.length) return back;
  const rested = open.filter((p) => now - (p.asked ?? 0) >= REST).sort(weakest);
  return pick(rested.length ? mixed(rested) : open.sort((a, b) => (a.asked ?? 0) - (b.asked ?? 0))[0], "ahead");
}

function reason(piece: Candidate, place: Place): Why {
  if (piece.chance === undefined) return "new";
  if (piece.unshown === "told") return "told";
  if (piece.missed) return "missed";
  if (piece.unshown) return "gap";
  return place === "keys" && piece.short ? "whole" : "fading";
}

/** The next few, if everything goes well: what is shown before a session starts. */
export function upNext(pieces: Candidate[], count: number, options: { place: Place; now: number; ahead?: boolean }): Choice[] {
  const turns: Turn[] = [];
  const out: Choice[] = [];
  while (out.length < count) {
    const next = choose(pieces, { ...options, turns });
    if (!next) break;
    out.push(next);
    turns.push({ id: next.id, demand: next.demand, result: "right" });
  }
  return out;
}
