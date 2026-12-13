const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { parse } = require("yaml");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
(async () => {
  const b = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1280, height: 830 } });
    p.setDefaultTimeout(4000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(
      pathToFileURL(
        path.join(process.env.PROPERTY_DIST || "dist", "index.html"),
      ).href,
    );
    const btn = (n) =>
      p.getByRole("button", { name: n, exact: true }).first().click();
    const panel = p.locator(".right .prop-panel");
    const field = (n) => panel.getByLabel(n, { exact: true });
    const stored = async () =>
      p.evaluate(
        () => JSON.parse(localStorage.getItem("slate:notes"))["Fixture.md"],
      );
    const data = async () => parse((await stored()).split("---")[1]);
    async function load(src) {
      await p.evaluate((src) => {
        localStorage.setItem("slate:id", JSON.stringify("Fixture.md"));
        localStorage.setItem(
          "slate:notes",
          JSON.stringify({
            "Fixture.md": src,
            "Other.md": "---\nstatus: Ready\n---\n",
          }),
        );
      }, src);
      await p.reload();
      await p.locator("main").waitFor();
      if (!(await p.locator(".right").count()))
        await btn("Toggle right sidebar");
      await btn("Properties");
      await panel.waitFor();
    }
    const raw =
      '---\r\n# untouched\r\nstatus: "Draft" # label\r\nquantity: 3 # items\r\naliases:\r\n  - Uno\r\n  - One\r\nnested:\r\n  keep: true\r\n---\r\nBody\r\n';
    await load(raw);
    await field("quantity").fill("14");
    await field("quantity").press("Enter");
    assert.equal(await stored(), raw.replace("quantity: 3", "quantity: 14"));
    await field("aliases").fill("One, Two");
    await field("aliases").press("Enter");
    assert.deepEqual((await data()).aliases, ["One", "Two"]);
    const add = async (name, type, value) => {
      await btn("Add property");
      await field("Property name").fill(name);
      await panel.getByRole("combobox", { name: "Property type" }).click();
      await p.getByRole("option", { name: type, exact: true }).click();
      if (type === "Checkbox") await field("Property value").check();
      else await field("Property value").fill(value);
      await btn("Save property");
    };
    await add("read", "Checkbox");
    assert.equal((await data()).read, true);
    await field("read").uncheck();
    assert.equal((await data()).read, false);
    await add("published", "Date", "2026-11-02");
    assert.equal((await data()).published, "2026-11-02");
    await btn("Edit property status");
    await field("Property name").fill("phase");
    await btn("Save property");
    assert.match(await stored(), /phase: "Draft" # label/);
    await btn("Remove property aliases");
    await btn("Confirm removal");
    const result = await data();
    assert(!Object.hasOwn(result, "aliases"));
    assert.deepEqual(result.nested, { keep: true });
    assert((await stored()).endsWith("---\r\nBody\r\n"));
    await btn("All properties");
    await field("Find a property").fill("phase");
    assert.equal(await panel.locator(".prop-item").count(), 1);
    await panel.locator(".prop-item").first().click();
    assert.equal(
      await p.locator(".query input").first().inputValue(),
      '["phase"]',
    );
    await load("---\nbroken: [bad\n---\nBody");
    assert.equal(await panel.getByRole("alert").count(), 1);
    await load("Body");
    await add("new flag", "Text", "true");
    assert.equal((await data())["new flag"], "true");
    assert.deepEqual(errors, []);
    console.log(
      "PASS properties typed values, lists, rename, remove, search, CRLF and comments, malformed YAML and plain notes",
    );
  } finally {
    await b.close();
  }
})();
