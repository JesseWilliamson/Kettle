// What people see when the teacher has something looked up on the web.
import { iso, seed } from "../support/account";
import { expect, go, noOverflow, stream, test, type OpenOptions, type Opened } from "../support/app";
import { cites, question, sources } from "../support/lookups";

const [first, second] = sources;
async function asked(open: (o?: OpenOptions) => Promise<Opened>, o: OpenOptions = {}) {
  const opened = await open({ live: true, at: "/c/c_PrimeSeed001", ...o });
  await opened.ui.message.fill("Which is the largest one we know?");
  await opened.ui.send.click();
  await stream(opened.page, { type: "chat", id: "c_PrimeSeed001", title: "Prime numbers" });
  return opened;
}
const found = [{ type: "lookup", question, sources }, { type: "tool", name: "look_up", label: "Looked it up on the web", detail: question }];
const end = [{ type: "done", messageId: "m_new1", usd: 0.03 }, null];
/** A stored chat whose replies are these. */
const chat = (...replies: object[]) => {
  const db = seed();
  db.chats[0].messages.push(...(replies.map((r, i) => ({ id: "m_web" + i, role: "assistant", at: iso(), ...r })) as any[]));
  return db;
};

for (const phone of [false, true])
  test("what is looked up shows while it is, and its sources stay under the reply, on a " + (phone ? "phone" : "computer"), async ({ open }) => {
    const { page, ui } = await asked(open, { phone });
    const reply = ui.replies.last();
    await stream(page, { type: "lookup", question });
    await expect(reply.getByRole("status")).toHaveText("Looking it up · " + question);
    if (phone) {
      await noOverflow(page);
      await ui.openMenu.click();
    }
    await expect(ui.working.getByRole("listitem")).toHaveText(["Researcher looking up " + question, "Teacher replying Prime numbers"]);
    await expect(ui.working.getByRole("button", { name: /^Stop/ }), "the reply is stopped, not the lookup").toHaveCount(1);
    if (phone) await page.keyboard.press("Escape");
    await stream(page, ...found);
    await expect(reply.getByText("Looking it up")).toHaveCount(0);
    await expect(reply.getByText("Looked it up on the web")).toBeVisible();
    await stream(page, { type: "text", text: "The largest is large [[w_Sour" });
    await expect(reply.locator(".fa-md")).toHaveText("The largest is large");
    await stream(page, { type: "text", text: "ce000001]] and long [[w_Source000002]]. Nobody gave it this [[w_Invented0001]]." }, ...end);
    await expect(reply.locator(".fa-md")).toHaveText("The largest is large1 and long2. Nobody gave it this.");
    await expect(reply.getByRole("button", { name: "Searched the web" })).toBeVisible();
    const list = reply.getByRole("list", { name: "Sources" });
    await expect(list.getByRole("listitem")).toHaveText([`1${first.title}${first.site}`, `2${second.title}${second.site}`]);
    await expect(reply.getByRole("link", { name: "Source: " + second.title })).toHaveAttribute("href", second.url);
    // A long title is cut short, not its site.
    expect(await list.evaluate((el) => [...el.querySelectorAll("li, li span")].every((e) => e.getBoundingClientRect().right <= el.getBoundingClientRect().right))).toBe(true);
    await noOverflow(page);
  });

test("a source opens in a tab of its own that isn't told where from, and nothing is loaded from it before", async ({ open }) => {
  const { page } = await open({ db: chat({ text: cites, sources }) });
  const outside: { url: string; referer?: string }[] = [];
  await page.context().route(/wikipedia\.org|t5k\.org/, (route) => {
    outside.push({ url: route.request().url(), referer: route.request().headers().referer });
    return route.fulfill({ contentType: "text/html", body: "<title>Primes</title>" });
  });
  await go(page, "/c/c_PrimeSeed001");
  const list = page.getByRole("list", { name: "Sources" });
  await list.waitFor();
  await page.waitForLoadState("networkidle");
  expect(outside).toEqual([]);
  for (const link of [list.getByRole("link", { name: first.title }), page.getByRole("link", { name: "Source: " + second.title })]) {
    const [tab] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
    await tab.waitForLoadState();
    expect(await tab.evaluate(() => [document.referrer, window.opener])).toEqual(["", null]);
    await tab.close();
  }
  expect(outside).toEqual([{ url: first.url }, { url: second.url }]);
});

test("a hostile title is text, and an address that isn't of the web is no link", async ({ open }) => {
  const title = '<img src=x onerror="window.hit=1"> [Win](https://evil.example)';
  const { page } = await open({ db: chat({ text: "So it is [[w_Hostile00001]].", sources: [{ id: "w_Hostile00001", title, url: "https://evil.example/a?x=\"onmouseover=1", site: "evil.example" }] }), at: "/c/c_PrimeSeed001" });
  await expect(page.getByRole("list", { name: "Sources" }).getByRole("listitem")).toHaveText("1" + title + "evil.example");
  await expect(page.getByRole("link", { name: "Source: " + title })).toHaveText("1");
  expect(await page.evaluate(() => [(window as any).hit, document.querySelectorAll("[onmouseover], .fa-md img").length])).toEqual([undefined, 0]);
});

test("a lookup that comes to nothing leaves no list, and the reply goes on", async ({ open }) => {
  const { page, ui } = await asked(open);
  await stream(page, { type: "lookup", question }, { type: "lookup", question, sources: [] }, { type: "tool", name: "look_up", label: "Couldn’t look it up on the web", detail: question }, { type: "text", text: "I couldn’t look that up." }, ...end);
  const reply = ui.replies.last();
  await reply.getByRole("button", { name: "Couldn’t search the web" }).click();
  await expect(reply.getByRole("listitem")).toHaveText("Couldn’t look it up on the web " + question);
  await expect(reply.getByRole("list", { name: "Sources" })).toHaveCount(0);
  await expect(ui.working).toHaveCount(0);
});

test("stopping the reply stops saying that something is looked up", async ({ open }) => {
  const { page, ui } = await asked(open);
  await stream(page, { type: "lookup", question });
  await page.getByText("Looking it up").waitFor();
  await ui.stop.click();
  await page.getByText("You stopped this reply.").waitFor();
  await expect(page.getByText("Looking it up")).toHaveCount(0);
  await expect(ui.working).toHaveCount(0);
});

test("a later reply names the site of an earlier source, and copying takes the sources along", async ({ open }) => {
  const { page, ui } = await open({ db: chat({ text: "It is large [[w_Source000001]].", sources: [first] }, { text: "As I said [[w_Source000001]], and see [[w_Source000002]].", sources: [second] }), at: "/c/c_PrimeSeed001" });
  const last = ui.replies.last();
  await expect(last.locator(".fa-md")).toHaveText("As I saiden.wikipedia.org, and see1.");
  await last.hover();
  await last.getByRole("button", { name: "Copy reply" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`As I said [en.wikipedia.org], and see [1].\n\nSources\n1. ${second.title}, ${second.url}`);
});

test("work in the open chat puts no dot on the button for the sidebar", async ({ open }) => {
  const { page } = await asked(open);
  await stream(page, { type: "lookup", question });
  await page.getByText("Researcher").waitFor();
  await page.getByRole("button", { name: "Hide sidebar" }).click();
  await expect(page.getByRole("button", { name: "Show sidebar" })).toBeVisible();
  await expect(page.getByText("Work is going on")).toHaveCount(0);
  await go(page, "/library");
  await expect(page.getByText("Work is going on")).toBeAttached();
});
