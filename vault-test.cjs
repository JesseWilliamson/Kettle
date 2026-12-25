const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "slate-test-"));
const root = path.join(scratch, "Vault"),
  other = path.join(scratch, "Other");
fs.mkdirSync(root);
fs.mkdirSync(other);
let chosen = root;
const handlers = {};
const profilePaths = { appData: scratch, userData: path.join(scratch, "Fillament") };
fs.mkdirSync(path.join(scratch, "slate-vault"));
require.cache[require.resolve("electron")] = {
  exports: {
    BrowserWindow: null,
    safeStorage: { isEncryptionAvailable: () => false },
    app: {
      whenReady: () => ({ then() {} }),
      on() {},
      getName: () => "Fillament",
      getPath: (key) => profilePaths[key],
      setPath: (key, dir) => { profilePaths[key] = dir; },
    },
    ipcMain: { handle: (n, f) => (handlers[n] = f) },
    dialog: { showOpenDialog: async () => ({ filePaths: [chosen] }) },
    shell: { trashItem: (k) => fs.renameSync(k, k + ".trashed") },
  },
};
require("./electron.cjs");
assert.equal(profilePaths.userData, path.join(scratch, "slate-vault"));
assert.equal(profilePaths.sessionData, profilePaths.userData);
const api = Object.fromEntries(
  Object.entries(handlers).map(([k, f]) => [k, (...args) => f(null, ...args)]),
);
api.checkFolder = api["check-folder"];
api.removeEmpty = api["remove-empty"];
global.window = { slate: api };
(async () => {
  try {
    const {
      load,
      persist,
      saveAttachment,
      getAttachment,
      resolve,
      links,
      renameLinks,
      renameMany,
      preflight,
      createDir,
      checkFolder,
      removeEmpty,
      readVault,
      props,
    } = await import("./vault.ts");
    const file = path.join(root, "Note.md");
    fs.writeFileSync(file, "First");
    const first = await api.open();
    assert.deepEqual(first.files, { "Note.md": "First" });
    const write = (...args) => api.write(first.token, ...args);
    await write("Note.md", "Second", "First");
    assert.equal(fs.readFileSync(file, "utf8"), "Second");
    fs.writeFileSync(file, "Outside");
    await assert.rejects(
      write("Note.md", "Third", "Second"),
      /changed outside/,
    );
    assert.equal(fs.readFileSync(file, "utf8"), "Outside");
    await assert.rejects(write("../Escape.md", "no"));
    await assert.rejects(write(".obsidian/config.md", "no"));
    await assert.rejects(write("Note.md", null, "Second"), /changed outside/);
    await assert.rejects(write("Note.md", "x\0", "Outside"), /Invalid text/);
    await assert.rejects(write("Note.md", "\ud800", "Outside"), /Invalid text/);
    await write("Folder/New.md", "Hello");
    assert.equal(
      fs.readFileSync(path.join(root, "Folder", "New.md"), "utf8"),
      "Hello",
    );
    await write("Note.md", null, "Outside");
    assert(fs.existsSync(file + ".trashed"));
    if (process.platform !== "win32") {
      fs.symlinkSync(other, path.join(root, "Shortcut"), "dir");
      fs.symlinkSync(file + ".trashed", path.join(root, "Link.md"));
      await assert.rejects(write("Shortcut/test.md", "no"));
      await assert.rejects(write("Link.md", "no", "Outside"));
      assert(!fs.existsSync(path.join(other, "test.md")));
      fs.linkSync(file + ".trashed", path.join(root, "Hard.md"));
      await assert.rejects(write("Hard.md", "no", "Outside"), /hard links/);
      fs.unlinkSync(path.join(root, "Hard.md"));
    }
    console.log(
      "PASS atomic saves, traversal, symlinks, hard links, invalid text, external changes and trash",
    );
    fs.writeFileSync(file, "\uFEFFa\r\nb\r\n");
    fs.mkdirSync(path.join(root, ".obsidian/themes/Alpine"), {
      recursive: true,
    });
    fs.mkdirSync(path.join(root, ".obsidian/snippets"));
    fs.writeFileSync(
      path.join(root, ".obsidian/themes/Alpine/manifest.json"),
      JSON.stringify({ name: "Alpine Blue", author: "A", version: "1" }),
    );
    fs.writeFileSync(
      path.join(root, ".obsidian/themes/Alpine/theme.css"),
      "body{}",
    );
    fs.writeFileSync(path.join(root, ".obsidian/snippets/paper.css"), "p{}");
    let snap = await load();
    assert.equal(snap.key, first.key);
    assert.equal(snap.files["Note.md"], "a\nb\n");
    assert.equal(snap.themes[0].name, "Alpine Blue");
    assert.equal(snap.themes[0].author, "A");
    assert.deepEqual(snap.snippets, [{ name: "paper", css: "p{}" }]);
    assert(snap.created["Note.md"] && snap.modified["Note.md"]);
    await assert.rejects(write("Late.md", "oops"), /session changed/);
    const pdf = new Blob(["%PDF-1.7\n%%EOF"], { type: "application/pdf" });
    await saveAttachment("Documents/Example.pdf", pdf);
    const link = await getAttachment("example.PDF");
    assert.equal(await (await fetch(link)).text(), await pdf.text());
    URL.revokeObjectURL(link);
    await assert.rejects(
      saveAttachment("Documents/Example.pdf", pdf),
      /already exists/,
    );
    await assert.rejects(saveAttachment("Documents/X.svg", pdf), /Unsupported/);
    await assert.rejects(
      saveAttachment("Documents/X.png", pdf),
      /does not match/,
    );
    await assert.rejects(saveAttachment("../escape.pdf", pdf));
    if (process.platform !== "win32")
      await assert.rejects(saveAttachment("Shortcut/file.pdf", pdf));
    fs.writeFileSync(path.join(root, "Documents", "Conflict.pdf"), "mine");
    await assert.rejects(saveAttachment("Documents/Conflict.pdf", pdf));
    assert.equal(
      fs.readFileSync(path.join(root, "Documents", "Conflict.pdf"), "utf8"),
      "mine",
    );
    const scan = await readVault();
    assert(scan.attachments.includes("Documents/Example.pdf"));
    assert.equal(await getAttachment("Documents/Conflict.pdf"), undefined);
    console.log(
      "PASS attachment discovery, Blob URLs, extension/signature checks, symlinks and overwrite prevention",
    );
    await createDir("Folder/Empty");
    await assert.rejects(createDir("../Forbidden"));
    assert((await readVault()).folders.includes("Folder/Empty"));
    const emptyDir = path.join(root, "Folder", "Empty");
    await checkFolder("Folder/Empty", "Review", ["Folder/Empty"], []);
    await assert.rejects(
      checkFolder("Folder/Empty", "Documents", ["Folder/Empty"], []),
      /exists/,
    );
    const hidden = path.join(emptyDir, ".keep");
    fs.writeFileSync(hidden, "do not touch");
    await assert.rejects(
      checkFolder("Folder/Empty", "Review", ["Folder/Empty"], []),
      /hidden/,
    );
    await assert.rejects(removeEmpty("Folder/Empty"));
    assert.equal(fs.readFileSync(hidden, "utf8"), "do not touch");
    fs.unlinkSync(hidden);
    await removeEmpty("Folder/Empty");
    assert(!fs.existsSync(emptyDir));
    console.log(
      "PASS desktop folder preflight, hidden files, collisions, empty-only cleanup",
    );
    const save = (k, t, from) =>
      persist(
        k,
        t,
        (e) => {
          throw Error(e);
        },
        from,
      );
    await save("Note.md", "one\ntwo\n");
    assert.equal(fs.readFileSync(file, "utf8"), "\uFEFFone\r\ntwo\r\n");
    await save("Move.md", "one\ntwo\n", "Note.md");
    assert.equal(
      fs.readFileSync(path.join(root, "Move.md"), "utf8"),
      "\uFEFFone\r\ntwo\r\n",
    );
    fs.writeFileSync(path.join(root, "Occupied.md"), "other");
    await assert.rejects(
      preflight(["Note.md", "Occupied.md"]),
      /changed outside/,
    );
    await preflight(["Note.md", "Unique.md"]);
    const [save1, save2] = await Promise.allSettled([
      save("Note.md", "A\n"),
      save("Note.md", "B\n"),
    ]);
    assert.equal(save1.status, "fulfilled");
    assert.equal(save2.status, "fulfilled");
    assert.equal(fs.readFileSync(file, "utf8"), "\uFEFFB\r\n");
    fs.writeFileSync(path.join(other, "Bad.md"), Buffer.from([0xff, 0x80]));
    chosen = other;
    await assert.rejects(load(), /UTF-8/);
    await save("Note.md", "Still here");
    assert.equal(fs.readFileSync(file, "utf8"), "\uFEFFStill here");
    fs.unlinkSync(path.join(other, "Bad.md"));
    const switching = load();
    await assert.rejects(save("Late.md", "no"), /active vault/);
    const next = await switching;
    assert.notEqual(next.key, first.key);
    assert(!fs.existsSync(path.join(other, "Late.md")));
    console.log(
      "PASS vault sessions, sequential saves, folder metadata, theme discovery, BOM/CRLF, preflight and malformed UTF-8",
    );
    const old = "A/Old.md",
      to = "C/New Note.md";
    const source =
      '[[Old#Heading|Label]] [[Old^x]] ![[Old#^block]] [Old](Old.md#Heading "Title") [Old](<Old.md>) [[Old|label]] [[O]]';
    const code =
      "\n\n`[[Old]]` <!-- [[Old]] --> %% [[Old]] [x](Old.md) %% \\[[Old]]\n\n~~~\n[[Old]]\n~~~\n\n    [[Old]]\n";
    const canvas =
      '{"nodes":[{"type":"file","file":"A/Old.md","subpath":"#H"},{"type":"text","text":"[[A/Old]]"}],"edges":[],"future":99999999999999999999}';
    const v = {
      [old]: "---\naliases: [O, Oldie]\n---\n[[./Sibling]] [[../B/Old]]",
      "A/Neighbor.md": source + code,
      "A/Sibling.md": "",
      "B/Old.md": "",
      "B/Other.md": "[[Old]] [[../A/Old]]",
      "Map.canvas": canvas,
    };
    assert.equal(resolve(v, "Old", "A/Neighbor.md"), old);
    assert.equal(resolve(v, "Old", "B/Other.md"), "B/Old.md");
    assert.equal(resolve(v, "oldIE"), "A/Old.md");
    assert.equal(resolve(v, "../A/Old#Heading|label", "B/Other.md"), old);
    assert.equal(resolve(v, "#^id", "B/Other.md"), "B/Other.md");
    assert.equal(resolve(v, "../../Bad.md", "B/Other.md"), undefined);
    assert.equal(resolve(v, "https://example.com/Old"), undefined);
    assert.deepEqual(props("---\nstatus: published\n---\n"), {
      status: "published",
    });
    assert.deepEqual(links(code), []);
    assert.deepEqual(
      links("![[Old#h|a]] [test](../A/Old.md#H) [site](https://example.com)"),
      ["Old", "../A/Old.md"],
    );
    const movedAll = renameMany(v, [
      [old, to],
      ["A/Sibling.md", "C/New Sibling.md"],
    ]);
    assert(movedAll[to].includes("[[./New Sibling]]"));
    assert.throws(() =>
      renameMany(v, [
        [old, to],
        ["A/Sibling.md", to],
      ]),
    );
    assert.deepEqual(
      links("%% [[Old]] [text](Old.md) %% [[Active]] %% [[Tail]]"),
      ["Active"],
    );
    const yaml =
      "---\nrelated: '[[Note]]' # [[Ignore]]\n# [[DoNotTouch]]\n---\n";
    assert.deepEqual(links(yaml), ["Note"]);
    const updated = renameLinks(
      { "Note.md": "", "Check.md": yaml },
      "Note.md",
      "Owner's note.md",
    );
    assert.equal(props(updated["Check.md"]).related, "[[Owner%27s note]]");
    const moved = renameLinks(v, old, to);
    assert.equal(
      moved["A/Neighbor.md"],
      '[[New Note#Heading|Label]] [[Old^x]] ![[New Note#^block]] [Old](New%20Note.md#Heading "Title") [Old](<New%20Note.md>) [[New Note|label]] [[O]]' +
        code,
    );
    assert.equal(moved["B/Other.md"], "[[Old]] [[../C/New Note]]");
    assert(moved[to].includes("[[../A/Sibling]]"));
    assert.equal(
      moved["Map.canvas"],
      canvas
        .replace("A/Old.md", "C/New Note.md")
        .replace("[[A/Old]]", "[[C/New Note]]"),
    );
    assert(!Object.hasOwn(moved, old));
    assert.equal(v["A/Neighbor.md"], source + code);
    assert.throws(() => renameLinks(v, old, "B/Old.md"));
    console.log(
      "PASS duplicate names, aliases, fragments, relative references, Markdown/Canvas renames and protected ranges",
    );
    if (process.argv.includes("--browser")) {
      delete global.window;
      const { modelBrowser } = require("./journal-test.cjs");
      await modelBrowser("vault.ts", async (start) => {
        const page = await start();
        const result = await page.evaluate(async () => {
          const root = await navigator.storage.getDirectory();
          const dir = await root.getDirectoryHandle("Example", {
            create: true,
          });
          window.showDirectoryPicker = async () => dir;
          const f = await dir.getFileHandle("Hello.md", { create: true });
          const external = async (text) => {
            const w = await f.createWritable();
            await w.write(text);
            await w.close();
          };
          const raw = async () =>
            new TextDecoder("utf8", { ignoreBOM: true }).decode(
              await (await f.getFile()).arrayBuffer(),
            );
          await external("\uFEFFfirst\r\nline");
          const v = window.modelApi;
          const notifications = [];
          const stop = v.onExternalChange((path) => notifications.push(path));
          const first = await v.load();
          const save = (k, t) =>
            v.persist(k, t, (e) => {
              throw Error(e);
            });
          await save("Hello.md", "second\nline");
          const written = await raw();
          await v.createDir("Empty");
          const pdf = new Blob(["%PDF-1.7\n%%EOF"], {
            type: "application/pdf",
          });
          await v.saveAttachment("Files/Book.pdf", pdf);
          const url = await v.getAttachment("book.PDF"),
            payload = await (await fetch(url)).text();
          URL.revokeObjectURL(url);
          let prevented = false;
          try {
            await v.saveAttachment("Files/Book.pdf", pdf);
          } catch {
            prevented = true;
          }
          await save("Temp.md", "restore me");
          await save("Temp.md", null);
          const trash = await dir.getDirectoryHandle(".trash"),
            backup = [];
          for await (const entry of trash.values())
            backup.push(await (await entry.getFile()).text());
          const supported = typeof window.FileSystemObserver === "function";
          const delay = (ms) => new Promise((r) => setTimeout(r, ms));
          if (supported) {
            await delay(500);
            if (notifications.length)
              throw Error("Local changes notified: " + notifications);
          }
          const next = await v.readVault();
          if (supported) await delay(80);
          await external("Outside");
          if (supported) {
            for (let i = 0; i < 20 && !notifications.length; i++)
              await delay(100);
            if (!notifications.includes("Hello.md"))
              throw Error("Missing external change notification");
          }
          stop();
          let conflict = false;
          try {
            await save("Hello.md", "inside");
          } catch (e) {
            conflict = /changed outside/.test(e.message);
          }
          return {
            first: first.files["Hello.md"],
            written,
            payload,
            prevented,
            backup,
            same: first.key === next.key,
            attachments: next.attachments,
            folders: next.folders.sort(),
            conflict,
            disk: await raw(),
          };
        });
        assert.deepEqual(result, {
          first: "first\nline",
          written: "\uFEFFsecond\r\nline",
          payload: "%PDF-1.7\n%%EOF",
          prevented: true,
          backup: ["restore me"],
          same: true,
          attachments: ["Files/Book.pdf"],
          folders: ["Empty", "Files"],
          conflict: true,
          disk: "Outside",
        });
        console.log(
          "PASS Chromium OPFS vault identity, CRLF/BOM saves, external conflicts, folder creation, trash backup and attachments",
        );
      });
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
})();
