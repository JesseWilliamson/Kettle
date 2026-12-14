// Exercise the renderer contract without launching an agent or contacting a provider.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const url = pathToFileURL(
      resolve(process.argv[2] || "dist/index.html"),
    ).href;
    const errors = [];
    for (const desktop of [false, true]) {
      const p = await browser.newPage({
        viewport: { width: 1540, height: 950 },
      });
      p.setDefaultTimeout(6000);
      p.on("pageerror", (e) => errors.push(e.message));
      if (desktop)
        await p.addInitScript(() => {
          const logs = (window.fixture = {
            calls: [],
            usage: 0,
            cancel: [],
            status: 0,
          });
          let finish;
          const session = {
            connected: false,
            sharing: false,
            profileId: "",
            profiles: [],
            models: [],
          };
          const connect = (id, sharing = true) =>
            Object.assign(session, {
              connected: true,
              sharing,
              profileId: id,
              profiles: [
                { id: "one", label: "Account one" },
                { id: "two", label: "Account two" },
              ],
              models: sharing
                ? [
                    { slug: "small", label: "Small" },
                    { slug: "large", label: "Large" },
                  ]
                : [],
            });
          window.slate = {
            chatgpt: {
              status: async () => {
                logs.status++;
                return structuredClone(session);
              },
              signIn: async (id) => structuredClone(connect(id || "one", !!id)),
              select: async (id) => structuredClone(connect(id)),
              add: async () => structuredClone(connect("two")),
              signOut: async () =>
                structuredClone(
                  Object.assign(session, {
                    connected: false,
                    sharing: false,
                    models: [],
                  }),
                ),
              prompt: async (request) => {
                if (request.input === "Reply with just the word Ready.") {
                  (logs.tests ??= []).push(request);
                  return logs.tests.length === 1 ? "" : "Ready";
                }
                logs.calls.push(request);
                if (request.input.includes("quota"))
                  throw Error("ChatGPT usage limit reached.");
                if (request.input.includes("pending"))
                  return new Promise((resolve) => {
                    finish = resolve;
                  });
                return "Reply " + logs.calls.length;
              },
              usage: async () => {
                logs.usage++;
              },
              cancel: async (id) => {
                logs.cancel.push(id);
                finish("Unexpected reply");
              },
            },
          };
        });
      await p.goto(url);
      const side = p.locator(".right .slate-chat");
      const btn = (name, root = side) =>
        root.getByRole("button", { name, exact: true }).first();
      const see = (label) => side.getByText(label, { exact: true }).waitFor();
      await btn("AI chat", p).click();
      await btn("Chat settings").click();
      if (!desktop) {
        assert.equal(await btn("ChatGPT").count(), 0);
        await p.close();
        continue;
      }
      assert.equal(await p.evaluate(() => window.fixture.status), 0);
      await btn("ChatGPT").click();
      await btn("Continue with ChatGPT").click();
      await see("Connected · Plan usage is off");
      assert(await btn("Done").isDisabled());
      assert.equal(await btn("Test model").count(), 0);
      assert.equal(await btn("Got it", p).count(), 0);
      await btn("Continue with ChatGPT").click();
      await btn("Got it", p).click();
      await see("Connected · Using ChatGPT plan");
      assert.equal(await p.evaluate(() => window.fixture.tests), undefined);
      await btn("Test model").click();
      await see("ChatGPT returned an empty reply.");
      await btn("Test model").click();
      await see("Test passed. The model returned a reply.");
      await btn("ChatGPT model").click();
      await p.getByRole("menuitem", { name: "Large" }).click();
      assert.equal(await side.getByText(/Test passed/).count(), 0);
      if (process.env.SHOT) await side.screenshot({ path: process.env.SHOT });
      await btn("Done").click();
      await see("Using ChatGPT plan");
      await btn("Manage usage").click();
      async function ask(q, reply) {
        await side.locator("textarea").fill(q);
        await btn("Send message").click();
        if (reply) await see(reply);
      }
      assert.equal(
        await btn("Vault access").getAttribute("aria-pressed"),
        "true",
      );
      await btn("Vault access").click();
      await see("Attachments only");
      await ask("Question", "Reply 1");
      await ask("Follow up", "Reply 2");
      await btn("Chat settings").click();
      await btn("Add account").click();
      await see("Account two");
      assert.equal(await btn("Got it", p).count(), 0);
      await btn("ChatGPT model").click();
      await p.getByRole("menuitem", { name: "Large" }).click();
      await btn("Done").click();
      await ask("Separate", "Reply 3");
      await btn("Attach current note").click();
      await ask("Attached", "Reply 4");
      await btn("Chat settings").click();
      await btn("Test model").click();
      await see("Test passed. The model returned a reply.");
      await btn("Done").click();
      await btn("Detach note").click();
      await ask("quota", "ChatGPT usage limit reached.");
      await btn("Manage usage").click();
      await ask("pending");
      await btn("Stop generating").click();
      await see("Stopped.");
      await btn("Chat settings").click();
      await btn("ChatGPT account").click();
      await p.getByRole("menuitem", { name: "Account one" }).click();
      await see("Account one");
      await btn("Sign out").click();
      await btn("Continue with ChatGPT").waitFor();
      assert(await btn("Done").isDisabled());
      const { calls, tests, usage, cancel } = await p.evaluate(
        () => window.fixture,
      );
      assert.deepEqual(
        tests.map(({ profileId, model }) => [profileId, model]),
        [
          ["one", "small"],
          ["one", "small"],
          ["two", "large"],
        ],
      );
      assert.equal(calls.length, 6);
      assert.equal(calls[0].model, "large");
      assert.equal(calls[0].input, "Question");
      assert.equal(calls[0].profileId, "one");
      assert.deepEqual(JSON.parse(calls[1].input).history, [
        { question: "Question", answer: "Reply 1" },
      ]);
      assert.equal(calls[2].input, "Separate");
      assert.equal(calls[2].profileId, "two");
      assert(JSON.parse(calls[3].input).attachedNote.length > 0);
      assert.equal(calls[4].input, "quota");
      assert.equal(usage, 2);
      assert.deepEqual(cancel, [calls[5].id]);
      await p.close();
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS ChatGPT desktop consent, account and model switching, context, attachment, limits, cancellation, logout and web exclusion",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
