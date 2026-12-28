// Review on the mock account: how far the day is, and the chat it is done in.
// What is due and how a plan is made is the server's work and has tests of its
// own (tests/server/review.test.ts).
import type { Review } from "../../lib/schema/review";
import { iso } from "./account";

const DAY = 86400e3;
const minutes = (ms: number) => Math.floor(ms / 60_000);
const dated = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(ms);

/** When answers were given, as somebody who reviews now and then: more on some days, some weeks without. */
export function answersOver(days: number, now: number, seed = 7) {
  let state = seed;
  const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
  const out: number[] = [];
  for (let back = days - 1; back >= 0; back--) {
    const away = Math.sin(back / 23 + seed) < -0.72;
    if (away || random() > 0.52) continue;
    const count = Math.ceil(random() ** 2.1 * 26);
    for (let i = 0; i < count; i++) out.push(minutes(now - back * DAY - 20 * 60_000 - i * 70_000));
  }
  return out.sort((a, b) => a - b);
}
export const review = (now: number, more: Partial<Review> = {}): Review => ({
  day: dated(now),
  goal: 10,
  done: 6,
  closed: [1, 2, 3, 6, 7, 11, 19].map((back) => dated(now - back * DAY)),
  row: 3,
  answers: answersOver(365, now),
  ...more,
});
/** An account that never answered anything. */
export const nothing = (now: number): Review => review(now, { goal: 0, done: 0, closed: [], row: 0, answers: [] });

export const reviewId = "c_ReviewToday1";
const topic = "Finite list assumption, Twin primes and Sieve";
const question = { id: "q_Review000001", kind: "open", question: "Euclid multiplies the primes of a finite list and adds one. What does the result leave when it is divided by a prime on the list, and why?", confidence: false };

export const reviewRoutes = {
  "/v2/review": (db) => [200, db.review],
  "/v2/review/start": (db, { day: _day, since: _since, ...start }) => {
    db.reviews.push(start);
    if (!db.review.answers.length && !db.nodes.length) return [400, { error: "There is nothing to review yet." }];
    let chat = !start.node && db.chats.find((c) => c.id === reviewId);
    if (!chat) {
      const node = db.nodes.find((n) => n.id === start.node);
      db.chats.push((chat = { id: node ? "c_ReviewAbout1" : reviewId, title: node ? node.name : topic, createdAt: iso(), updatedAt: iso(), messages: [] }));
    }
    return [200, { chat }];
  },
};
/** The teacher opens the lesson: what is stored, and the events. */
export function opening(chat: any, at: string) {
  chat.messages.push({ id: "m_ReviewOpen1", role: "user", text: "", at, opens: true });
  chat.messages.push({ id: "m_ReviewAsk01", role: "assistant", text: "Let’s start with the number Euclid builds.", at, usd: 0.02, question });
  return [{ type: "text", text: "Let’s start with the number Euclid builds." }, { type: "question", question }, { type: "done", messageId: "m_ReviewAsk01", usd: 0.02 }];
}
