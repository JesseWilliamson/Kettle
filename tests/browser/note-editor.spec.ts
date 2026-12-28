// Writing a note: Markdown as it is typed, menus, blocks that move, tables,
// pasting, and what has to stay as it was.
import type { Page } from "@playwright/test";
import { noteOf, seed, sourceId, written } from "../support/account";
import { at, expect, noOverflow, test, type OpenOptions } from "../support/app";

const id = "note_Seed00000001";
type Open = (options?: OpenOptions) => Promise<{ page: Page; db: any; ui: any }>;
async function note(open: Open, text: string, more: OpenOptions = {}) {
  const db = more.db ?? seed();
  db.notes.push(written({ title: "Note", text }));
  const opened = await open({ db, at: "/note/" + id, ...more });
  const { page, ui } = opened;
  await ui.noteText.waitFor();
  await expect(ui.noteText).toHaveAttribute("contenteditable", "true");
  /** The text as it is now: the draft, or what was saved. */
  const now = async () =>
    (await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.includes("note-draft:"));
      return key ? (JSON.parse(localStorage.getItem(key)!).text as string) : null;
    })) ?? db.notes.find((n: any) => n.id === id).text;
  const paste = (html: string, plain = "") =>
    page.evaluate(
      ([html, plain]) => {
        const data = new DataTransfer();
        if (html) data.setData("text/html", html);
        data.setData("text/plain", plain);
        document.querySelector(".ne")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      },
      [html, plain],
    );
  const press = async (...keys: string[]) => {
    for (const key of keys) await page.keyboard.press(key);
  };
  return { ...opened, now, paste, press, type: (words: string) => page.keyboard.type(words), text: (to: string) => expect.poll(now).toBe(to), at: (words: string) => ui.noteText.getByText(words, { exact: true }).first() };
}

test("Markdown turns into the real thing as it is typed", async ({ open }) => {
  const { ui, type, press, text } = await note(open, "");
  await ui.noteText.click();
  await type("## Heading");
  await press("Enter");
  await type("Some **bold**, *it*, `code`, ~~no~~, ==yes== and $x^2$ for $5 and $6");
  await press("Enter");
  await expect(ui.noteText.locator("strong")).toHaveText("bold");
  await type("- one");
  await press("Enter");
  await type("two");
  await press("Enter", "Tab");
  await type("deep");
  await press("Enter", "Enter", "Enter");
  await type("[] task");
  await press("Enter", "Enter");
  await type("```js");
  await press("Enter");
  await type("**a** = 1");
  await press("Control+Enter");
  await type("---");
  await type("> quote");
  await text("## Heading\n\nSome **bold**, *it*, `code`, ~~no~~, ==yes== and $x^2$ for $5 and $6\n\n- one\n- two\n  - deep\n- [ ] task\n\n```javascript\n**a** = 1\n```\n\n---\n\n> quote");
});

test("Undo and Backspace give back what was typed", async ({ open }) => {
  const { ui, type, press, text } = await note(open, "");
  await ui.noteText.click();
  await type("# ");
  await press("Control+z");
  await type("x");
  await text("\\# x");
  await press("Control+a", "Control+a", "Backspace");
  await type("**b**");
  await expect(ui.noteText.locator("strong")).toHaveCount(1);
  await press("Backspace");
  await expect(ui.noteText.locator("strong")).toHaveCount(0);
  await text("\\*\\*b\\*\\*");
});

test("the menu of / is used by keyboard and by mouse", async ({ open }) => {
  const { page, ui, type, press, text } = await note(open, "First");
  await ui.noteText.click();
  await press("Control+End", "Enter");
  await type("/tog");
  const menu = page.getByRole("listbox");
  await expect(menu.getByRole("option", { selected: true })).toHaveText(/^Toggle/);
  await expect(ui.noteText, "a screen reader hears which").toHaveAttribute("aria-activedescendant", /.+/);
  await press("Enter");
  await type("Title");
  await press("Enter");
  await type("inside");
  await text("First\n\n> [!toggle]+ Title\n> inside");
  await press("Control+End", "Enter", "Enter");
  await type("/head");
  await menu.getByRole("option", { name: /Heading 2/ }).click();
  await type("Below");
  await text("First\n\n> [!toggle]+ Title\n> inside\n\n## Below");
  // Escape leaves the words alone, and Enter is Enter again.
  await press("Enter");
  await type("and/or");
  await expect(menu).toHaveCount(0);
  await type(" /tab");
  await menu.waitFor();
  await press("Escape");
  await expect(menu).toHaveCount(0);
  await press("Enter");
  await text("First\n\n> [!toggle]+ Title\n> inside\n\n## Below\n\nand/or /tab");
});

test("opening, looking and folding change nothing, and an edit changes only its block", async ({ open }) => {
  const odd = "---\ntags: [a]\nmade-by:   me\n---\n\nSetext\n======\n\n*  star\n*  list\n\n\n\n| a|b |\n|-|:-:|\n|1|2|\n\n<b>raw</b> &amp; __bold__\n\n> [!toggle]- T\n> hidden\n\nlast\n";
  const { page, ui, db, type, press, now, text } = await note(open, odd);
  await ui.noteText.getByText("last", { exact: true }).click();
  await ui.noteText.getByRole("button", { name: /Open|Show|Unfold/ }).first().click();
  await press("ArrowUp", "ArrowDown", "Escape");
  await page.waitForTimeout(300);
  expect(await now()).toBe(odd);
  expect(db.log).not.toContain("/v2/notes/save");
  await expect(ui.noteText).not.toContainText("made-by");
  await ui.noteText.getByText("last", { exact: true }).click();
  await press("End");
  await type("!");
  await text(odd.replace("last", "last!"));
});

test("a formula is shown while it is typed, and says what is wrong with it", async ({ open }) => {
  const { page, ui, type, press, text, at } = await note(open, "Before");
  await ui.noteText.click();
  await press("Control+End", "Enter");
  await type("$$");
  const box = page.getByRole("dialog", { name: "Formula" });
  await expect(box.getByLabel("LaTeX")).toBeFocused();
  await type("\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}");
  await expect(ui.noteText.locator(".katex-display")).toBeVisible();
  await type("\\frac{");
  await expect(box.getByRole("status")).not.toBeEmpty();
  await box.getByLabel("LaTeX").fill("a = b");
  await press("Escape");
  await type("After");
  await text("Before\n\n$$\na = b\n$$\n\nAfter");
  // Words become one, and pressing it opens it again.
  await at("After").dblclick();
  await press("Control+Shift+e");
  await expect(box.getByLabel("LaTeX")).toHaveValue("After");
  await box.getByLabel("LaTeX").fill("y_1");
  await press("Enter");
  await text("Before\n\n$$\na = b\n$$\n\n$y_1$");
  await ui.noteText.locator(".katex").last().click();
  await expect(box.getByLabel("LaTeX")).toHaveValue("y_1");
});

test("the shortcuts of Notion", async ({ open }) => {
  const { ui, press, text, at, type } = await note(open, "one\n\ntwo\n\nthree");
  await at("two").click();
  await press("Control+Shift+4");
  await press("Control+Enter");
  await text("one\n\n- [x] two\n\nthree");
  await press("Control+Shift+ArrowUp");
  await text("- [x] two\n\none\n\nthree");
  await press("Control+d");
  await text("- [x] two\n- [x] two\n\none\n\nthree");
  await press("Control+z", "Control+z");
  await text("one\n\n- [x] two\n\nthree");
  await press("Control+Shift+z");
  await text("- [x] two\n\none\n\nthree");
  await at("three").dblclick();
  await press("Control+b", "Control+i");
  await text("- [x] two\n\none\n\n***three***");
  // Whole blocks: Escape, arrows with Shift, then what the keys do.
  await at("one").click();
  await press("Escape", "Shift+ArrowDown", "Delete");
  await text("- [x] two");
  await press("Control+z");
  await text("- [x] two\n\none\n\n***three***");
  await press("Control+a", "Control+a", "Control+a", "Delete");
  await expect(ui.noteText).toHaveText("");
  await type("again");
  await text("again");
});

test("the handle drags a block, also beside another", async ({ open }) => {
  const { page, press, text, at } = await note(open, "one\n\ntwo\n\nthree");
  const handle = page.getByRole("button", { name: "Move, or open the block’s menu" });
  const drag = async (words: string, to: { x: number; y: number }) => {
    await at(words).hover();
    await handle.hover();
    await page.mouse.down();
    await page.mouse.move(to.x - 30, to.y - 8, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
  };
  const box = async (words: string) => (await at(words).boundingBox())!;
  let one = await box("one");
  await drag("three", { x: one.x + 60, y: one.y + 2 });
  await text("three\n\none\n\ntwo");
  one = await box("one");
  await drag("two", { x: one.x + one.width - 4, y: one.y + one.height / 2 });
  await expect.poll(async () => (await box("two")).x - (await box("one")).x).toBeGreaterThan(200);
  await text("three\n\n> [!columns]\n> > [!column]\n> > one\n>\n> > [!column]\n> > two");
  await press("Control+z", "Control+z");
  await text("one\n\ntwo\n\nthree");
  // Its menu.
  await at("two").hover();
  await handle.click();
  await page.getByRole("menuitem", { name: /^Delete/ }).click();
  await text("one\n\nthree");
});

test("the space between columns is dragged to share the width out", async ({ open }) => {
  const { page, text, at } = await note(open, "> [!columns]\n> > [!column]\n> > one\n> >\n> > more\n> >\n> > last\n>\n> > [!column]\n> > two");
  const right = (await at("two").boundingBox())!;
  const last = (await at("last").boundingBox())!;
  await page.mouse.move(right.x - 20, last.y + 12);
  await page.mouse.down();
  await page.mouse.move(right.x - 156, last.y + 12, { steps: 4 });
  await page.mouse.up();
  await text("> [!columns]\n> > [!column|30]\n> > one\n> >\n> > more\n> >\n> > last\n>\n> > [!column|70]\n> > two");
});

test("a table grows, moves and loses rows and columns", async ({ open }) => {
  const { page, ui, type, press, text, at } = await note(open, "| a | b |\n| --- | --- |\n| 1 | $x$ |");
  await at("1").click();
  await press("Tab", "Tab");
  await type("new");
  await text("| a | b |\n| --- | --- |\n| 1 | $x$ |\n| new |  |");
  await at("b").hover();
  await page.getByRole("button", { name: "Add a column" }).click();
  await expect(ui.noteText.locator("tr").first().locator("th, td")).toHaveCount(3);
  await at("b").hover();
  await page.getByRole("button", { name: "Column", exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await at("1").hover();
  await page.getByRole("button", { name: "Row", exact: true }).click();
  await page.getByRole("menuitem", { name: "Move down" }).click();
  await text("| a |  |\n| --- | --- |\n| new |  |\n| 1 |  |");
});

test("what is pasted from pages becomes blocks, without anything that runs", async ({ open }) => {
  const { page, now, paste, press, ui } = await note(open, "");
  await ui.noteText.click();
  const cases: [string, string, string?][] = [
    ["<h2>Head</h2><p>Some <b>bold</b>, <i>it</i> and <a href='https://a.org/x'>a link</a>.</p><script>window.bad=1</script><style>p{}</style>", "## Head\n\nSome **bold**, *it* and [a link](https://a.org/x)."],
    ["<p>x <a href='javascript:window.bad=1'>bad</a><img src=x onerror='window.bad=1'><b>y</b></p>", "x bad**y**"],
    ["<ul><li>a<ul><li>b</li></ul></li><li><input type=checkbox checked> done</li></ul><ol start=3><li>c</li><li>d</li></ol>", "- a\n  - b\n- [x] done\n\n3. c\n4. d"],
    ["<pre><code class='language-py'>a = 1\n  b</code></pre><p><b>t</b></p>", "```python\na = 1\n  b\n```\n\n**t**"],
    ["<blockquote><p>q</p></blockquote><hr><details><summary>S</summary><p>in</p></details>", "> q\n\n---\n\n> [!toggle]- S\n> in"],
    ["<p>So <span class='katex'><span class='katex-mathml'><math><semantics><mrow><mi>x</mi></mrow><annotation encoding='application/x-tex'>x^2</annotation></semantics></math></span><span class='katex-html' aria-hidden='true'>x2</span></span> <b>is</b></p>", "So $x^2$ **is**"],
    ["<b style='font-weight:normal' id='docs-internal-guid-1'><p><span style='font-weight:700'>Bold</span><span style='font-weight:400'> not</span></p></b>", "**Bold** not"],
    ["<p><b>p</b></p><img alt='Alt' src='https://a.org/i.png'><img src='data:image/png;base64,AAAA'><svg onload='window.bad=1'></svg><iframe src='https://a.org'></iframe>", "**p**\n\n![Alt](https://a.org/i.png)"],
    ["<table><tr><th colspan=2>h</th></tr><tr><td>1</td><td style='text-align:right'>2</td></tr></table>", "| h |  |\n| --- | --- |\n| 1 | 2 |"],
    ["<pre># A\n- b</pre>", "# A\n\n- b", "# A\n- b"],
    ["<meta><table><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></table>", "| a | b |\n| --- | --- |\n| 1 | 2 |", "a\tb\n1\t2"],
    ["", "- x\n- y", "- x\n- y"],
  ];
  for (const [html, expected, plain] of cases) {
    await press("Control+a", "Control+a", "Backspace");
    await expect.poll(now).toBe("");
    await paste(html, plain ?? "plain");
    await expect.poll(now, { message: html.slice(0, 80) }).toBe(expected);
  }
  expect(await page.evaluate(() => (window as any).bad)).toBeUndefined();
  await expect(ui.noteText.locator("script, iframe, svg[onload]")).toHaveCount(0);
});

test("nothing from another site loads by itself", async ({ open }) => {
  const asked: string[] = [];
  const { page, ui } = await note(open, "![A picture](https://elsewhere.example/a.png)\n\n![A video](https://www.youtube.com/watch?v=dQw4w9WgXcQ)\n\n<img src=\"https://elsewhere.example/b.png\">\n\n![](javascript:window.bad=1)", { init: "" });
  page.on("request", (r) => /elsewhere|youtube/.test(r.url()) && asked.push(r.url()));
  await expect(ui.noteText.getByRole("button", { name: "Show" }).first()).toBeVisible();
  await page.reload();
  await expect(ui.noteText.getByRole("button", { name: "Show" }).first()).toBeVisible();
  await page.waitForTimeout(500);
  expect(asked).toEqual([]);
  await expect(page.locator(".ne iframe")).toHaveCount(0);
});

test("copying gives Markdown and rich text, and comes back whole", async ({ open }) => {
  const source = "## H\n\n- a\n  - [x] b\n\n$$\nx\n$$\n\nw **s**";
  const { page, press, text, type, at } = await note(open, source);
  await at("H").click();
  await press("Control+a", "Control+a", "Control+a");
  const copied = await page.evaluate(() => {
    const data = new DataTransfer();
    document.querySelector(".ne")!.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
    return { html: data.getData("text/html"), text: data.getData("text/plain") };
  });
  expect(copied.text).toBe(source);
  expect(copied.html).toMatch(/<h2[^>]*>H<\/h2>/);
  expect(copied.html).toMatch(/<ul>\s*<li>/);
  expect(copied.html).toMatch(/<strong>s<\/strong>/);
  await press("Delete");
  await type("x");
  await text("x");
});

test("nothing turns into anything while an input method is composing", async ({ open }) => {
  const { page, ui, type, press, text } = await note(open, "");
  const ime = await page.context().newCDPSession(page);
  const compose = async (steps: string[], done = steps.at(-1)!) => {
    for (const s of steps) await ime.send("Input.imeSetComposition", { text: s, selectionStart: s.length, selectionEnd: s.length });
    await ime.send("Input.insertText", { text: done });
  };
  await ui.noteText.click();
  // Telex, which rewrites the word as it goes.
  await compose(["t", "ti", "tie", "tiê", "tiên", "tiêng", "tiếng"]);
  await type(" ");
  await compose(["v", "vi", "vie", "viê", "viêt", "việt"], "Việt");
  await type(" **");
  await compose(["d", "đ", "đa", "đâ", "đâm", "đậm"]);
  await type("** ");
  await text("tiếng Việt **đậm**");
  await press("Enter");
  // Kana that become kanji, with a sign that would start a list.
  await type("- ");
  await compose(["に", "にほ", "にほん", "日本"]);
  await press("Enter");
  await ime.send("Input.imeSetComposition", { text: "**a**", selectionStart: 5, selectionEnd: 5 });
  await expect(ui.noteText.locator("strong"), "still being composed").toHaveCount(1);
  await ime.send("Input.insertText", { text: "語" });
  await text("tiếng Việt **đậm**\n\n- 日本\n- 語");
  // The menu waits for the word.
  await press("Enter", "Enter");
  await type("/");
  await compose(["t", "ta", "tab"]);
  await expect(page.getByRole("option", { selected: true })).toHaveText(/^Table/);
});

test("links to notes, tags and dates", async ({ open }) => {
  const db = seed();
  db.notes.push(written({ id: "note_Other0000001", title: "Tides", text: "#sea [[Note]]" }));
  const { page, ui, type, press, now } = await note(open, "", { db });
  await ui.noteText.click();
  await type("See [[tid");
  await page.getByRole("option", { name: /Tides/ }).waitFor();
  await press("Enter");
  await type("on @tod");
  await press("Enter");
  await type("about #se");
  await page.getByRole("option", { name: /sea/ }).waitFor();
  await press("Enter");
  await expect.poll(now).toMatch(/^See \[\[[^\]]+\]\] on .*\d{4}-\d\d-\d\d.* about #sea ?$/);
  // The editor is gone between letting go of the button and the click only
  // sometimes; here the click comes to a link that nobody listens to any more.
  const link = ui.noteText.getByRole("link", { name: "Tides" });
  await page.evaluate(() => ((window as any).stays = true));
  await link.evaluate((a) => a.addEventListener("mouseup", () => setTimeout(() => {
    const left = document.body.appendChild(a.cloneNode(true)) as HTMLElement;
    left.click();
    left.remove();
  })));
  await link.click();
  await at(page, "/note/note_Other0000001");
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as any).stays), "the page isn't loaded anew").toBe(true);
  await expect(ui.noteTitle).toHaveValue("Tides");
  await page.getByRole("button", { name: "Details" }).click();
  await page.getByRole("region", { name: "Linked from" }).getByRole("link", { name: "Note" }).waitFor();
});

test("title, tags and icon are properties of the note", async ({ open }) => {
  const { page, press, text } = await note(open, "---\nsource: me\n---\nWords");
  await page.getByRole("button", { name: "Note options" }).click();
  await page.getByRole("menuitem", { name: "Tags" }).click();
  await page.getByLabel("Add tag").fill("maths");
  await press("Enter");
  await text("---\nsource: me\ntags:\n  - maths\n---\nWords");
  await page.getByRole("button", { name: "Remove tag maths" }).click();
  await text("---\nsource: me\n---\nWords");
  await page.getByRole("button", { name: "Note options" }).click();
  await page.getByRole("menuitem", { name: "Icon" }).click();
  await page.getByLabel("Search icons").fill("rocket");
  await press("Enter");
  await text("---\nsource: me\nicon: 🚀\n---\nWords");
});

test("what Learnbetter has is shown in a note", async ({ open }) => {
  const db = seed();
  const other = sourceId("Maths/Primes.md");
  const { page, ui, type, press, now } = await note(open, "", { db });
  await ui.noteText.click();
  await type("/another");
  await press("Enter");
  await page.getByRole("option", { name: /Primes/ }).click();
  await expect(ui.noteText.getByRole("group", { name: "Primes" }).getByRole("heading", { name: "Euclid’s argument" })).toBeVisible();
  await press("Control+End");
  await type("/piece");
  await press("Enter");
  await type("infinitely");
  await page.getByRole("option", { name: /Infinitely many primes/ }).click();
  await expect(ui.noteText.getByRole("link", { name: /Infinitely many primes/ })).toBeVisible();
  await expect.poll(now).toBe(`![[${other}]]\n\n![[n_InfPrimes001]]`);
});

test("a picture is pasted, stored and resized", async ({ open }) => {
  const { page, ui, now } = await note(open, "Before");
  await ui.noteText.click();
  await page.keyboard.press("Control+End");
  await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 600, height: 300 });
    canvas.getContext("2d")!.fillRect(0, 0, 300, 300);
    const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), "image/png"));
    const data = new DataTransfer();
    data.items.add(new File([blob], "photo.png", { type: "image/png" }));
    document.querySelector(".ne")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect.poll(now).toMatch(/^Before\n\n!\[\[pic_[\w-]+\.(png|jpg|webp)\]\]$/);
  await ui.noteText.locator("figure img, .ne-embed img, img[src^=blob]").first().click();
  await page.getByRole("slider").or(page.getByLabel("Width. Arrow keys change it")).focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(now).toMatch(/\|\d+\]\]$/);
});

test("on a phone everything is in the bar above the keyboard", async ({ open }) => {
  const { page, ui, text, type } = await note(open, "one\n\n- two\n- three", { phone: true });
  await ui.noteText.getByText("three").tap();
  const bar = page.getByRole("toolbar", { name: "Blocks" });
  for (const button of await bar.getByRole("button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await bar.getByRole("button", { name: "Further in" }).tap();
  await text("one\n\n- two\n  - three");
  await bar.getByRole("button", { name: "Add a block" }).tap();
  await type("todo");
  await page.getByRole("option", { name: /To-do/ }).tap();
  await type("four");
  await text("one\n\n- two\n  - three\n  - [ ] four");
  await noOverflow(page);
});

test("long notes with many formulas stay quick", async ({ open }, info) => {
  const part = (n: number) => `## Part ${n}\n\nLet $x_{${n}} = \\sqrt{${n}}$ and **so on**, with enough words to make a line that wraps around at least once in the page.\n\n- first $a_{${n}}$\n- second\n\n`;
  const long = Array.from({ length: 620 }, (_, n) => part(n)).join("") + "the end";
  expect(long.length).toBeGreaterThan(100_000);
  const db = seed();
  db.notes.push(written({ title: "Note", text: long }));
  const { page, ui } = await open({ db, at: "/library" });
  // The editor is there already, from another note.
  await ui.row("Primes").click();
  await ui.noteText.waitFor();
  await page.goBack();
  const opened = await page.evaluate(async () => {
    const link = [...document.querySelectorAll<HTMLElement>("table a")].find((a) => a.textContent === "Note")!;
    const start = performance.now();
    link.click();
    while (!document.querySelector(".ne")?.textContent?.startsWith("Part 0")) await new Promise((r) => requestAnimationFrame(r));
    return Math.round(performance.now() - start);
  });
  const times = await page.evaluate(async () => {
    const wait = () => new Promise((r) => setTimeout(r, 300));
    await wait();
    document.querySelector<HTMLElement>(".ne")!.focus();
    getSelection()!.collapse(document.querySelectorAll(".ne h2 .ne-words")[3].firstChild, 4);
    await wait();
    const all: number[] = [];
    for (let i = 0; i < 40; i++) {
      const from = performance.now();
      document.execCommand("insertText", false, "x");
      document.body.offsetHeight;
      all.push(performance.now() - from);
      await new Promise((r) => setTimeout(r, 40));
    }
    return all.sort((a, b) => a - b);
  });
  const [middle, worst] = [times[20], times.at(-1)!];
  info.annotations.push({ type: "speed", description: `opened in ${opened} ms, a letter ${middle.toFixed(1)} ms, at worst ${worst.toFixed(1)} ms` });
  console.log(info.annotations.at(-1)!.description);
  expect(middle).toBeLessThan(50);
  await expect.poll(() => db.notes[0].text.includes("x".repeat(40))).toBe(true);
});
