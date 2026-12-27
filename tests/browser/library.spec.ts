import type { Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { seed, sourceId, written } from "../support/account";
import { at, expect, noOverflow, test } from "../support/app";

test("two files are imported one at a time and followed into the graph", async ({ open }) => {
  const { page, ui, db } = await open({ at: "/library", clock: "flow" });
  await page.getByRole("heading", { level: 1, name: "Library" }).waitFor();
  await ui.row("Primes.md").getByText("5 propositions").waitFor();
  await page.getByLabel("Choose files to import").setInputFiles([
    {
      name: "Alpha.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# Alpha\n\n- Alpha comes first.\n- Alpha implies beta.\n"),
    },
    {
      name: "Beta.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Beta follows from alpha.\r\n"),
    },
    {
      name: "Empty.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("  \n"),
    },
    {
      name: ".hidden.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("secret"),
    },
    {
      name: "photo.png",
      mimeType: "image/png",
      buffer: Buffer.from([137, 80, 78, 71]),
    },
  ]);
  await page.getByRole("heading", { name: "2 files imported" }).waitFor();
  expect(db.imports.map((i) => i.path)).toEqual(["Alpha.md", "Beta.txt"]);
  expect(db.maxInflight, "one upload at a time").toBe(1);
  expect(db.imports[1].text).toBe("Beta follows from alpha.\n");
  const queue = page.getByRole("region", { name: /files? imported/ });
  await expect(queue.getByRole("listitem").filter({ hasText: "Added" })).toHaveCount(2);
  await queue.getByText("Skipped 2 files").click();
  await queue.getByText("Empty", { exact: true }).waitFor();
  await queue.getByText("Not a PDF, Markdown or text file").waitFor();
  const alpha = ui.row("Alpha.md");
  await alpha.getByText(/Waiting|Reading/).waitFor();
  // The page asks again every few seconds while something is being read.
  await expect(async () => {
    await page.clock.runFor(3000);
    await expect(alpha.getByText("2 propositions")).toBeVisible({ timeout: 100 });
  }).toPass();
  await ui.row("Beta.txt").getByText("1 proposition").waitFor();
  // It asked with a small request, and loaded the graph again when something had been read.
  expect(db.jobCalls).toBeGreaterThanOrEqual(1);
  expect(db.graphCalls).toBeLessThanOrEqual(3);
  await page.getByRole("button", { name: "Done" }).click();
  // Deleting explains what goes with it.
  await alpha.getByRole("button", { name: "Options for Alpha.md" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Delete “Alpha.md”?" });
  await dialog.getByText("2 propositions came only from this file and will be deleted").waitFor();
  await dialog.getByRole("button", { name: "Delete note" }).click();
  await page.getByText("Note deleted.").waitFor();
  await expect(ui.row("Alpha.md")).toHaveCount(0);
  expect(db.deletes.at(-1)).toEqual({ sourceId: sourceId("Alpha.md") });
  expect(db.nodes.some((n) => n.provenance.some((p) => p.source === "src:" + sourceId("Alpha.md")))).toBeFalsy();
});

const file = (name: string, text: string | Uint8Array) => ({ name, mimeType: "", buffer: Buffer.from(text as string) });

test("a ZIP is unpacked, unsafe and unreadable files are left out", async ({ open }) => {
  const { page, db } = await open({ at: "/library" });
  const zip = zipSync({
    "Notes/One.md": strToU8("One"),
    "Notes/Deep/Two.txt": strToU8("Two"),
    "Notes/a\\b.md": strToU8("out"),
    "Notes/.git/x.md": strToU8("hidden"),
    "Notes/photo.png": new Uint8Array([1]),
    "Notes/Latin.md": new Uint8Array([0xe9, 0x20, 0x41]),
  });
  await page.getByLabel("Choose files to import").setInputFiles([file("Notes.zip", zip), file("Broken.zip", "no")]);
  await page.getByRole("heading", { name: "2 files imported" }).waitFor();
  expect(db.imports.map((i) => i.path).sort()).toEqual(["Deep/Two.txt", "One.md"]);
  await page.getByText("Skipped 3 files").click();
  for (const reason of ["Couldn’t open this ZIP file", "Unsafe file path", "Not UTF-8 text"])
    await page.getByText(reason).waitFor();
});

test("nothing to import, and files over 2 MB, are explained", async ({ open }) => {
  const { page, db } = await open({ at: "/library" });
  const files = page.getByLabel("Choose files to import");
  await files.setInputFiles([file("Big.md", "x".repeat(2 * 1024 * 1024 + 1))]);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Nothing to import: 1 file skipped. Choose PDF, Markdown or text files.",
  );
  expect(db.imports).toEqual([]);
});

test("an import can be stopped, and what failed retried", async ({ open }) => {
  let broken = true;
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  const { page, db } = await open({
    at: "/library",
    allowErrors: [/503/, /ERR_/],
    routes: {
      "/v2/graph/import": async (db: any, input: any) => {
        if (input.path === "Bad.md" && broken) return [503, { error: "Storage is unavailable." }];
        if (input.path === "Slow.md") await held;
        db.imports.push(input);
        return [200, { source: { ...db.sources[0], id: input.path, name: input.path, path: input.path }, job: null }];
      },
    },
  });
  const files = page.getByLabel("Choose files to import");
  await files.setInputFiles([file("Bad.md", "bad"), file("Good.md", "good")]);
  await page.getByRole("heading", { name: "1 file imported, 1 failed" }).waitFor();
  await page.getByText("Storage is unavailable.").waitFor();
  broken = false;
  await page.getByRole("button", { name: "Retry failed" }).click();
  await page.getByRole("heading", { name: "2 files imported" }).waitFor();
  expect(db.imports.map((i: any) => i.path)).toEqual(["Good.md", "Bad.md"]);
  await page.getByRole("button", { name: "Done" }).click();
  await files.setInputFiles([file("Slow.md", "slow"), file("Later.md", "later")]);
  await page.getByRole("heading", { name: "Importing 1 of 2" }).waitFor();
  await page.getByRole("button", { name: "Stop" }).click();
  await page.getByRole("heading", { name: "0 files imported, 2 cancelled" }).waitFor();
  release();
});


const names = (page: Page) =>
  page.getByRole("table", { name: "Library" }).locator("tbody").getByRole("link").allTextContents();

test("the table shows chats and notes, by tab, in any order, filtered", async ({ open }) => {
  const db = seed();
  db.notes.push(written());
  db.sources.push({ ...db.sources[0], id: sourceId("Physics/Atoms.md"), name: "Atoms.md", path: "Physics/Atoms.md" } as any);
  const { page, ui } = await open({ db, at: "/library" });
  await expect.poll(() => names(page)).toEqual(["Prime numbers", "Why I like primes", "Graph theory basics", "Primes.md", "Atoms.md"]);
  await ui.row("Prime numbers").getByText("Chat", { exact: true }).waitFor();
  await ui.row("Prime numbers").getByText("3 propositions").waitFor();
  await ui.row("Why I like primes").getByText("Written here").waitFor();
  await ui.row("Primes.md").getByText("Maths/Primes.md").waitFor();
  const header = page.getByRole("columnheader", { name: "Name" });
  await header.getByRole("button").click();
  await expect(header).toHaveAttribute("aria-sort", "ascending");
  await expect.poll(() => names(page)).toEqual(["Atoms.md", "Graph theory basics", "Prime numbers", "Primes.md", "Why I like primes"]);
  await header.getByRole("button").click();
  await expect(header).toHaveAttribute("aria-sort", "descending");
  await page.getByRole("button", { name: "Sort by: Name" }).click();
  await page.getByRole("menuitemradio", { name: "In your graph" }).click();
  await expect.poll(async () => (await names(page))[0]).toBe("Primes.md");
  // The tabs have addresses, and work from the keyboard.
  await page.getByRole("tab", { name: "All" }).focus();
  await page.keyboard.press("ArrowRight");
  await at(page, "/library/notes");
  await expect.poll(async () => (await names(page)).sort()).toEqual(["Atoms.md", "Primes.md", "Why I like primes"]);
  await page.keyboard.press("ArrowRight");
  await at(page, "/library/chats");
  await expect.poll(async () => (await names(page)).sort()).toEqual(["Graph theory basics", "Prime numbers"]);
  await page.getByRole("tab", { name: "All" }).click();
  const filter = page.getByRole("searchbox", { name: "Filter library" });
  await filter.fill("physics/");
  await expect.poll(() => names(page)).toEqual(["Atoms.md"]);
  await filter.fill("zebra");
  await page.getByText("Nothing matches “zebra”.").waitFor();
  await filter.fill("");
  await ui.row("Why I like primes").click();
  await at(page, "/note/note_Seed00000001");
});

test("a file that failed is read again from its stored text", async ({ open }) => {
  const db = seed();
  Object.assign(db.sources[0], { status: "failed", error: "Reading stopped.", text: "The words." });
  const { page, ui } = await open({ db, at: "/library/notes" });
  const row = ui.row("Primes.md");
  await row.getByText("Reading stopped.").waitFor();
  await row.getByRole("button", { name: "Try reading Primes.md again" }).click();
  await expect.poll(() => db.imports).toEqual([{ path: "Maths/Primes.md", text: "The words." }]);
  await expect(row.getByText("Reading stopped.")).toHaveCount(0);
  await at(page, "/library/notes");
});

test("files can be dropped anywhere on the Library", async ({ open }) => {
  const { page, db } = await open({ at: "/library" });
  const files = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(["Dropped words"], "Dropped.md"));
    return data;
  });
  const view = page.getByRole("region", { name: "Library" });
  await view.dispatchEvent("dragover", { dataTransfer: files });
  await page.getByText("Drop files, a folder or a ZIP to import").waitFor();
  await view.dispatchEvent("drop", { dataTransfer: files });
  await page.getByRole("heading", { name: "1 file imported" }).waitFor();
  expect(db.imports).toEqual([{ path: "Dropped.md", text: "Dropped words" }]);
});

test("the addresses of the Sources page lead to the Library and its notes", async ({ open, request, site }) => {
  const primes = sourceId("Maths/Primes.md");
  for (const [from, to] of [
    ["/sources", "/library"],
    ["/sources/" + primes, "/note/" + primes],
  ]) {
    const response = await request.get(site.origin + from, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toBe(to);
    expect(response.headers()["content-security-policy"]).toContain("default-src 'none'");
  }
  expect((await request.get(site.origin + "/library/nothing")).status()).toBe(404);
  const { page } = await open({ at: "/sources/" + primes });
  await at(page, "/note/" + primes);
  await page.getByRole("heading", { level: 1, name: "Primes.md" }).waitFor();
});

test("an empty library says how to fill it", async ({ open }) => {
  const { page } = await open({ db: seed({ empty: true }), at: "/library" });
  await page.getByRole("heading", { name: "Your library is empty" }).waitFor();
  await page.getByRole("main").getByRole("tab", { name: "Chats" }).click();
  await page.getByRole("heading", { name: "No chats yet" }).waitFor();
});

test("on a phone the Library is a list", async ({ open }) => {
  const db = seed();
  db.notes.push(written());
  Object.assign(db.sources[0], { status: "partial", error: "Two parts couldn’t be read." });
  const { page } = await open({ db, at: "/library", phone: true });
  const list = page.getByRole("main").getByRole("list", { name: "Library" });
  await expect(list.getByRole("listitem")).toHaveCount(4);
  await list.getByText("Two parts couldn’t be read.").waitFor();
  await expect(page.getByRole("table")).toHaveCount(0);
  await noOverflow(page);
  await list.getByRole("button", { name: "Options for Why I like primes" }).tap();
  await page.getByRole("menuitem", { name: "Delete" }).tap();
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await page.getByRole("button", { name: "Undo" }).tap();
  await expect(list.getByRole("listitem")).toHaveCount(4);
  expect(db.notes).toHaveLength(1);
});
