const assert = require("node:assert/strict");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  os = require("node:os");
const { pathToFileURL } = require("node:url");
(async () => {
  const out = await fs.mkdtemp(path.join(os.tmpdir(), "slate-sync-"));
  try {
    const { build } = await import("vite");
    await build({
      configFile: false,
      logLevel: "error",
      build: {
        outDir: out,
        lib: {
          entry: {
            engine: path.resolve(__dirname, "engine.ts"),
            crypto: path.resolve(__dirname, "crypto.ts"),
          },
          formats: ["es"],
          fileName: (_, name) => name + ".mjs",
        },
        rollupOptions: { output: { chunkFileNames: "[hash].mjs" } },
      },
    });
    const { generateSecret, deriveKeys, open, seal, digest } = await import(
      pathToFileURL(path.join(out, "crypto.mjs"))
    );
    const { runSync } = await import(
      pathToFileURL(path.join(out, "engine.mjs"))
    );
    const secret = generateSecret(),
      endpoint = "https://example.invalid",
      keys = await deriveKeys(secret);
    const requestLog = [];
    const response = (status, obj) =>
      new Response(JSON.stringify(obj), {
        status,
        headers: { "X-Slate-Sync": "1", "Content-Type": "application/json" },
      });
    let head,
      stale = 0,
      beforePut;
    const fetcher = async (url, init) => {
      const h = new Headers(init.headers);
      assert(
        !url.includes(secret) &&
          url === endpoint + "/v1/vaults/" + keys.vaultId,
      );
      assert(h.get("X-Slate-Token") === keys.token && !h.has("Authorization"));
      assert(
        init.redirect === "error" && init.referrerPolicy === "no-referrer",
      );
      requestLog.push(JSON.stringify([url, init.body]));
      if (init.method === "GET")
        return head ? response(200, head) : response(404, {});
      const data = JSON.parse(init.body);
      if (beforePut) {
        const hook = beforePut;
        beforePut = null;
        await hook();
      }
      if (stale-- > 0 || data.revision !== (head?.revision || 0))
        return response(409, {});
      head = { payload: data.payload, revision: data.revision + 1 };
      return response(200, { revision: head.revision });
    };
    const run = (files, state, extra = {}) =>
      runSync({ files, state, fetcher, secret, endpoint, ...extra });
    assert(
      secret !== keys.vaultId &&
        secret !== keys.token &&
        keys.token !== keys.vaultId,
    );
    const plain = { x: "nøtes🙂".repeat(20000) },
      msg = await seal(keys, 1, "snapshot", plain);
    assert.deepEqual(await open(keys, 1, "snapshot", msg), plain);
    assert.notEqual(await seal(keys, 1, "snapshot", plain), msg);
    await assert.rejects(open(keys, 2, "snapshot", msg));
    await assert.rejects(open(keys, 1, "checkpoint", msg));
    await assert.rejects(
      open(await deriveKeys(generateSecret()), 1, "snapshot", msg),
    );
    console.log(
      "PASS random encryption, multi-byte content, key, purpose and revision separation",
    );
    await assert.rejects(run({}), /No vault/);
    await assert.rejects(
      run({}, undefined, {
        create: true,
        fetcher: async () => new Response("missing", { status: 404 }),
      }),
      /Unexpected/,
    );
    await assert.rejects(
      run({}, undefined, { endpoint: "http://example.invalid" }),
      /HTTPS/,
    );
    await assert.rejects(
      run({}, undefined, { endpoint: endpoint + "?secret=bogus" }),
      /HTTPS/,
    );
    await assert.rejects(run({ "../file.md": "x" }), /Unsupported/);
    await assert.rejects(run({ "a.md": "A", "A.md": "B" }), /case/);
    await assert.rejects(
      run({ "over.md": "x".repeat(12 * 1024 * 1024) }),
      /12 MiB/,
    );
    const files = {
      "Folder/Unique private name.md": "Unique content rarely seen",
      "Media/Sound.webm": "encoded:AA=P",
      "Canvas.canvas": '{"nodes":[]}',
      "Read.base": "views: []",
    };
    const current = await run(files, undefined, { create: true });
    assert.equal(current.state.revision, 1);
    const first = { ...head };
    assert(!JSON.stringify(requestLog).includes(secret));
    for (const text of [
      secret,
      ...Object.keys(files),
      ...Object.values(files),
    ]) {
      assert(!requestLog.join("").includes(text));
      assert(!JSON.stringify(current.state).includes(text));
    }
    await assert.rejects(
      run({}, undefined, { create: true }),
      /already exists/,
    );
    const joined = await run({});
    assert.deepEqual(joined.files, files);
    assert.equal(joined.uploaded, 0);
    assert.deepEqual((await run(files, current.state)).files, files);
    await assert.rejects(
      run(files, { ...current.state, digest: await digest("wrong") }),
      /checkpoint/i,
    );
    console.log(
      "PASS create/join controls, untrusted endpoint, wire privacy, local checkpoint authentication and bounds",
    );
    const removedMedia = { ...files };
    delete removedMedia["Media/Sound.webm"];
    await assert.rejects(run(removedMedia, current.state), /attachment/);
    await assert.rejects(
      run({ ...files, "Media/Sound.webm": "changed" }, current.state),
      /attachment/,
    );
    assert.equal(head.revision, 1);
    const key = Object.keys(files)[0];
    const a = await run({ ...files, [key]: "remote edit" }, current.state);
    const second = { ...head };
    const b = await run({ ...files, [key]: "local edit" }, joined.state);
    assert.equal(b.files[key], "remote edit");
    assert.equal(b.files[b.conflicts[0]], "local edit");
    assert.match(b.conflicts[0], / \(conflict [a-f0-9]{12}\)\.md$/);
    const again = await run({ ...files, [key]: "local edit" }, joined.state);
    assert.equal(again.uploaded, 0);
    assert.deepEqual(again.files, b.files);
    const c = await run(a.files, a.state);
    assert.deepEqual(c.files, b.files);
    const noKey = { ...c.files };
    delete noKey[key];
    const d = await run(noKey, c.state);
    const e = await run(b.files, b.state);
    assert.deepEqual(e.files, noKey);
    assert.equal(e.deleted, 1);
    const staleEdit = await run({ ...b.files, [key]: "offline edit" }, b.state);
    assert(!Object.hasOwn(staleEdit.files, key));
    assert.equal(staleEdit.files[staleEdit.conflicts[0]], "offline edit");
    const recreated = await run(
      { ...d.files, [key]: "restored intentionally" },
      d.state,
    );
    assert.equal(recreated.files[key], "restored intentionally");
    const remoteEdit = await run(
      { ...recreated.files, [key]: "remote before delete" },
      recreated.state,
    );
    const deleteVsEdit = { ...recreated.files };
    delete deleteVsEdit[key];
    const combined = await run(deleteVsEdit, recreated.state);
    assert.equal(combined.files[combined.conflicts[0]], remoteEdit.files[key]);
    assert(!Object.hasOwn(combined.files, key));
    console.log(
      "PASS three-way merge, conflicting edits, retry deduplication, delete propagation and both delete/edit directions",
    );
    const good = { ...head };
    head = first;
    await assert.rejects(run(combined.files, combined.state), /backwards/);
    head = undefined;
    await assert.rejects(run(combined.files, combined.state), /backwards/);
    head = {
      ...good,
      payload:
        good.payload.slice(0, 32) +
        (good.payload[32] === "a" ? "b" : "a") +
        good.payload.slice(33),
    };
    await assert.rejects(run(combined.files, combined.state), /authentication/);
    head = { ...good, revision: good.revision + 1 };
    await assert.rejects(run(combined.files, combined.state), /authentication/);
    head = first;
    await run({ ...files, [key]: "a fork" }, current.state);
    await assert.rejects(run(a.files, a.state), /backwards/);
    await run({ "new.md": "fork ahead" });
    await assert.rejects(run(a.files, a.state), /backwards/);
    head = good;
    assert(second.revision === 2);
    console.log(
      "PASS rollback, disappearance, ciphertext tampering, revision relabeling and same-height or advanced fork detection",
    );
    beforePut = async () => {
      await run(
        { ...combined.files, "other.md": "concurrent" },
        combined.state,
      );
    };
    const race = await run(
      { ...combined.files, "mine.md": "local" },
      combined.state,
    );
    assert.equal(race.files["mine.md"], "local");
    assert.equal(race.files["other.md"], "concurrent");
    stale = 4;
    await assert.rejects(
      run({ ...race.files, "retry.md": "race" }, race.state),
      /three sync attempts/,
    );
    console.log(
      "PASS stale compare-and-swap retry, preservation of both writers, bounded contention",
    );
  } finally {
    await fs.rm(out, { recursive: true, force: true });
  }
})();
