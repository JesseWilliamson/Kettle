// Which rows there are, and when they come and go.
import { describe, expect, test } from "vitest";
import type { Job } from "@/lib/schema/graph";
import { LEAVING, rowsOf, settle, wake, type Row, type Shown } from "./rows";

const now = Date.parse("2026-12-27T10:00:00Z");
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
let ids = 0;
const job = (kind: Job["kind"], target: string, state: Job["state"], o: Partial<Job> = {}): Job => ({ id: "job_" + ++ids, kind, target, state, createdAt: ago(1), updatedAt: ago(1), ...o });
const names: Record<string, string> = { c_1: "Prime numbers", c_2: "Graph theory", src_1: "Rings.md", src_2: "Fields.md", src_3: "Sets.md", note_1: "Why primes" };
const list = (o: Partial<Parameters<typeof rowsOf>[0]> = {}) => rowsOf({ replies: [], lost: [], jobs: [], name: (j) => (j.kind === "groups" ? "Your propositions" : j.kind === "memory" ? "Your older answers" : names[j.target]), away: [], now, ...o });
/** As it reads in the sidebar. */
const text = (rows: Row[]) => rows.map((r) => `${r.state}: ${r.agent} ${r.doing}, ${r.on}`);

describe("rows", () => {
  test("each agent at work has one, with what it works on", () => {
    const rows = list({
      replies: [{ chat: "c_1", title: "Prime numbers", doing: "replying" }, { chat: "c_2", title: "Graph theory", doing: "drawing a diagram" }],
      jobs: [job("chat", "c_2", "running"), job("source", "src_1", "running"), job("check", "note_1", "queued"), job("memory", "answers", "running"), job("groups", "find", "running"), job("groups", "sort", "queued")],
    });
    expect(text(rows)).toEqual([
      "working: Teacher replying, Prime numbers",
      "working: Teacher drawing a diagram, Graph theory",
      "working: Graph builder reading answers, Graph theory",
      "working: Graph builder reading, Rings.md",
      "waiting: Fact checker waiting, Why primes",
      "working: Review planner catching up, Your older answers",
      "working: Topic finder grouping, Your propositions",
    ]);
    expect(rows.map((r) => r.to)).toEqual([
      { view: "chat", chatId: "c_1" },
      { view: "chat", chatId: "c_2" },
      { view: "chat", chatId: "c_2" },
      { view: "note", noteId: "src_1" },
      { view: "note", noteId: "note_1" },
      { view: "graph" },
      { view: "graph" },
    ]);
  });

  test("a PDF that is read in the browser counts its pages, and says why it stopped", () => {
    const reading = list({ pdf: { reading: { name: "Rings.pdf", doing: "page 3 of 15" } }, replies: [{ chat: "c_1", title: "Prime numbers", doing: "replying" }], jobs: [job("source", "src_1", "running")] });
    expect(text(reading)).toEqual(["working: Teacher replying, Prime numbers", "working: PDF reader page 3 of 15, Rings.pdf", "working: Graph builder reading, Rings.md"]);
    expect(reading[1].to).toEqual({ view: "library" });
    const [failed] = list({ pdf: { failed: { name: "Rings.pdf", why: "This PDF is damaged." } } });
    expect(text([failed])).toEqual(["failed: PDF reader stopped, Rings.pdf"]);
    expect(failed.why).toBe("This PDF is damaged.");
  });

  test("a large import is one agent at work, and says how much waits", () => {
    const reading = job("source", "src_1", "running");
    const waits = [job("source", "src_2", "queued"), job("note", "note_1", "queued")];
    expect(text(list({ jobs: [...waits, reading] }))).toEqual(["working: Graph builder reading, 1 note, 2 waiting"]);
    expect(list({ jobs: [...waits, reading] })[0].to).toEqual({ view: "library", tab: "notes" });
    expect(text(list({ jobs: waits }))).toEqual(["waiting: Graph builder waiting, 2 notes"]);
    expect(text(list({ jobs: [reading, job("source", "src_3", "running")] }))).toEqual(["working: Graph builder reading, 2 notes"]);
  });

  test("what went wrong shows with its reason for a day, until it is tried again or put away", () => {
    const error = "It stopped before it was done.";
    const failed = job("source", "src_1", "failed", { error });
    const [row] = list({ jobs: [failed] });
    expect(text([row])).toEqual(["failed: Graph builder stopped, Rings.md"]);
    expect(row.why).toBe(error);
    // Read in part: it is done, and says what is missing.
    expect(list({ jobs: [job("source", "src_1", "done", { error })] })[0]).toMatchObject({ state: "failed", why: error });
    expect(list({ jobs: [{ ...failed, updatedAt: ago(24 * 60 + 1) }] })).toEqual([]);
    expect(list({ jobs: [failed], away: [failed.id] })).toEqual([]);
    expect(text(list({ jobs: [job("source", "src_1", "queued"), failed] })), "newest first").toEqual(["waiting: Graph builder waiting, Rings.md"]);
    expect(list({ jobs: [job("source", "src_1", "done"), failed] })).toEqual([]);
  });

  test("several failures of one agent are one row, with the reason they share", () => {
    const [a, b] = [job("check", "src_1", "failed", { error: "No AI." }), job("check", "src_2", "failed", { error: "No AI." })];
    expect(list({ jobs: [a, b] })).toMatchObject([{ agent: "Fact checker", on: "2 notes", why: "No AI.", jobs: [a, b], to: { view: "library", tab: "notes" } }]);
    expect(list({ jobs: [a, { ...b, error: "Something went wrong." }] })[0].why).toBeUndefined();
  });

  test("a reply that failed where nobody saw it is told, below what is at work", () => {
    const rows = list({ lost: [{ chat: "c_1", title: "Prime numbers", why: "Replies are busy." }], jobs: [job("chat", "c_2", "running")] });
    expect(text(rows)).toEqual(["working: Graph builder reading answers, Graph theory", "failed: Teacher couldn’t reply, Prime numbers"]);
  });

  test("the researcher stands above the teacher it works for, with the question", () => {
    const rows = list({ replies: [{ chat: "c_1", title: "Prime numbers", doing: "replying", lookup: "What is the largest known prime?" }] });
    expect(text(rows)).toEqual(["working: Researcher looking up, What is the largest known prime?", "working: Teacher replying, Prime numbers"]);
    expect(rows[0]).toMatchObject({ to: { view: "chat", chatId: "c_1" }, helps: "c_1" });
    expect(rows[0].chat, "the reply is stopped at the teacher").toBeUndefined();
    expect(rows[0].rank).toBeLessThan(rows[1].rank);
  });

  test("nothing shows for a chat or note that is gone", () => {
    expect(list({ jobs: [job("chat", "c_9", "running"), job("source", "src_9", "failed", { error: "No" })] })).toEqual([]);
  });
});

describe("coming and going", () => {
  const row = (state: Row["state"], o: Partial<Row> = {}): Row => ({ key: "source", rank: 2, agent: "Graph builder", state, doing: "reading", on: "Rings.md", to: { view: "graph" }, ...o });
  const visible = (rows: Shown[], at: number) => rows.filter((r) => r.from <= at).map((r) => r.key + " " + r.state + (r.until !== undefined && r.until <= at ? ", leaving" : ""));
  /** Runs `settle` as the page does: when something changes, and when it asked to be woken. */
  function play(changes: [at: number, rows: Row[]][], well = true) {
    const seen: string[] = [];
    let shown: Shown[] = [];
    let rows: Row[] = [];
    let last = "";
    const queue = [...changes];
    for (let at = 0; at < 60_000; ) {
      while (queue[0]?.[0] === at) rows = queue.shift()![1];
      shown = settle(shown, rows, at, () => well);
      const now = visible(shown, at).join(" + ");
      if (now !== last) seen.push(at + ": " + (last = now));
      const next = Math.min(wake(shown, at) ?? Infinity, queue[0]?.[0] ?? Infinity);
      if (next === Infinity) break;
      at = next;
    }
    return seen;
  }

  test("work shows after a moment, is checked off, and folds away", () => {
    expect(play([[0, [row("working")]], [5000, []]])).toEqual(["600: source working", "5000: source done", "6500: source done, leaving", `${6500 + LEAVING}: `]);
  });
  test("work that is over in a moment never shows", () => {
    expect(play([[0, [row("waiting")]], [500, [row("working")]], [1000, []]])).toEqual([]);
  });
  test("waiting shows only when it takes a while", () => {
    expect(play([[0, [row("waiting")]], [1000, [row("working")]], [9000, []]], false)).toEqual(["1500: source working", "9000: source working, leaving", "9200: "]);
    expect(play([[0, [row("waiting")]], [2000, [row("working")]]])).toEqual(["1500: source waiting", "2000: source working"]);
  });
  test("work that begins again while it is being checked off goes on in its place", () => {
    expect(play([[0, [row("working")]], [2000, []], [3000, [row("working")]]])).toEqual(["600: source working", "2000: source done", "3000: source working"]);
  });
  test("a failure shows at once and goes at once when it is put away", () => {
    expect(play([[0, [row("failed")]], [4000, []]])).toEqual(["0: source failed", "4000: source failed, leaving", "4200: "]);
  });
  test("rows keep their places while others come and go", () => {
    const reply = (n: number) => row("working", { key: "reply:" + n, rank: 0 });
    expect(play([[0, [reply(1), reply(2), row("working")]], [2000, [reply(2), row("working")]], [2500, [reply(2), reply(3), row("working")]]])).toEqual([
      "600: reply:1 working + reply:2 working + source working",
      "2000: reply:1 done + reply:2 working + source working",
      "3100: reply:1 done + reply:2 working + reply:3 working + source working",
      "3500: reply:1 done, leaving + reply:2 working + reply:3 working + source working",
      "3700: reply:2 working + reply:3 working + source working",
    ]);
  });
});
