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
            computer: async () => ({
              rev: 0,
              task: "",
              note: "",
              repo: "",
              model: "",
              interval: 0,
              history: [],
              steps: [],
            }),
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
      assert.equal(await p.evaluate(() => window.fixture.status), 1);
      assert.equal(await btn("OpenAI").count(), 0);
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
      await btn("Bot computer").click();
      await side
        .getByText(/ChatGPT · large · Schedules/)
        .waitFor({ state: "attached" });
      assert.equal(await side.getByText(/Ollama/).count(), 0);
      await p.close();
    }
    assert.deepEqual(errors, []);
    console.log("Desktop plan-only UI passed");
  } finally {
    await browser.close();
  }
})();
