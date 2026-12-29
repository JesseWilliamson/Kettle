// The agents at work, at the bottom of the sidebar.
import type { Page } from "@playwright/test";
import { iso, seed, sourceId } from "../support/account";
import { at, expect, go, noOverflow, stream, test, type OpenOptions, type Opened } from "../support/app";

const file = (path: string, status: string, o = {}) => ({ id: sourceId(path), name: path.split("/").pop()!, path, chars: 900, importedAt: iso(), status, ...o });
const job = (id: string, kind: string, target: string, state: string, o = {}) => ({ id, kind, target, state, createdAt: iso(), updatedAt: iso(), ...o });
/** An account whose jobs stay as they are. */
const busy = (jobs: object[], sources: object[] = []) => {
  const db = seed();
  return Object.assign(db, { still: true, jobs, sources: [...db.sources, ...sources] });
};
const rings = file("Algebra/Rings.md", "extracting");
const hide = (page: Page, hidden: boolean) =>
  page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
/** Skips time in steps, so that each request can be answered before the next is due. */
async function pass(page: Page, seconds: number) {
  for (let i = 0; i < seconds; i++) {
    await page.clock.runFor(1000);
    await page.waitForTimeout(15);
  }
}
/** A reply that has begun in the chat about primes, for `stream` to go on with. */
async function replying(open: (o?: OpenOptions) => Promise<Opened>, o: OpenOptions = {}) {
  const opened = await open({ live: true, at: "/c/c_PrimeSeed001", ...o });
  await opened.ui.message.fill("Why are there infinitely many?");
  await opened.ui.send.click();
  await stream(opened.page, { type: "chat", id: "c_PrimeSeed001", title: "Prime numbers" });
  return opened;
}

test("the teacher shows while it replies, in one line that also tells a screen reader what it is doing, and can be stopped there", async ({ open }) => {
  const { page, ui } = await replying(open);
  const row = ui.working.getByRole("listitem");
  await expect(row).toHaveText("Teacher replying Prime numbers");
  // Only "Teacher" is there to see: the rest takes no room.
  for (const text of ["replying", "Prime numbers"]) expect((await row.getByText(text, { exact: true }).boundingBox())!.width).toBeLessThanOrEqual(1);
  expect((await row.getByRole("link").boundingBox())!.height).toBeLessThan(35);
  await stream(page, { type: "diagram" });
  await expect(row).toHaveText("Teacher drawing a diagram Prime numbers");
  // It didn't come out, and the reply goes on without.
  await stream(page, { type: "tool", name: "draw_diagram", label: "Tried a diagram" });
  await expect(row).toHaveText("Teacher replying Prime numbers");
  await stream(page, { type: "interactive", id: "i_Page00000001", title: "Sieve", state: "building" });
  await expect(row).toHaveText("Teacher building a page Prime numbers");
  await row.hover();
  await row.getByRole("button", { name: "Stop the reply in Prime numbers" }).click();
  await page.getByText("You stopped this reply.").waitFor();
  await expect(ui.working, "it takes no room once nothing works").toHaveCount(0);
});

test("a reply is followed from elsewhere, and a click opens its chat", async ({ open }) => {
  const { page, ui } = await replying(open);
  await go(page, "/library");
  await ui.working.getByRole("link", { name: "Teacher replying Prime numbers" }).click();
  await at(page, "/c/c_PrimeSeed001");
  await stream(page, { type: "text", text: "Euclid showed it." }, { type: "done", messageId: "m_new1" }, null);
  await expect(ui.working.getByRole("listitem")).toHaveText("Teacher done Prime numbers");
  await expect(ui.working).toHaveCount(0);
});

test("a reply that fails out of sight says so, until its chat is opened", async ({ open }) => {
  const { page, ui } = await replying(open);
  await go(page, "/library");
  await page.getByRole("button", { name: "Hide sidebar" }).click();
  const show = page.getByRole("button", { name: "Show sidebar" });
  await expect(show).toHaveAccessibleDescription(/^Work is going on/);
  await stream(page, { type: "error", message: "Replies are busy right now." }, { type: "done", messageId: null }, null);
  await expect(show).toHaveAccessibleDescription(/^Something stopped before it was done/);
  await expect(page.locator("[aria-live=polite]").filter({ hasText: "Teacher couldn’t reply: Prime numbers. Replies are busy right now." })).toHaveCount(1);
  await show.click();
  const row = ui.working.getByRole("listitem");
  await expect(row).toHaveText(["Teacher couldn’t reply Prime numbersReplies are busy right now."]);
  // Once it was seen, the button doesn't ask for attention again.
  await page.getByRole("button", { name: "Hide sidebar" }).click();
  await expect(show, "only what there is to review").toHaveAccessibleDescription("There is something to review today");
  await show.click();
  await row.getByRole("link").click();
  await at(page, "/c/c_PrimeSeed001");
  await ui.replies.getByText("Replies are busy right now.").waitFor();
  await expect(ui.working).toHaveCount(0);
});

test("an answer is followed into the graph with small requests", async ({ open }) => {
  const db = seed();
  db.chats[0].messages.at(-1)!["question"] = { id: "q_Prime0000001", kind: "open", question: "Why?" };
  const { page, ui } = await replying(open, { db, clock: "flow" });
  await expect.poll(() => db.graphCalls).toBe(1);
  // The server starts to read it before the reply ends.
  db.jobs = [job("job_1", "chat", "c_PrimeSeed001", "queued")] as any;
  await stream(page, { type: "text", text: "Right." }, { type: "done", messageId: "m_new1" }, null);
  const row = ui.working.getByRole("listitem").filter({ hasText: "Graph builder" });
  await expect(row).toHaveText("Graph builder reading answers Prime numbers");
  await expect(row).toHaveText("Graph builder done Prime numbers", { timeout: 10_000 });
  await expect(ui.working).toHaveCount(0);
  // Queued, running, done; then the graph has what it added.
  expect([db.jobCalls, db.graphCalls]).toEqual([2, 2]);
  await pass(page, 60);
  expect([db.jobCalls, db.graphCalls], "nothing is asked while nothing works").toEqual([2, 2]);
});

test("a long job is asked about less often, and not at all in a hidden tab", async ({ open }) => {
  const db = busy([job("job_1", "chat", "c_PrimeSeed001", "running")]);
  const { page, ui } = await open({ db, clock: "flow" });
  await ui.working.getByText("Graph builder").waitFor();
  // Every 3 seconds at first and every 10 later, and never the whole graph.
  await pass(page, 24);
  const first = db.jobCalls;
  expect(first).toBeGreaterThanOrEqual(6);
  expect(first).toBeLessThanOrEqual(8);
  await pass(page, 96);
  expect(db.jobCalls - first).toBeGreaterThanOrEqual(8);
  expect(db.jobCalls - first).toBeLessThanOrEqual(20);
  expect(db.graphCalls).toBe(1);
  await hide(page, true);
  const calls = db.jobCalls;
  await pass(page, 30);
  expect(db.jobCalls).toBe(calls);
  // It ended meanwhile.
  Object.assign(db.jobs[0], { state: "done" });
  await hide(page, false);
  await expect(ui.working).toHaveCount(0);
  await expect.poll(() => db.graphCalls).toBe(2);
  // Coming back to the tab asks nothing when nothing was at work.
  const after = db.jobCalls;
  await hide(page, true);
  await hide(page, false);
  await pass(page, 30);
  expect([db.jobCalls, db.graphCalls]).toEqual([after, 2]);
});

test("files that arrive one after another don't put off asking how they are", async ({ open }) => {
  const db = busy([]);
  let arrive = () => {};
  const names = [..."ABCDEFGH"];
  const { page } = await open({
    db,
    at: "/library",
    clock: "paused",
    routes: {
      "/v2/graph/import": async (_: any, { path }: any) => {
        await new Promise<void>((r) => (arrive = r));
        const source = file(path, "queued");
        const added = job("job_" + path, "source", source.id, "queued");
        db.sources.push(source as any);
        db.jobs.unshift(added as any);
        return [200, { source, job: added }];
      },
    },
  });
  await page.getByLabel("Choose files to import").setInputFiles(names.map((n) => ({ name: n + ".md", mimeType: "", buffer: Buffer.from(n) })));
  for (const i of names.keys()) {
    await expect(async () => {
      await page.clock.runFor(20);
      await expect(page.getByRole("heading", { name: `Importing ${i + 1} of 8` })).toBeVisible({ timeout: 200 });
    }).toPass();
    // Each is there well within the second after which the page asks.
    if (i < 7) arrive();
    await page.clock.runFor(400);
  }
  expect(db.jobCalls).toBeGreaterThanOrEqual(2);
  arrive();
});

test("a graph that can't be loaded is asked for less and less often", async ({ open }) => {
  const db: any = busy([job("job_1", "chat", "c_PrimeSeed001", "running")]);
  const { page, ui } = await open({ db, clock: "flow", allowErrors: [/503/] });
  await ui.working.getByText("Graph builder").waitFor();
  let loads = 0;
  page.on("request", (r) => void (new URL(r.url()).pathname === "/v2/graph" && loads++));
  db.fail["/v2/graph"] = { status: 503, error: "Down." };
  Object.assign(db.jobs[0], { state: "done" });
  // The small requests go on getting through.
  await pass(page, 120);
  expect(loads).toBeGreaterThanOrEqual(2);
  expect(loads).toBeLessThanOrEqual(6);
  db.fail = {};
  await pass(page, 61);
  await expect.poll(() => db.graphCalls).toBe(2);
});

test("what stopped says why, and can be tried again or put away for good", async ({ open }) => {
  const db = busy(
    [
      job("job_2", "check", rings.id, "failed", { error: "Something went wrong." }),
      job("job_1", "source", rings.id, "failed", { error: "It ran out of time and stopped. Try again to continue." }),
      job("job_0", "chat", "c_Deleted00001", "failed", { error: "No" }),
    ],
    [{ ...rings, status: "partial", error: "It ran out of time and stopped. Try again to continue." }],
  );
  const { page, ui } = await open({ db });
  const rows = ui.working.getByRole("listitem");
  await expect(rows).toHaveText([
    "Graph builder stopped Rings.mdIt ran out of time and stopped. Try again to continue.",
    "Fact checker stopped Rings.mdSomething went wrong.",
  ]);
  // From the keyboard, whose place moves on.
  await rows.nth(1).getByRole("button", { name: "Dismiss: Rings.md" }).focus();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(1);
  await expect(rows.getByRole("link")).toBeFocused();
  await page.reload();
  await expect(rows).toHaveText([/^Graph builder stopped/]);
  await rows.getByRole("button", { name: "Try again: Rings.md" }).click();
  await expect(rows).toHaveText(["Graph builder waiting Rings.md"]);
  expect(db.imports.map((i: any) => i.path)).toEqual(["Algebra/Rings.md"]);
});

test("nothing can be started again when the month’s budget is used up", async ({ open }) => {
  const db = busy([job("job_1", "check", rings.id, "failed", { error: "The monthly AI budget is used up, so this stopped." })], [rings]);
  db.usd = 5;
  const { ui } = await open({ db });
  const row = ui.working.getByRole("listitem").filter({ hasText: "Fact checker" });
  await row.getByText("The monthly AI budget is used up").waitFor();
  await expect(row.getByRole("button")).toHaveText([""]);
  await expect(row.getByRole("button")).toHaveAccessibleName("Dismiss: Rings.md");
});

test("with the last row dismissed the keyboard goes on in the lists above", async ({ open }) => {
  const db = busy([job("job_1", "check", rings.id, "failed", { error: "No" })], [{ ...rings, status: "done" }]);
  const { page, ui } = await open({ db });
  await ui.working.getByRole("button", { name: "Dismiss: Rings.md" }).focus();
  await page.keyboard.press("Enter");
  await expect(ui.working).toHaveCount(0);
  await expect(ui.section("Recents").getByRole("button", { name: "Recents" })).toBeFocused();
});

test("a large import is one agent at work, beside the Library’s count", async ({ open }) => {
  const parts = Array.from({ length: 9 }, (_, i) => file("Algebra/Part " + i + ".md", "queued"));
  // Only the newest jobs of a large import are listed.
  const db = busy([...parts.slice(0, 4).map((p, i) => job("job_" + i, "source", p.id, "queued")), job("job_r", "source", rings.id, "running")], [rings, ...parts]);
  const { page, ui } = await open({ db });
  await ui.nav.getByRole("link", { name: "Library 13 items" }).waitFor();
  await expect(ui.working.getByRole("listitem")).toHaveText(["Graph builder reading 1 note, 9 waiting"]);
  await ui.working.getByRole("link").click();
  await at(page, "/library/notes");
});

test("without a connection the list stops saying that work goes on", async ({ open }) => {
  const db: any = busy([job("job_1", "chat", "c_PrimeSeed001", "running")]);
  const { page, ui } = await open({ db, clock: "flow", allowErrors: [/503/] });
  await ui.working.getByText("Graph builder").waitFor();
  db.fail["/v2/graph/jobs"] = { status: 503, error: "Down." };
  // One request that fails says little.
  await pass(page, 5);
  await expect(ui.working).toHaveCount(1);
  await pass(page, 20);
  await expect(ui.working).toHaveCount(0);
  db.fail = {};
  await pass(page, 26);
  await ui.working.getByText("Graph builder").waitFor();
});

test("work started from here shows at once after a lost connection", async ({ open }) => {
  const db: any = busy([job("job_before", "chat", "c_PrimeSeed001", "running")]);
  const { page, ui } = await open({ db, at: "/library", clock: "flow", allowErrors: [/503/] });
  await ui.working.getByText("Graph builder").waitFor();
  db.fail = { "/v2/graph": { status: 503, error: "Down." }, "/v2/graph/jobs": { status: 503, error: "Down." } };
  await pass(page, 45);
  await expect(ui.working).toHaveCount(0);
  db.fail = {};
  await page.getByLabel("Choose files to import").setInputFiles([{ name: "Rings.md", mimeType: "", buffer: Buffer.from("Rings") }]);
  await expect(ui.working.getByRole("listitem")).toHaveCount(2);
});

test("on a phone a dot on the menu tells of work, and a row closes the menu behind it", async ({ open }) => {
  const long = "How the primes thin out along the number line, and why they never stop";
  const db = busy([job("job_1", "source", rings.id, "running"), job("job_2", "chat", "c_GraphTheory1", "running")], [rings]);
  db.chats[1].title = long;
  const { page, ui } = await open({ db, phone: true });
  await expect(ui.openMenu).toHaveAccessibleDescription(/^Work is going on/);
  await ui.openMenu.click();
  await expect(ui.menu.getByRole("region", { name: "Activity" }).getByRole("listitem")).toHaveText(["Graph builder reading answers " + long, "Graph builder reading Rings.md"]);
  await noOverflow(page);
  await ui.working.getByRole("link", { name: /Rings/ }).click();
  await at(page, "/note/" + rings.id);
  await expect(ui.menu).toHaveCount(0);
});
