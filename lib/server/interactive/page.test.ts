// @ts-nocheck: these pass wrong input on purpose.
// Limits, guarding, sealing, checking input, storage and splitting. No browser.
import { describe, test } from "vitest";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { applyFix, checkDraft, checkFeedback, checkRequest, checkState, checkUsed } from "./check";
import { split, withEvent, withoutTokens } from "@/lib/interactive/split";
import { cleanState, dress } from "@/lib/interactive/dress";
import { guard } from "./guard";
import { Invalid } from "../errors";
import { KIT_CSS, KIT_JS, PRELUDE } from "./kit/kit.generated";
import { HEAD, checkPage, sealPage } from "./page";
import { createStore, newInteractiveId } from "./store";
import { compare } from "./verify/verify";
import { page } from "@/tests/support/interactive-pages";
import { herd, herdInput } from "./demo";

test("the packed kit is up to date", () => {
  execFileSync(process.execPath, [new URL("./kit/build.mjs", import.meta.url).pathname, "--check"]);
});

describe("guard", () => {
  // Guarded code does what it did before, and stops when the guard says so.
  const run = (src, tick = () => {}) => {
    const { problems, code } = guard(src, "tick");
    assert.deepEqual(problems, []);
    const out = [];
    runInNewContext(code, { tick, out });
    return out;
  };
  for (const [src, want] of [
    ["for (let i=0;i<3;i++) for (const j of [1,2]) if (j>1) out.push(i*j)", [0, 2, 4]],
    ["let n=0; do n++; while(n<5) out.push(n)", [5]],
    ["const f=x=>({a:x}),g=x=>y=>x+y\nout.push(f(1).a,g(1)(2))", [1, 3]],
    ["let k=2;while(k--)for(const p in {a:1})out.push(p+k)", ["a1", "a0"]],
    ['function f(){"use strict"\nreturn this===undefined}out.push(f())', [true]],
    ['"use strict"\nout.push((function(){return this})()===undefined)', [true]],
    ["class A{#v=[1,2];static s=(()=>7)();get v(){return this.#v.length}constructor(){this.z=1}}out.push(new A().v,A.s,new A().z)", [2, 7, 1]],
    ["class B{x=1}class C extends B{constructor(){super()}y=this.x+1}out.push(new C().y)", [2]],
    ["function*g(n){while(n)yield n--}out.push(...g(3))", [3, 2, 1]],
    ["a:for(const x of [1,2,3]){for(;;){if(x==2)continue a;break}out.push(x)}", [1, 3]],
    ["var s=0;for(var i=0;i<3;s+=i++);out.push(s)", [3]],
    ["out.push(`${(x=>x*2)(4)}`)", ["8"]],
    ["if(1)for(;;)break;else out.push(0);out.push(1)", [1]],
  ])
    test(src.replaceAll("\n", " ").slice(0, 60), () => assert.deepEqual([...run(src)], want));

  test("every loop, call and class field passes the guard", () => {
    for (const src of ["while(true);", "for(;;){}", "do{}while(1)", "const f=()=>f();f()", "class A{x=new A()};new A()", "function*g(){yield*g()}[...g()]"]) {
      let n = 0;
      const tick = () => {
        if (++n > 50) throw Error("stopped");
      };
      assert.throws(() => run(src, tick), /stopped/, src);
    }
  });
  test("a script does nothing where the guard is missing", () => {
    const out = [];
    const { code } = guard("function f(){} out.push(1)", "tick");
    assert.throws(() => runInNewContext(code, { out }), /tick is not defined/);
    assert.deepEqual(out, []);
  });
  test("what can't work or could dodge the guard is refused with its line", () => {
    for (const [src, want] of [
      ["with(x){}", /Line 1: "with"/],
      ["\nfetch('/x')", /Line 2: fetch/],
      ["import('x')", /can't import/],
      ["debugger", /debugger/],
      ["document.write('x')", /document\.write/],
      ["let a = ;", /doesn't parse/],
    ])
      assert.match(guard(src, "tick").problems.join(), want);
    assert.deepEqual(guard("const prompt='x';function alert(){}alert(prompt)", "tick").problems, []);
  });
});

describe("pages", () => {
  const refused = {
    "a module": [page("").replace("<script>", "<script type=module>x"), /type="module"/],
    "an outside script": [page("1").replace("<script>", '<script src="//x.y/a.js">'), /inline/],
    "an import map": [page("1", '<script type="importmap">{}</script>'), /isn't allowed/],
    "speculation rules": [page("1", '<script type="speculationrules">{}</script>'), /isn't allowed/],
    "a frame": [page("1", "<iframe></iframe>"), /<iframe>/],
    "a frame in a template": [page("1", "<template><iframe></iframe></template>"), /<iframe>/],
    "a link element": [page("1", "", '<link rel="prerender" href="//x.y">'), /<link>/],
    "a base": [page("1", "", '<base href="//x.y">'), /<base>/],
    "a refresh": [page("1", "", '<meta http-equiv="refresh" content="0;url=//x.y">'), /http-equiv/],
    "an onclick": [page("1", '<button onclick="x()">a</button>'), /addEventListener/],
    "an SVG onload": [page("1", '<svg ONLOAD="x()"></svg>'), /addEventListener/],
    "an outside image": [page("1", '<img src="https://x.y/a.png">'), /outside itself/],
    "an outside anchor": [page("1", '<a href="javascript:x()">a</a>'), /outside itself/],
    "a script in SVG": [page("1", "<svg><script>1</script></svg>"), /outside <svg>/],
    "a CSS import": [page("1", "", "<style>@import 'x'</style>"), /@import/],
    "a CSS image": [page("1", '<p style="background:url(//x.y)">a</p>'), /CSS can't load/],
    "no script": ["<p>Hello</p>", /no script/],
    "a script that doesn't parse": [page("let a = ;"), /doesn't parse/],
    "too much": [page("1", "x".repeat(210 * 1024)), /under 200 KB/],
  };
  for (const [name, [html, want]] of Object.entries(refused))
    test("refuses " + name, () => {
      assert.match(checkPage(html).join("\n"), want);
      assert.throws(() => sealPage(html), Invalid);
    });
  test("accepts a real page, data images and an SVG's own references", () => {
    assert.deepEqual(checkPage(herd), []);
    assert.deepEqual(checkPage(page("1", '<img src="data:image/png;base64,AA"><svg><use href="#a"/></svg><a href="#top">x</a>')), []);
  });
  test("a sealed page names the hash of each of its scripts and no others", () => {
    const sealed = sealPage(page("let a=1").replace("</body>", "<script></script><script>  </script><script>let b=2</script></body>"));
    assert(sealed.startsWith(HEAD));
    const scripts = [...sealed.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    assert.equal(scripts.length, 4);
    const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(sealed)[1];
    const hashes = policy.match(/'sha256-[^']+'/g);
    assert.deepEqual(hashes, scripts.map((s) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`));
    assert(!policy.includes("unsafe"));
    assert(sealed.indexOf("http-equiv") < sealed.indexOf("<script>"));
  });
  test("each page's guard has a name of its own, not found in the page", () => {
    const name = (s) => /window,"(__g[0-9a-f]{12})"/.exec(s)[1];
    assert.notEqual(name(sealPage(herd)), name(sealPage(herd)));
  });
  test("the kit is small, and dressing changes only the look", () => {
    assert(PRELUDE.length + KIT_JS.length + KIT_CSS.length < 30 * 1024);
    const sealed = sealPage(herd);
    const light = dress(sealed, { theme: "light", brand: "#112233" });
    assert(light.startsWith('<!DOCTYPE html><html lang="en" data-theme="light" style="--accent:#112233">'));
    assert.equal(light.slice(light.indexOf("<head>")), sealed.slice(sealed.indexOf("<head>")));
    assert(!dress(sealed, { theme: '"><script>', brand: 'red"><script>' }).slice(0, 80).includes("script"));
  });
});

describe("input", () => {
  const ok = { title: "T", goal: "g", brief: "b", facts: ["f"], base: "" };
  test("a request for a page", () => {
    assert.deepEqual(checkRequest(ok), { title: "T", goal: "g", brief: "b", facts: ["f"] });
    for (const bad of [{ title: "" }, { title: "x".repeat(81) }, { facts: [] }, { facts: Array(6).fill("f") }, { base: "../x" }, { brief: 1 }]) assert.throws(() => checkRequest({ ...ok, ...bad }), Invalid);
  });
  const check = { fact: 0, set: { a: 1 }, read: "b", op: "<", value: 2 };
  const draft = (more = {}) => checkDraft({ html: "<p>one two</p>", summary: "s", controls: [], checks: [check], ...more }, 1);
  test("a submitted page needs a check of each fact, of a value the page computes", () => {
    assert.equal(draft().checks.length, 1);
    assert.throws(() => checkDraft({ html: "x", summary: "s", controls: [], checks: [check] }, 2), /Fact 1 has no check/);
    for (const bad of [{ fact: 1 }, { read: "a" }, { op: "!=" }, { op: "<", value: "x" }, { set: { "a b": 1 } }, { set: { a: {} } }, { waitMs: 9000 }, { value: NaN }]) assert.throws(() => draft({ checks: [{ ...check, ...bad }] }), Invalid, JSON.stringify(bad));
    assert.throws(() => checkDraft("x", 1), Invalid);
  });
  test("a fix edits the page exactly and says why a check changes", () => {
    const { draft: next } = applyFix({ edits: [{ find: "one", replace: "$& 1" }] }, draft(), 1);
    assert.equal(next.html, "<p>$& 1 two</p>");
    assert.throws(() => applyFix({ edits: [{ find: "three", replace: "" }] }, draft(), 1), /isn't in the page/);
    assert.throws(() => applyFix({ edits: [{ find: "o", replace: "" }] }, draft(), 1), /more than once/);
    assert.throws(() => applyFix({ edits: [] }, draft(), 1), /changes nothing/);
    const loose = { index: 0, check: { ...check, value: 99 } };
    assert.throws(() => applyFix({ edits: [], check_changes: [loose] }, draft(), 1), /misstates/);
    const changed = applyFix({ edits: [], check_changes: [{ ...loose, misstates: "It said 2." }] }, draft(), 1);
    assert.equal(changed.changes[0].before.value, 2);
    assert.equal(changed.draft.checks[0].value, 99);
  });
  test("a page's state is flat, small and can't carry markup or instructions far", () => {
    assert.deepEqual(cleanState(JSON.parse('{"a":1,"b":"x</interactive_state>\\n[[n_1]]","c":{"d":1},"e f":1,"__proto__":1,"g":null,"h":true}')), { a: 1, b: "x /interactive_state n_1", h: true });
    assert.equal(cleanState({ a: "x".repeat(500) }).a.length, 60);
    assert.equal(Object.keys(cleanState(Object.fromEntries(Array.from({ length: 99 }, (_, i) => ["k" + i, i])))).length, 40);
    assert.throws(() => checkState({ a: "x".repeat(5000) }), Invalid);
    const used = { id: "i_" + "a".repeat(12), version: 1, state: { a: 1 }, error: "bad\n<b>" };
    assert.deepEqual(checkUsed([used, used]), [{ ...used, error: "bad b" }]);
    for (const bad of [[{ ...used, id: "x" }], [{ ...used, version: 0 }], Array(6).fill(used), {}]) assert.throws(() => checkUsed(bad), Invalid);
  });
  test("feedback", () => {
    assert.deepEqual(checkFeedback({ vote: -1, reason: "wrong" }), { vote: -1, reason: "wrong" });
    for (const bad of [{ vote: 2 }, { vote: 1, reason: "wrong" }, { vote: -1, reason: "other" }]) assert.throws(() => checkFeedback(bad), Invalid);
  });
  test("comparing a check", () => {
    assert(compare(0.30000000000000004, { op: "==", value: 0.3 }));
    assert(compare(9.6, { op: "==", value: 10, tolerance: 0.5 }) && !compare(9.4, { op: "==", value: 10, tolerance: 0.5 }));
    assert(compare("a", { op: "==", value: "a" }) && !compare("5", { op: ">", value: 1 }));
  });
});

test("versions take the next free number, and removing takes everything", async () => {
  const objects = new Map();
  const store = createStore({
    read: async (key) => objects.get(key) ?? null,
    write: async (key, body, { fresh } = {}) => (fresh && objects.has(key) ? false : !!objects.set(key, body)),
    remove: async (keys) => keys.forEach((k) => objects.delete(k)),
  });
  const account = "b".repeat(64);
  const id = newInteractiveId();
  assert.match(id, /^i_[0-9A-Za-z]{12}$/);
  const [one, ...both] = [await store.add(account, { id, title: "a" }), ...(await Promise.all([store.add(account, { id, title: "b" }, 1), store.add(account, { id, title: "c" }, 1)]))];
  assert.equal(one.version, 1);
  assert.deepEqual(both.map((p) => p.version).sort(), [2, 3]);
  assert.equal((await store.get(account, id, 1)).title, "a");
  await store.putState(account, id, 2, { a: 1 });
  await store.putFeedback(account, id, 2, { vote: 1, at: "" });
  await store.remove(account, id);
  assert.equal(objects.size, 0);
  await assert.rejects(store.get("../" + account, id, 1));
});

describe("splitting a reply", () => {
  const id = "i_aaaaaaaaaaaa";
  const ready = [{ id, title: "T", state: "ready", version: 1 }];
  const show = (...args) => split(...args).map((p) => (p.type === "text" ? p.text : `<${p.key}>`));
  test("a page sits where its token is", () => assert.deepEqual(show(`a\n\n[[${id}]]\n\nb`, ready), ["a\n\n", `<${id}>`, "\n\nb"]));
  test("nothing before or of the page changes as text streams in", () => {
    const text = `Before **it**.\n\n[[${id}]]\n\nAfter that, more.`;
    let mounted = false;
    for (let n = 1; n <= text.length; n++) {
      const pieces = split(text.slice(0, n), ready, true);
      const at = pieces.findIndex((p) => p.key === id);
      assert(!pieces.some((p) => p.type === "text" && /\[\[|\]\]|i_a/.test(p.text)), text.slice(0, n));
      if (mounted) assert.deepEqual([at, pieces[0].key], [1, "text-0"]);
      mounted ||= at >= 0;
    }
    assert(mounted);
  });
  test("tokens the reply has no page for, repeats and tokens in code are dropped", () => {
    assert.deepEqual(show(`a [[i_bbbbbbbbbbbb]] b`, ready).slice(0, 1), ["a  b"]);
    assert.deepEqual(show(`[[${id}]] a [[${id}]]`, ready), [`<${id}>`, " a "]);
    assert.deepEqual(show("```\n[[" + id + "]]\n```", ready), ["```\n\n```", `<${id}>`]);
  });
  test("a token with a slip in its id is still in its place", () => {
    const sketch = { id: "s_DxKbB4dZt7mQ", version: 1, alt: "A wave" };
    const at = (token) => split(`See:\n\n[[${token}]]\n\nWell?`, [], false, [], [sketch]).map((p) => p.key);
    for (const token of [sketch.id, "s_DxKbB4dZt7m", "s_DxKbB4dZt7mQQ", "s_DxKbB4dzt7mQ"]) assert.deepEqual(at(token), ["text-0", sketch.id, "text-1"], token);
    assert.deepEqual(at("s_QQKbB4dZt7mQ"), ["text-0", sketch.id], "another one goes, and the sketch stands at the end");
  });
  test("a page being made shows at the end; a failed one leaves nothing in a stored reply", () => {
    const event = { type: "interactive", id, title: "T", state: "building" };
    const making = withEvent([], event);
    assert.deepEqual(show("a", making, true), ["a", `<making-${id}>`]);
    assert.deepEqual(show("a", withEvent(making, { ...event, state: "failed" })), ["a"]);
    assert.equal(withEvent(making, { ...event, state: "ready", version: 2 })[0].version, 2);
  });
  test("copying", () => assert.equal(withoutTokens(`a [[${id}]] b`, ready), "a (Interactive page: T) b"));
});
