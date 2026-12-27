// @vitest-environment node
import { expect, test } from "vitest";
import { parse } from "yaml";
import { dice } from "./generate";
import { properties, propertyOf, setProperty, splitFront, tagsOfFront } from "./front";

const inside = (front: string) => parse(front.replace(/^---.*\n/, "").replace(/\n?---\s*$/, "")) ?? {};

test("properties are told from a rule at the top", () => {
  for (const text of ["---\na: 1\n---\nb", "---\n---\nb", "---\r\ntags:\r\n  - a\r\n---\r\nb", "---\n# note\na: |\n  x\n  y\n---"]) expect(splitFront(text).front, text).not.toBe("");
  for (const text of ["---\ntext\n---\nb", "---\na: 1", "a\n---\nb: 1\n---", "---\n\nJust words here\n\n---\n", " ---\na: 1\n---"]) expect(splitFront(text), text).toEqual({ front: "", body: text });
});

test("tags and values are read as YAML reads them", () => {
  const fronts = ['tags: [a, "b, c", \'d\']', "tags:\n  - a\n  - b # why", "tags:\n- a\n- 'it''s'", "Tags: a, b", "tag: #none\ntags: a b", "other: 1\ntags:\n  [a,\n  b]", "tags: []"];
  expect(fronts.map((f) => tagsOfFront(`---\n${f}\n---\n`))).toEqual([["a", "b, c", "d"], ["a", "b"], ["a", "it's"], ["a", "b"], ["a", "b"], ["a", "b"], []]);
  const front = '---\ntitle: "A: \\"b\\""\naliases: [x, y]\nlong: >\n  one\n  two\nmap:\n  a: 1\n# note\nurl: https://a.b#c\n---\n';
  expect(properties(front).map((p) => [p.key, p.value])).toEqual([["title", 'A: "b"'], ["aliases", "x, y"], ["long", "one two"], ["map", "a: 1"], ["url", "https://a.b#c"]]);
  expect(propertyOf(front, "title")).toBe('A: "b"');
});

test("setting a property leaves the others alone, and YAML reads it back", () => {
  const text = "---\n# mine\nother:  { a: 1 }   # odd\ntags: [a]\nlast: 'x'\n---\nbody";
  expect(setProperty(text, "tags", ["a", "b c", "true"])).toBe(text.replace("[a]", '[a, b c, "true"]'));
  expect(setProperty(text, "tags", [])).toBe(text.replace("tags: [a]\n", ""));
  expect(setProperty(text, "icon", "🌍")).toBe(text.replace("'x'\n", "'x'\nicon: 🌍\n"));
  expect(setProperty("body", "tags", ["a"])).toBe("---\ntags:\n  - a\n---\nbody");
  expect(setProperty("---\ntags:\n  - a\n---\n\nbody", "tags", undefined)).toBe("body");
  expect(setProperty("body", "wide", undefined)).toBe("body");
  expect(setProperty("---\r\na: 1\r\n---\r\nb", "wide", "true")).toBe("---\r\na: 1\r\nwide: true\r\n---\r\nb");
  const words = ["a", "Ánh sáng", "yes", "1", "2026-12-27", "a: b", "#x", "- y", "'", '"q"', "x # y", "[z]", "日本", "🌍", "a/b", "null", " s "];
  for (let seed = 1; seed < 300; seed++) {
    const d = dice(seed);
    const some = Array.from({ length: 1 + d.int(4) }, () => d.pick(words));
    const from = d.pick(["", "---\ntags: [p]\n---\n", "---\ntags:\n    - p\n    - q\nz: 1\n---\n", "---\nz: [1, 2]\n---\n", "---\ntags: p\n---\n"]);
    const { front } = splitFront(setProperty(from + "text", "tags", some));
    expect(inside(front).tags, JSON.stringify(some)).toEqual(some);
    expect(inside(front).z).toEqual(inside(splitFront(from).front).z);
    const one = d.pick(words);
    expect(inside(splitFront(setProperty(from + "text", "title", one)).front).title).toBe(one);
  }
});
