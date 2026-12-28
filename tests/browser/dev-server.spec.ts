// The whole app end to end, with nothing mocked in the browser: the local dev
// server with its in-memory storage and stand-in Claude.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { controls } from "../support/controls";
import { expect, test } from "../support/app";
import { reach } from "../support/interactive";
import { freePort, noServices, whenReady } from "../support/next-site";

test.skip(process.env.TEST_APP === "old", "The dev server is the Next app's.");

// One server for the whole file.
test.describe.configure({ mode: "default" });

let server: ChildProcess;
let origin: string;
let data: string;
let pagesPort: number;
async function start() {
  server = spawn("npx", ["next", "dev", "--hostname", "127.0.0.1"], {
    cwd: join(import.meta.dirname, "../.."),
    stdio: "ignore",
    detached: true,
    env: {
      ...process.env,
      ...noServices,
      NODE_ENV: "development",
      NEXT_DIST_DIR: ".next-test",
      FAKE_AI: "1",
      PORT: new URL(origin).port,
      LEARNBETTER_DEV_DATA: data,
      INTERACTIVE_PORT: String(pagesPort),
    },
  });
  await whenReady(origin, server);
}
const stop = async () => {
  const gone = new Promise((r) => server.once("exit", r));
  process.kill(-server.pid!, "SIGTERM");
  await gone;
};
test.beforeAll(async () => {
  data = mkdtempSync(join(tmpdir(), "learnbetter-dev-"));
  origin = "http://localhost:" + (await freePort());
  pagesPort = await freePort();
  await start();
});
test.afterAll(async () => {
  await stop();
  rmSync(data, { recursive: true, force: true });
});

test("no test server has a key for the speech service", async ({ site }) => {
  // Only Terminal and .env.local could give them one; see noServices.
  for (const at of [origin, site.origin]) {
    const page = await fetch(at, { headers: { cookie: "__Secure-neon-auth.session_token=test" } });
    expect(page.headers.get("content-security-policy"), at).toContain("connect-src 'self'");
    expect(page.headers.get("content-security-policy"), at).not.toContain("elevenlabs");
  }
});

test("a chat is answered, listed and still there after a reload and a restart", async ({ browser }) => {
  test.setTimeout(120_000);
  // next dev compiles each route on first use, and again after the restart.
  const page = await browser.newPage();
  page.setDefaultTimeout(30_000);
  const ui = controls(page);
  await page.goto(origin, { timeout: 30_000 });
  await ui.message.fill("Hello there");
  await ui.send.click();
  await ui.replies.getByText("Claude isn't connected in local dev").waitFor();
  await expect(page).toHaveURL(/\/c\/c_\w{12}$/);
  await ui.nav.getByRole("link", { name: "Hello there" }).first().waitFor();
  await page.reload();
  await ui.sent.getByText("Hello there").waitFor();
  await ui.replies.getByText("Claude isn't connected in local dev").waitFor();
  const chat = page.url();
  // A note goes through the real routes and storage too.
  await ui.nav.getByRole("button", { name: "New note" }).click();
  await ui.noteTitle.fill("Kept");
  // The page says nothing while all is well.
  const kept = page.waitForResponse(async (r) => r.url().endsWith("/v2/notes/save") && (r.request().postDataJSON().text ?? "") === "Words to keep" && r.ok(), { timeout: 60_000 });
  await ui.noteText.fill("Words to keep");
  await kept;
  const note = page.url();
  await page.reload();
  await expect(ui.noteText).toHaveText("Words to keep", { timeout: 30_000 });
  expect(page.url()).toBe(note);
  await page.close();
  await stop();
  await start();
  const later = await browser.newPage();
  later.setDefaultTimeout(30_000);
  await later.goto(chat, { timeout: 30_000 });
  await controls(later).replies.getByText("Claude isn't connected in local dev").waitFor();
  await later.close();
});

test("an interactive page is built, checked, repaired, shown and changed", async ({ browser }) => {
  test.setTimeout(150_000);
  const page = await browser.newPage();
  page.setDefaultTimeout(60_000);
  const ui = controls(page);
  await page.goto(origin);
  await ui.message.fill("Show me an interactive page, broken at first");
  await ui.send.click();
  await page.getByText("Trying it out…").waitFor();
  const card = page.getByRole("figure", { name: "Herd immunity" });
  await (await reach(page)).getByRole("button", { name: "Play" }).click();
  // Only the repaired page counts them.
  await expect(card.frameLocator("iframe").locator("#count")).toHaveText(/^[2-4]\d\d of 400 infected$/);
  await expect(ui.replies.getByText("Why does it stop?")).toBeVisible();
  await ui.message.fill("Make the interactive page slower");
  await ui.send.click();
  const second = card.nth(1).frameLocator("iframe");
  await second.getByText("Infected (slower)").waitFor();
  // The first message keeps its version, also after a reload.
  await page.reload();
  await card.nth(1).scrollIntoViewIfNeeded();
  await second.getByText("Infected (slower)").waitFor();
  await card.first().scrollIntoViewIfNeeded();
  await expect(card.first().frameLocator("iframe").getByText("Infected", { exact: true })).toBeVisible();
  await page.close();
});

test("a diagram is drawn by the stand-in, used, and changed state reaches the server", async ({ browser }) => {
  const page = await browser.newPage();
  page.setDefaultTimeout(60_000);
  const ui = controls(page);
  await page.goto(origin);
  await ui.message.fill("Show me a diagram");
  await ui.send.click();
  const peg = page.getByRole("slider", { name: "Move Peg" });
  await peg.press("End");
  await ui.replies.getByText("Try it, and tell me what you saw.").waitFor();
  await ui.message.fill("It got shorter");
  await ui.send.click();
  await ui.replies.getByText("Claude isn't connected in local dev").waitFor();
  await page.reload();
  await expect(page.getByRole("figure", { name: "A wire from a mast to a peg" })).toBeVisible();
  await page.close();
});

test("a sketch and a flow are drawn by the stand-in on the server, and are there after a reload", async ({ browser }) => {
  const page = await browser.newPage();
  page.setDefaultTimeout(60_000);
  const ui = controls(page);
  await page.goto(origin);
  const shown = page.locator(".sk-sheet canvas");
  for (const [n, said] of [[1, "Show me a sketch"], [2, "Show me a sketch of the lanes"]] as const) {
    await ui.message.fill(said);
    await ui.send.click();
    await expect(shown).toHaveCount(n);
    await expect(ui.stop).toHaveCount(0);
  }
  await page.reload();
  await expect(page.getByRole("figure", { name: /^An order going from the customer/ })).toBeVisible();
  await page.close();
});

test("the drawing lab shows what the teacher drew, tries a style on it and says what is wrong with a source", async ({ browser }) => {
  test.setTimeout(150_000);
  const page = await browser.newPage();
  page.setDefaultTimeout(60_000);
  const thrown: string[] = [];
  page.on("pageerror", (e) => thrown.push(e.message));
  const ui = controls(page);
  await page.goto(origin);
  await ui.message.fill("Show me a sketch of the lanes");
  await ui.send.click();
  await expect(page.locator(".sk-sheet canvas")).toHaveCount(1);
  await expect(ui.stop).toHaveCount(0);

  await page.goto(origin + "/lab");
  await expect(page).toHaveURL(origin + "/lab/chats");
  const list = page.getByRole("navigation", { name: "Drawings" });
  await list.getByRole("link", { name: /^An order going from the customer/ }).first().click();
  await expect(page).toHaveURL(/\/lab\/chats\/s_\w+$/);
  const drawing = page.getByRole("region", { name: "On a computer" }).getByRole("figure");
  await expect(drawing).toBeVisible();
  // A style is only tried here until it is kept, which this test must not do: that writes into the project.
  const height = async () => (await drawing.boundingBox())!.height;
  const usual = await height();
  const words = page.getByRole("region", { name: "Box diagrams" }).getByRole("slider", { name: "Words", exact: true });
  await words.fill("26");
  await expect(page.getByText("1 change only seen here")).toBeVisible();
  await expect.poll(height).toBeGreaterThan(usual);
  await page.reload();
  await expect(words).toHaveValue("26");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(height).toBe(usual);

  await page.getByRole("tab", { name: "Source" }).click();
  const source = page.getByRole("textbox", { name: "What the teacher wrote" });
  await expect(source).toHaveValue(/^swimlane LR/);
  await source.fill("circle (0, 0) 2\nscribble (1, 2)");
  await expect(page.getByRole("status").getByText("“scribble” isn’t something to draw")).toBeVisible();
  await page.getByRole("button", { name: "Put back" }).click();
  await expect(drawing).toBeVisible();

  // The examples that come with it, with what is wrong with them.
  await list.getByRole("link", { name: "Parabola" }).click();
  await page.getByRole("tab", { name: "To look at 1" }).click();
  await page.getByRole("tabpanel").getByRole("button", { name: "“(1, 0)” phone" }).click();
  await expect(page.getByRole("radio", { name: "Phone" })).toBeChecked();
  await expect(page.locator("[data-looked]")).toBeInViewport();
  await page.getByRole("textbox", { name: "What you see" }).fill("Too close to the curve");
  await expect(list.getByRole("link", { name: "Parabola" }).getByLabel("Has a note")).toBeVisible();
  // The place it is about stays marked.
  await expect(page.locator("[data-looked]")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: "What you see" })).toBeHidden();
  await page.getByRole("tab", { name: "To look at 1" }).click();
  await expect(page.getByRole("textbox", { name: "What you see" })).toHaveValue("Too close to the curve");

  await list.getByRole("link", { name: "Instructions" }).click();
  await page.getByText("Teaching", { exact: true }).click();
  await expect(page.getByRole("main")).toContainText("words in all");
  await list.getByRole("link", { name: "Interactive diagrams 5" }).click();
  await expect(page.getByRole("main").getByRole("article")).toHaveCount(5);
  expect(thrown).toEqual([]);
  await page.close();
});
