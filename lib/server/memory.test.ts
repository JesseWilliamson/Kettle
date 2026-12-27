import { describe, expect, it } from "vitest";
import { ceiling } from "@/lib/practice/evidence";
import { formIds, forms, type FormId } from "@/lib/practice/forms";
import { answersIn, fadesAt, recallOf, scheduler, standingAfter, type Review, type Scheduler } from "./memory";

const DAY = 24 * 60 * 60 * 1000;
const start = Date.parse("2026-12-01T09:00Z");
const on = (day: number) => new Date(start + day * DAY).toISOString();
const chat = (day: number, grade: Review["grade"]): Review => ({ chat: "c_1", message: "m_" + day, at: on(day), grade });
const asked = (form: FormId, day: number, more: Partial<Review> = {}): Review => ({ chat: "c_2", message: "q_" + day, at: on(day), grade: 3, form, ...more });
const fsrs = await scheduler();
/** In whole percent, as it is shown. */
const percent = (reviews: Review[], day: number) => Math.round(100 * recallOf({ reviews }, start + day * DAY, fsrs).now);
const chance = (reviews: Review[]) => standingAfter(reviews, fsrs).chance;

/** The rule as it was before practice, kept to compare with. */
function before(reviews: Review[], now: number, fsrs: Scheduler) {
  const state = (reviews: Review[]) => {
    let card = fsrs.newCard({ now: new Date(reviews[0].at) });
    for (const { at, grade } of reviews) ({ card } = fsrs.review({ card, grade, now: new Date(at) }));
    return { stability: card.stability, stabilityFast: card.stabilityFast, difficulty: card.difficulty };
  };
  const days = (now: number, { at }: Review) => Math.max(0, now - Date.parse(at)) / DAY;
  const right = reviews.findLastIndex((r) => r.grade !== 1);
  const wrong = reviews.length - 1 - right;
  const was = right < 0 ? 1 : fsrs.model.forgettingCurve(state(reviews.slice(0, right + 1)), days(Date.parse(reviews[right + 1]?.at ?? on(0)), reviews[right]));
  const after = wrong ? was * 0.5 ** wrong : 1;
  return Math.min(0.99, Math.max(0.01, fsrs.model.forgettingCurve(state(reviews), days(now, reviews.at(-1)!)) * after));
}

describe("answers in chats", () => {
  it("mean what they meant: old logs give the same numbers, to the last digit", () => {
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let k = 0; k < 2000; k++) {
      let day = 0;
      const log = Array.from({ length: 1 + Math.floor(random() * 9) }, () => chat((day += random() < 0.2 ? 0 : random() ** 3 * 60), (1 + Math.floor(random() * 4)) as Review["grade"]));
      const now = start + (day + random() * 40) * DAY;
      expect(recallOf({ reviews: log }, now, fsrs).now).toBe(before(log, now, fsrs));
    }
  });
  it("count in full after practice too", () => {
    expect(chance([asked("recall", 0), chat(3, 3)])).toBe(1);
    const practised = [asked("recall", 0), chat(3, 1)];
    expect(chance(practised)).toBeCloseTo(recallOf({ reviews: practised.slice(0, 1) }, start + 3 * DAY, fsrs).now / 2, 10);
  });
});

describe("answers in practice", () => {
  // The examples in cloud/PRACTICE.md, in its numbers.
  it("raise a piece only explained so far by what they prove, and no further than their ceiling", () => {
    expect(percent([asked("recall", 0)], 0)).toBe(50);
    expect(percent([asked("recall", 0)], 1)).toBe(40);
    const often = [0, 1, 3, 8, 20].map((day) => asked("recall", day));
    expect(percent(often, 20)).toBe(71);
    expect(percent([...often, asked("solve", 21)], 21)).toBe(99);
    expect(percent([asked("explain", 0)], 0)).toBe(78);
  });
  it("lower a piece known well by much when easy, and by little when it was one part of a whole problem", () => {
    const known = [chat(0, 3), chat(5, 3), chat(30, 3)];
    expect(percent(known, 60)).toBe(95);
    expect(percent([...known, asked("recall", 60, { grade: 1 })], 60)).toBe(59);
    expect(percent([...known, asked("solve", 60, { grade: 1 })], 60)).toBe(87);
    expect(percent([...known, asked("solve", 60, { grade: 1, as: "reason" })], 60)).toBe(64);
    expect(percent([...known, chat(60, 1)], 60)).toBe(47);
  });
  it("never pass the ceiling of their form, however many there are, and never lower what was higher already", () => {
    for (const form of formIds) {
      const log: Review[] = [];
      for (let day = 0; day < 200; day += 5) log.push(asked(form, day));
      expect(chance(log), form).toBeLessThanOrEqual(ceiling(forms[form]) + 1e-9);
      const known = [chat(0, 3)];
      expect(chance([...known, asked(form, 1)]), form).toBeGreaterThanOrEqual(recallOf({ reviews: known }, start + DAY, fsrs).now - 1e-9);
    }
  });
  it("count a half right answer as the middle of right and wrong", () => {
    const log = [chat(0, 3)];
    const [wrong, half, right] = [{ grade: 1 }, { grade: 2, as: "half" }, { grade: 2 }].map((r) => chance([...log, asked("use", 9, r as Partial<Review>)]));
    expect(half).toBeCloseTo((wrong + right) / 2, 10);
  });
  it("come back sooner the less they prove", () => {
    const wait = (form: FormId) => (fadesAt([asked(form, 0)], fsrs) - start) / DAY;
    expect(wait("recall")).toBeLessThan(wait("explain"));
    expect(wait("explain")).toBeLessThan(wait("solve"));
    // The whole thing, solved, is an answer FSRS takes as it is.
    expect(fadesAt([asked("solve", 0)], fsrs)).toBe(fadesAt([chat(0, 3)], fsrs));
  });
  it("say what the chance rests on", () => {
    const basis = (...log: Review[]) => standingAfter(log, fsrs).basis;
    expect(basis(asked("recall", 0), asked("plan", 1))).toBe("plan");
    expect(basis(asked("recall", 0), asked("use", 1), asked("recall", 2))).toBe("use");
    expect(basis(chat(0, 3), asked("recall", 1))).toBe("chat");
    // After a miss it has to be shown anew.
    expect(basis(asked("use", 0), asked("recall", 1, { grade: 1 }))).toBeUndefined();
    expect(basis(asked("use", 0), asked("recall", 1, { grade: 1 }), asked("recall", 2))).toBe("recall");
    // Unless the whole went wrong and nobody can say why.
    expect(basis(asked("use", 0), asked("solve", 1, { grade: 1 }))).toBe("use");
    expect(basis(asked("solve", 0, { grade: 3, as: "within" }))).toBe("use");
    expect(recallOf({ reviews: [chat(0, 3)] }, start, fsrs)).not.toHaveProperty("basis");
    expect(recallOf({ reviews: [asked("spot", 0)] }, start, fsrs)).toMatchObject({ basis: "spot", last: 3, answers: 1 });
  });
});

describe("the record of practice", () => {
  it("counts each answer once, wherever it was given, also about pieces deleted since", () => {
    const entry = (...reviews: Review[]) => ({ reviews, state: { stability: 1, stabilityFast: 1, difficulty: 5 } });
    const twice = chat(1, 3);
    expect(
      answersIn({
        nodes: { n_a: entry(chat(0, 3), twice), n_b: entry(twice, { chat: "c_1", message: "said:m_9", at: on(2), grade: 1 }) },
        gone: [{ chat: "c_1", message: "m_0", at: on(0) }, { chat: "c_7", message: "m_7", at: on(7) }],
      }),
    ).toEqual([on(0), on(1), on(7)]);
  });
});
