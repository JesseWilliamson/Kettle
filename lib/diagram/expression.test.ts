import { describe, expect, test } from "vitest";
import { compile, Mistake, namesIn, parse, withLocal, type Entry, type Memory, type Scope } from "./expression";

/** Evaluates with these numbers, a point A at (3, 4) and f(x) = x². */
function run(source: string, numbers: Record<string, number> = {}) {
  const memory: Memory = [];
  const slot = () => memory.push(NaN) - 1;
  const entries = new Map<string, Entry>();
  for (const [name, value] of Object.entries(numbers)) {
    const at = slot();
    memory[at] = value;
    entries.set(name, { kind: "number", slot: at });
  }
  const a = slot();
  slot();
  [memory[a], memory[a + 1]] = [3, 4];
  entries.set("A", { kind: "point", slot: a });
  const scope: Scope = { get: (n) => entries.get(n), slot };
  const x = slot();
  entries.set("f", { kind: "function", slot: x, body: compile(parse("x^2"), withLocal(scope, "x", x)) });
  return compile(parse(source), scope).run(memory);
}

describe("values", () => {
  test.each([
    ["1 + 2*3", 7], ["-2^2", -4], ["2^-1", 0.5], ["2^3^2", 512], ["(1 + 2)*3", 9], ["10 - 4 - 3", 3], ["8/4/2", 1],
    ["2a", 6], ["2(a + 1)", 8], ["(a + 1)(a - 1)", 8], ["2sqrt(16)", 8], ["2a^2", 18], ["1.5e2", 150], [".5", 0.5],
    ["3 × 4 − 2", 10], ["a²", 9], ["2π", 2 * Math.PI], ["sin(90*deg)", 1], ["log(1000)", 3], ["ln(e)", 1],
    ["if(a > 2, 10, 20)", 10], ["a = 3 and not (a < 1)", 1], ["a >= 3 || 0", 1], ["0.1 + 0.2 == 0.3", 1],
    ["sum(i, 1, 4, i^2)", 30], ["sum(i, 1, a, sum(j, 1, i, 1))", 6], ["sum(i, 3, 1, i)", 0], ["choose(5, 2)", 10], ["mod(-1, 5)", 4],
    ["f(f(2))", 16], ["slope(f, 3)", 6], ["area(f, 0, 3)", 9], ["A.x + A.y", 7], ["dist(A, A)", 0], ["clamp(9, 0, 5)", 5],
  ])("%s", (source, wanted) => expect(run(source, { a: 3 })).toBeCloseTo(wanted as number, 6));
  test("without a value it is NaN, not an error", () => {
    expect(run("sqrt(-1)")).toBeNaN();
    expect(run("0/0")).toBeNaN();
  });
});

describe("refused", () => {
  test.each([
    'constructor.constructor("return process")()', "constructor", "constructor.x", "__proto__", "toString()", "a.constructor", "a['b']", "this", "globalThis",
    "window.x", "`${a}`", "a => a", "a; b", "{}", "[1]", "new Date()", "hasOwnProperty(a)", "valueOf", "f.constructor(1)", "a = b = 1; x", "\\u0061", "sum(constructor, 1, 2, x)", "sum.constructor", "if.x",
  ])("%s", (source) => expect(() => run(source, { a: 1 })).toThrow(Mistake));
  test.each([
    ["", /empty/], ["1 +", /missing at the end/], ["(1", /“\)” is missing/], ["1)", /too many/], ["a b", /missing before “b”/], ["sin^2(a)", /sin\(x\)\^2/], ["sin a", /missing before “a”|function/],
    ["a(2)", /a is a number.*a\*/], ["b", /nothing called b/], ["A", /A\.x or A\.y/], ["A.z", /x or y/], ["f", /f is a function/], ["g(1)", /no function called g/], ["sin(1, 2)", /takes 1 value/],
    ["a > 1 ? 2 : 3", /if\(condition/], ["dist(1, 2)", /dist\(A, B\)/], ["sum(a, 1, 2, a)", /another letter/], ["slope(sin, 1)", /own functions/], ["1".repeat(301), /longer/],
    ["(".repeat(60) + "1" + ")".repeat(60), /too deeply/], ["-".repeat(200) + "1", /too deeply/],
  ])("%s says why", (source, why) => expect(() => run(source, { a: 1 })).toThrow(why));
  test("work without end", () => {
    expect(() => run("sum(i, 1, 1000, sum(j, 1, 1000, sum(k, 1, 1000, 1)))")).toThrow(/too much work/);
    // Known only when it runs: it gives nothing instead of hanging.
    expect(run("sum(i, 1, a, i)", { a: 1e12 })).toBeNaN();
  });
});
test("the names it needs, without its own", () => {
  expect([...namesIn(parse("sum(i, 1, n, i*a) + f(A.x) + pi + sin(b)"))].sort()).toEqual(["A", "a", "b", "f", "n"]);
});
