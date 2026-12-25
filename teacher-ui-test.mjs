// Teacher question card and thinking aloud (cloud/TEACHER.md, ui/app/teacher/).
// Bundles ui/app/teacher/preview.tsx with esbuild and drives it in headless
// Chromium with a fake SpeechRecognition (fake-speech.mjs).
//
//   node teacher-ui-test.mjs                    run the checks
//   SHOTS=/some/dir node teacher-ui-test.mjs    also save screenshots there
import { build } from "esbuild";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fakeSpeech, micFlags, speechWav } from "./fake-speech.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));
const shots = process.env.SHOTS;
const out = fs.mkdtempSync(path.join(os.tmpdir(), "teacher-ui-"));
if (shots) fs.mkdirSync(shots, { recursive: true });

await build({
  entryPoints: [path.join(root, "ui/app/teacher/preview.tsx")],
  absWorkingDir: root,
  outdir: out,
  bundle: true,
  format: "iife",
  jsx: "automatic",
  loader: { ".woff2": "file", ".woff": "file", ".ttf": "file" },
  define: { "process.env.NODE_ENV": '"development"' },
  logLevel: "error",
});
fs.writeFileSync(
  path.join(out, "index.html"),
  fs
    .readFileSync(path.join(root, "ui/app/teacher/preview.html"), "utf8")
    .replace(
      '<script type="module" src="./preview.tsx"></script>',
      '<link rel="stylesheet" href="./preview.css"><script src="./preview.js" defer></script>',
    ),
);
const url = (query = "") => pathToFileURL(path.join(out, "index.html")).href + (query ? "?" + query : "");

const browser = await chromium.launch({
  executablePath: await (await import("@sparticuz/chromium")).default.executablePath(),
  args: ["--no-sandbox", ...micFlags(speechWav(path.join(out, "speech.wav")))],
});
const problems = [];
async function open(query, { phone = false, width = 390, speech = true, motion = "no-preference" } = {}) {
  const context = await browser.newContext({
    viewport: phone ? { width, height: 844 } : { width: 1100, height: 900 },
    isMobile: phone,
    hasTouch: phone,
    deviceScaleFactor: phone ? 2 : 1,
    reducedMotion: motion,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.addInitScript(fakeSpeech, speech ? "ok" : "none");
  page.on("pageerror", (e) => problems.push(query + ": " + e.message));
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(query + ": " + m.text());
  });
  await page.goto(url(query));
  await page.locator(".qc").first().waitFor();
  return page;
}
const shot = async (page, name) => {
  if (!shots) return;
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(shots, name + ".png"), fullPage: true });
};
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 4000 });
const speech = (page, method, ...args) =>
  page.evaluate(([method, args]) => window.__speech.instances.at(-1)[method](...args), [method, args]);
const counts = (page) => page.evaluate(() => ({ ...window.__speech, instances: window.__speech.instances.length }));
const answers = (page) => page.evaluate(() => window.__answers);
// What a sighted user reads: the text without screen-reader-only parts.
const seen = (locator) =>
  locator.evaluate((el) => {
    const copy = el.cloneNode(true);
    copy.querySelectorAll(".qc-sr, .fa-sr").forEach((n) => n.remove());
    el.after(copy);
    const text = copy.innerText;
    copy.remove();
    return text;
  });

let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log("ok " + passed + " - " + name);
}

try {
  // Choice question ---------------------------------------------------------
  let page = await open("scenario=choice");
  const card = page.locator(".qc");
  const radio = (name) => page.getByRole("radio", { name, exact: true });
  const submit = page.getByRole("button", { name: "Submit answer" });
  const slider = page.getByRole("slider", { name: "How sure are you?" });
  const thinking = page.getByRole("textbox", { name: "Your thinking" });
  const mic = page.getByRole("button", { name: "Think aloud" });
  const done = page.getByRole("button", { name: "Done recording" });
  const cancel = page.getByRole("button", { name: "Cancel recording" });
  const words = page.locator(".voice-words");

  await check("choice card: labelled options, I don't know, slider, thinking, mic", async () => {
    assert.equal(await card.getAttribute("data-state"), "open");
    assert.equal(await page.getByRole("form", { name: "Question" }).count(), 1);
    assert.equal(await page.getByRole("radiogroup").count(), 1);
    for (const name of ["A: It stays the same", "B: It doubles", "C: It becomes four times as long", "D: It halves", "I don't know"])
      assert.equal(await radio(name).count(), 1, name);
    assert.equal(await slider.inputValue(), "50");
    assert.equal(await slider.getAttribute("aria-valuetext"), "50 %");
    assert.equal(await card.locator(".qc-percent").textContent(), "50 %");
    assert.equal(await mic.getAttribute("aria-keyshortcuts"), "Control+Shift+M");
    assert.equal(await mic.innerText(), "Think aloud", "a labelled button");
    assert.ok(await card.getByText("or type. Half-formed thoughts are fine.").isVisible());
    assert.equal(await thinking.getAttribute("placeholder"), "How did you get there?");
    assert.ok(await card.locator(".qc-question .katex").count(), "math in the question");
    assert.ok(await page.getByText("Enter to submit").isVisible());
  });

  await check("submit is disabled until an option is chosen; Enter then nudges instead of sending", async () => {
    assert.equal(await submit.getAttribute("aria-disabled"), "true");
    await thinking.click();
    await page.keyboard.press("Enter");
    await page.getByRole("status").filter({ hasText: "Choose an answer first." }).waitFor();
    assert.deepEqual(await answers(page), []);
    assert.equal(await page.evaluate(() => document.activeElement?.className), "qc-radio", "focus moves to the options");
    await shot(page, "choice-nudge-desktop");
    await submit.click({ force: true }); // aria-disabled: still clickable, still explains
    assert.deepEqual(await answers(page), []);
  });

  await check("pick an option with the mouse", async () => {
    await card.getByText("It doubles", { exact: true }).click();
    assert.ok(await radio("B: It doubles").isChecked());
    assert.equal(await card.locator(".qc-option[data-checked]").count(), 1);
    assert.equal(await submit.getAttribute("aria-disabled"), null);
    assert.equal(await card.locator(".qc-nudge").textContent(), "", "nudge cleared");
  });

  await check("arrow keys move between options, through I don't know, with a visible focus ring", async () => {
    await radio("B: It doubles").focus();
    await page.keyboard.press("ArrowDown");
    assert.ok(await radio("C: It becomes four times as long").isChecked());
    const ring = await card
      .locator(".qc-option[data-checked]")
      .evaluate((el) => getComputedStyle(el).outlineStyle + " " + getComputedStyle(el).outlineWidth);
    assert.equal(ring, "solid 2px");
    await shot(page, "choice-keyboard-desktop");
    await page.keyboard.press("ArrowUp");
    assert.ok(await radio("B: It doubles").isChecked());
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    assert.ok(await radio("I don't know").isChecked());
  });

  await check("I don't know hides the slider and asks what the user knows", async () => {
    assert.equal(await slider.count(), 0);
    assert.match(await thinking.getAttribute("placeholder"), /^What do you know so far\?/);
    await page.keyboard.press("ArrowDown");
    assert.ok(await radio("A: It stays the same").isChecked(), "arrows wrap to the first option");
    await page.keyboard.press("ArrowDown");
    assert.ok(await radio("B: It doubles").isChecked());
    assert.equal(await slider.inputValue(), "50");
  });

  await check("slider: keyboard steps of 5 and mouse, with the percentage shown", async () => {
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("type")), "range");
    await page.keyboard.press("ArrowRight");
    assert.equal(await slider.inputValue(), "55");
    assert.equal(await card.locator(".qc-percent").textContent(), "55 %");
    assert.equal(await slider.getAttribute("aria-valuetext"), "55 %");
    const box = await slider.boundingBox();
    await page.mouse.click(box.x + 10 + (box.width - 20) * 0.9, box.y + box.height / 2);
    assert.equal(await slider.inputValue(), "90");
    await page.keyboard.press("Home");
    assert.equal(await slider.inputValue(), "0");
    for (let i = 0; i < 14; i++) await page.keyboard.press("ArrowRight");
    assert.equal(await card.locator(".qc-percent").textContent(), "70 %");
  });

  await check("thinking: Shift+Enter adds a line, Enter submits the exact Answer", async () => {
    await thinking.click();
    await page.keyboard.type("Because L");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("is under the root");
    assert.equal(await thinking.inputValue(), "Because L\nis under the root");
    await shot(page, "choice-filled-desktop");
    await page.keyboard.press("Enter");
    await card.and(page.locator('[data-state="answered"]')).waitFor();
    assert.deepEqual(await answers(page), [
      { questionId: "q-choice", choice: 1, confidence: 70, thinking: "Because L\nis under the root" },
    ]);
  });

  await check("answered: compact summary with option, confidence and thinking; focus stays on the card", async () => {
    assert.equal(await card.getByRole("radio").count(), 0);
    assert.equal(await seen(card.locator(".qc-picked")), "B\nIt doubles\n70 % sure");
    assert.equal(await card.locator(".qc-picked .qc-sr").textContent(), "Your answer: B: ");
    assert.ok(await card.getByText("Answered", { exact: true }).isVisible());
    assert.equal(await card.locator(".qc-clamp").textContent(), "Because L\nis under the root");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.state), "answered");
    await shot(page, "choice-answered-desktop");
  });

  await check("reopening keeps the choice, confidence and thinking", async () => {
    await page.getByRole("button", { name: "Reopen" }).click();
    assert.ok(await radio("B: It doubles").isChecked());
    assert.equal(await slider.inputValue(), "70");
    assert.equal(await thinking.inputValue(), "Because L\nis under the root");
  });

  await check("I don't know submits without a confidence", async () => {
    await card.getByText("I don't know", { exact: true }).click();
    await thinking.fill("no idea");
    await submit.click();
    await card.and(page.locator('[data-state="answered"]')).waitFor();
    assert.deepEqual((await answers(page)).at(-1), { questionId: "q-choice", choice: "unknown", thinking: "no idea" });
    assert.match(await card.locator(".qc-picked").innerText(), /I don't know/);
    assert.equal(await card.locator(".qc-sure").count(), 0);
  });

  // Thinking aloud in the card -------------------------------------------------
  await page.reload();
  await card.waitFor();
  const listening = () => page.locator(".voice-prompt", { hasText: "Listening" }).waitFor();
  await check("Think aloud turns the box into a recording, with the one-time note below it", async () => {
    await card.getByText("It doubles", { exact: true }).click();
    const before = await card.locator(".qc-box").boundingBox();
    await mic.click();
    await page.getByText("Listening. Take your time.").waitFor();
    const rec = await page.evaluate(() => {
      const r = window.__speech.instances.at(-1);
      return { continuous: r.continuous, interimResults: r.interimResults, running: r.running };
    });
    assert.deepEqual(rec, { continuous: true, interimResults: true, running: true });
    assert.deepEqual(await card.locator(".qc-box").boundingBox(), before, "the box doesn't jump");
    const note = await page.getByRole("note").boundingBox();
    assert.ok(note.y >= before.y + before.height, "the note has a place of its own under the box");
    assert.match(await page.getByRole("note").innerText(), /Chrome sends the audio to Google/);
    assert.equal(await page.evaluate(() => localStorage.getItem("fillament:dictation-notice")), "1");
    assert.ok(await words.evaluate((el) => el === document.activeElement));
    assert.equal(await thinking.count(), 0, "the text box waits");
  });

  await check("words show live, settled ones as text and the tail dimmer", async () => {
    await speech(page, "say", [{ text: "so the period", final: false }]);
    await until(page, () => document.querySelector(".voice-interim")?.textContent === "so the period");
    await speech(page, "say", [{ text: "so the period doubles", final: true }]);
    await until(page, () => document.querySelector(".voice-latest")?.textContent.trim() === "so the period doubles");
    assert.equal(await page.locator(".voice-interim").count(), 0);
    await shot(page, "choice-recording-desktop");
  });

  await check("Chrome ending the session restarts it; unfinished words are kept", async () => {
    await speech(page, "say", [{ text: " because of the root", final: false }]);
    await speech(page, "end");
    await until(page, () => document.querySelector(".voice-words").textContent.includes("so the period doubles because of the root"));
    assert.equal((await counts(page)).starts, 2);
    await speech(page, "say", [{ text: "", final: false }]);
    await speech(page, "fail", "no-speech");
    await speech(page, "end");
    assert.equal((await counts(page)).starts, 3, "silence is not an error");
    assert.equal(await page.getByRole("alert").count(), 0);
  });

  await check("Ctrl+Shift+M finishes and starts, Escape cancels; finishing doesn't restart", async () => {
    await page.keyboard.press("Control+Shift+M");
    await thinking.waitFor();
    assert.equal(await thinking.inputValue(), "so the period doubles because of the root");
    assert.ok(await thinking.evaluate((el) => el === document.activeElement), "ready to edit");
    assert.equal((await counts(page)).starts, 3);
    await page.keyboard.press("Control+Shift+M");
    await listening();
    assert.equal((await counts(page)).starts, 4);
    await speech(page, "say", [{ text: "scrap that", final: true }]);
    await page.keyboard.press("Escape");
    await thinking.waitFor();
    assert.equal(await thinking.inputValue(), "so the period doubles because of the root", "Escape cancels");
    await page.getByRole("button", { name: "Undo" }).click();
    assert.equal(await thinking.inputValue(), "so the period doubles because of the root scrap that");
  });

  await check("errors: blocked mic, network, interruption, each with a way forward", async () => {
    for (const [error, message] of [
      ["not-allowed", "Your browser is blocking the microphone. Allow it in the site settings, then try again."],
      ["audio-capture", "No microphone found. Connect one, then try again."],
      ["network", "Couldn’t reach your browser’s speech service. Check your connection, then try again."],
      ["aborted", "The recording was interrupted."],
    ]) {
      await mic.click();
      await listening();
      if (error === "audio-capture") {
        // The first one only costs the waveform; without it, it's the microphone.
        await until(page, () => document.querySelector(".voice-wave").dataset.source === "level");
        await speech(page, "fail", error);
        await until(page, () => window.__speech.instances.filter((r) => r.running).length === 1 && document.querySelector(".voice-wave").dataset.source === "words");
      }
      const before = (await counts(page)).starts;
      await speech(page, "fail", error);
      await page.getByRole("alert").filter({ hasText: message }).waitFor();
      await thinking.waitFor();
      await speech(page, "end");
      assert.equal((await counts(page)).starts, before, error + " does not restart");
      if (error === "not-allowed") await shot(page, "choice-mic-error-desktop");
    }
    await page.getByRole("button", { name: "Dismiss" }).click();
    assert.equal(await page.getByRole("alert").count(), 0);
  });

  await check("submitting while recording sends the words heard so far, marked dictated", async () => {
    await thinking.fill("");
    await mic.click();
    await listening();
    await speech(page, "say", [{ text: "it doubles", final: true }]);
    await speech(page, "say", [{ text: "because root four", final: false }]);
    await submit.click();
    await card.and(page.locator('[data-state="answered"]')).waitFor();
    assert.deepEqual((await answers(page)).at(-1), {
      questionId: "q-choice",
      choice: 1,
      confidence: 50,
      thinking: "it doubles because root four",
      dictated: true,
    });
    await until(page, () => !window.__speech.instances.some((r) => r.running));
    assert.ok(
      await page.evaluate(() => window.__speech.streams.every((s) => s.getTracks().every((t) => t.readyState === "ended"))),
      "the microphone is released with the card",
    );
    assert.ok(await card.getByText("Dictated").isVisible());
  });

  await check("Enter submits a recording; cancelled words are not sent", async () => {
    await page.getByRole("button", { name: "Reopen" }).click();
    await thinking.fill("typed");
    await mic.click();
    await listening();
    await speech(page, "say", [{ text: "never mind", final: true }]);
    await cancel.click();
    await submit.click();
    await card.and(page.locator('[data-state="answered"]')).waitFor();
    assert.equal((await answers(page)).at(-1).thinking, "typed");
    await page.getByRole("button", { name: "Reopen" }).click();
    await mic.click();
    await listening();
    await speech(page, "say", [{ text: "and spoken", final: false }]);
    await page.keyboard.press("Enter");
    await card.and(page.locator('[data-state="answered"]')).waitFor();
    assert.equal((await answers(page)).at(-1).thinking, "typed and spoken");
    assert.equal((await answers(page)).at(-1).dictated, true);
  });

  await check("the privacy note shows only once", async () => {
    await page.reload();
    await card.waitFor();
    await mic.click();
    await listening();
    assert.equal(await page.getByRole("note").count(), 0);
    await done.click();
    await thinking.waitFor();
  });
  await page.context().close();

  // Open question -------------------------------------------------------------
  page = await open("scenario=open");
  await check("open question: answer box, confidence, Enter submits text and confidence", async () => {
    const answer = page.getByRole("textbox", { name: "Your answer" });
    const submitOpen = page.getByRole("button", { name: "Submit answer" });
    assert.equal(await answer.getAttribute("aria-required"), "true");
    assert.equal(await answer.getAttribute("placeholder"), "Your prediction, in your own words");
    assert.equal(await submitOpen.getAttribute("aria-disabled"), "true");
    await answer.fill("Gravity and inertia cancel");
    assert.equal(await submitOpen.getAttribute("aria-disabled"), null);
    const conf = page.getByRole("slider", { name: "How sure are you?" });
    await conf.focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await answer.focus();
    await shot(page, "open-filled-desktop");
    await page.keyboard.press("Enter");
    await page.locator('.qc[data-state="answered"]').waitFor();
    assert.deepEqual(await answers(page), [{ questionId: "q-open", text: "Gravity and inertia cancel", confidence: 40 }]);
    assert.equal(await page.locator(".qc-sure").textContent(), "40 % sure");
  });
  await check("open question: dictation goes into the answer and marks it dictated", async () => {
    await page.getByRole("button", { name: "Reopen" }).click();
    await page.getByRole("button", { name: "Think aloud" }).click();
    await page.locator(".voice-prompt", { hasText: "Listening" }).waitFor();
    await speech(page, "say", [{ text: "uh the mass cancels out", final: true }]);
    await page.getByRole("button", { name: "Submit answer" }).click();
    await page.locator('.qc[data-state="answered"]').waitFor();
    assert.deepEqual((await answers(page)).at(-1), {
      questionId: "q-open",
      text: "Gravity and inertia cancel uh the mass cancels out",
      confidence: 40,
      dictated: true,
    });
  });
  await page.context().close();

  // Disabled, answered, skipped -----------------------------------------------
  page = await open("scenario=disabled");
  await check("disabled: nothing can be chosen, typed, dictated or sent", async () => {
    const q = page.locator(".qc");
    assert.equal(await q.getAttribute("data-disabled"), "true");
    for (const r of await page.getByRole("radio").all()) assert.ok(await r.isDisabled());
    await q.getByText("It doubles", { exact: true }).click({ force: true });
    assert.equal(await q.locator(".qc-option[data-checked]").count(), 0);
    assert.ok(await page.getByRole("textbox", { name: "Your thinking" }).isDisabled());
    assert.ok(await page.getByRole("slider").isDisabled());
    assert.ok(await page.getByRole("button", { name: "Think aloud" }).isDisabled());
    assert.ok(await page.getByRole("button", { name: "Submit answer" }).isDisabled());
    await q.focus();
    await page.keyboard.press("Control+Shift+M");
    assert.equal((await counts(page)).starts, 0);
    assert.deepEqual(await answers(page), []);
  });
  await page.context().close();

  page = await open("scenario=answered");
  await check("answered summary: dictated tag, expandable thinking, all options on request", async () => {
    const q = page.locator(".qc");
    assert.equal(await seen(q.locator(".qc-picked")), "B\nIt doubles\n70 % sure");
    assert.ok(await q.getByText("Dictated").isVisible());
    const more = q.getByRole("button", { name: "Show more" });
    assert.equal(await more.getAttribute("aria-expanded"), "false");
    const clamped = await q.locator(".qc-clamp").evaluate((el) => el.scrollHeight > el.clientHeight + 1);
    assert.ok(clamped, "long thinking starts clamped");
    await more.click();
    const less = q.getByRole("button", { name: "Show less" });
    assert.equal(await less.getAttribute("aria-expanded"), "true");
    assert.ok(await q.locator(".qc-clamp").evaluate((el) => el.scrollHeight <= el.clientHeight + 1));
    await q.getByText("All options").click();
    assert.equal(await q.locator(".qc-all-list li").count(), 4);
    assert.equal(await seen(q.locator(".qc-all-list li[data-picked]")), "B\nIt doubles");
    assert.equal(await q.locator(".qc-all-list li[data-picked] .qc-sr").last().textContent(), " (your answer)");
    await shot(page, "answered-expanded-desktop");
  });
  await page.context().close();

  page = await open("scenario=skipped");
  await check("replied to in the chat: compact, no form", async () => {
    assert.equal(await page.locator(".qc").getAttribute("data-state"), "skipped");
    assert.ok(await page.getByText("Replied in chat", { exact: true }).isVisible());
    assert.equal(await page.locator(".qc form, .qc input, .qc textarea").count(), 0);
  });
  await page.context().close();

  page = await open("");
  await shot(page, "all-desktop");
  await page.context().close();

  // No speech recognition ------------------------------------------------------
  page = await open("", { speech: false });
  await check("browsers without speech recognition get no mic anywhere", async () => {
    assert.equal(await page.locator(".voice-start, .voice-note, .qc-box-tools").count(), 0);
    assert.equal(
      await page.locator('[data-scenario="choice"] .qc-textarea').getAttribute("placeholder"),
      "How did you get there?",
    );
    await page.locator('[data-scenario="choice"] .qc-textarea').press("Control+Shift+M");
    assert.equal(await page.locator(".voice-words").count(), 0);
  });
  await page.context().close();

  // Hostile Markdown -----------------------------------------------------------
  page = await open("scenario=xss");
  await check("model-written HTML stays text; only http(s) links survive", async () => {
    const q = page.locator(".qc");
    assert.equal(await q.locator("img, script, b").count(), 0);
    assert.match(await q.locator(".qc-question").innerText(), /<img src=x onerror="window.__xss=1">/);
    assert.equal(await q.getByRole("link").count(), 1, "the javascript: link is plain text");
    assert.match(await q.locator(".qc-question").innerText(), / click /);
    const docs = q.getByRole("link", { name: "docs" });
    assert.equal(await docs.getAttribute("target"), "_blank");
    assert.equal(await docs.getAttribute("rel"), "noopener noreferrer");
    await q.getByText("bold?").click();
    assert.equal(await page.evaluate(() => window.__xss), undefined);
  });
  await page.context().close();

  // Phone --------------------------------------------------------------------------
  for (const scenario of ["choice", "open", "answered", "math"]) {
    page = await open("scenario=" + scenario, { phone: true });
    await check("phone (390 px): " + scenario + " fits without sideways scrolling", async () => {
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(width <= 390, "page is " + width + " px wide");
      for (const box of await page.locator(".qc").all()) {
        const r = await box.boundingBox();
        assert.ok(r.x >= 0 && r.x + r.width <= 390, "card inside the screen");
      }
    });
    if (scenario === "choice") {
      await check("phone: big tap targets, no Enter hint, Return adds a line", async () => {
        for (const row of await page.locator(".qc-option").all()) assert.ok((await row.boundingBox()).height >= 44);
        assert.ok((await page.getByRole("button", { name: "Submit answer" }).boundingBox()).height >= 44);
        assert.ok((await page.getByRole("button", { name: "Think aloud" }).boundingBox()).height >= 44);
        assert.equal(await page.getByText("Enter to submit").isVisible(), false);
        await page.getByText("It doubles", { exact: true }).tap();
        assert.ok(await page.getByRole("radio", { name: "B: It doubles" }).isChecked());
        const box = page.getByRole("textbox", { name: "Your thinking" });
        await box.tap();
        await page.keyboard.type("first");
        await page.keyboard.press("Enter");
        await page.keyboard.type("second");
        assert.equal(await box.inputValue(), "first\nsecond");
        assert.deepEqual(await answers(page), []);
        await shot(page, "choice-filled-phone");
        await page.getByRole("button", { name: "Submit answer" }).tap();
        await page.locator('.qc[data-state="answered"]').waitFor();
        assert.deepEqual(await answers(page), [{ questionId: "q-choice", choice: 1, confidence: 50, thinking: "first\nsecond" }]);
      });
    }
    if (scenario === "open") {
      for (const width of [390, 320])
        await check("phone (" + width + " px): thinking aloud in an open answer", async () => {
          if (width === 320) {
            await page.context().close();
            page = await open("scenario=open", { phone: true, width });
          }
          await page.getByRole("button", { name: "Think aloud" }).tap();
          await page.locator(".voice-prompt", { hasText: "Listening" }).waitFor();
          await speech(page, "say", [{ text: "because the heavier one also needs more force to get going", final: false }]);
          assert.equal(
            await page.getByRole("button", { name: "Submit answer" }).getAttribute("aria-disabled"),
            null,
            "words still being recognised already count as an answer",
          );
          assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= width);
          const row = await page.locator(".voice-row").evaluate((el) =>
            [...el.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width).map((r) => [r.left, r.right]),
          );
          row.slice(1).forEach(([left], i) => assert.ok(left >= row[i][1] - 0.5, "controls don't overlap"));
          await page.waitForTimeout(1200);
          await shot(page, "open-recording-phone" + width);
          await page.getByRole("button", { name: "Done recording" }).tap();
          await until(page, () => document.querySelector("textarea").value.endsWith("to get going"));
          assert.notEqual(await page.evaluate(() => document.activeElement.tagName), "TEXTAREA", "no keyboard jumps up");
        });
    }
    await shot(page, scenario + "-phone");
    await page.context().close();
  }

  // Screenshots of the remaining states, both themes.
  if (shots)
    for (const query of ["scenario=math", "scenario=open", "theme=light&scenario=choice", "theme=light&scenario=answered"]) {
      page = await open(query);
      await shot(page, query.replace(/scenario=|theme=/g, "").replace("&", "-") + "-desktop");
      await page.context().close();
    }

  assert.deepEqual(problems, [], "no page errors or console errors");
  console.log(`\n${passed} checks passed`);
} finally {
  await browser.close();
  fs.rmSync(out, { recursive: true, force: true });
}
