import { gunzipSync, gzipSync } from "node:zlib";
import type { Locator, Page } from "@playwright/test";
import { checkDrawing } from "@/lib/server/drawings";
import { seed } from "../support/account";
import { at, expect, go, noOverflow, test } from "../support/app";
import { block, drawing } from "../support/draw";
import { trigonometry } from "../support/pathway";
import { square } from "../support/png";
import { ask, pendulum } from "../support/questions";
import { voice } from "../support/controls";
import { say } from "../support/speech";

// The app being replaced has no pad.
test.skip(process.env.TEST_APP === "old");
// The editor is large, and drawing goes at a person's pace.
test.describe.configure({ timeout: 90_000 });

const primes = { at: "/c/c_PrimeSeed001" };

/** Everything the page asks for, to see that nothing leaves our origin. */
function requests(page: Page) {
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  return urls;
}
const elsewhere = (urls: string[], page: Page) =>
  urls.filter((u) => /^https?:/.test(u) && new URL(u).origin !== new URL(page.url()).origin);
/** The marks of a sent drawing. */
const marks = (sent: any) => JSON.parse(gunzipSync(Buffer.from(sent.scene, "base64")).toString());
const width = async (l: Locator) => Math.round((await l.boundingBox())!.width);

/** The commonest colour of a picture or canvas (its paper) and the one furthest from it (its ink). */
const look = (l: Pick<Locator, "evaluate">) =>
  l.evaluate((el: HTMLImageElement | HTMLCanvasElement) => {
    const canvas = document.createElement("canvas");
    canvas.width = el instanceof HTMLImageElement ? el.naturalWidth : el.width;
    canvas.height = el instanceof HTMLImageElement ? el.naturalHeight : el.height;
    if (!canvas.width) return {};
    const context = canvas.getContext("2d")!;
    context.drawImage(el, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const seen = new Map<string, number>();
    for (let i = 0; i < data.length; i += 4) {
      const color = data[i + 3] ? [data[i], data[i + 1], data[i + 2]].map((v) => v.toString(16).padStart(2, "0")).join("") : "none";
      seen.set(color, (seen.get(color) ?? 0) + 1);
    }
    const [[paper], ...rest] = [...seen].sort((a, b) => b[1] - a[1]);
    return { paper, ink: rest[0]?.[0] };
  });
const shows = (l: Pick<Locator, "evaluate">, paper: string, ink: string) => expect.poll(() => look(l)).toEqual({ paper, ink });
const inkOf = (page: Page) => page.getByRole("region", { name: "Drawing", exact: true }).locator("canvas.static");

test("draw beside the chat, see what goes, send it, and open it large", async ({ open }) => {
  const { page, ui, db } = await open();
  const urls = requests(page);
  const pad = drawing(page);
  await pad.ready();
  await pad.block();
  await pad.stroke([[0.35, 0.5], [0.12, 0.5], [0.15, 0.47]]);
  await expect(pad.going).toBeVisible();
  // The chat stays usable beside it.
  await ui.message.fill("Is this right?");
  await pad.going.getByRole("button", { name: "View your drawing" }).click();
  await expect(pad.viewer.locator("img")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await ui.send.click();
  await pad.sent.waitFor();
  await expect(pad.going).toHaveCount(0);
  await expect(pad.surface.getByText("Sent. Undo brings it back.")).toBeVisible();

  await expect.poll(() => db.turns.length).toBe(1);
  const { text, drawing: sent } = db.turns[0];
  expect(text).toBe("Is this right?");
  expect(sent.images.length).toBe(1);
  expect(Object.keys(sent.images[0])).toEqual(["data"]);
  // The server's own check accepts what the browser made.
  expect(checkDrawing(sent)!.images.every((i) => Math.max(i.w, i.h) <= 1568)).toBe(true);
  expect(marks(sent).length).toBe(3);

  // The same from the server, after a reload.
  await expect.poll(() => db.chats.length).toBe(3);
  await at(page, /^\/c\//);
  await page.reload();
  await expect(pad.sent.locator("img")).toBeVisible();
  await expect(pad.going).toHaveCount(0);
  await pad.sent.click();
  await pad.viewer.getByRole("button", { name: "Continue from this drawing" }).click();
  await expect(pad.going).toBeVisible();
  await expect(pad.hint).toHaveCount(0);
  expect(elsewhere(urls, page)).toEqual([]);
});

test("nothing drawn since the last send means nothing is sent, and Undo brings the last drawing back", async ({ open }) => {
  const { page, ui, db } = await open(primes);
  const pad = drawing(page);
  await pad.ready();
  await pad.block();
  await ui.message.fill("One");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(1);
  await expect(ui.sent.getByText("One")).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached" });
  await ui.message.fill("Two");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(2);
  expect(db.turns[1].drawing).toBeUndefined();
  await page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached" });
  await pad.tool("Undo").click();
  await expect(pad.going).toBeVisible();
  await ui.message.fill("Three");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(3);
  expect(marks(db.turns[2].drawing).length).toBe(2);
});

test("what is drawn can be left out, and stays on the pad", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, speech: "none" });
  const pad = drawing(page);
  await pad.ready();
  await pad.block();
  await pad.going.getByRole("button", { name: "Leave out drawing" }).click();
  await expect(pad.going.getByText("Not sent")).toBeVisible();
  await expect(ui.send).toBeDisabled();
  await page.reload();
  await expect(pad.going.getByText("Not sent"), "it is remembered").toBeVisible();
  await ui.message.fill("Just words");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(1);
  expect(db.turns[0].drawing).toBeUndefined();
  await page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached" });
  await pad.going.getByRole("button", { name: "Include drawing" }).click();
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(2);
  expect(marks(db.turns[1].drawing).length).toBe(2);
});

// The panel ---------------------------------------------------------------------
test("it is open by default, comes after the chat, and leaves the focus and the page alone", async ({ open }) => {
  const { page, ui, db } = await open(primes);
  const urls = requests(page);
  // The editor's own files are held back until the chat has been looked at.
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  let holding = 0;
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    const response = await route.fetch();
    if ((await response.text()).includes("excalidraw__canvas")) {
      holding++;
      await held;
    }
    await route.fulfill({ response });
  });
  await page.reload();
  const pad = drawing(page);
  await pad.surface.waitFor();
  await ui.message.click();
  await page.keyboard.type("Typed ");
  const before = await page.getByRole("log").boundingBox();
  expect(urls.filter((u) => u.includes("/excalidraw/")), "no fonts it doesn't need").toEqual([]);
  await expect.poll(() => holding).toBeGreaterThan(0);
  release();
  await pad.ready();
  await expect(ui.message, "loading takes no focus").toBeFocused();
  await page.keyboard.type("throughout");
  await expect(ui.message).toHaveValue("Typed throughout");
  expect(await page.getByRole("log").boundingBox(), "loading moves nothing").toEqual(before);
  // Text typed on the canvas goes along as text.
  const box = (await pad.canvas.boundingBox())!;
  await pad.tool("Text").click();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.type("Friction = mg sin θ");
  await ui.message.fill("");
  await ui.send.click();
  await expect.poll(() => db.turns.at(-1)?.drawing.text).toBe("Friction = mg sin θ");
  expect(db.turns.at(-1).text).toBe("");
  expect(elsewhere(urls, page)).toEqual([]);
});

test("closing it and its width are remembered for the account", async ({ open }) => {
  const { page } = await open({ ...primes, width: 1440 });
  const pad = drawing(page);
  await pad.ready();
  const edge = page.getByRole("separator", { name: "Width of the drawing" });
  const first = await width(pad.surface);
  const { x, y, height, width: thick } = (await edge.boundingBox())!;
  await page.mouse.move(x + thick / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x - 60, y + height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => width(pad.surface)).toBeGreaterThan(first + 50);
  await edge.focus();
  const dragged = await width(pad.surface);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => width(pad.surface)).toBe(dragged - 24);
  // The canvas follows, and the chat keeps enough room.
  await expect.poll(() => width(pad.canvas)).toBe(await width(pad.surface) - 1);
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowLeft");
  const most = Number(await edge.getAttribute("aria-valuemax"));
  await expect.poll(() => width(pad.surface)).toBe(most);
  expect(await width(page.getByRole("log"))).toBeGreaterThanOrEqual(420);
  const wide = await width(pad.surface);
  await page.reload();
  await pad.ready();
  expect(await width(pad.surface)).toBe(wide);
  await edge.dblclick();
  await expect.poll(() => width(pad.surface)).toBe(first);

  await pad.opener.click();
  await expect(pad.surface).toHaveCount(0);
  await expect(pad.opener).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  await page.getByRole("log").waitFor();
  await go(page, "/");
  await expect(pad.opener).toBeVisible();
  await expect(pad.surface).toHaveCount(0);
  await pad.open();
  await page.reload();
  await pad.ready();
});

test("without room for both it starts closed, and covers the chat", async ({ open }) => {
  const { page, ui } = await open({ ...primes, width: 1000 });
  const pad = drawing(page);
  await expect(pad.opener).toBeVisible();
  await expect(pad.surface).toHaveCount(0);
  await pad.open();
  await pad.block();
  await expect(pad.surface.getByText("Goes with what you send next.")).toBeVisible();
  await pad.surface.getByRole("button", { name: "Done" }).click();
  await expect(pad.surface).toHaveCount(0);
  await expect(pad.opener).toBeFocused();
  await expect(pad.going).toBeVisible();
  // It is beside the chat again when there is room.
  await page.setViewportSize({ width: 1440, height: 860 });
  await expect(pad.canvas).toBeVisible();
  await ui.message.click({ trial: true });
});

test("a failed load says so and can be tried again", async ({ open }) => {
  const { page, ui } = await open({ phone: true, allowErrors: [/Failed to load|ERR_FAILED|chunk|Loading/i] });
  const pad = drawing(page);
  await ui.message.waitFor();
  await page.waitForLoadState("networkidle");
  await page.route(/\/_next\/static\//, (route) => route.abort());
  await pad.opener.click();
  await page.getByText("Drawing didn’t load.").waitFor();
  await page.unroute(/\/_next\/static\//);
  await page.getByRole("button", { name: "Try again" }).click();
  const reload = page.getByRole("button", { name: "Reload the page" });
  await expect(pad.canvas.or(reload)).toBeVisible();
  if (await reload.isVisible()) {
    await reload.click();
    await pad.open();
  }
});

// The controls ------------------------------------------------------------------
test("the tools draw what they say, and the menu clears it all", async ({ open }) => {
  const { page, ui, db } = await open(primes);
  const pad = drawing(page);
  await pad.ready();
  await expect(pad.tool("Pen")).toHaveAttribute("aria-pressed", "true");
  await pad.stroke([[0.1, 0.1], [0.3, 0.1]]);
  await pad.tool("Colour and width").click();
  await page.getByRole("button", { name: "Red", exact: true }).click();
  await page.keyboard.press("Escape");
  await pad.tool("Arrow").click();
  await pad.stroke([[0.1, 0.3], [0.5, 0.3]]);
  await pad.tool("Shapes").click();
  await page.getByRole("menuitem", { name: "Ellipse" }).click();
  await pad.stroke([[0.1, 0.5], [0.3, 0.6]]);
  // The new shape is selected.
  await pad.tool("Duplicate").click();
  await pad.tool("Delete").click();
  await pad.tool("Eraser").click();
  await pad.stroke([[0.2, 0.05], [0.2, 0.15]]);
  await pad.tool("Pen").click();
  await ui.message.fill("Look");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(1);
  expect(marks(db.turns[0].drawing).map((m: any) => [m.type, m.strokeColor])).toEqual([["arrow", "$red"], ["ellipse", "$red"]]);
  await page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached" });
  await pad.stroke([[0.1, 0.1], [0.3, 0.1]]);
  await expect(pad.going).toBeVisible();
  await pad.tool("More").click();
  await page.getByRole("menuitem", { name: /^Clear/ }).click();
  await expect(pad.going).toHaveCount(0);
  await pad.tool("Undo").click();
  await expect(pad.going).toBeVisible();
});

test("shapes and text look drawn by hand", async ({ open }) => {
  const { page, ui, db } = await open(primes);
  const pad = drawing(page);
  await pad.ready();
  await pad.tool("Arrow").click();
  await pad.stroke([[0.1, 0.3], [0.5, 0.3]]);
  await pad.tool("Text").click();
  const box = (await pad.canvas.boundingBox())!;
  await page.mouse.click(box.x + 60, box.y + 60);
  const typing = pad.surface.locator("textarea");
  await typing.pressSequentially("sin θ");
  expect(await typing.evaluate((el) => getComputedStyle(el).fontFamily), "Greek comes from the site's font").toMatch(/^"?Excalifont"?, "?Inter Variable"?/);
  expect(await page.evaluate(() => [...document.fonts].some((f) => f.family.includes("Excalifont") && f.status === "loaded"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(pad.going).toBeVisible();
  await ui.message.fill("Look");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(1);
  const [arrow, word] = marks(db.turns[0].drawing);
  expect([arrow.type, arrow.roughness]).toEqual(["arrow", 1]);
  expect([word.text, word.fontFamily]).toEqual(["sin θ", 5]);
});

test("nothing of the engine's own interface comes up", async ({ open }) => {
  const { page } = await open();
  const pad = drawing(page);
  await pad.ready();
  await pad.block();
  const before = await pad.surface.getByRole("button").count();
  for (const key of ["Shift+?", "0", "9", "Control+Shift+E", "Control+s", "Control+k", "Alt+r", "Alt+z"]) await page.keyboard.press(key);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(pad.surface.getByRole("button")).toHaveCount(before);
  expect(await page.locator("body").evaluate((el) => /thinkpad|excalidraw/i.test(el.innerText + [...el.querySelectorAll("[aria-label], [title]")].map((e) => e.getAttribute("aria-label") + " " + e.getAttribute("title"))))).toBe(false);
});

// Questions ---------------------------------------------------------------------
test("a question invites a drawing, and a drawing alone answers it", async ({ open }) => {
  const { page, db, form, submit, slider, summary } = await ask(open, block);
  const pad = drawing(page);
  await expect(form.getByText("A drawing would help here.")).toBeVisible();
  await pad.ready();
  await expect(form, "the question stays in view").toBeVisible();
  await pad.block();
  await expect(form.getByRole("group", { name: "Your drawing" })).toBeVisible();
  // Its last marks go too, however soon it is sent.
  await pad.stroke([[0.2, 0.3], [0.3, 0.3]]);
  await expect(submit).toHaveAttribute("aria-disabled", "true");
  await submit.click({ force: true });
  await expect(form.getByText("Set how sure you are first.")).toBeVisible();
  await slider.fill("60");
  await submit.click();
  await expect(summary.getByRole("button", { name: /^Open your drawing/ })).toBeVisible();
  await expect.poll(() => db.turns.length).toBe(1);
  const { answer, drawing: sent } = db.turns.at(-1);
  expect(answer).toEqual({ questionId: block.id, confidence: 60 });
  expect(marks(sent).length).toBe(3);
  await expect(summary.getByText("Your answer")).toHaveCount(0);
  await page.reload();
  await expect(summary.getByRole("button", { name: /^Open your drawing/ })).toBeVisible();
});

test("a drawing goes with a choice, and comes back when the answer is refused", async ({ open }) => {
  const { page, ui, db, form, submit, slider } = await ask(open, pendulum);
  const pad = drawing(page);
  await expect(form.getByText("A drawing would help here.")).toHaveCount(0);
  await ui.option("It doubles").click();
  await pad.ready();
  await pad.block();
  await expect(pad.going).toBeVisible();
  await slider.fill("60");
  db.answerMode = "limit";
  await submit.click();
  await page.getByText("The monthly AI budget is used up.").waitFor();
  await expect(form.getByRole("group", { name: "Your drawing" })).toBeVisible();
  await submit.click();
  await expect.poll(() => db.turns.length).toBe(2);
  expect(db.turns[1]).toMatchObject({ answer: { choice: 1 }, drawing: { images: [{}] } });
});

test("one pad serves the question and the message: whichever is sent first takes the drawing", async ({ open }) => {
  const { page, ui, db, form } = await ask(open, block);
  const pad = drawing(page);
  await pad.ready();
  await pad.block();
  await expect(form.getByRole("group", { name: "Your drawing" })).toBeVisible();
  await ui.message.fill("I drew it instead");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(1);
  expect(db.turns[0]).toMatchObject({ text: "I drew it instead", drawing: { images: [{}] } });
  await expect(pad.going).toHaveCount(0);
});

// Keeping it ----------------------------------------------------------------------
test("a drawing stays through closing, other chats and a reload", async ({ open }) => {
  const { page, ui, db } = await open(primes);
  const pad = drawing(page);
  await pad.ready();
  await pad.block();
  await pad.opener.click();
  await expect(pad.surface).toHaveCount(0);
  await expect(pad.going).toBeVisible();
  await expect(pad.opener).toBeFocused();
  await go(page, "/");
  await expect(pad.going).toHaveCount(0);
  await go(page, "/c/c_PrimeSeed001");
  // A picture that comes up while the page goes is refused by the browser, with an error.
  await expect(pad.going.locator("img")).toBeVisible();
  await page.reload();
  await expect(pad.going).toBeVisible();
  await pad.opener.click();
  await pad.canvas.waitFor();
  await expect(pad.hint).toHaveCount(0);
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(1);
  await expect(pad.going).toHaveCount(0);
  await expect(pad.sent.locator("img")).toBeVisible();
  await page.reload();
  await pad.sent.waitFor();
  await expect(pad.going).toHaveCount(0);
});

test("a drawing sent while a new chat starts belongs to that chat, and a failed send gives it back", async ({ open }) => {
  const { page, ui, db } = await open();
  const pad = drawing(page);
  await pad.ready();
  await pad.block();
  await ui.message.fill("fail please");
  await ui.send.click();
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => db.turns.length).toBe(2);
  expect(db.turns[1].drawing.images.length).toBe(1);
});

test("opening a pathway's map leaves the pad alone", async ({ open }) => {
  const { page } = await open(trigonometry());
  const pad = drawing(page);
  await pad.ready();
  await pad.block();
  await page.getByRole("button", { name: /^Open the map of Trigonometry/ }).click();
  const map = page.getByRole("dialog", { name: "Map of Trigonometry" });
  await map.waitFor();
  await page.keyboard.press("Escape");
  await expect(map).toHaveCount(0);
  await expect(pad.surface).toBeVisible();
  await expect(pad.going).toBeVisible();
});

// Older drawings --------------------------------------------------------------------
/** Elements as Excalidraw's package stored them, colours and fonts of the time included. */
const older = (color = "#e03131") => [
  { id: "line", type: "freedraw", x: 0, y: 0, width: 200, height: 80, angle: 0, strokeColor: color, backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, seed: 1, version: 5, versionNonce: 5, isDeleted: false, groupIds: [], frameId: null, roundness: null, boundElements: [], updated: 1, link: null, locked: false, index: "a0", points: [[0, 0], [100, 80], [200, 0]], pressures: [], simulatePressure: true, lastCommittedPoint: null },
  { id: "word", type: "text", x: 0, y: 100, width: 80, height: 25, angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, seed: 2, version: 5, versionNonce: 6, isDeleted: false, groupIds: [], frameId: null, roundness: null, boundElements: [], updated: 1, link: null, locked: false, index: "a1", text: "friction", originalText: "friction", fontSize: 20, fontFamily: 5, textAlign: "left", verticalAlign: "top", containerId: null, autoResize: true, lineHeight: 1.25 },
];
const data = (picture: Buffer) => picture.toString("base64");

test("unsent drawings of older versions open on the chat's pad, also one started on a question", async ({ open }) => {
  const { page, ui, db } = await open(primes);
  const shot = (color: string) => ({ src: "data:image/png;base64," + data(square(color)), w: 200, h: 200, at: 1 });
  const draft = { saved: { scene: older() }, work: { shots: [shot("#1971c2"), shot("#e03131")], text: "friction" } };
  await page.evaluate(async (draft) => {
    const name = (await indexedDB.databases()).map((d) => d.name!).find((n) => n.endsWith("thinkpad"))!;
    const db = await new Promise<IDBDatabase>((r) => (indexedDB.open(name).onsuccess = (e: any) => r(e.target.result)));
    const drafts = db.transaction("drafts", "readwrite").objectStore("drafts");
    drafts.put(draft, "c_PrimeSeed001/message");
    await new Promise((r) => (drafts.put(draft, "c_Graphs000001/q_Older00001").onsuccess = r));
    db.close();
  }, draft);
  await page.reload();
  const pad = drawing(page);
  await pad.canvas.waitFor();
  await expect(pad.going).toBeVisible();
  await expect(pad.hint).toHaveCount(0);
  await pad.stroke([[0.1, 0.1], [0.3, 0.1]]);
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(1);
  const sent = db.turns[0].drawing;
  expect(sent.text).toBe("friction");
  expect(sent.images.length).toBe(1);
  expect(marks(sent).map((m: any) => m.strokeColor)).toEqual(["$red", "$ink", "$ink"]);
  const other = db.chats.find((c: any) => c.id !== "c_PrimeSeed001").id;
  await page.evaluate(async (key) => {
    const name = (await indexedDB.databases()).map((d) => d.name!).find((n) => n.endsWith("thinkpad"))!;
    const db = await new Promise<IDBDatabase>((r) => (indexedDB.open(name).onsuccess = (e: any) => r(e.target.result)));
    const drafts = db.transaction("drafts", "readwrite").objectStore("drafts");
    const old = await new Promise((r) => (drafts.get("c_Graphs000001/q_Older00001").onsuccess = (e: any) => r(e.target.result)));
    await new Promise((r) => (drafts.put(old, key + "/q_Older00001").onsuccess = r));
    db.close();
  }, other);
  await go(page, "/c/" + other);
  await expect(pad.going).toBeVisible();
});

/** A chat whose drawing was sent with an earlier version, in the colours of the time. */
function stored() {
  const db: any = seed();
  db.drawings = {
    d_Older: {
      images: [{ data: data(square("#1971c2")) }, { data: data(square("#e03131")) }],
      scene: gzipSync(JSON.stringify(older())).toString("base64"),
    },
  };
  const user = db.chats.find((c: any) => c.id === "c_PrimeSeed001").messages.find((m: any) => m.role === "user");
  user.drawing = { id: "d_Older", images: [{ w: 200, h: 200, at: 4, change: "erased" }, { w: 200, h: 200, at: 9 }], text: "friction", scene: true };
  return { ...primes, db };
}

test("a stored chat with several pictures shows the finished one, in the colours of the theme", async ({ open }) => {
  const { page, ui, db } = await open({ ...stored(), theme: "system", scale: 1 });
  await page.emulateMedia({ colorScheme: "dark" });
  const pad = drawing(page);
  await expect(pad.sent.locator("img")).toHaveCount(1);
  // The surface of a message, and the red of the palette on it.
  await shows(pad.sent.locator("img"), "2e2e2e", "ff7b72");
  await pad.sent.click();
  await expect(pad.viewer.locator("img")).toHaveCount(1);
  await shows(pad.viewer.locator("img"), "262626", "ff7b72");
  await page.emulateMedia({ colorScheme: "light" });
  await shows(pad.viewer.locator("img"), "ffffff", "c62828");
  await page.keyboard.press("Escape");
  await shows(pad.sent.locator("img"), "f0f0ef", "c62828");
  await pad.sent.click();
  await pad.viewer.getByRole("button", { name: "Continue from this drawing" }).click();
  await expect(pad.going).toBeVisible();
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(1);
  expect(db.turns[0].drawing.images.length).toBe(1);
  expect(marks(db.turns[0].drawing).map((m: any) => m.strokeColor)).toEqual(["$red", "$ink"]);
});

test("the canvas and what was drawn follow the theme, and what is sent stays dark on white", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, theme: "system" });
  await page.emulateMedia({ colorScheme: "dark" });
  const pad = drawing(page);
  await pad.ready();
  await pad.stroke([[0.2, 0.5], [0.8, 0.5]]);
  await shows(inkOf(page), "none", "e6e6e6");
  const thumbnail = pad.going.locator("img");
  await expect.poll(async () => (await look(thumbnail)).paper).toBe("262626");
  await page.emulateMedia({ colorScheme: "light" });
  await shows(inkOf(page), "none", "1d1d1f");
  await expect.poll(async () => (await look(thumbnail)).paper).toBe("ffffff");
  await page.emulateMedia({ colorScheme: "dark" });
  await shows(inkOf(page), "none", "e6e6e6");
  await ui.send.click();
  await shows(pad.sent.locator("img"), "2e2e2e", "e6e6e6");
  await expect.poll(() => db.turns.length).toBe(1);
  const sent = await page.evaluateHandle((data) => {
    const img = new Image();
    img.src = "data:image/png;base64," + data;
    return img.decode().then(() => img);
  }, db.turns[0].drawing.images[0].data);
  await shows(sent.asElement() as any, "ffffff", "1d1d1f");
  expect(marks(db.turns[0].drawing)[0].strokeColor).toBe("$ink");
});

test("a new accent colour is taken by what was drawn in the old one", async ({ open }) => {
  const { page, ui } = await open({ ...primes, theme: "dark" });
  const pad = drawing(page);
  await pad.ready();
  await pad.tool("Colour and width").click();
  await page.getByRole("button", { name: "Accent", exact: true }).click();
  await page.keyboard.press("Escape");
  await pad.stroke([[0.2, 0.5], [0.8, 0.5]]);
  await shows(inkOf(page), "none", "339cff");
  await ui.send.click();
  await shows(pad.sent.locator("img"), "2e2e2e", "339cff");
  await pad.stroke([[0.2, 0.5], [0.8, 0.5]]);
  await go(page, "/settings/appearance");
  await page.getByRole("radio", { name: "Rose" }).click();
  await go(page, "/c/c_PrimeSeed001");
  await shows(inkOf(page), "none", "f27aa0");
  await shows(pad.sent.locator("img"), "2e2e2e", "f27aa0");
});

// Voice and touch -------------------------------------------------------------------
for (const phone of [false, true])
  test(`dictation goes on while drawing, and can be finished there, on a ${phone ? "phone" : "desktop"}`, async ({ open }) => {
    const { page, form, submit, slider, db } = await ask(open, block, { phone, speech: "ok" });
    const pad = drawing(page, { touch: phone });
    if (!phone) await pad.ready();
    await form.getByRole("button", { name: "Dictate" }).click();
    await expect(voice(page).finish).toBeVisible();
    if (phone) await pad.open(form.getByRole("button", { name: "Draw", exact: true }));
    await pad.block();
    await say(page, "friction has to point up the slope");
    await pad.stroke([[0.35, 0.5], [0.12, 0.5]]);
    // On a phone the pad covers the card, so it has a button of its own.
    await (phone ? pad.surface : page).getByRole("button", { name: "Finish dictation" }).last().click();
    if (phone) await pad.surface.getByRole("button", { name: "Done" }).click();
    await expect(form.getByRole("textbox")).toHaveValue("friction has to point up the slope");
    await slider.fill("60");
    await submit.click();
    await expect.poll(() => db.turns.at(-1)?.answer).toMatchObject({ dictated: true });
    expect(marks(db.turns.at(-1).drawing).length).toBe(3);
  });

test("on a phone marks are under the finger once the pad has slid in", async ({ open }) => {
  const { page } = await open({ phone: true, scale: 1 });
  const pad = drawing(page, { touch: true });
  // Again with the editor loaded: it starts while the pad is still moving.
  for (let i = 0; i < 2; i++) {
    await pad.open();
    if (!i) await pad.surface.getByRole("button", { name: "Done" }).click();
  }
  await pad.stroke([[0.2, 0.5], [0.8, 0.5]]);
  const middle = () =>
    inkOf(page).evaluate((el: HTMLCanvasElement) => {
      const { data } = el.getContext("2d")!.getImageData(0, 0, el.width, el.height);
      const rows: number[] = [];
      for (let i = 3; i < data.length; i += 4) if (data[i] > 200) rows.push(Math.floor(i / 4 / el.width));
      return rows.length ? Math.abs(rows.reduce((a, b) => a + b) / rows.length / el.height - 0.5) * el.clientHeight : 99;
    });
  await expect.poll(middle).toBeLessThan(2);
});

for (const size of [390, 320])
  test(`on a ${size} px phone it covers the chat, keeps the question and takes touch`, async ({ open }) => {
    const { page, form, submit, slider, db } = await ask(open, block, { phone: true, width: size, height: size === 390 ? 844 : 568 });
    const pad = drawing(page, { touch: true });
    await expect(pad.surface, "it starts closed").toHaveCount(0);
    await pad.open(form.getByRole("button", { name: "Draw", exact: true }));
    await expect(pad.surface.getByText("A block slides")).toBeVisible();
    await expect(page.getByRole("button", { name: "Open menu" }), "the app's header isn't covered").toBeVisible();
    await pad.block();
    await expect(pad.surface.getByText("Goes with what you send next.")).toBeVisible();
    await noOverflow(page);
    expect(await page.evaluate(() => [scrollX, scrollY]), "drawing scrolls nothing").toEqual([0, 0]);
    await pad.surface.getByRole("button", { name: "Show the whole question" }).click();
    await pad.surface.getByRole("button", { name: "Done" }).click();
    await expect(form.getByRole("group", { name: "Your drawing" })).toBeVisible();
    await noOverflow(page);
    await slider.fill("60");
    await submit.click();
    await expect.poll(() => db.turns.at(-1)?.drawing.images.length).toBe(1);
  });
