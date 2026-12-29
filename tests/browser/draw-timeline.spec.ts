// What happened when: what the person does on the whiteboard goes with the next
// message, in a conversation with the words, and the teacher's marks wait for
// its voice. The list the teacher gets is tested in lib/server/timeline.test.ts.
import { loadTypesetter } from "@/lib/maths/load";
import { describeTimeline } from "@/lib/server/timeline";
import { perform } from "@/lib/server/whiteboard";
import { expect, stream, test } from "../support/app";
import { voice } from "../support/controls";
import { drawing } from "../support/draw";
import { readAloud, say } from "../support/speech";

test.skip(process.env.TEST_APP === "old");
test.describe.configure({ timeout: 90_000 });
test.beforeAll(() => loadTypesetter());
const primes = { at: "/c/c_PrimeSeed001" };

test("typed: what was drawn and taken back goes along, once, and nobody reads it", async ({ open }) => {
  const { page, ui, db } = await open(primes);
  const pad = drawing(page);
  await pad.ready();
  await pad.block();
  await page.waitForTimeout(900);
  await pad.stroke([[0.15, 0.1], [0.35, 0.1]]);
  await pad.tool("Undo").click();
  await ui.message.fill("Look");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(1);
  const [turn] = db.turns;
  expect(turn.timeline.changes.map((c: any) => c.do)).toEqual(["add", "add", "remove"]);
  expect(turn.timeline.changes[0].ids).toEqual(turn.board.things.map((t: any) => t.id));
  expect(turn.timeline).not.toHaveProperty("said");
  await page.getByRole("button", { name: "Stop reply" }).waitFor({ state: "detached" });
  await ui.message.fill("And now?");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(2);
  expect(db.turns[1]).not.toHaveProperty("timeline");
  expect(db.handwriting.asked).toEqual([]);
});

test("in a conversation: words, the pointer and what a small model read stand together", async ({ open }) => {
  const { page, db } = await open({ ...primes, speech: "ok" });
  db.handwriting.reads = ["drew a box with an arrow"];
  const pad = drawing(page);
  await pad.ready();
  await voice(page).talk.click();
  await voice(page).says("Listening…").waitFor();
  await pad.block();
  await expect.poll(() => db.handwriting.asked.length, { timeout: 10_000 }).toBe(1);
  expect(db.handwriting.asked[0]).toMatchObject({ after: expect.stringMatching(/^iVBOR/), changes: "2 strokes drawn" });
  expect(db.handwriting.asked[0], "there was nothing before").not.toHaveProperty("before");
  const box = (await pad.canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.42);
  await page.waitForTimeout(600);
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.2);
  await say(page, "why does this side hold");
  await expect.poll(() => db.turns.length, { timeout: 10_000 }).toBe(1);
  const [turn] = db.turns;
  expect(turn.timeline.said.map((w: any) => w.text).join(" ")).toBe("why does this side hold");
  expect(turn.timeline.changes.map((c: any) => c.do).sort()).toEqual(["add", "point", "read"]);
  const list = describeTimeline(turn.timeline, turn);
  expect(list).toMatch(/drew b1/);
  expect(list).toMatch(/read by an assistant as: drew a box with an arrow/);
  expect(list).toMatch(/pointer on b1\S* at \(\d+, \d+\)/);
  expect([...list.matchAll(/said “(.*)”/g)].map((m) => m[1]).join(" ")).toBe("why does this side hold");
});

test("handwriting isn't read once that is turned off", async ({ open }) => {
  const { page, db } = await open({ at: "/settings/voice", speech: "ok" });
  const reads = page.getByRole("switch", { name: "Read handwriting while you talk" });
  await expect(reads).toBeChecked();
  await reads.click();
  await expect.poll(() => db.handwriting.on).toBe(false);
  await expect(reads).not.toBeChecked();
});

test("the teacher's marks come when its voice is there", async ({ open }) => {
  const { page, ui } = await open({ ...primes, speech: "ok", live: true });
  const pad = drawing(page);
  await pad.ready();
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await page.evaluate(() => void (window.__speech.pace = 60_000));
  await say(page, "show me where");
  await v.says("Thinking…").waitFor();
  const { patch } = perform([], [{ do: "write", text: "Here", place: "free" }]);
  const ref = { marks: patch.put.flatMap((p) => p.marks), fresh: [], shows: "Where" };
  await stream(page, { type: "chat", id: "c_PrimeSeed001", title: "Where" }, { type: "text", text: "First this. Then look there. " }, { type: "board", ref, patch } as any, { type: "text", text: "Do you see it?" });
  await v.says(/^Speaking…/).waitFor();
  expect(await readAloud(page)).toEqual(["First this."]);
  await page.waitForTimeout(500);
  await expect(pad.tool("Undo"), "not yet").toBeDisabled();
  // Interrupted, the rest is shown at once.
  await ui.message.click();
  await expect(pad.tool("Undo")).toBeEnabled();
});
