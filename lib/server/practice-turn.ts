// One turn of practice as the model sees it (cloud/PRACTICE.md): what it is
// asked, how what it sends back is checked, and what an answer then counts for.
// Nothing here is stored or sent; practice.ts does that.
import { randomInt } from "node:crypto";
import { asks } from "./practice-prompt";
import { Problems } from "@/lib/diagram/model";
import { plainText } from "@/lib/interactive/dress";
import { MATHS } from "@/lib/maths/find";
import type { Choice, Result, Turn } from "@/lib/practice/choose";
import type { Part } from "@/lib/practice/evidence";
import { forms, type FormId, type Place } from "@/lib/practice/forms";
import type { Outcome, PracticeAnswer, PracticeItem, PracticeQuestion } from "@/lib/schema/practice";
import type { SketchRef } from "@/lib/schema/sketch";
import { drawSketch } from "@/lib/sketch/check";
import { sayMaths } from "@/lib/voice/maths";
import { newId } from "./chats";
import { Invalid } from "./errors";
import type { Review, Tested } from "./memory";
import { drawMermaid } from "./mermaid";
import { checkAnswer, cleanText, questionFromTool, quote } from "./teacher";

export type Idea = { id: string; name: string; statement: string };
export const shownAs = ["yes", "partly", "no", "unclear"] as const;
export type Shown = (typeof shownAs)[number];

/** A question as stored. What `hidden` holds never leaves the server before it is answered; practice.ts strips the rest. */
export type StoredItem = Omit<PracticeItem, "key" | "piece"> & {
  /** What it was written about, and all it can't be answered without, that first. */
  about: Idea;
  tests: Idea[];
  hidden: { key: string; correct?: number; order?: number[] };
  askedAt: string;
  answeredAt?: string;
  /** Where it was asked and answered. */
  place: Place;
  /** What the judge found for each piece. */
  shown?: Record<string, Shown>;
  usd?: number;
};
/** A piece that may come next, with what the model may know about it. */
export type Next = {
  choice: Choice;
  idea: Idea;
  /** Questions about it from before, latest first. */
  before: { question: string; outcome?: Outcome }[];
  /** What it goes with, of what they know. */
  near: Idea[];
  /** The name of the piece this one is asked for. */
  for?: string;
};
/** What comes next: after a right or half right answer, and after a wrong one. */
export type Plan = { good?: Next; bad?: Next };

const BEFORE = 500;
const where: Record<Place, string> = { touch: "They are on a phone.", keys: "They are at a computer." };
const line = (ref: string, { name, statement }: Idea) => `${ref} ${name}: ${statement}`;

// What the model is asked -----------------------------------------------------

/** Right or wrong without anyone reading it: a pick, an order, or "I don't know". */
export function known(item: Pick<StoredItem, "question" | "hidden">, answer: PracticeAnswer): Result | undefined {
  if (answer.choice === "unknown") return "wrong";
  const { correct, order } = item.hidden;
  if (item.question.kind === "choice") return answer.choice === correct ? "right" : "wrong";
  if (item.question.kind !== "order" || !order) return;
  const off = order.flatMap((step, i) => (answer.order?.[i] === step ? [] : [i]));
  if (!off.length) return "right";
  // One pair of neighbours changed over, and the rest in place.
  const [a, b] = off;
  return off.length === 2 && b === a + 1 && answer.order?.[a] === order[b] && answer.order?.[b] === order[a] ? "half" : "wrong";
}

function asked({ question, form, hidden }: StoredItem) {
  const lines = [`<question form="${form}">\n${question.question}\n</question>`];
  if (question.kind === "choice")
    lines.push("Options:\n" + question.options.map((o, i) => `- ${o}${i === hidden.correct ? " [the right one]" : ""}`).join("\n"));
  if (question.kind === "order") lines.push("The steps in the right order:\n" + hidden.order!.map((s, i) => `${i + 1}. ${question.steps[s]}`).join("\n"));
  lines.push("Your key: " + hidden.key);
  return lines.join("\n\n");
}
function said({ question }: StoredItem, answer: PracticeAnswer, drawn: boolean) {
  const lines: string[] = [];
  if (answer.confidence !== undefined) lines.push(`How sure they said they were: ${answer.confidence} %.`);
  if (answer.choice === "unknown") lines.push("They said that they don't know. The result is wrong.");
  else if (question.kind === "choice" && typeof answer.choice === "number") lines.push(`They chose: ${question.options[answer.choice]}`);
  else if (question.kind === "order" && answer.order) lines.push("They ordered them so:\n" + answer.order.map((s, i) => `${i + 1}. ${question.steps[s]}`).join("\n"));
  else if (drawn) lines.push(answer.text ? "Their answer is what they sent above, with these words." : "Their answer is what they sent above.");
  if (answer.text) lines.push(quote("their_answer", answer.text));
  if (answer.thinking) lines.push("Their thinking:\n" + quote("their_thinking", answer.thinking));
  if (answer.dictated) lines.push("Some of it was dictated: expect filler and misheard words, and read it for its meaning.");
  return lines.join("\n\n");
}

/** `misses`: how often the piece was missed in a row before this. `again`: a second try after a miss. */
export function judging(item: StoredItem, answer: PracticeAnswer, { misses = 0, drawn = false, again = false }: { misses?: number; drawn?: boolean; again?: boolean } = {}) {
  const result = again ? undefined : known(item, answer);
  const choice = item.question.kind === "choice";
  return [
    "# Judge their answer",
    asked(item),
    "What it tested:\n" + item.tests.map((t, i) => line("t" + (i + 1), t)).join("\n"),
    ...(misses ? [`They missed ${item.tests.length > 1 ? "t1" : "it"} ${misses === 1 ? "the last time" : misses + " times in a row"} before this.`] : []),
    ...(again
      ? [
          "This is a second try, after they had read this feedback of yours:\n" + quote("feedback", item.feedback ?? ""),
          choice
            ? "They know by now which option is right. They were asked to say in their own words why it is, and what is wrong with the one they chose. Judge that."
            : "Judge what they write now. If something is still missing, say only that.",
        ]
      : []),
    said(item, answer, drawn),
    ...(result && answer.choice !== "unknown" ? [`The app has compared it: ${result}.`] : []),
  ].join("\n\n");
}

const tried: Record<Outcome, string> = { right: "they had it right", half: "half right", wrong: "they missed it", void: "your question was at fault" };
function about(ref: string, { choice, idea, before, near }: Next, from: number) {
  return [
    `${line(ref, idea)}\nAsk them to ${asks[choice.demand]}.\nForms open: ${choice.forms.join(", ")}.`,
    ...(choice.why === "again" ? ["They missed it a few questions ago and have read your explanation since. Come at it from another side than before, so that repeating the explanation isn't enough."] : []),
    ...(before.length ? ["Asked about it before:\n" + before.map((b) => `- ${plainText(b.question, BEFORE)} (${b.outcome ? tried[b.outcome] : "not answered"})`).join("\n")] : []),
    ...(near.length ? ["They know this too, and it goes with it:\n" + near.map((n, i) => line("k" + (from + i + 1), n)).join("\n")] : []),
  ].join("\n");
}
/** The ideas a question may name in `tests`, by the ids it is given them under. */
export function refs({ good, bad }: Plan): Record<string, Idea> {
  const out: Record<string, Idea> = {};
  const [a, b] = good === bad ? [good] : [good, bad];
  let k = 0;
  for (const [ref, next] of [["n1", a], ["n2", b]] as const) {
    if (!next) continue;
    out[ref] = next.idea;
    for (const n of next.near) out["k" + ++k] = n;
  }
  return out;
}
export function asking(plan: Plan, place: Place, judged: boolean) {
  const { good, bad } = plan;
  const none = "Leave next out.";
  const title = "# Next question";
  if (!good && !bad) return `${title}\n\nNone this time. ${none}`;
  if (good === bad || !judged) return [title, where[place], about("n1", good ?? bad!, 0)].join("\n\n");
  return [
    title,
    where[place],
    `If your result is right, half or void: ${good ? "ask about n1." : none}\nIf it is wrong: ${bad ? "ask about n2." : none}`,
    ...(good ? [about("n1", good, 0)] : []),
    ...(bad ? [about("n2", bad, good?.near.length ?? 0)] : []),
  ].join("\n\n");
}
export const NOTHING = "There is no answer to judge. Use result none, no pieces and empty feedback.";

// What comes back -------------------------------------------------------------

const isObject = (value: unknown): value is Record<string, any> => value !== null && typeof value === "object" && !Array.isArray(value);
/** The part of a text field that has arrived in unfinished JSON. */
export function arrived(json: string, field: string): string {
  const found = new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\\\x00-\\x1f]|\\\\(?:["\\\\/bfnrt]|u[0-9a-fA-F]{4}))*)`).exec(json);
  return found ? (JSON.parse('"' + found[1] + '"') as string).replace(/[\ud800-\udbff]$/, "") : "";
}
const outcomes: readonly string[] = ["right", "half", "wrong", "void"];
export const outcomeIn = (json: string) => /"result"\s*:\s*"(\w+)"/.exec(json)?.[1] as Outcome | "none" | undefined;

/** What the app has compared itself stands, but for a question at fault, and a right pick for a wrong reason. */
export function settle(result: Outcome, compared: Result | undefined, answer: PracticeAnswer): Outcome {
  if (!compared || result === "void") return result;
  return compared === "right" && result === "half" && answer.thinking ? "half" : compared;
}

export type Judgement = { outcome: Outcome; feedback: string; shown: Record<string, Shown> };
/** Throws Invalid with what is wrong, for the model to put right. */
export function judgementIn(input: unknown, item: Pick<StoredItem, "tests" | "question" | "hidden">, answer: PracticeAnswer, again = false): Judgement {
  if (!isObject(input) || !outcomes.includes(input.result)) throw new Invalid("There is an answer to judge: give result, pieces and feedback.");
  const feedback = cleanText(input.feedback);
  if (!feedback) throw new Invalid("feedback is empty. Say what decided it.");
  const shown: Judgement["shown"] = {};
  for (const piece of Array.isArray(input.pieces) ? input.pieces : []) {
    const idea = item.tests[Number(/^t(\d+)$/.exec(piece?.id)?.[1]) - 1];
    if (idea && shownAs.includes(piece.shown)) shown[idea.id] = piece.shown;
  }
  return { outcome: settle(input.result, again ? undefined : known(item, answer), answer), feedback, shown };
}

function shuffled(n: number) {
  const out = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
const STEPS = { min: 3, max: 7, chars: 400 };
function steps(value: unknown) {
  if (!Array.isArray(value) || value.length < STEPS.min || value.length > STEPS.max || value.some((s) => typeof s !== "string"))
    throw new Invalid(`steps must be ${STEPS.min} to ${STEPS.max} texts, in the right order.`);
  const list = value.map((s) => cleanText(s).replace(/^\d+[.)]\s+/, ""));
  if (list.some((s) => !s || s.length > STEPS.chars)) throw new Invalid(`Every step needs some text, at most ${STEPS.chars} characters.`);
  if (new Set(list).size < list.length) throw new Invalid("Two steps say the same.");
  let at = shuffled(list.length);
  // Never as they belong.
  while (at.every((s, i) => s === i)) at = shuffled(list.length);
  return { steps: at.map((i) => list[i]), order: list.map((_, i) => at.indexOf(i)) };
}

async function figure(value: unknown): Promise<SketchRef | undefined> {
  if (!isObject(value)) return;
  const text = (v: unknown) => (typeof v === "string" ? v.toWellFormed().trim() : "");
  const [sketch, mermaid] = [text(value.sketch), text(value.mermaid)];
  if (!sketch && !mermaid) return;
  const alt = plainText(text(value.alt).replace(MATHS, (_, a, b) => sayMaths(a ?? b)), 600);
  if (!alt) throw new Invalid("The figure needs alt: what it shows, in a sentence.");
  try {
    const { wide, narrow } = await (sketch ? drawSketch(sketch) : drawMermaid(mermaid));
    return { id: newId("s_"), version: 1, alt, source: sketch || mermaid, wide, narrow };
  } catch (e) {
    if (e instanceof Problems) throw new Invalid("The figure can't be drawn:\n- " + e.list.join("\n- "));
    throw e;
  }
}
const CODE = /^[a-z][a-z0-9+#-]{0,19}$/i;
const WHOLE: readonly FormId[] = ["solve", "use"];

/** The next question from what the model wrote, checked, with its options and steps shuffled. Throws Invalid. */
export async function questionIn(input: unknown, plan: Plan, place: Place, at: string, judged?: Outcome): Promise<StoredItem | undefined> {
  const { good, bad } = plan;
  const wanted = judged === "wrong" ? bad : (good ?? (judged ? undefined : bad));
  if (!wanted) return;
  const raw = isObject(input) ? input.next : undefined;
  if (!isObject(raw)) throw new Invalid("next is missing: a question was asked for.");
  // Either is a piece the app has chosen, so a question about the other one stands.
  const next = raw.about === "n2" && bad ? bad : raw.about === "n1" && good ? good : wanted;
  const form = raw.form as FormId;
  if (!next.choice.forms.includes(form)) throw new Invalid(`form must be one of: ${next.choice.forms.join(", ")}.`);
  const { box, sure } = forms[form];
  const key = cleanText(raw.key).slice(0, 4000);
  if (!key) throw new Invalid("key is empty. Note what a right answer has to contain.");
  let question: PracticeQuestion;
  const hidden: StoredItem["hidden"] = { key };
  if (box === "choice") {
    const made = questionFromTool("ask_multiple_choice", { question: raw.question, options: raw.options, correct: raw.correct, explanation: key });
    if (made.question.kind !== "choice" || made.question.options.length < 3) throw new Invalid("Give three to five options.");
    const { options } = made.question;
    const places = shuffled(options.length);
    question = { ...made.question, options: places.map((i) => options[i]) };
    hidden.correct = places.indexOf(made.hidden.correct!);
  } else {
    const { question: open } = questionFromTool("ask_open", { question: raw.question, placeholder: box === "text" ? cleanText(raw.hint).slice(0, 120) : "", confidence: !!sure });
    if (box === "order") {
      const made = steps(raw.steps);
      question = { id: open.id, kind: "order", question: open.question, steps: made.steps };
      hidden.order = made.order;
    } else {
      const code = place === "keys" && WHOLE.includes(form) && typeof raw.code === "string" && CODE.test(raw.code.trim()) ? raw.code.trim().toLowerCase() : undefined;
      question = { ...(open as PracticeQuestion & { kind: "open" }), ...(code ? { code } : {}), ...(form === "draw" ? { sketch: true } : {}) };
    }
  }
  const drawn = await figure(raw.figure);
  const given = refs(plan);
  const named = (Array.isArray(raw.tests) ? raw.tests : []).flatMap((ref) => (typeof ref === "string" && given[ref] ? [given[ref]] : []));
  // Pieces that the other plan was about have no part in this one.
  const mine = named.filter((idea) => next.near.some((n) => n.id === idea.id));
  const tests = [next.idea, ...new Map(mine.map((idea) => [idea.id, idea])).values()].slice(0, 4);
  return {
    question,
    form,
    demand: next.choice.demand,
    reason: { why: next.choice.why, ...(next.for ? { for: next.for } : {}) },
    about: next.idea,
    tests,
    hidden,
    place,
    askedAt: at,
    ...(drawn ? { figure: drawn } : {}),
  };
}

/** Checks what the person sent as an answer, as chats do; "I don't know" is one to any question. */
export function answerTo(question: PracticeQuestion, input: any, alone = false): PracticeAnswer {
  const thinking = cleanText(input?.thinking).slice(0, 10_000);
  if (input?.choice === "unknown" && question.kind !== "choice") {
    if (input.questionId !== question.id) throw new Invalid("That question is no longer open.");
    return { questionId: question.id, choice: "unknown", ...(thinking ? { thinking } : {}) };
  }
  if (question.kind !== "order") return checkAnswer(question, input, alone);
  if (input?.questionId !== question.id) throw new Invalid("That question is no longer open.");
  const { order } = input;
  if (!Array.isArray(order) || order.length !== question.steps.length || new Set(order).size < order.length || order.some((i) => !Number.isInteger(i) || i < 0 || i >= order.length))
    throw new Invalid("Put every step in its place first.");
  return { questionId: question.id, order, ...(thinking ? { thinking } : {}) };
}

// What it counts for ----------------------------------------------------------

/** Up to here they said they were unsure, so it was hard to recall. */
const UNSURE = 50;
/** The answer as entries of the log, for each piece it says something about (cloud/PRACTICE.md). */
export function counted(session: string, item: StoredItem): Tested[] {
  const { outcome, answer, answeredAt, shown = {}, form, demand, tests, about, place } = item;
  if (!outcome || outcome === "void" || !answer || !answeredAt) return [];
  const review = (grade: Review["grade"], as?: Part): Review => ({
    chat: session,
    message: item.question.id,
    at: answeredAt,
    grade,
    ...(answer.confidence === undefined ? {} : { confidence: answer.confidence }),
    ...(answer.text || answer.thinking || item.drawing ? { reasoned: true as const } : {}),
    form,
    demand,
    on: place,
    ...(as ? { as } : {}),
  });
  const right: Review["grade"] = answer.confidence !== undefined && answer.confidence <= UNSURE ? 2 : 3;
  /** Whether several things had to go together, so that it can fail for one of them. */
  const whole = tests.length > 1 || form === "solve";
  return tests.flatMap(({ id }): Tested[] => {
    const main = id === about.id;
    const saw = shown[id] ?? (main && !whole ? undefined : "unclear");
    const count = (grade: Review["grade"], as?: Part) => [{ node: id, review: review(grade, as) }];
    if (!whole) return outcome === "right" ? count(right) : outcome === "half" ? count(2, "half") : count(1);
    if (outcome === "right") return saw === "yes" || (main && saw === "unclear") ? count(right) : saw === "partly" ? count(2, "half") : [];
    if (saw === "yes") return count(right, "within");
    if (saw === "partly") return count(2, "half");
    if (saw === "no") return count(1, "reason");
    // Nobody can say what it says about the others.
    return !main ? [] : outcome === "half" ? count(2, "half") : count(1);
  });
}

/** The session so far as choosing sees it. A question at fault was no question. */
export const turnsOf = (items: StoredItem[]): Turn[] =>
  items.flatMap(({ outcome, about, tests, demand, shown }) => {
    if (outcome === "void") return [];
    // It is the piece it failed for that has to come back.
    const missing = outcome === "wrong" && shown?.[about.id] !== "no" ? tests.find((t) => shown?.[t.id] === "no") : undefined;
    const id = (missing ?? about).id;
    return [{ id, demand, also: tests.map((t) => t.id).filter((t) => t !== id), ...(outcome ? { result: outcome } : {}) }];
  });
