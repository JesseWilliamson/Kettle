const { chromium } = require("playwright-core");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");
const { stringify, parse } = require("yaml");
(async () => {
  const b = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1040, height: 830 } });
    p.setDefaultTimeout(4500);
    const errors = [];
    p.on("pageerror", (e) => {
      console.error(e);
      errors.push(e.message);
    });
    const loc = (sel) => p.locator(sel);
    const btn = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    const field = (name) => p.getByLabel(name, { exact: true });
    const close = () => p.keyboard.press("Escape");
    const base = {
      filters: {
        and: [
          'file.ext == "md"',
          { or: ['file.hasTag("book")', 'file.hasTag("archived")'] },
        ],
      },
      formulas: {
        amount: "cost * 2",
        when: '(date(due) + "1M").format("YYYY-MM-DD")',
        total:
          "[1,2,3,4].filter(value > 1).map(value * 2).reduce(acc + value, 0)",
        names: 'tags.map(value.title()).unique().join(" / ")',
        pattern: 'file.name.replace(/a/g, "e")',
        lazy: 'if(true, "safe", 1 / 0)',
        ref: 'link("Beta", "Details")',
        backlink: "file.backlinks.length",
      },
      summaries: { Rounded: "values.mean().round(1)" },
      views: [
        {
          type: "table",
          name: "Table",
          order: [
            "file.name",
            "formula.amount",
            "formula.when",
            "formula.total",
            "formula.names",
            "formula.pattern",
            "formula.lazy",
            "formula.ref",
            "formula.backlink",
          ],
          sort: [{ property: "note.cost", direction: "DESC" }],
          summaries: { "formula.amount": "Rounded" },
        },
        {
          type: "kanban",
          name: "Board",
          groupBy: { property: "status", direction: "ASC" },
          groupOrder: ["Todo", "Doing", "Done", null],
          order: ["file.name", "cost"],
          image: "cover",
        },
        {
          type: "list",
          name: "List",
          order: ["file.name", "cost", "status"],
          markers: "numbers",
          indentProperties: true,
        },
        {
          type: "cards",
          name: "Cards",
          image: "cover",
          order: ["file.name", "status"],
        },
      ],
    };
    const source = {
      "Books.base": stringify(base),
      "Alpha.md":
        '---\ntags: [book, own]\ndue: 2024-01-31\ncost: 12\nstatus: Todo\ncover: "#7030a0"\n---\n[[Beta]]',
      "Beta.md":
        '---\ntags: [archived]\ndue: 2025-01-01\ncost: 8\nstatus: Doing\ncover: "#1470a0"\n---\n',
      "Outside.md": "Hidden",
    };
    const stored = (k) =>
      p.evaluate((k) => JSON.parse(localStorage.getItem("slate:notes"))[k], k);
    await p.goto(
      pathToFileURL(path.join(process.env.VIEWS_DIST || "dist", "index.html"))
        .href,
    );
    async function seed() {
      await p.evaluate((source) => {
        localStorage.setItem("slate:id", JSON.stringify("Books.base"));
        localStorage.setItem("slate:notes", JSON.stringify(source));
      }, source);
      await p.reload();
      await loc(".slateBase").waitFor();
    }
    await seed();
    const rows = loc("tbody tr");
    if (await loc(".baseWarning").count())
      throw Error(await loc(".baseWarning").innerText());
    assert.equal(await rows.count(), 2);
    assert.deepEqual(await rows.first().locator("td").allTextContents(), [
      "Alpha",
      "24",
      "2024-03-02",
      "18",
      "Book / Own",
      "Alphe",
      "safe",
      "Details",
      "0",
    ]);
    assert.equal(await rows.last().locator("td").last().textContent(), "1");
    assert.match(await loc("tfoot").innerText(), /Rounded 20/);
    await btn("Formulas");
    await field("Formula name").fill("tripled");
    await field("Formula expression").fill("cost * 3");
    await btn("Save formula");
    assert.equal(await rows.first().locator("td").last().textContent(), "36");
    await close();
    await btn("Filter");
    await field("Filter property").selectOption("note.cost");
    await field("Filter operator").selectOption(">");
    await field("Filter value").fill("9");
    await btn("Add condition");
    await btn("Apply filters");
    await close();
    assert.equal(await rows.count(), 1);
    await p.reload();
    await rows.first().waitFor();
    assert.equal(await rows.count(), 1);
    await field("View").selectOption("1");
    assert.equal(await loc(".baseGrid.kanban section").count(), 4);
    assert.equal(await loc(".baseCard figure").count(), 2);
    await field("Move Alpha to group").selectOption("");
    assert.equal(
      parse((await stored("Alpha.md")).split("---")[1]).status,
      null,
    );
    await field("Move Alpha to group").selectOption("Done");
    assert.equal(
      parse((await stored("Alpha.md")).split("---")[1]).status,
      "Done",
    );
    await field("View").selectOption("2");
    assert.equal(await loc(".baseListItem.nested").count(), 2);
    await field("View").selectOption("3");
    assert.equal(await loc(".baseCard figure").count(), 2);
    await p.setViewportSize({ width: 390, height: 844 });
    await field("View").selectOption("1");
    assert(
      await loc(".slateBase").evaluate(
        (x) => x.clientWidth <= 390 && x.clientWidth > 0,
      ),
    );
    await field("Move Beta to group").selectOption("Todo");
    assert.equal(
      parse((await stored("Beta.md")).split("---")[1]).status,
      "Todo",
    );
    await p.setViewportSize({ width: 1040, height: 830 });
    await btn("New note in Done");
    await field("New note name").fill("Added by base");
    await btn("Create note");
    await p.waitForFunction(
      () => JSON.parse(localStorage.getItem("slate:notes"))["Added by base.md"],
    );
    assert.equal(
      parse((await stored("Added by base.md")).split("---")[1]).status,
      "Done",
    );
    // Independent external Base exercising computed values, labels and filters.
    const formulas = {
      tasks:
        'note.filter(key.startsWith("task")).map(key + "=" + value).join(", ")',
      dateSpan: "(dates.latest() - dates.earliest()).days",
      hours: '(duration("PT1H30M") + duration("30m")).minutes',
      nested: "([1] + [[2,[3]], 4]).flat().sum()",
      target: 'file.links.filter(value.linksTo(file("Beta"))).length',
      reverse: 'link("Beta").linksTo(file("Alpha"))',
      tags: 'file.tags.filter(value.matches("#top")).join(" | ")',
      truth: 'if([] || duration("0s"), "bad", "good")',
      number: 'number("3.25 kg")',
      compare: '"Blue Sky".contains("sky") && [1, 2].isType("List")',
      mixed: '[null, "unknown", "2025-03-03"].earliest().format("YYYY-MM-DD")',
    };
    source["Alpha.md"] =
      "---\ntask1: red\ntask2: blue\ndates: [2024-02-28, 2024-03-02]\ntags: [Top/Team]\n---\n[[Beta]]";
    source["Books.base"] = stringify({
      filters: {
        and: [
          'file.hasTag("TOP")',
          'file.tags.contains("#top")',
          'file.hasLink("Beta")',
        ],
      },
      formulas,
      views: [
        {
          type: "table",
          name: "Imported",
          order: Object.keys(formulas).map((k) => "formula." + k),
        },
      ],
    });
    await seed();
    if (await loc(".baseWarning").count())
      throw Error(await loc(".baseWarning").innerText());
    assert.equal(await rows.count(), 1);
    assert.deepEqual(await rows.first().locator("td").allTextContents(), [
      "task1=red, task2=blue",
      "3",
      "120",
      "10",
      "1",
      "false",
      "#Top/Team",
      "good",
      "3.25",
      "true",
      "2025-03-03",
    ]);
    console.log(
      "PASS calendar rollover, ISO durations, object map/filter, date lists, recursive flatten, link targets, nested tags and truthiness",
    );
    source["Alpha.md"] = "---\ntags: [book]\n---\n[[Beta]]";
    source["Books.base"] = stringify({
      ...base,
      formulas: { ...base.formulas, total: '"x".repeat(500000000)' },
    });
    await seed();
    assert.match(await loc(".baseWarning").innerText(), /limit/i);
    source["Books.base"] = stringify({
      ...base,
      formulas: { ...base.formulas, total: "formula.total" },
    });
    await seed();
    assert.match(await loc(".baseWarning").innerText(), /Circular/);
    assert.deepEqual(errors, []);
    console.log(
      "PASS Bases filters, bounded formulas, date arithmetic, regex, lists, links, summaries, grouping, covers, mobile moves and persistence",
    );
  } finally {
    await b.close();
  }
})();
