// The whole way through a chat, in a browser: the chat's own loop, the real
// verifier, scripted replies. SHOTS=<folder> saves screenshots.
import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ACCOUNT } from "./app.mjs";
import { openApp, tabTo } from "./open.mjs";
import { page as make } from "./pages.mjs";
import { clientFor } from "./script.mjs";
import { role } from "./scripted.mjs";

const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const shot = (page, name) => shots && page.screenshot({ path: join(shots, name + ".png") });
let t;
const client = clientFor({ delay: 45, wait: 700 });
before(async () => (t = await openApp({ client })));
after(() => t?.close());
const send = async (page, text) => {
  await page.getByLabel("Message").fill(text);
  await page.keyboard.press("Enter");
};
const finished = (page) => page.locator('article[aria-busy="false"]').last().waitFor();
const settled = async (page) => {
  await page.waitForFunction(() => !document.querySelector('article[aria-busy="true"]'), null, { timeout: 60_000 });
  await finished(page);
};

describe("a page in a chat", () => {
  test("is built, checked, repaired and shown at its place, and doesn't reload as the reply streams", async () => {
    const page = await t.show();
    await send(page, "teach me herd immunity, broken first");
    await page.getByText("Building an interactive page").waitFor();
    await shot(page, "1-building");
    await page.getByText("Trying it out").waitFor();
    await page.getByText("Fixing what didn’t work").waitFor({ timeout: 40_000 });
    await shot(page, "2-repairing");
    await page.locator(".ia-frame[data-ready]").waitFor({ timeout: 40_000 });
    const frame = await t.frameOf(page);
    await frame.evaluate(() => (window.mark = "same"));
    const early = (await page.locator("article").innerText()).length;
    assert(!(await page.locator("article").innerText()).includes("[["));
    await settled(page);
    assert((await page.locator("article").innerText()).length > early, "text went on arriving after the page was there");
    assert.equal(await (await t.frameOf(page)).evaluate(() => window.mark), "same");
    // At its place: between the text before and after.
    assert.deepEqual(await page.locator("article > *").evaluateAll((all) => all.map((e) => e.localName)), ["div", "figure", "div"]);
    await shot(page, "3-ready");
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  test("survives a reload with what the person did, and tells the teacher", async () => {
    const page = await t.show();
    await send(page, "teach me herd immunity");
    await settled(page);
    await page.locator(".ia-frame[data-ready]").waitFor();
    let frame = await t.frameOf(page);
    // By keyboard, as anyone could.
    await tabTo(page, frame, "input[type=range]");
    await page.keyboard.press("End");
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(400);
    await Promise.all([page.waitForResponse((r) => r.url().endsWith("/interactives/state")), page.waitForTimeout(10)]);
    await page.reload();
    await page.locator(".ia-frame[data-ready]").waitFor();
    frame = await t.frameOf(page);
    await page.waitForTimeout(400);
    assert.equal(await frame.evaluate(() => kit.state().vaccinated), 80);

    await page.frameLocator("iframe").getByRole("button", { name: "Play" }).click();
    await page.waitForTimeout(1500);
    await shot(page, "4-used");
    await send(page, "what happened?");
    await settled(page);
    // What the browser sent reaches the teacher with that message.
    const heard = JSON.stringify(client.calls.filter((c) => role(c) === "teacher").at(-1).messages.at(-1));
    assert.match(heard, /interactive_state/);
    assert.match(heard, /vaccinated[\\"]+:80/);

    await page.getByRole("button", { name: "Reset" }).first().click();
    await page.waitForTimeout(800);
    assert.equal(await (await t.frameOf(page)).evaluate(() => kit.state().vaccinated), 20);
    await page.context().close();
  });

  test("changed on request is a second version; the first message keeps the first", async () => {
    const page = await t.show();
    await send(page, "teach me herd immunity");
    await settled(page);
    await send(page, "make it slower");
    await page.locator("article").nth(1).waitFor();
    await settled(page);
    await page.locator("figure").nth(1).scrollIntoViewIfNeeded();
    await page.locator(".ia-frame[data-ready]").nth(1).waitFor();
    const legends = [];
    for (const n of [0, 1]) legends.push(await (await t.frameOf(page, n)).evaluate(() => document.querySelector(".legend").innerText));
    assert.match(legends[1], /slower/);
    assert.doesNotMatch(legends[0], /slower/);
    await page.context().close();
  });
});

describe("the card", () => {
  test("follows the theme without reloading, and goes full screen and back", async () => {
    const { chatId } = await t.seed({ title: "A line", html: make("kit.slider({key:'n',label:'Amount',unit:'%'});kit.ready()") });
    const page = await t.show({ chatId });
    const frame = await t.frameOf(page);
    await frame.evaluate(() => (window.mark = 1));
    await page.getByRole("button", { name: "Change theme" }).click();
    await page.waitForTimeout(200);
    assert.deepEqual(await frame.evaluate(() => [document.documentElement.dataset.theme, window.mark]), ["light", 1]);
    await page.getByRole("button", { name: "Full screen" }).click();
    await page.getByRole("button", { name: "Exit full screen" }).waitFor();
    assert((await page.locator(".ia-frame").boundingBox()).height > 600);
    await page.getByRole("button", { name: "Exit full screen" }).click();
    await page.getByRole("button", { name: "Full screen", exact: true }).waitFor();
    assert.equal(await frame.evaluate(() => window.mark), 1);
    await page.context().close();
  });
  test("takes a vote with a reason and remembers it", async () => {
    const { chatId, interactives } = await t.seed(make("kit.ready()"));
    const page = await t.show({ chatId });
    await page.getByRole("button", { name: "Not helpful" }).click();
    await page.getByRole("button", { name: "Confusing" }).click();
    await shot(page, "5-feedback");
    await page.waitForTimeout(200);
    const { vote, reason } = await t.app.store.getFeedback(ACCOUNT, interactives[0].id, 1);
    assert.deepEqual([vote, reason], [-1, "confusing"]);
    await page.reload();
    assert.equal(await page.getByRole("button", { name: "Not helpful" }).getAttribute("aria-pressed"), "true");
    await page.context().close();
  });
  test("a page that breaks makes way for a message, and Fix this asks in the chat", async () => {
    const { chatId } = await t.seed({ title: "Pendulum", html: make("kit.button({label:'Swing',onClick(){nope()}});kit.ready()") });
    const page = await t.show({ chatId });
    await page.frameLocator("iframe").getByRole("button", { name: "Swing" }).click();
    await page.getByText("This page stopped working.").waitFor();
    await shot(page, "6-broken");
    await page.getByRole("button", { name: "Fix this" }).click();
    await page.getByText("“Pendulum” stopped working. Please fix it.").waitFor();
    await settled(page);
    const { messages } = await t.app.chats.get(ACCOUNT, chatId);
    assert.match(messages[1].text, /Please fix it/);
    await page.context().close();
  });
  test("a page that was open when the tab froze waits for a click", async () => {
    const { chatId, interactives } = await t.seed(make("kit.ready()"));
    const page = await t.show();
    await page.evaluate((key) => localStorage.setItem("fillament:interactive-running", JSON.stringify({ gone: { at: 0, keys: [key] } })), interactives[0].id + "@1");
    const next = await t.show({ chatId, context: page.context() });
    await next.getByText("It may happen again").waitFor();
    await shot(next, "7-held");
    await next.getByRole("button", { name: "Open it anyway" }).click();
    await next.locator(".ia-frame[data-ready]").waitFor();
    await page.context().close();
  });
  test("pages far from the screen aren't loaded", async () => {
    const { chatId } = await t.seed(...Array(8).fill(make("kit.canvas({height:500,label:'x'});kit.ready()")));
    const page = await t.show({ chatId });
    await page.locator(".ia-frame[data-ready]").first().waitFor();
    await page.waitForTimeout(500);
    assert((await page.locator("iframe").count()) < 6);
    await page.context().close();
  });
  test("works on a phone, by touch, in light", async () => {
    const page = await t.show({ width: 390, height: 800, theme: "light", touch: true });
    await send(page, "teach me herd immunity");
    await settled(page);
    await page.locator(".ia-frame[data-ready]").waitFor();
    await page.locator("figure").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await page.waitForTimeout(300);
    // The test Chromium (138) puts taps in the wrong place in a frame that has
    // its own process. Chrome 159 doesn't, so the tap is tested there.
    const play = page.frameLocator("iframe").getByRole("button", { name: "Play" });
    await (process.env.BROWSER ? play.tap() : play.click());
    await page.waitForTimeout(1200);
    assert((await (await t.frameOf(page)).evaluate(() => kit.state().steps)) > 0);
    await shot(page, "8-phone");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    assert((await page.locator(".ia-head").boundingBox()).height < 60, "the header stays on one line");
    await page.context().close();
  });
});

describe("the kit", () => {
  const open = async (script, body, options) => {
    const page = await t.show({ ...(await t.seed(make(script, body))), ...options });
    return { page, frame: await t.frameOf(page), inside: page.frameLocator("iframe") };
  };
  test("every control works by keyboard and has a name", async () => {
    const { page, frame, inside } = await open("kit.slider({key:'n',label:'Amount',min:-5,max:5,step:.5,value:0,unit:'kg'});kit.toggle({key:'on',label:'Friction'});kit.choice({key:'c',label:'Shape',options:['Round',{value:'sq',label:'Square'}]});kit.player({step(){},reset(){},rate:60});kit.ready()");
    assert(await inside.getByRole("slider", { name: "Amount" }).isVisible());
    await tabTo(page, frame, "input[type=range]");
    await page.keyboard.press("ArrowLeft");
    await tabTo(page, frame, "[role=switch]");
    await page.keyboard.press("Space");
    await inside.getByRole("switch", { name: "Friction" }).waitFor();
    await tabTo(page, frame, "[type=radio],[role=radio]");
    await page.keyboard.press("ArrowRight");
    for (let n = 0; n < 5 && (await frame.evaluate(() => document.activeElement.textContent)) !== "Step"; n++) await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    assert.deepEqual(await frame.evaluate(() => kit.state()), { n: -0.5, on: true, c: "sq", playing: false, steps: 1 });
    assert.equal(await inside.getByRole("slider").getAttribute("aria-valuetext"), "−0.5 kg");
    await page.locator("figure").scrollIntoViewIfNeeded();
    await shot(page, "9-controls");
    await page.context().close();
  });
  test("dragging works by mouse and arrow keys, within its limits", async () => {
    const { page, frame, inside } = await open(
      "const c=document.querySelector('circle');kit.draggable(c,{key:'p',label:'Mass',x:50,y:50,min:{x:10,y:50},max:{x:200,y:50},step:5});kit.onChange(s=>{c.setAttribute('cx',s.pX);c.setAttribute('cy',s.pY)});kit.ready()",
      '<svg viewBox="0 0 300 100"><circle r="14" fill="var(--accent)"/></svg>',
    );
    const mass = inside.getByRole("button", { name: /Mass/ });
    const box = await mass.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 150, box.y - 100, { steps: 5 });
    await page.mouse.up();
    const { pX, pY } = await frame.evaluate(() => kit.state());
    assert(pX > 80 && pX < 200 && pY === 50, `${pX},${pY}`);
    await mass.press("Shift+ArrowRight");
    await mass.press("Shift+ArrowRight");
    await mass.press("Shift+ArrowRight");
    assert.equal(await frame.evaluate(() => kit.state().pX), 200);
    await page.context().close();
  });
});
