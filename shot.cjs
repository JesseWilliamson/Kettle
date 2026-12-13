const { chromium } = require("playwright-core");
(async () => {
  const b = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: ["--no-sandbox"],
  });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  p.on("pageerror", console.error);
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text());
  });
  await p.goto(
    process.argv[2] || "file://" + process.cwd() + "/dist/index.html",
  );
  await p.waitForTimeout(1500);
  await p.screenshot({ path: "Slate.png" });
  await b.close();
})();
