const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1640, height: 1024 } });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(6000);
    await p.goto(pathToFileURL(resolve("dist/index.html")).href);
    await p.getByRole("button", { name: "Create new note" }).click();
    await p.getByPlaceholder("Name or folder/name").fill("Home");
    await p.getByRole("button", { name: "Create", exact: true }).click();
    await p.waitForTimeout(1500);
    const doc = p.locator(".cm-content").first();
    await doc.click();
    await p.keyboard.type("Gate 17");
    await p.waitForTimeout(1500);
    const text = () => doc.innerText();
    await p.getByRole("button", { name: "AI chat", exact: true }).first().click();
    const side = p.locator(".right .slate-chat");
    await side.getByRole("button", { name: "Attach current note" }).click();
    await side.locator("textarea").fill("/append Trip confirmed");
    await side.getByRole("button", { name: "Send message" }).click();
    await side.getByText(/^Edited .+\.md\.$/).waitFor();
    await side.locator(".sc-edit").getByText("Edited", { exact: true }).waitFor();
    assert.match(await text(), /Gate 17\s*Trip confirmed/);
    assert.equal(await side.getByRole("button", { name: "Apply edit" }).count(), 0);
    await side.locator("textarea").fill("/replace Gate 17 => Gate 20");
    await side.getByRole("button", { name: "Send message" }).click();
    await side.getByText(/^Edited .+\.md\.$/).nth(1).waitFor();
    assert.match(await text(), /Gate 20\s*Trip confirmed/);
    console.log("PASS /append and /replace edit the note directly, with no review step");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
