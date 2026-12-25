import { sourceId } from "../support/account";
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
