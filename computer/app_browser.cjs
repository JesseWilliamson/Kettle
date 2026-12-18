// Disposable VM smoke test. The only scripted inputs are label, button and text actions.
const { chromium } = require(
  process.env.KETTLE_PLAYWRIGHT_PATH || "playwright-core",
);
const fs = require("node:fs");
const actions = JSON.parse(fs.readFileSync(0, "utf8"));
const origin = new URL("http://127.0.0.1:" + process.argv[2]).origin;
const target = new URL(process.argv[3], origin);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function snapshot(page) {
  for (const scale of [1, 0.75, 0.5, 0.32, 0.2]) {
    if (scale !== 1)
      await page.setViewportSize({
        width: Math.floor(1200 * scale),
        height: Math.floor(800 * scale),
      });
    const png = await page.screenshot({
      type: "png",
      timeout: 2200,
      animations: "disabled",
    });
    if (png.length <= 400000) return png.toString("base64");
  }
  throw Error("Preview exceeded screenshot size limit");
}
async function run() {
  if (
    target.origin !== origin ||
    !Array.isArray(actions) ||
    actions.length > 10
  )
    throw Error("Invalid preview request");
  const browser = await chromium.launch({
    executablePath: process.env.KETTLE_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
    timeout: 7000,
  });
  const result = { ok: false, text: "" };
  try {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 800 },
      serviceWorkers: "block",
      acceptDownloads: false,
    });
    page.setDefaultTimeout(3200);
    const errors = [];
    page.on("pageerror", (error) => {
      if (errors.length < 5) errors.push(error.message.slice(0, 500));
    });
    await page.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        url.hostname === "127.0.0.1" ||
        url.hostname === "localhost" ||
        url.hostname === "[::1]"
      )
        return route.continue();
      return route.abort();
    });
    const until = Date.now() + 20000;
    let response;
    do {
      try {
        response = await page.goto(target.toString(), {
          waitUntil: "domcontentloaded",
          timeout: 4000,
        });
        break;
      } catch (e) {
        if (!String(e).includes("ERR_CONNECTION_REFUSED")) throw e;
      }
      await pause(280);
    } while (Date.now() < until);
    if (!response) throw Error("Preview server not listening on " + origin);
    try {
      if (!response.ok()) throw Error("HTTP " + response.status());
      for (const action of actions) {
        if (
          typeof action.fill === "string" &&
          typeof action.value === "string"
        ) {
          await page
            .getByLabel(action.fill, { exact: true })
            .fill(action.value);
        } else if (typeof action.click === "string") {
          await page
            .getByRole("button", { name: action.click, exact: true })
            .click();
        } else if (typeof action.expect === "string" && action.expect.trim()) {
          await page
            .getByText(action.expect, { exact: false })
            .first()
            .waitFor({ state: "visible" });
        } else throw Error("Invalid browser action");
      }
      await pause(450);
      if (new URL(page.url()).origin !== origin)
        throw Error("Preview left the requested origin");
      const visible = (await page.locator("body").innerText())
        .trim()
        .slice(0, 3500);
      if (
        !visible &&
        !(await page
          .locator(
            "canvas:visible,img:visible,svg:visible,video:visible,input:visible",
          )
          .count())
      )
        throw Error("Empty page");
      if (errors.length) throw Error(errors.join("\n"));
      result.text =
        "Browser passed · HTTP " +
        response.status() +
        " · " +
        actions.length +
        " actions\n" +
        visible;
      result.ok = true;
    } catch (error) {
      result.text =
        "Browser failed: " +
        [error.message, ...errors].join("\n").slice(0, 5000);
    }
    result.preview = await snapshot(page);
    return result;
  } finally {
    await browser.close();
  }
}
run()
  .then((r) => process.stdout.write(JSON.stringify(r)))
  .catch((e) =>
    process.stdout.write(
      JSON.stringify({
        ok: false,
        text: "Browser failed: " + e.message.slice(0, 3000),
      }),
    ),
  );
