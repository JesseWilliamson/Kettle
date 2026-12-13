// Opt-in failure evidence for Playwright suites that launch Chromium directly.
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright-core");
const out = process.env.FILAMENT_DIAGNOSTICS;
let count = 0;
const launch = chromium.launch.bind(chromium);

chromium.launch = async (...args) => {
  const browser = await launch(...args);
  const create = browser.newContext.bind(browser);
  const flushes = [];
  browser.newContext = async (...options) => {
    const ctx = await create(...options);
    const name = process.pid + "-" + ++count;
    fs.mkdirSync(out, { recursive: true });
    const file = (suffix) => path.join(out, name + suffix);
    const log = (message) =>
      fs.appendFileSync(file(".log"), String(message).slice(0, 2000) + "\n");
    ctx.on("page", (page) => {
      page.on("pageerror", log);
      page.on("console", (msg) => {
        if (["warning", "error"].includes(msg.type())) log(msg.text());
      });
    });
    await ctx.tracing.start({ screenshots: true, snapshots: true }).catch(log);
    let saved;
    const flush = () =>
      (saved ??= (async () => {
        for (const [i, page] of ctx.pages().entries()) {
          await page
            .screenshot({ path: file("-" + i + ".png"), timeout: 2000 })
            .catch(log);
        }
        await ctx.tracing.stop({ path: file(".zip") }).catch(log);
      })());
    flushes.push(flush);
    const close = ctx.close.bind(ctx);
    ctx.close = async (...options) => {
      await flush();
      return close(...options);
    };
    return ctx;
  };
  const close = browser.close.bind(browser);
  browser.close = async (...args) => {
    await Promise.all(flushes.map((f) => f()));
    return close(...args);
  };
  return browser;
};
