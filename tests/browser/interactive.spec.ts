// Interactive pages in the app. That a page is built, checked and repaired for
// real is in dev-server.spec.ts; what a hostile one can do in
// interactive-sandbox.spec.ts.
import type { Page } from "@playwright/test";
import { expect, noOverflow, stream, test } from "../support/app";
import { herd } from "../../lib/server/interactive/demo";
import { addPage, answers, chatId, frameOf, pageRoutes, reach, tabTo, withPages } from "../support/interactive";
import { page as make } from "../support/interactive-pages";
import { seed } from "../support/account";
import { thinkpad } from "../support/thinkpad";

declare const kit: any;
test.skip(process.env.TEST_APP === "old", "Interactive pages are the Next app's.");
const id = "i_000000000001";
const seeded = (title: string, script: string, body?: string) => withPages({ title, html: make(script, body) });

test("a page appears where the reply puts it, and doesn't reload as the text goes on", async ({ open }) => {
  const db: any = seed();
  addPage(db, id, 1, herd, "Herd immunity");
  const { page, ui } = await open({ db, live: true, routes: pageRoutes });
  await ui.message.fill("Teach me herd immunity");
  await ui.send.click();
  const tell = (state: string, more = {}) => stream(page, { type: "interactive", id, title: "Herd immunity", state, ...more });
  await stream(page, { type: "chat", id: chatId, title: "Herd immunity" });
  await tell("building");
  await expect(page.getByText("Building an interactive page…")).toBeVisible();
  await tell("checking");
  await expect(page.getByText("Trying it out…")).toBeVisible();
  await tell("repairing");
  await expect(page.getByText("Fixing what didn’t work…")).toBeVisible();
  await tell("ready", { version: 1 });
  await stream(page, { type: "tool", name: "create_interactive", label: "Made an interactive page" }, { type: "text", text: "Press **Play**.\n\n[[i_0000" });
  await expect(ui.replies).not.toContainText("[[");
  await stream(page, { type: "text", text: "00000001]]\n\nWatch" });
  const frame = await frameOf(page);
  await frame.evaluate(() => ((window as any).mark = "same"));
  await stream(page, { type: "text", text: " the red.\n\nWhy does it stop?" }, { type: "done", messageId: "m_1", usd: 0.3 }, null);
  await expect(ui.replies.getByText("Why does it stop?")).toBeVisible();
  await expect(ui.stop).toHaveCount(0);
  expect(await (await frameOf(page)).evaluate(() => (window as any).mark)).toBe("same");
  // Between the text before and the text after.
  const [before, figure, after] = [ui.replies.getByText("Press Play."), page.getByRole("figure"), ui.replies.getByText("Watch the red.")];
  const [a, b, c] = await Promise.all([before, figure, after].map((l) => l.boundingBox()));
  expect(a!.y + a!.height).toBeLessThanOrEqual(b!.y);
  expect(b!.y + b!.height).toBeLessThanOrEqual(c!.y);
  await ui.replies.getByRole("button", { name: "Copy reply" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("(Interactive page: Herd immunity)");
});

test("a page that couldn't be made leaves one quiet line", async ({ open }) => {
  const { page, ui } = await open({ live: true });
  await ui.message.fill("Teach me");
  await ui.send.click();
  await stream(
    page,
    { type: "chat", id: chatId, title: "Teach me" },
    { type: "interactive", id, title: "Herd immunity", state: "building" },
    { type: "interactive", id, title: "Herd immunity", state: "failed" },
    { type: "text", text: "Think of stepping stones." },
  );
  await expect(page.getByText("The interactive page couldn’t be made.")).toBeVisible();
  await stream(page, { type: "done", messageId: "m_1" }, null);
  await expect(page.getByText("The interactive page couldn’t be made.")).toHaveCount(0);
});

test("how the page is left survives a reload, and goes with the next message", async ({ open }) => {
  const { page, db, ui } = await open(withPages({ title: "Herd immunity", html: herd }));
  let frame = await frameOf(page);
  await tabTo(page, frame, "input[type=range]");
  await page.keyboard.press("End");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft");
  await expect.poll(() => db.pages[id + "@1"].state?.vaccinated).toBe(80);
  await page.reload();
  frame = await frameOf(page);
  await expect.poll(() => frame.evaluate(() => kit.state().vaccinated)).toBe(80);
  await (await reach(page)).getByRole("button", { name: "Step" }).click();
  await expect.poll(() => db.pages[id + "@1"].state.steps).toBe(1);
  await ui.message.fill("What happened?");
  await ui.send.click();
  await expect.poll(() => db.turns.at(-1)?.interactives).toMatchObject([{ id, version: 1, state: { vaccinated: 80 } }]);
  // Once told, it isn't told again.
  await expect(ui.stop).toHaveCount(0);
  await ui.message.fill("And now?");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(2);
  expect(db.turns[1].interactives).toBeUndefined();
  await page.getByRole("figure").scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect.poll(async () => (await frameOf(page)).evaluate(() => kit.state().vaccinated)).toBe(20);
});

test("each message shows its own version", async ({ open }) => {
  const data = withPages(make("kit.ready()", "<h2>First</h2>"));
  const ref = addPage(data.db, id, 2, make("kit.ready()", "<h2>Second</h2>"));
  data.db.chats[0].messages.push({ id: "m_reply0000002", role: "assistant", at: new Date().toISOString(), text: `[[${id}]]`, interactives: [ref] });
  const { page } = await open(data);
  await expect(page.frameLocator("iframe >> nth=0").getByRole("heading")).toHaveText("First");
  await expect(page.frameLocator("iframe >> nth=1").getByRole("heading")).toHaveText("Second");
});

test("the card follows the theme, opens large, and takes a vote", async ({ open }) => {
  const { page, db } = await open(seeded("A line", "kit.slider({key:'n',label:'Amount',unit:'%'});kit.ready()"));
  const frame = await frameOf(page);
  await frame.evaluate(() => ((window as any).mark = 1));
  const mark = () => frame.evaluate(() => [document.documentElement.dataset.theme, (window as any).mark]);
  expect(await mark()).toEqual(["dark", 1]);
  await page.getByRole("button", { name: "Enlarge" }).click();
  await page.getByRole("button", { name: "Close", exact: true }).waitFor();
  await expect.poll(async () => (await page.locator(".ia-card").boundingBox())!.width).toBeGreaterThan(1000);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Enlarge" }).waitFor();
  expect((await mark())[1]).toBe(1);
  await page.getByRole("button", { name: "Not helpful" }).click();
  await page.getByRole("button", { name: "Confusing" }).click();
  await expect.poll(() => db.rated).toEqual([[-1, undefined], [-1, "confusing"]]);
  await page.reload();
  await expect(page.getByRole("button", { name: "Not helpful" })).toHaveAttribute("aria-pressed", "true");
});

test("a page that breaks makes way for a message, and Fix this keeps what is being written", async ({ open }) => {
  const { page, ui, db } = await open({ ...seeded("Pendulum", "kit.button({label:'Swing',onClick(){nope()}});kit.ready()"), allowErrors: [/nope/] });
  await ui.message.fill("Half a thought");
  await (await reach(page)).getByRole("button", { name: "Swing" }).click();
  await page.getByText("This page stopped working.").waitFor();
  await page.getByRole("button", { name: "Fix this" }).click();
  await expect(ui.sent.getByText("“Pendulum” stopped working. Please fix it.")).toBeVisible();
  await expect.poll(() => db.turns.at(-1)?.interactives?.[0].error).toMatch(/nope/);
  await expect(ui.message).toHaveValue("Half a thought");
});

test("only pages near the screen are loaded", async ({ open }) => {
  const { page } = await open(withPages(...Array(8).fill(make("kit.canvas({height:700,label:'x'});kit.ready()"))));
  await page.locator(".ia-frame[data-ready]").first().waitFor();
  expect(await answers(page, 2000)).toBe(true);
  expect(await page.locator("iframe").count()).toBeLessThan(6);
});

for (const width of [1100, 1360, 2560])
  test(`a page fits beside the thinkpad at ${width} px, and opens large over everything`, async ({ open }) => {
    const { page, ui } = await open({ ...withPages({ title: "Herd immunity", html: herd }), width });
    const pad = thinkpad(page);
    const frame = await frameOf(page);
    await frame.evaluate(() => ((window as any).mark = 1));
    const card = page.locator(".ia-card");
    /** The points of a grid over the card, or over the screen, where something else is on top. */
    const covered = (screen: boolean) =>
      card.evaluate((el, screen) => {
        const r = screen ? { left: 0, right: innerWidth, top: 0, bottom: innerHeight } : el.getBoundingClientRect();
        const [top, bottom] = screen ? [0, innerHeight] : [Math.max(r.top, 120), Math.min(r.bottom, innerHeight - 220)];
        const out: string[] = [];
        for (const x of [r.left + 20, (r.left + r.right) / 2, r.right - 20])
          for (const y of [top + 20, (top + bottom) / 2, bottom - 20]) if (!el.contains(document.elementFromPoint(x, y))) out.push(`${x},${y}`);
        return out;
      }, screen);
    const middle = () => card.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await pad.open();
    await middle();
    await expect.poll(() => covered(false)).toEqual([]);
    expect(await frame.evaluate(() => document.documentElement.scrollWidth - innerWidth), "nothing is cut off").toBeLessThanOrEqual(0);
    const small = await card.boundingBox();
    await card.getByRole("button", { name: "Enlarge" }).click();
    // Also where it is only the shade around the page.
    await expect.poll(() => covered(true)).toEqual([]);
    await expect.poll(async () => (await card.boundingBox())!.width).toBeGreaterThan(small!.width);
    await page.keyboard.press("Escape");
    await expect(card.getByRole("button", { name: "Enlarge" })).toBeVisible();
    // Back in its place, still running.
    await expect.poll(() => card.boundingBox()).toEqual(small);
    expect(await frame.evaluate(() => (window as any).mark), "nothing reloaded it").toBe(1);
    await ui.message.fill("It still works");
  });

test("a card in a conversation of 420 px keeps its controls", async ({ open }) => {
  const { page } = await open({ ...withPages({ title: "How a vaccination threshold stops an epidemic", html: herd }), width: 420 });
  const frame = await frameOf(page);
  expect((await page.getByRole("log").boundingBox())!.width).toBeLessThanOrEqual(420);
  expect(await frame.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await (await reach(page)).getByRole("button", { name: "Play" }).click();
  await expect.poll(() => frame.evaluate(() => kit.state().steps)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Enlarge" }).click();
  await expect(page.getByRole("dialog", { name: /vaccination/ })).toBeVisible();
  await noOverflow(page);
});

test("on a phone the card fits, in light", async ({ open }) => {
  const { page } = await open({ ...withPages({ title: "Herd immunity", html: herd }), phone: true, scale: 1, theme: "light", allowErrors: [/localStorage.*sandboxed/] });
  const frame = await frameOf(page);
  expect(await frame.evaluate(() => document.documentElement.dataset.theme)).toBe("light");
  const play = page.frameLocator("iframe").getByRole("button", { name: "Play" });
  // The test Chromium (138) puts taps in the wrong place in a frame with its own
  // process. Chrome 159 doesn't at a scale of 1, so the tap is tested there.
  await (process.env.TEST_BROWSER ? play.tap() : play.click());
  await expect.poll(() => frame.evaluate(() => kit.state().steps)).toBeGreaterThan(0);
  expect((await page.locator(".ia-head").boundingBox())!.height, "the header stays on one line").toBeLessThan(60);
  await noOverflow(page);
});

test.describe("the kit", () => {
  const use = async (open: any, script: string, body?: string) => {
    const { page } = await open(withPages(make(script, body)));
    return { page: page as Page, frame: await frameOf(page), inside: page.frameLocator("iframe") };
  };
  test("every control works by keyboard and has a name", async ({ open }) => {
    const { page, frame, inside } = await use(open, "kit.slider({key:'n',label:'Amount',min:-5,max:5,step:.5,value:0,unit:'kg'});kit.toggle({key:'on',label:'Friction'});kit.choice({key:'c',label:'Shape',options:['Round',{value:'sq',label:'Square'}]});kit.player({step(){},reset(){},rate:60});kit.ready()");
    await expect(inside.getByRole("slider", { name: "Amount" })).toBeVisible();
    await tabTo(page, frame, "input[type=range]");
    await page.keyboard.press("ArrowLeft");
    await tabTo(page, frame, "[role=switch]");
    await page.keyboard.press("Space");
    await inside.getByRole("switch", { name: "Friction" }).waitFor();
    await tabTo(page, frame, "[type=radio],[role=radio]");
    await page.keyboard.press("ArrowRight");
    for (let n = 0; n < 5 && (await frame.evaluate(() => document.activeElement.textContent)) !== "Step"; n++) await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect.poll(() => frame.evaluate(() => kit.state())).toEqual({ n: -0.5, on: true, c: "sq", playing: false, steps: 1 });
    expect(await inside.getByRole("slider").getAttribute("aria-valuetext")).toBe("−0.5 kg");
  });
  test("dragging works by mouse and arrow keys, within its limits", async ({ open }) => {
    const { page, frame, inside } = await use(open, 
      "const c=document.querySelector('circle');kit.draggable(c,{key:'p',label:'Mass',x:50,y:50,min:{x:10,y:50},max:{x:200,y:50},step:5});kit.onChange(s=>{c.setAttribute('cx',s.pX);c.setAttribute('cy',s.pY)});kit.ready()",
      '<svg viewBox="0 0 300 100"><circle r="14" fill="var(--accent)"/></svg>',
    );
    await reach(page);
    const mass = inside.getByRole("button", { name: /Mass/ });
    const box = await mass.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 150, box.y - 100, { steps: 5 });
    await page.mouse.up();
    const { pX, pY } = await frame.evaluate(() => kit.state());
    expect(pX > 80 && pX < 200 && pY === 50, `${pX},${pY}`).toBe(true);
    await mass.press("Shift+ArrowRight");
    await mass.press("Shift+ArrowRight");
    await mass.press("Shift+ArrowRight");
    expect(await frame.evaluate(() => kit.state().pX)).toBe(200);
  });
});
