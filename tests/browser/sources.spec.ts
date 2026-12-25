import { strToU8, zipSync } from "fflate";
import { seed, sourceId } from "../support/account";
import { expect, test } from "../support/app";

test("sources import two files one at a time and follow extraction", async ({ open }) => {
  const { page, ui, db } = await open({ at: "/sources", clock: "flow" });
  await page.getByRole("heading", { level: 1, name: "Sources" }).waitFor();
  const primes = ui.source("Primes.md");
  await primes.getByText("Added").waitFor();
  await primes.getByText("5 propositions · 3 chains").waitFor();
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
  await queue.getByText("Not a Markdown or text file").waitFor();
  const alpha = ui.source("Alpha.md");
  await alpha.getByText(/Waiting|Reading/).waitFor();
  // The page asks again every few seconds while something is being read.
  await expect(async () => {
    await page.clock.runFor(3000);
    await expect(alpha.getByText("Added")).toBeVisible({ timeout: 100 });
  }).toPass();
  await alpha.getByText("2 propositions · 1 chain").waitFor();
  await ui.source("Beta.txt").getByText("Added").waitFor();
  expect(db.graphCalls, "polled while the source was read").toBeGreaterThanOrEqual(3);
  await page.getByRole("button", { name: "Done" }).click();
  // Deleting explains what goes with it.
  await page.getByRole("button", { name: "Delete Alpha.md" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Delete “Alpha.md”?" });
  await dialog.getByText("2 propositions came only from this source and will be deleted").waitFor();
  await dialog.getByRole("button", { name: "Delete source" }).click();
  await page.getByText("Source deleted.").waitFor();
  await expect(ui.source("Alpha.md")).toHaveCount(0);
  expect(db.deletes.at(-1)).toEqual({ sourceId: sourceId("Alpha.md") });
  expect(db.nodes.some((n) => n.provenance.some((p) => p.source === "src:" + sourceId("Alpha.md")))).toBeFalsy();
});

const file = (name: string, text: string | Uint8Array) => ({ name, mimeType: "", buffer: Buffer.from(text as string) });

test("a ZIP is unpacked, unsafe and unreadable files are left out", async ({ open }) => {
  const { page, db } = await open({ at: "/sources" });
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
  const { page, db } = await open({ at: "/sources" });
  const files = page.getByLabel("Choose files to import");
  await files.setInputFiles([file("Big.md", "x".repeat(2 * 1024 * 1024 + 1))]);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Nothing to import: 1 file skipped. Choose Markdown or text files.",
  );
  expect(db.imports).toEqual([]);
});

test("an import can be stopped, and what failed retried", async ({ open }) => {
  let broken = true;
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  const { page, db } = await open({
    at: "/sources",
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

test("a link to a source scrolls to it, and the filter narrows the list", async ({ open }) => {
  const db = seed();
  for (let i = 0; i < 30; i++)
    db.sources.push({ ...db.sources[0], id: "s" + i, name: `Note ${i}.md`, path: `Folder/Note ${i}.md` } as any);
  const { page, ui } = await open({ db, at: "/sources/s29" });
  await expect(ui.source("Note 29.md")).toBeInViewport();
  await page.getByRole("searchbox", { name: "Filter sources" }).fill("note 7");
  await expect(page.getByRole("region", { name: "Imported files" }).getByRole("listitem")).toHaveCount(1);
  await page.getByRole("searchbox", { name: "Filter sources" }).fill("zebra");
  await page.getByText("No sources match “zebra”.").waitFor();
});
