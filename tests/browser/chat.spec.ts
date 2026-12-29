import { seed } from "../support/account";
import { at, expect, fitsWindow, go, graphLink, noOverflow, place, test } from "../support/app";

test("start state is a blank composer under today's review", async ({ open }) => {
  const { page, ui } = await open({ speech: "ok" });
  await page.getByRole("heading", { level: 1, name: "What do you want to learn?" }).waitFor();
  await page.getByRole("region", { name: "Today’s review" }).waitFor();
  const box = ui.message;
  await expect(box).toHaveValue("");
  await expect(box, "the composer has focus").toBeFocused();
  await expect(ui.send, "nothing to send yet").toHaveCount(0);
  await page.getByRole("button", { name: "Start a voice conversation" }).waitFor();
  await expect(ui.usage).toHaveAccessibleName("Usage: $1.23 of $5.00 used this month");
  await expect(ui.composer.locator(".."), "the composer says nothing about usage").not.toContainText("$");
  const nav = ui.nav;
  await nav.getByRole("button", { name: "New chat" }).waitFor();
  for (const name of [graphLink, /^Library/]) await nav.getByRole("link", { name }).waitFor();
  await expect(ui.accountMenu).toHaveAccessibleName("Ada, account menu");
  await ui.section("Chats").getByRole("link", { name: "Prime numbers" }).waitFor();
  await ui.section("Chats").getByRole("link", { name: "Graph theory basics" }).waitFor();
  // The notes app's palette is gone: its shortcuts open nothing.
  for (const keys of ["Control+p", "Control+Shift+p", "Control+k", "Meta+p"]) await page.keyboard.press(keys);
  await expect(page.locator('[role="dialog"],[role="alertdialog"]')).toHaveCount(0);
});

test("a message streams a reply whose citation chip opens the graph", async ({ open }) => {
  const { page, ui, db } = await open();
  const box = ui.message;
  await box.fill("Why are there infinitely many primes?");
  await box.press("Enter");
  const replies = ui.replies;
  await replies.first().getByText("Euclid proved it by contradiction").waitFor();
  await at(page, /^\/c\/c_[A-Za-z0-9]{12}$/);
  const chatId = (await place(page)).split("/")[2];
  expect(db.turns[0]).toEqual({
    text: "Why are there infinitely many primes?",
    attachments: [],
  });
  const nav = ui.nav;
  const item = ui.section("Chats").getByRole("link", {
    name: "Why are there infinitely many primes",
    exact: true,
  });
  await item.waitFor();
  await expect(item).toHaveAttribute("aria-current", "page");
  await page
    .getByRole("heading", {
      level: 1,
      name: "Why are there infinitely many primes",
    })
    .waitFor();
  const first = replies.first();
  await first.getByRole("button", { name: /Searched your graph/ }).waitFor();
  const chip = first.getByRole("button", { name: "Infinitely many primes" });
  await expect(first.locator(".katex").first(), "maths is typeset").toBeVisible();
  await expect(first.getByRole("listitem")).toHaveCount(2);
  await first.getByText("$0.02").waitFor();
  await expect(ui.usage).toHaveAccessibleName("Usage: $1.25 of $5.00 used this month");
  // Steps open to show each tool call.
  await first.getByRole("button", { name: /Searched your graph/ }).click();
  await first.getByRole("listitem").filter({ hasText: "Searched your graph primes" }).waitFor();
  // A follow-up stays in the same chat.
  await box.fill("Does the argument give the next prime?");
  await box.press("Enter");
  await replies.nth(1).getByText("Not directly").waitFor();
  expect(db.turns[1].chatId).toBe(chatId);
  await chip.click();
  await at(page, "/graph/n_InfPrimes001");
  const detail = ui.details("Infinitely many primes");
  await detail.getByText("There are infinitely many prime numbers.").waitFor();
  // Back returns to the chat as it was.
  await page.evaluate(() => history.back());
  await at(page, "/c/" + chatId);
  await replies.nth(1).waitFor();
  await expect(replies).toHaveCount(2);
});

test("propositions attach as context, and a chat without answers adds nothing to the graph", async ({ open }) => {
  const { page, ui, db } = await open();
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  await page.getByRole("option", { name: "Propositions" }).click();
  const search = page.getByRole("combobox", {
    name: "Search propositions to attach",
  });
  await search.waitFor();
  await expect(page.getByRole("option", { name: "Twin primes", exact: true }), "only its name").toHaveText("Twin primes");
  await search.fill("twin");
  await page.getByRole("option", { name: "Twin primes" }).click();
  const composer = ui.composer;
  await composer.getByRole("list", { name: "Attached propositions" }).getByText("Twin primes").waitFor();
  await expect(ui.message, "focus returns to the composer").toBeFocused();
  await ui.message.fill("Tell me more about these");
  await ui.send.click();
  await ui.replies.getByText("Euclid proved").waitFor();
  expect(db.turns[0].attachments).toEqual(["n_TwinPrimes01"]);
  await ui.sent.getByRole("button", { name: "Twin primes" }).waitFor();
  await page.getByRole("button", { name: "Chat options" }).click();
  await page.getByRole("menuitem", { name: "Update graph from my answers" }).click();
  await page.getByText("Nothing new to add. Answer a question in this chat, or ask for an idea to be added.").waitFor();
  expect(db.jobs).toEqual([]);
});

test("typing @ attaches, from the keyboard alone", async ({ open }) => {
  const { page, ui, db } = await open();
  const box = ui.message;
  const options = page.getByRole("option");
  const attached = ui.composer.getByRole("list", { name: "Attached propositions" }).getByRole("listitem");
  // What can go along, and the propositions one step in.
  await box.pressSequentially("Compare @");
  await expect(options).toHaveText(["Propositions"]);
  await expect(box, "the box keeps the keyboard").toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("listbox", { name: "Propositions" }).waitFor();
  await page.keyboard.press("ArrowLeft");
  await expect(options).toHaveText(["Propositions"]);
  // Typing on finds them at once.
  await box.pressSequentially("twin");
  await expect(options.first()).toHaveText("Twin primes");
  await page.keyboard.press("Enter");
  await expect(attached).toHaveText(["Twin primes"]);
  await expect(box, "what was typed after the @ is gone").toHaveValue("Compare ");
  expect(db.turns, "Enter chose, it didn't send").toEqual([]);
  // An address, words that find nothing and an @ that was refused are just text.
  await box.pressSequentially("with a@twin @zzzz it");
  await expect(options).toHaveCount(0);
  await expect(box, "no letter is lost").toHaveValue("Compare with a@twin @zzzz it");
  await box.pressSequentially(" @");
  await expect(options).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(options).toHaveCount(0);
  await box.pressSequentially("twin");
  await expect(options).toHaveCount(0);
  await page.keyboard.press("Enter");
  await ui.replies.getByText("Euclid proved").waitFor();
  expect(db.turns[0]).toMatchObject({ text: "Compare with a@twin @zzzz it @twin", attachments: ["n_TwinPrimes01"] });
});

test("chat views are nameless and faceless", async ({ open }) => {
  const { page, ui } = await open({ speech: "ok" });
  const plain = async (where) => {
    const found = await page.evaluate(() => {
      const text = [document.body.innerText, document.title];
      for (const e of document.querySelectorAll("*"))
        for (const a of ["aria-label", "title", "placeholder", "alt"]) text.push(e.getAttribute(a) || "");
      return [
        /claude/i.exec(text.join("\n"))?.[0],
        ...[...document.querySelectorAll('[class*="avatar"], [class*="blob"]')].map((e) => e.className),
      ].filter(Boolean);
    });
    expect(found, where).toEqual([]);
  };
  await page.getByPlaceholder("Ask anything").waitFor();
  await plain("start");
  await ui.message.fill("Why are there infinitely many primes?");
  await ui.send.click();
  await ui.replies.getByText("Euclid proved").waitFor();
  await expect(ui.sent).toHaveCount(1);
  await page.getByPlaceholder("Reply").waitFor();
  await plain("conversation");
  await go(page, "/settings/appearance");
  await page.getByRole("radio", { name: "Dark" }).waitFor();
  await plain("appearance settings");
  // One factual line says who writes the replies and what is sent there.
  await go(page, "/settings/usage");
  await page.getByText(/Replies come from Claude, an AI model made by Anthropic\./).waitFor();
});

test("a reply can be stopped, edited and retried", async ({ open }) => {
  const { page, ui } = await open();
  const box = ui.message;
  await box.fill("A slow question");
  await box.press("Enter");
  await page.getByText("Thinking").waitFor();
  await ui.stop.click();
  await page.getByText("You stopped this reply.").waitFor();
  await page.getByRole("button", { name: "Edit message" }).click();
  await expect(box).toHaveValue("A slow question");
  await box.fill("Please fail once");
  await box.press("Enter");
  await page.getByRole("alert").filter({ hasText: "Replies are busy right now. Try again in a moment." }).waitFor();
  await page.getByRole("button", { name: "Retry" }).click();
  await ui.replies.getByText("Euclid proved").waitFor();
  await expect(page.getByText("Replies are busy right now")).toHaveCount(0);
  await expect(ui.sent).toHaveCount(1);
});

test("a missing chat and an ended session are explained", async ({ open }) => {
  const db = seed();
  const { page, ui } = await open({
    db,
    at: "/c/c_NotThere0000",
    allowErrors: [/status of (401|404)/],
  });
  await page.getByRole("heading", { name: "This chat isn’t here" }).waitFor();
  db.fail["/v2/chats"] = { status: 401, error: "" };
  await page.reload();
  const banner = page.getByRole("alert").filter({
    hasText: "Your session ended. Reload the page to sign in again.",
  });
  await banner.getByRole("button", { name: "Reload" }).waitFor();
});

test("a long chat full of formulas scrolls inside the page, not with it", async ({ open }) => {
  const db = seed();
  const chat = db.chats.find((c) => c.id === "c_PrimeSeed001")!;
  const reply = chat.messages.find((m: any) => m.role === "assistant");
  for (let i = 0; i < 12; i++)
    chat.messages.push({ ...reply, id: "m_Formula" + i, text: "So $a^2 + b^2 = c^2$ holds.\n\n$$\\frac{3 + 2}{5 + 2} = \\frac{5}{7}$$\n\nAnd again." } as any);
  const { page, ui } = await open({ db, at: "/c/c_PrimeSeed001" });
  await ui.replies.last().locator(".katex").first().waitFor();
  expect(await ui.scroller.evaluate((el) => el.scrollHeight > el.clientHeight), "the chat scrolls").toBe(true);
  await fitsWindow(page);
  // Not even the hidden text of the formulas hangs out below the frame.
  expect(await page.getByRole("main").evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
});

test("the model and its thinking are chosen in the message box, and kept", async ({ open }) => {
  const { page, ui, db } = await open();
  const send = async (text: string) => {
    const before = db.minds.length;
    await ui.message.fill(text);
    await ui.send.click();
    await expect.poll(() => db.minds.length).toBe(before + 1);
    await expect(ui.stop).toHaveCount(0);
  };
  const menu = page.getByRole("button", { name: /^Model: / });
  await expect(menu).toHaveAccessibleName("Model: Opus 5.6, thinking: Medium");
  await send("Why are there infinitely many primes?");
  await menu.click();
  await expect(menu).toHaveText("Select effort");
  await page.getByRole("button", { name: "Change model, now Opus 5.6" }).click();
  await page.getByRole("button", { name: "Haiku 5.5" }).click();
  // Picking a model leads back to how hard it thinks.
  const slider = page.getByRole("slider", { name: "Thinking" });
  await expect(slider).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuetext", "Low");
  await page.keyboard.press("Enter");
  await expect(ui.message, "back to writing").toBeFocused();
  await expect(menu).toHaveAccessibleName("Model: Haiku 5.5, thinking: Low");
  await send("And twin primes?");
  await page.reload();
  await expect(menu).toHaveAccessibleName("Model: Haiku 5.5, thinking: Low");
  expect(db.minds).toEqual([
    { model: "claude-opus-5-6", effort: "medium" },
    { model: "claude-haiku-5-5", effort: "low" },
  ]);
});

test("with other makers' models connected Kimi answers first, and each offers the thinking it has", async ({ open }) => {
  const { page, ui, db } = await open({ otherModels: true });
  const menu = page.getByRole("button", { name: /^Model: / });
  const slider = page.getByRole("slider", { name: "Thinking" });
  const pick = async (name: string) => {
    await page.getByRole("button", { name: /^Change model/ }).click();
    await fitsWindow(page);
    await page.getByRole("button", { name }).click();
  };
  await expect(menu).toHaveAccessibleName("Model: Kimi K3.1 Pro, thinking: Low");
  await ui.message.fill("Why are there infinitely many primes?");
  await ui.send.click();
  await expect.poll(() => db.minds).toEqual([{ model: "moonshotai/kimi-k3.1-pro", effort: "low" }]);
  await menu.click();
  await expect(slider).toHaveAttribute("max", "1");
  await expect(page.getByRole("button", { name: "Back to the default" })).toHaveCount(0);
  await pick("GPT-6.2 Sol");
  await expect(slider).toHaveAttribute("max", "3");
  // A click on each stop's dot chooses it, and the handle goes there.
  const box = (await slider.boundingBox())!;
  for (const [i, name] of ["Low", "Medium", "High", "Extra high"].entries()) {
    const x = 12 + ((box.width - 24) * i) / 3;
    await slider.click({ position: { x, y: box.height / 2 } });
    await expect(slider).toHaveAttribute("aria-valuetext", name);
    await expect.poll(() => slider.evaluate((el) => { const r = el.nextElementSibling!.getBoundingClientRect(); return Math.round(r.x + r.width / 2 - el.getBoundingClientRect().x); })).toBe(Math.round(x));
  }
  // Kimi has no Extra high.
  await pick("Kimi K3.1 Pro");
  await expect(menu).toHaveAccessibleName("Model: Kimi K3.1 Pro, thinking: High");
  await page.getByRole("button", { name: "Back to the default" }).click();
  await expect(menu).toHaveAccessibleName("Model: Kimi K3.1 Pro, thinking: Low");
  await expect(slider).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(ui.message).toBeFocused();
});

test("a small phone has room for the model beside the other buttons", async ({ open }) => {
  const { page, ui } = await open({ phone: true });
  await page.setViewportSize({ width: 340, height: 740 });
  await ui.message.fill("Why are there infinitely many primes?");
  await ui.send.click();
  await expect(ui.replies.first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Model: / })).toBeVisible();
  await noOverflow(page);
});

test("each message says when it was sent", async ({ open }) => {
  const { page, ui } = await open({ at: "/c/c_PrimeSeed001" });
  const times = page.getByRole("log").locator("time");
  await expect(times.first()).toBeVisible();
  expect(await times.count()).toBe(await page.getByRole("log").getByRole("article").count());
  await expect(times.first(), "with the day, as it isn't today").toHaveText(/\d+ \w+, \d+:\d\d/);
  await expect(times.first()).toHaveAttribute("title", /\w+day/);
  await ui.message.fill("And now?");
  await ui.send.click();
  await expect(ui.sent.last().locator("time"), "only the time today").toHaveText(/^\d+:\d\d\s?[ap]m$/i);
});
