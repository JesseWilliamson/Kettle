import katex from "katex";
import { expect, test } from "vitest";
import { chain, statements } from "../statements";
import graph from "./graph.json";
import keys from "./keys.json";

const ideas = graph.ideas as unknown as [name: string, field: number, x: number, y: number, needs: number[]][];

test("every idea stands above what it rests on, so nothing rests on itself", () => {
  for (const [name, , , y, needs] of ideas) for (const d of needs) expect(ideas[d][3], `${name} rests on ${ideas[d][0]}`).toBeGreaterThan(y);
});
test("each step of the line rests on the next, and ends with nothing", () => {
  expect(graph.chain.map((i) => keys[i])).toEqual(chain.map(({ key }) => key));
  graph.chain.slice(1).forEach((next, i) => expect(ideas[graph.chain[i]][4]).toContain(next));
  expect(ideas[graph.chain.at(-1)!][4]).toEqual([]);
});
test("no name is there twice, and every statement belongs to an idea", () => {
  expect(new Set(ideas.map(([name]) => name)).size).toBe(ideas.length);
  for (const key of Object.keys(statements)) expect(keys).toContain(key);
});
test("every formula can be set", () => {
  for (const text of [...chain.flatMap(({ says, on }) => [says, on]), ...Object.values(statements)])
    for (const [, own, inline] of text.matchAll(/\$\$([^$]+)\$\$|\$([^$]+)\$/g)) expect(() => katex.renderToString(own ?? inline, { macros: { "\\R": "\\mathbb R", "\\N": "\\mathbb N" }, strict: "error" }), own ?? inline).not.toThrow();
});
