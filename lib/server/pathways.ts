// The rules of a learning pathway (cloud/PATHWAYS.md): a broad topic as a small
// directed graph of pieces with prerequisites. Everything Claude or the user
// changes is checked here, and here is decided what may count as shown.
//
// Pure functions: each takes a pathway and returns a new one, so it can run
// again inside a compare-and-swap retry. They throw Invalid.
import type { Mark, Pathway, PathwaySummary, Piece } from "@/lib/schema/pathway";
import { Invalid } from "./errors";

/** As stored, with bookkeeping that never leaves the server. */
export type StoredPiece = Piece & {
  /** The message whose question showed it. */
  from?: string;
  /** A reopened piece: the question that no longer counts. */
  spent?: string;
};
export type StoredPathway = { topic: string; pieces: StoredPiece[]; current: string | null };
/** One answered question in the chat. Lists of them are oldest first. */
export type Evidence = {
  /** Id of the message that asked. */
  question: string;
  /** The piece it was about, if any. */
  piece?: string;
  /** Whether the answer could show understanding at all, by the graph's rule. */
  counts: boolean;
};

export const LIMITS = Object.freeze({
  minPieces: 3,
  startPieces: 12,
  pieces: 24,
  needs: 6,
  propositions: 8,
  topic: 60,
  title: 48,
  goal: 200,
  because: 200,
});
const PIECE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const NODE_ID = /^n_[0-9A-Za-z]{12}$/;
type Input = Record<string, any>;
const isObject = (v: unknown): v is Input => v !== null && typeof v === "object" && !Array.isArray(v);
const quoted = (text: unknown) => JSON.stringify(text);
const byId = (pathway: { pieces: StoredPiece[] }) => new Map(pathway.pieces.map((p) => [p.id, p]));

// Checking ------------------------------------------------------------------

function line(value: unknown, what: string, max: number) {
  if (value !== undefined && value !== null && typeof value !== "string") throw new Invalid(what + " must be text.");
  const text = ((value as string) ?? "")
    .toWellFormed()
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
    .trim();
  if (!text) throw new Invalid(what + " is empty.");
  if (text.length > max) throw new Invalid(`${what} has ${text.length} characters; keep it to ${max}.`);
  return text;
}
function list(value: unknown, what: string, max: number): any[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Invalid(what + " must be a list.");
  if (value.length > max) throw new Invalid(`${what} has ${value.length} entries; keep it to ${max}.`);
  return value;
}
const pieceId = (value: unknown) => {
  if (typeof value !== "string" || value.length > 40 || !PIECE_ID.test(value))
    throw new Invalid(`The id ${quoted(value ?? null)} must be a short slug such as unit-circle: lowercase letters, digits and hyphens.`);
  return value;
};
const ids = (value: unknown, what: string, max: number) => [...new Set(list(value, what, max).map(pieceId))];

// A new piece from tool input, before its evidence is settled.
function newPiece(input: unknown): StoredPiece {
  if (!isObject(input)) throw new Invalid("Every piece must be an object.");
  const id = pieceId(input.id);
  const propositions: string[] = [...new Set(list(input.propositions, `propositions of ${id}`, LIMITS.propositions))];
  const odd = propositions.find((p) => typeof p !== "string" || !NODE_ID.test(p));
  if (odd !== undefined) throw new Invalid(`${quoted(odd)} in ${id} is not a proposition id. Use ids search_graph returned, like n_8fK2pQ1xZ0aB.`);
  return {
    id,
    title: line(input.title, `The title of ${id}`, LIMITS.title),
    goal: line(input.goal, `The goal of ${id}`, LIMITS.goal),
    needs: ids(input.needs, `needs of ${id}`, LIMITS.needs),
    state: "new",
    ...(propositions.length ? { propositions } : {}),
  };
}

// Ids are unique, prerequisites exist, nothing depends on itself, and the
// pieces come out in an order where each follows what it needs.
export function checkGraph(pieces: StoredPiece[], max: number = LIMITS.pieces): StoredPiece[] {
  if (pieces.length > max) throw new Invalid(`A pathway can have at most ${max} pieces here; this has ${pieces.length}. Merge or drop some.`);
  const map = new Map<string, StoredPiece>();
  const titles = new Map<string, string>();
  for (const p of pieces) {
    if (map.has(p.id)) throw new Invalid(`Two pieces have the id ${p.id}. Every id must be different.`);
    map.set(p.id, p);
    const key = p.title.toLowerCase();
    if (titles.has(key)) throw new Invalid(`${titles.get(key)} and ${p.id} have the same title. Give each piece its own.`);
    titles.set(key, p.id);
  }
  for (const p of pieces)
    for (const need of p.needs) {
      if (need === p.id) throw new Invalid(`${p.id} can't need itself.`);
      if (!map.has(need)) throw new Invalid(`${p.id} needs ${quoted(need)}, which isn't a piece of this pathway. The pieces are: ${[...map.keys()].join(", ")}.`);
    }
  // Kahn's algorithm, keeping the given order among pieces that are ready.
  const placed = new Set<string>();
  const out: StoredPiece[] = [];
  while (out.length < pieces.length) {
    const next = pieces.find((p) => !placed.has(p.id) && p.needs.every((n) => placed.has(n)));
    if (!next) {
      const stuck = pieces.filter((p) => !placed.has(p.id)).map((p) => p.id);
      throw new Invalid(`These pieces need each other in a circle: ${stuck.join(", ")}. A piece's needs must all come before it.`);
    }
    placed.add(next.id);
    out.push(next);
  }
  return out;
}
// Drops prerequisites that another prerequisite already implies, so the map
// shows only the direct steps.
function direct(pieces: StoredPiece[]): StoredPiece[] {
  const map = new Map(pieces.map((p) => [p.id, p]));
  const reaches = (from: string, to: string, seen = new Set<string>()): boolean =>
    map.get(from)!.needs.some((n) => n === to || (!seen.has(n) && seen.add(n) && reaches(n, to, seen)));
  return pieces.map((p) => ({ ...p, needs: p.needs.filter((n) => !p.needs.some((other) => other !== n && reaches(other, n))) }));
}

// Evidence ------------------------------------------------------------------

// "Shown" takes two keys. Claude judges whether the user's answers meet the
// piece's goal; that counts only when their latest answer to a question about
// the piece could show understanding at all, by the graph's own rule: not "I
// don't know", not a wrong pick, not an unsure pick without reasoning.
const latestAnswer = (piece: StoredPiece, answers: Evidence[]) => answers.filter((x) => x.piece === piece.id).at(-1);
export function whyNotShown(piece: StoredPiece, answers: Evidence[]): string | null {
  const last = latestAnswer(piece, answers);
  if (!last) return "the user hasn't answered a question about it yet. Ask one with piece set to " + piece.id;
  if (last.question === piece.spent) return "it was reopened, and they haven't answered a new question about it since";
  if (!last.counts) return "their latest answer about it was wrong, unsure or \"I don't know\". Ask again once it's taught";
  return null;
}
function show(piece: StoredPiece, because: string, from?: string): StoredPiece {
  const { mark: _mark, spent: _spent, ...rest } = piece;
  return { ...rest, state: "shown", because, ...(from ? { from } : {}) };
}
const becauseOf = (value: unknown, id: string) => line(value, `because for ${id}`, LIMITS.because);

// Reading -------------------------------------------------------------------

export const isDone = (p: StoredPiece) => p.state === "shown" || Boolean(p.mark);
// The next piece worth doing: the first, in the map's order, that isn't done
// and whose prerequisites are; pieces already begun come first.
export function suggest(pathway: StoredPathway): string | null {
  const map = byId(pathway);
  const open = pathway.pieces.filter((p) => !isDone(p));
  const ready = open.filter((p) => p.needs.every((n) => isDone(map.get(n)!)));
  return (ready.find((p) => p.state === "working") ?? ready[0] ?? open[0])?.id ?? null;
}
export function missingNeeds(pathway: StoredPathway, id: string): string[] {
  const map = byId(pathway);
  return (map.get(id)?.needs ?? []).filter((n) => !isDone(map.get(n)!));
}
// The piece being worked on: not one that is finished or set aside.
const active = (pathway: StoredPathway) => {
  const piece = pathway.pieces.find((p) => p.id === pathway.current);
  return piece && !isDone(piece) ? piece : null;
};
function counts(pathway: StoredPathway) {
  const kept = pathway.pieces.filter((p) => p.state === "shown" || p.mark !== "skipped");
  return { shown: kept.filter((p) => p.state === "shown").length, total: kept.length };
}
export const pathwaySummary = (pathway: StoredPathway): PathwaySummary => ({ topic: pathway.topic, ...counts(pathway) });
// A pathway as the app sees it.
export function publicPathway(pathway: StoredPathway): Pathway {
  return {
    topic: pathway.topic,
    ...counts(pathway),
    current: active(pathway)?.id ?? null,
    next: suggest(pathway),
    pieces: pathway.pieces.map(({ id, title, goal, needs, state, mark, because, propositions, partOf, partOfTitle }) => ({
      id,
      title,
      goal,
      needs: [...needs],
      state,
      ...(mark ? { mark } : {}),
      ...(because ? { because } : {}),
      ...(propositions?.length ? { propositions: [...propositions] } : {}),
      ...(partOf ? { partOf, partOfTitle } : {}),
    })),
  };
}

const stateText = (piece: StoredPiece, current: StoredPiece | null) =>
  piece.state === "shown"
    ? "shown"
    : piece.mark === "known"
      ? "they say they know this; unchecked"
      : piece.mark === "skipped"
        ? "skipped by them"
        : piece === current
          ? "working on it, current"
          : piece.state === "working"
            ? "begun"
            : "not started";
// What Claude sees of the pathway on every turn, and after changing it.
export function pathwayText(pathway: StoredPathway): string {
  const { shown, total } = counts(pathway);
  const current = active(pathway);
  const lines = pathway.pieces.map(
    (p) =>
      `- ${p.id}: ${p.title} [${stateText(p, current)}]` +
      (p.needs.length ? ` needs ${p.needs.join(", ")}.` : "") +
      ` Goal: ${p.goal}`,
  );
  const next = suggest(pathway);
  if (!next) lines.push("Every piece is shown, known or skipped.");
  else if (!current) lines.push(`No piece is current. A sensible next one: ${next}.`);
  return `Their pathway as it is now: ${quoted(pathway.topic)}, ${shown} of ${total} pieces shown.\n` + lines.join("\n");
}
export function jumpText(pathway: StoredPathway, id: string): string {
  const piece = byId(pathway).get(id);
  const missing = missingNeeds(pathway, id);
  return (
    `They chose ${id} on the map, so that is where they want to be now. Continue there.` +
    (missing.length ? ` Not shown yet, though it builds on them: ${missing.join(", ")}. Mention that in a sentence, without holding them back.` : "") +
    (piece?.state === "shown" ? " They have already shown it, so they may want to review it or go deeper." : "")
  );
}

// Changing ------------------------------------------------------------------

export function goTo(pathway: StoredPathway, id: string): StoredPathway {
  return {
    ...pathway,
    current: id,
    pieces: pathway.pieces.map((p) => {
      if (p.id !== id) return p;
      // Going to a piece takes back "skipped" and "I know this".
      const { mark: _mark, ...rest } = p;
      return rest.state === "new" ? { ...rest, state: "working" as const } : rest;
    }),
  };
}

// known holds Claude's reason for each piece it says is already shown. It
// counts when an answer has shown a listed proposition, or for an answer in this chat given before there was a map;
// each such answer can show one piece. shown is the set of proposition
// ids that an answer in a chat has shown.
export type InGraph = { known?: Set<string>; shown?: Set<string> };
export function createPathway(
  input: Input,
  { answers = [], shown = new Set(), known: exists = new Set(), least = LIMITS.minPieces }: { answers?: Evidence[]; least?: number } & InGraph = {},
): StoredPathway {
  const topic = line(input?.topic, "The topic", LIMITS.topic);
  const given = list(input?.pieces, "pieces", 100);
  if (given.length < least)
    throw new Invalid(`A pathway needs at least ${least} pieces. Teach something smaller without one.`);
  const opening = answers.filter((x) => !x.piece && x.counts);
  const pieces = given.map((raw) => {
    const piece = newPiece(raw);
    const lost = piece.propositions?.find((p) => !exists.has(p));
    if (lost) throw new Invalid(`${lost} in ${piece.id} is not in their graph. Use only ids search_graph returned.`);
    if (!raw.known) return piece;
    const because = becauseOf(raw.known, piece.id);
    if (piece.propositions?.some((p) => shown.has(p))) return show(piece, because);
    const answer = opening.pop();
    if (answer) return show(piece, because, answer.question);
    throw new Invalid(
      `Nothing shows that they already know ${piece.id}: list the propositions they have been tested on that do (one only their notes say isn't evidence, and neither is one they last got wrong), or leave known empty and check it when you get there.`,
    );
  });
  const pathway: StoredPathway = { topic, pieces: direct(checkGraph(pieces, LIMITS.startPieces)), current: null };
  const first = input.first ? pieceId(input.first) : suggest(pathway);
  if (!first) throw new Invalid("Every piece is already known. Build the pathway from what they don't know yet.");
  if (!byId(pathway).has(first)) throw new Invalid(`first is ${quoted(first)}, which isn't one of the pieces.`);
  if (isDone(byId(pathway).get(first)!)) throw new Invalid(`first is ${first}, which they already know. Start with a piece they don't.`);
  return goTo(pathway, first);
}

// Applies one update_pathway call. Resolves to the next pathway and a short
// note for the chat when the map's shape changed.
export function changePathway(
  pathway: StoredPathway,
  input: Input,
  { answers = [], known: exists = new Set() }: { answers?: Evidence[] } & InGraph = {},
): { pathway: StoredPathway; note: string } {
  let next: StoredPathway = { ...pathway, pieces: pathway.pieces.map((p) => ({ ...p })) };
  const notes: string[] = [];
  const find = (value: unknown) => {
    const id = pieceId(value);
    const piece = next.pieces.find((p) => p.id === id);
    if (!piece) throw new Invalid(`There is no piece ${id}. The pieces are: ${next.pieces.map((p) => p.id).join(", ")}.`);
    return piece;
  };
  const set = (id: string, change: (piece: StoredPiece) => StoredPiece) => (next.pieces = next.pieces.map((p) => (p.id === id ? change(p) : p)));
  const fresh = (raw: Input) => {
    const piece = newPiece(raw);
    if (raw.known) throw new Invalid(`Add ${piece.id} without known; check it with a question instead.`);
    const lost = piece.propositions?.find((p) => !exists.has(p));
    if (lost) throw new Invalid(`${lost} in ${piece.id} is not in their graph.`);
    return piece;
  };

  for (const entry of list(input?.shown, "shown", LIMITS.pieces)) {
    const piece = find(entry?.piece);
    const because = becauseOf(entry.because, piece.id);
    const why = whyNotShown(piece, answers);
    if (why) throw new Invalid(`${piece.id} can't be marked as shown: ${why}.`);
    set(piece.id, (p) => show(p, because, latestAnswer(p, answers)!.question));
  }
  for (const id of list(input?.reopen, "reopen", LIMITS.pieces)) {
    const piece = find(id);
    if (piece.state !== "shown") throw new Invalid(`${piece.id} isn't marked as shown.`);
    const last = latestAnswer(piece, answers)?.question;
    set(piece.id, ({ because: _b, from: _f, ...p }) => ({ ...p, state: "working" as const, ...(last ? { spent: last } : {}) }));
  }
  for (const change of list(input?.change, "change", LIMITS.pieces)) {
    const piece = find(change?.id);
    set(piece.id, (p) => ({
      ...p,
      ...(change.title ? { title: line(change.title, `The title of ${p.id}`, LIMITS.title) } : {}),
      ...(change.goal ? { goal: line(change.goal, `The goal of ${p.id}`, LIMITS.goal) } : {}),
      ...(change.needs ? { needs: ids(change.needs, `needs of ${p.id}`, LIMITS.needs) } : {}),
    }));
  }
  const added = list(input?.add, "add", LIMITS.startPieces).map(fresh);
  if (added.length) {
    next.pieces = [...next.pieces, ...added];
    notes.push("added " + added.map((p) => p.title).join(" and "));
  }
  for (const split of list(input?.split, "split", 3)) {
    const whole = find(split?.piece);
    if (whole.state === "shown") throw new Invalid(`${whole.id} is already shown, so there is nothing to split.`);
    const parts = list(split.into, `into for ${whole.id}`, 6).map(fresh);
    if (parts.length < 2) throw new Invalid(`Split ${whole.id} into at least two pieces.`);
    const inside = new Set(parts.map((p) => p.id));
    const needed = new Set(parts.flatMap((p) => p.needs).filter((n) => inside.has(n)));
    const starts = parts.filter((p) => !p.needs.some((n) => inside.has(n)));
    const ends = parts.filter((p) => !needed.has(p.id)).map((p) => p.id);
    if (!starts.length || !ends.length) throw new Invalid(`The parts of ${whole.id} need each other in a circle.`);
    // The first parts take over what the whole needed, and whatever needed
    // the whole now needs its last parts.
    const placed = parts.map((p) => ({
      ...p,
      needs: [...new Set(starts.includes(p) ? [...whole.needs, ...p.needs] : p.needs)],
      partOf: whole.id,
      partOfTitle: whole.title,
    }));
    const at = next.pieces.findIndex((p) => p.id === whole.id);
    next.pieces = next.pieces
      .toSpliced(at, 1, ...placed)
      .map((p) => (!inside.has(p.id) && p.needs.includes(whole.id) ? { ...p, needs: [...new Set(p.needs.flatMap((n) => (n === whole.id ? ends : [n])))] } : p));
    if (next.current === whole.id) next.current = starts[0].id;
    notes.push(`split ${whole.title} into ${parts.length}`);
  }
  for (const id of list(input?.remove, "remove", LIMITS.pieces)) {
    const gone = find(id);
    if (gone.state === "shown") throw new Invalid(`${gone.id} is shown; keep it on the map.`);
    // What needed it now needs what it needed.
    next.pieces = next.pieces
      .filter((p) => p.id !== gone.id)
      .map((p) => (p.needs.includes(gone.id) ? { ...p, needs: [...new Set(p.needs.flatMap((n) => (n === gone.id ? gone.needs : [n])))] } : p));
    if (next.current === gone.id) next.current = null;
    notes.push("removed " + gone.title);
  }
  // A review can have one alone.
  if (next.pieces.length < Math.min(2, pathway.pieces.length)) throw new Invalid("Keep at least two pieces.");
  next.pieces = direct(checkGraph(next.pieces));
  if (input?.current) next = goTo(next, find(input.current).id);
  // A part that took over from a split piece has been begun.
  else if (next.current && next.current !== pathway.current) next = goTo(next, next.current);
  if (JSON.stringify(next) === JSON.stringify(pathway)) throw new Invalid("That changes nothing. Say what to change, or carry on without this tool.");
  return { pathway: next, note: notes.join(", ") };
}

// What a question says about the pathway. Unlike a tool call of its own, a
// question can't be sent back once the user has read it, so a claim that
// doesn't hold is dropped; the next turn's pathway shows Claude that it is.
export function askedAbout(pathway: StoredPathway, input: unknown, answers: Evidence[]): { pathway: StoredPathway; piece: string | null } {
  const said = isObject(input) ? input : {};
  let next = pathway;
  for (const entry of Array.isArray(said.shown) ? said.shown : []) {
    const piece = next.pieces.find((p) => p.id === entry?.piece);
    if (!piece || piece.state === "shown" || whyNotShown(piece, answers)) continue;
    let because: string;
    try {
      because = becauseOf(entry.because, piece.id);
    } catch {
      continue;
    }
    const from = latestAnswer(piece, answers)!.question;
    next = { ...next, pieces: next.pieces.map((p) => (p.id === piece.id ? show(p, because, from) : p)) };
  }
  const piece = next.pieces.find((p) => p.id === said.piece)?.id ?? null;
  // A check on a shown piece leaves its state alone; it only moves there.
  if (piece && next.current !== piece) next = goTo(next, piece);
  return { pathway: next, piece };
}

// The user's own word on a piece: "known", "skipped", or null to take it back.
export function markPiece(pathway: StoredPathway, id: unknown, mark: Mark | null): StoredPathway {
  const piece = pathway.pieces.find((p) => p.id === id);
  if (!piece) throw new Invalid("That piece is no longer on the map.");
  if (mark !== null && mark !== "known" && mark !== "skipped") throw new Invalid("A piece can be marked known or skipped.");
  if (piece.state === "shown") return pathway;
  const { mark: _mark, ...rest } = piece;
  return { ...pathway, pieces: pathway.pieces.map((p) => (p === piece ? { ...rest, ...(mark ? { mark } : {}) } : p)) };
}
