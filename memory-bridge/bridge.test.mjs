import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  readdirSync,
  writeFileSync,
  symlinkSync,
  linkSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { openStore } from "./storage.mjs";
import { readVault, make, encode, pathFor } from "../memory.mjs";
const entry =
  process.env.KETTLE_PORTABLE || join(import.meta.dirname, "bridge.mjs");
function setup(t) {
  const vault = mkdtempSync(join(realpathSync(tmpdir()), "kettle-mem-"));
  t.after(() => rmSync(vault, { recursive: true, force: true }));
  writeFileSync(join(vault, "private.md"), "never ingest secret notes");
  return vault;
}
test("real MCP stdio session invokes all tools, supports corrections and as-of recall", async (t) => {
  const vault = setup(t);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry, "--vault", vault, "--agent", "research"],
  });
  const client = new Client({ name: "memory-test", version: "1.0.0" });
  await client.connect(transport);
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [
      "kettle_forget",
      "kettle_ingest",
      "kettle_recall",
      "kettle_remember",
    ]);
    const call = async (name, args) =>
      client.callTool({ name: "kettle_" + name, arguments: args });
    async function run(name, args) {
      const r = await call(name, args);
      assert(!r.isError, r.content[0].text);
      return r.structuredContent;
    }
    const fact = {
      text: "Use Sydney for hosting.",
      source: "issue #4",
      tags: ["infra/region"],
      links: ["Notes/Hosting.md"],
      kind: "decision",
    };
    const original = await run("remember", fact);
    assert.equal((await run("remember", fact)).duplicate, true);
    const before = (await run("recall", { query: "sydney", tags: ["infra"] }))
      .items;
    assert.equal(before[0].author, "research");
    assert.equal(before[0].id, original.id);
    assert.deepEqual((await run("recall", { query: "secret" })).items, []);
    assert(
      (await call("remember", { text: "agent impersonation", author: "other" }))
        .isError,
    );
    assert(
      (await call("remember", { ...fact, links: ["../private.md"] })).isError,
    );
    const update = await run("remember", {
      ...fact,
      text: "Host in Singapore instead.",
      replaces: original.id,
    });
    assert.equal((await run("recall", {})).items[0].id, update.id);
    assert.equal(
      (await run("recall", { query: "sydney", asOf: before[0].created }))
        .items[0].id,
      original.id,
    );
    const batch = await run("ingest", {
      items: [
        { summary: "Ended debugging session." },
        { text: "Prefers light theme", kind: "preference" },
      ],
    });
    assert.equal(batch.items.length, 2);
    assert.equal((await run("recall", { kind: "episode" })).items.length, 1);
    await run("forget", { id: update.id });
    assert.equal((await run("recall", {})).items.length, 2);
    assert((await call("forget", { id: update.id })).isError);
    const raw = readFileSync(join(vault, original.path), "utf8");
    assert.equal(readVault({ [original.path]: raw })[0].text, fact.text);
    assert.equal(
      readFileSync(join(vault, "private.md"), "utf8"),
      "never ingest secret notes",
    );
  } finally {
    await client.close();
  }
});
test("CLI NDJSON, shared recall, author limits, malformed input and cross-author retirement", (t) => {
  const vault = setup(t);
  const invoke = (agent, cmd, input, ...options) =>
    spawnSync(
      process.execPath,
      [entry, "--vault", vault, "--agent", agent, cmd, ...options],
      { input, encoding: "utf8" },
    );
  const raw =
    '{"summary":"First session"}\n{"text":"New keyboard shortcut","kind":"fact"}';
  const res = invoke("one", "ingest", raw);
  assert.equal(res.status, 0, res.stderr);
  const records = JSON.parse(res.stdout);
  assert.equal(records.length, 2);
  assert.deepEqual(JSON.parse(invoke("two", "export", "").stdout), []);
  assert.equal(
    JSON.parse(invoke("two", "export", "", "--shared").stdout).length,
    2,
  );
  assert.equal(
    invoke("two", "forget", JSON.stringify({ id: records[0].id }), "--shared")
      .status,
    1,
  );
  assert.equal(
    invoke(
      "two",
      "remember",
      JSON.stringify({ text: "forgery", replaces: records[0].id }),
      "--shared",
    ).status,
    1,
  );
  assert.equal(
    invoke(
      "one",
      "ingest",
      '[{"text":"skip me"},{"text":"x","tags":["bad tag"]}]',
    ).status,
    1,
  );
  const mine = JSON.parse(invoke("one", "export", "").stdout);
  assert.equal(mine.length, 2);
  assert.equal(
    invoke(
      "two",
      "import",
      JSON.stringify(mine.map((x) => ({ ...x, replaces: mine[0].id }))),
    ).status,
    0,
  );
  const copies = JSON.parse(invoke("two", "export", "").stdout);
  assert.equal(copies.length, 2);
  assert(
    copies.every(
      (x) =>
        x.author === "two" && !x.replaces && !mine.some((y) => y.id === x.id),
    ),
  );
  const retired = make(
    { kind: "forget", text: "", replaces: mine[0].id },
    "user",
    mine,
  );
  writeFileSync(join(vault, pathFor(retired)), encode(retired));
  assert.equal(JSON.parse(invoke("one", "export", "").stdout).length, 1);
});
test("reject path escapes, symlinks, hard links and concurrent writers", (t) => {
  const vault = setup(t),
    agent = "test",
    folder = join(vault, "Agent memory"),
    other = join(vault, "private.md");
  const store = openStore({ vault, agent });
  assert.throws(() => openStore({ vault: "../", agent }));
  symlinkSync(vault, join(vault, "alias"), "dir");
  assert.throws(() => openStore({ vault: join(vault, "alias"), agent }));
  symlinkSync(vault, folder, "dir");
  assert.throws(() => store("remember", { text: "unsafe" }));
  unlinkSync(folder);
  mkdirSync(folder);
  const link = join(folder, randomUUID() + ".md");
  symlinkSync(other, link);
  assert.throws(() => store("export", {}));
  unlinkSync(link);
  linkSync(other, link);
  assert.throws(() => store("recall", {}));
  unlinkSync(link);
  writeFileSync(join(folder, ".kettle-memory.lock"), "");
  assert.throws(() => store("remember", { text: "wait" }));
  assert.deepEqual(readdirSync(folder), [".kettle-memory.lock"]);
});
test("opt-in MCP note search, excerpts, graph and exclusions", async (t) => {
  const vault = setup(t);
  mkdirSync(join(vault, "Finance"));
  writeFileSync(join(vault, "Finance", "Q4.md"), "Zephyr secret");
  writeFileSync(join(vault, "Start.md"), "Zephyr index [[Guide]] [[Hidden]]");
  writeFileSync(join(vault, "Guide.md"), "Zephyr useful");
  writeFileSync(join(vault, "Hidden.md"), "#internal/restricted Zephyr");
  writeFileSync(join(vault, ".env.md"), "Zephyr hidden");
  writeFileSync(join(vault, "Credentials.md"), "Zephyr unsafe");
  const escape = join(vault, "private.md");
  symlinkSync(escape, join(vault, "Leaked.md"));
  linkSync(escape, join(vault, "Linked.md"));
  writeFileSync(join(vault, "Large.md"), "Zephyr" + " ".repeat(524288));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      entry,
      "--vault",
      vault,
      "--agent",
      "reader",
      "--notes",
      "--exclude-folder",
      "Finance",
      "--exclude-tag",
      "internal",
    ],
  });
  const c = new Client({ name: "reader", version: "1" });
  await c.connect(transport);
  const call = (name, args) =>
    c.callTool({ name: "kettle_" + name, arguments: args });
  try {
    assert.equal((await c.listTools()).tools.length, 7);
    const found = await call("search", { query: "Zephyr" });
    assert.deepEqual(found.structuredContent.items.map((m) => m.path).sort(), [
      "Guide.md",
      "Start.md",
    ]);
    const read = await call("read", { path: "Guide.md", offset: 0, length: 6 });
    assert.equal(read.structuredContent.text, "Zephyr");
    const walk = await call("traverse", { path: "Start.md", depth: 2 });
    assert(walk.structuredContent.nodes.some((m) => m.path === "Guide.md"));
    assert(!walk.structuredContent.nodes.some((m) => m.path === "Hidden.md"));
    for (const path of [
      "../Guide.md",
      "/etc/passwd",
      "Leaked.md",
      "Linked.md",
      ".env.md",
      "Finance/Q4.md",
      "Hidden.md",
      "Credentials.md",
      "Large.md",
    ]) {
      const res = await call("read", { path });
      assert.equal(res.isError, true, path);
    }
    assert.equal(
      (await call("remember", { text: "secret", tags: ["internal"] })).isError,
      true,
    );
    assert.equal(
      (await call("remember", { text: "secret", links: ["Hidden.md"] }))
        .isError,
      true,
    );
    assert(
      (await call("remember", { text: "public", links: ["Guide.md"] }))
        .structuredContent.id,
    );
    assert.equal((await call("recall", {})).structuredContent.items.length, 1);
    writeFileSync(join(vault, "Guide.md"), "#internal/restricted Zephyr");
    assert.equal((await call("recall", {})).structuredContent.items.length, 0);
    assert.equal(
      (await call("remember", { text: "secret", links: ["Finance/Q4.md"] }))
        .isError,
      true,
    );
  } finally {
    await c.close();
  }
});
