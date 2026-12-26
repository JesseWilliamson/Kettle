import { describe, expect, test } from "vitest";
import kept from "./style.json" with { type: "json" };
import { changesIn, GROUPS, optionsOf, styleWith } from "./style";

describe("a style", () => {
  test("is the usual one without changes", () => {
    const usual = styleWith({});
    expect(usual.hand.wobble).toBe(1);
    expect(usual.teacher.again).toBe(true);
    expect(changesIn(usual)).toEqual({});
    for (const { id } of GROUPS) for (const [name, option] of optionsOf(id)) if (option.kind === "slider") expect(option.value >= option.min && option.value <= option.max, id + "." + name).toBe(true);
  });
  test("keeps only what was changed", () => {
    const changes = { hand: { wobble: 2, fill: "zigzag" as const, twice: false }, live: { line: 3 } };
    const style = styleWith(changes);
    expect(style.hand).toMatchObject({ ...changes.hand, weight: 1 });
    expect(style.sketch).toEqual(styleWith({}).sketch);
    expect(changesIn(style)).toEqual(changes);
  });
  test("leaves out what isn't an option, or a value it can have", () => {
    expect(styleWith({ hand: { wobble: 99, weight: "2", fill: "toString", twice: 1, nothing: 3 }, nowhere: { a: 1 } })).toEqual(styleWith({}));
    for (const odd of [null, undefined, 3, [], { hand: null }]) expect(styleWith(odd)).toEqual(styleWith({}));
  });
  test("in style.json has nothing that would be left out", () => {
    expect(changesIn(styleWith(kept))).toEqual(kept);
  });
});
