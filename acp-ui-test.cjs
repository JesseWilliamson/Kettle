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
          let selected = null;
          const listeners = new Set();
          const pending = new Map();
          const emit = (id, text) => listeners.forEach((fn) => fn(id, text));
          const calls = [];
          window.fixture = {
            choices: [],
            scans: 0,
            calls,
            cancelled: [],
            disconnected: 0,
            listeners: () => listeners.size,
            complete: () => pending.get(calls.at(-1).id)("Finished reply"),
          };
          window.slate = {
            acp: {
              status: async () => selected,
              discover: async () => {
                window.fixture.scans++;
                return [
                  {
                    id: "codex-acp",
                    name: "Codex",
                    installed: true,
                    command: "codex-acp",
                  },
                  {
                    id: "gemini",
                    name: "Gemini CLI",
                    installed: false,
                    command: "gemini --acp",
                  },
                ];
              },
              choose: async (r) => {
                window.fixture.choices.push(r);
                return (selected = {
                  name: r?.id ? "Codex" : "Local test agent",
                });
              },
              disconnect: async () => {
                window.fixture.disconnected++;
                selected = null;
              },
              onUpdate: (fn) => {
                listeners.add(fn);
                return () => listeners.delete(fn);
              },
              prompt: (request) => {
                calls.push(request);
                return new Promise((resolve) => {
                  pending.set(request.id, resolve);
                  emit("unrelated", "Other session");
                  emit(request.id, "Live ");
                  emit(request.id, "response");
                });
              },
              cancel: async (id) => {
                window.fixture.cancelled.push(id);
                pending.get(id)("Ignored after Stop");
              },
            },
          };
        });
      await p.goto(url);
      const side = p.locator(".right .slate-chat");
      const btn = (name, root = side) =>
        root.getByRole("button", { name, exact: true }).first();
      await btn("AI chat", p).click();
      await btn("Chat settings").click();
      if (!desktop) {
        await btn("OpenAI").waitFor();
        assert.equal(await btn("ACP").count(), 0);
        await p.close();
        continue;
      }
      await btn("ACP").click();
      assert(await btn("Done").isDisabled());
      await btn("Refresh agents").click();
      await btn("Not found on PATH (1)").click();
      await side.getByText("gemini --acp", { exact: true }).waitFor();
      await btn("Connect Codex").click();
      await btn("Disconnect").waitFor();
      await btn("Custom arguments").click();
      await side
        .getByLabel("Agent arguments")
        .fill("--stdio\npath with spaces");
      await btn("Change agent").click();
      assert.deepEqual(await p.evaluate(() => window.fixture.choices), [
        { id: "codex-acp" },
        { args: ["--stdio", "path with spaces"] },
      ]);
      assert((await p.evaluate(() => window.fixture.scans)) >= 2);
      await side.getByText("Local test agent", { exact: true }).waitFor();
      if (process.env.SHOT) await side.screenshot({ path: process.env.SHOT });
      await btn("Done").click();
      const send = async (q, root = side) => {
        await root.locator("textarea").fill(q);
        await btn("Send message", root).click();
        await root
          .locator(".sc-answer")
          .last()
          .filter({ hasText: /^Live response$/ })
          .waitFor();
      };
      await send("Question only");
      await p.evaluate(() => window.fixture.complete());
      await side.getByText("Finished reply").waitFor();
      await btn("Attach current note").click();
      await send("Read attachment");
      await btn("Stop generating").click();
      await side
        .locator(".sc-answer")
        .last()
        .filter({ hasText: "Stopped." })
        .waitFor();
      assert.equal(await p.getByText("Ignored after Stop").count(), 0);
      await btn("Move AI chat").click();
      await p
        .getByRole("menuitem", { name: "New AI chat tab", exact: true })
        .click();
      const main = p.locator(".note .slate-chat");
      await btn("Chat settings", main).click();
      await btn("ACP", main).click();
      await btn("Done", main).click();
      await send("New thread", main);
      await p.evaluate(() => window.fixture.complete());
      await main.getByText("Finished reply").waitFor();
      await btn("Chat settings").click();
      await btn("Disconnect").click();
      await side.getByText("No agent selected").waitFor();
      await btn("Chat settings", main).click();
      await main.getByText("No agent selected").waitFor();
      assert(await btn("Done", main).isDisabled());
      const result = await p.evaluate(() => ({
        ...window.fixture,
        complete: undefined,
        listeners: window.fixture.listeners(),
      }));
      assert.equal(result.calls.length, 3);
      const [a, b, c] = result.calls;
      const request = (entry) =>
        JSON.parse(entry.prompt.split("User request JSON\n").at(-1));
      assert.match(a.prompt, /notebook companion/);
      assert.match(a.prompt, /# Unslop/);
      assert.match(a.prompt, /33\. Write whole sentences/);
      assert.doesNotMatch(a.prompt, /disable-model-invocation/);
      assert.deepEqual(request(a), { question: "Question only" });
      assert.match(b.prompt, /"attachedNote":/);
      assert.deepEqual(request(c), { question: "New thread" });
      assert.notEqual(a.id, b.id);
      assert.equal(a.thread, b.thread);
      assert.notEqual(a.thread, c.thread);
      assert.deepEqual(result.cancelled, [b.id]);
      assert.equal(result.disconnected, 1);
      assert.equal(result.listeners, 0);
      await p.close();
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS ACP desktop choice, deltas, attachments, cancellation, thread isolation, disconnect and web exclusion",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
