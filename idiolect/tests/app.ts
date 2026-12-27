// The app with a stand-in for Claude, and a history to begin with.
import { test as base, type Page } from "@playwright/test";
import { deckOf } from "../lib/decks";
import { DAY } from "../lib/engine/memory";
import type { Coverage, Line, NewWord, Review, Spent, TutorTurn } from "../lib/types";

export const NOW = new Date("2026-03-10T09:00:00Z").getTime();
/** "Tôi/I uống/drink": words with their glosses. A * marks a name. */
export const line = (text: string, meaning: string): Line => ({
  meaning,
  words: text.split(" ").map((w) => {
    const [t, gloss = ""] = w.replace("*", "").replaceAll("_", " ").split("/");
    return { t, gloss, base: t.toLowerCase().replace(/[.,?!]/g, ""), name: w.startsWith("*") };
  }),
});
export const turn = (lines: Line[], more: Partial<TutorTurn> & { coverage?: Coverage } = {}) => ({ aside: "", goal: "", slip: null, used: [], added: [], lines, coverage: { words: lines.flatMap((l) => l.words).length, met: lines.flatMap((l) => l.words).length, unmet: [] as string[] }, ...more });

/** A learner some weeks in: `count` words, met one after the other and mostly remembered. */
export function history(count: number) {
  const words = deckOf("vi");
  const reviews: Review[] = [];
  const add = (word: string, at: number, skill: Review["skill"], grade: Review["grade"], from: Review["from"] = "cards") => reviews.push({ word, lang: "vi", at, skill, grade, from });
  words.slice(0, count).forEach((w, i) => {
    const met = NOW - DAY * (2 + Math.floor((count - i) / 4));
    add(w.id, met, "recognise", 1, "met");
    add(w.id, met + 300_000, "recognise", 3);
    add(w.id, met + 600_000, "recall", i % 5 ? 3 : 1);
    if (i % 5 === 0) add(w.id, met + 900_000, "recall", 3);
    for (const [n, days] of [1, 3, 8, 18].entries()) if (met + days * DAY < NOW - DAY) add(w.id, met + days * DAY, n % 2 ? "recognise" : "recall", (i + n) % 9 ? 3 : 1);
  });
  const spent: Spent[] = [["study", 34], ["input", 21], ["output", 26]].map(([strand, minutes], i) => ({ lang: "vi", strand: strand as Spent["strand"], at: NOW - DAY * (i + 1), seconds: Number(minutes) * 60 }));
  return { app: "idiolect", version: 1, settings: { lang: "vi", accents: {}, pace: 8 }, words, reviews, spent };
}

type Answer = object | ((body: any) => object);
export type Claude = { asked: { path: string; body: any }[]; answers: Partial<Record<"talk" | "story" | "deck", Answer[]>>; ready: "ready" | "missing" | "signed-out" };
export const test = base.extend<{ claude: Claude; start: (words?: number) => Promise<void> }>({
  claude: async ({ page }, use) => {
    const claude: Claude = { asked: [], answers: {}, ready: "ready" };
    await page.route("**/api/status", (r) => r.fulfill({ json: { claude: claude.ready, voice: false } }));
    for (const path of ["talk", "story", "deck"] as const)
      await page.route("**/api/" + path, async (r) => {
        const body = r.request().postDataJSON();
        claude.asked.push({ path, body });
        const answer = claude.answers[path]?.shift();
        await (answer ? r.fulfill({ json: typeof answer === "function" ? answer(body) : answer }) : r.fulfill({ status: 503, json: { message: "Claude couldn’t answer just now. Try again." } }));
      });
    await use(claude);
  },
  start: async ({ page, claude }, use) => {
    void claude;
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(String(e)));
    page.on("console", (m) => m.type() === "error" && !/503/.test(m.text()) && problems.push(m.text()));
    await use(async (words) => {
      await page.clock.install({ time: NOW });
      if (words !== undefined) {
        await page.goto("/settings");
        await page.locator("input[type=file]").setInputFiles({ name: "copy.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(history(words))) });
        await page.getByText("Nothing that was here is lost.").waitFor();
      }
      await page.goto("/");
      await page.getByRole("heading", { level: 1 }).waitFor();
    });
    if (problems.length) throw Error("On the page: " + problems.join("\n"));
  },
});
export { expect } from "@playwright/test";
/** Whether anything is wider than the page. */
export const tooWide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
export const word = (text: string, meaning: string, theme = text): NewWord => ({ text, meaning, type: "noun", theme });
