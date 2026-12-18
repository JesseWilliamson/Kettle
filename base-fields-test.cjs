const { chromium } = require("playwright-core");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");
const { parse } = require("yaml");
(async () => {
  const b = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1040, height: 830 } });
    p.setDefaultTimeout(4000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const source = {
      "Grid.base": `filters: file.ext == "md"
properties:
  state: { kettleType: Status }
  topics: { kettleType: Multi-select, kettleOptions: [Arrays, Strings, DP] }
  related: { kettleType: Relation }
  done: { kettleType: Checkbox }
  review: { kettleType: Date }
views:
  - type: table
    name: Queue
    order: [file.name, state, topics, related, done, review, retention]
`,
      "A.md": "---\n# keep\nother: yes\n---\nBody",
      "B.md": "# Second",
    };
    await p.goto(
      pathToFileURL(path.join(process.env.VIEWS_DIST || "dist", "index.html"))
        .href,
    );
    await p.evaluate((source) => {
      localStorage.setItem("slate:id", JSON.stringify("Grid.base"));
      localStorage.setItem("slate:notes", JSON.stringify(source));
    }, source);
    await p.reload();
    const field = (name) => p.getByLabel(name + " for A.md", { exact: true });
    const choose = (option) =>
      p
        .locator(".baseOptions")
        .getByRole("button", { name: option, exact: true })
        .click();
    await field("state").click();
    await choose("In progress");
    await field("topics").click();
    await choose("DP");
    await choose("Strings");
    await p.keyboard.press("Escape");
    await field("related").click();
    await choose("B.md");
    await field("done").check();
    await field("review").fill("2027-01-20");
    await field("review").blur();
    await p
      .locator(".baseBar")
      .getByRole("button", { name: "Properties", exact: true })
      .click();
    await p.getByLabel("Column settings").selectOption("note.retention");
    await p.getByLabel("Property type", { exact: true }).selectOption("Number");
    await p.keyboard.press("Escape");
    await field("retention").fill("90");
    await field("retention").blur();
    const notes = await p.evaluate(() =>
      JSON.parse(localStorage.getItem("slate:notes")),
    );
    assert.match(notes["A.md"], /# keep/);
    assert.deepEqual(parse(notes["A.md"].split("---")[1]), {
      other: "yes",
      state: "In progress",
      topics: ["DP", "Strings"],
      related: "[[/B.md]]",
      done: true,
      review: "2027-01-20",
      retention: 90,
    });
    await p.reload();
    await p.locator('[title="Open B.md"]').waitFor();
    assert.equal(await field("retention").getAttribute("type"), "number");
    assert.deepEqual(errors, []);
    console.log("PASS typed columns and frontmatter round-trip");
  } finally {
    await b.close();
  }
})();
