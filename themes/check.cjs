// Run after npm run build. Optional arguments set HTML path and screenshot directory.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright-core");
const names = ["Dovetail", "Folio", "Mulberry", "Alpine"];
const html = pathToFileURL(
    path.resolve(process.argv[2] || "dist/index.html"),
  ).href,
  dir = process.argv[3];
if (dir) fs.mkdirSync(dir, { recursive: true });
const rgb = (s) =>
  s
    .slice(1)
    .match(/../g)
    .map((x) => parseInt(x, 16));
function luminance(col) {
  return rgb(col)
    .map((x) => x / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
}
function contrast(a, b) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
(async () => {
  const b = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    p.setDefaultTimeout(3000);
    const errors = [];
    p.on("pageerror", (e) => {
      errors.push(e);
      console.error(e);
    });
    await p.goto(html);
    const settings = () =>
      p.getByRole("button", { name: "Settings", exact: true }).first().click();
    const close = () => p.keyboard.press("Escape");
    const choose = async (name) => {
      await p.getByRole("combobox", { name: "Theme", exact: true }).click();
      await p.getByRole("option", { name, exact: true }).click();
      await p.waitForSelector('body[data-theme="' + name + '"]');
    };
    for (const mode of ["dark", "light"]) {
      if (mode === "light") {
        await settings();
        await p.getByText("Light theme", { exact: true }).click();
        await close();
      }
      for (const name of names) {
        const manifest = JSON.parse(
          fs.readFileSync(path.join(__dirname, name, "manifest.json"), "utf8"),
        );
        assert.equal(manifest.name, name);
        await settings();
        await choose(name);
        await close();
        await p.waitForSelector("body.theme-" + mode);
        await p.mouse.move(1, 1);
        const sample = () =>
          p.evaluate(() => {
            const el = document.querySelector(".graph canvas");
            const style = getComputedStyle(el),
              token = (t) => style.getPropertyValue("--" + t).trim();
            const ctx = el.getContext("2d");
            const pixels = ctx.getImageData(0, 0, el.width, el.height).data;
            const node = token("graph-node")
              .slice(1)
              .match(/../g)
              .map((x) => parseInt(x, 16));
            let solid = 0;
            for (let i = 0; i < pixels.length; i += 4)
              if (
                pixels[i] === node[0] &&
                pixels[i + 1] === node[1] &&
                pixels[i + 2] === node[2] &&
                pixels[i + 3] === 255
              )
                solid++;
            return {
              solid,
              bg: token("bg"),
              side: token("side"),
              normal: token("text"),
              muted: token("muted"),
              dim: token("dim"),
              link: token("link-color"),
              node: token("graph-node"),
              font: getComputedStyle(document.querySelector("article"))
                .fontFamily,
              clipped: document.documentElement.scrollWidth > innerWidth,
            };
          });
        // Wait for the graph's opacity animation before checking exact palette bytes.
        let vars = await sample();
        for (let i = 0; vars.solid <= 10 && i < 50; i++) {
          await p.waitForTimeout(100);
          vars = await sample();
        }
        if (dir)
          await p.screenshot({
            path: path.join(dir, name + "-" + mode + ".png"),
          });
        const ratio = [
          contrast(vars.normal, vars.bg),
          contrast(vars.link, vars.bg),
          contrast(vars.muted, vars.side),
          contrast(vars.dim, vars.side),
        ];
        console.log(
          name,
          mode,
          ratio.map((x) => x.toFixed(2)).join("/"),
          vars.solid,
        );
        assert.ok(Math.min(...ratio) >= 4.5, "Contrast below 4.5");
        assert.ok(contrast(vars.node, vars.bg) >= 3);
        assert.ok(vars.solid > 10, "Graph did not repaint its nodes");
        assert.equal(vars.clipped, false);
        if (name === "Folio") assert.match(vars.font, /Georgia|Charter/);
      }
    }
    await settings();
    await p
      .locator(".theme-settings input[type=file]")
      .last()
      .setInputFiles({
        name: "local.css",
        mimeType: "text/css",
        buffer: Buffer.from("body { --h2-color: #117733; }"),
      });
    await p
      .locator(".theme-settings label")
      .filter({ hasText: "local" })
      .getByRole("switch")
      .click();
    await close();
    await p.reload();
    await p.waitForSelector("body[data-theme=Alpine].theme-light");
    assert.equal(
      await p
        .locator("article .h2")
        .first()
        .evaluate((n) => getComputedStyle(n).color),
      "rgb(17, 119, 51)",
    );
    await p.keyboard.press("Control+Shift+0");
    await p.waitForSelector("body[data-theme=Default]");
    assert.notEqual(
      await p
        .locator("article .h2")
        .first()
        .evaluate((n) => getComputedStyle(n).color),
      "rgb(17, 119, 51)",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS eight appearances, contrast, graph repaint, snippet persistence, reset",
    );
  } finally {
    await b.close();
  }
})();
