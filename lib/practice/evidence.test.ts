import { describe, expect, it } from "vitest";
import { afterRight, afterWrong, ceiling, isShort, stronger, testOf } from "./evidence";
import { demands, formIds, forms, formsFor, places } from "./forms";

const chances = [0.05, 0.3, 0.5, 0.7, 0.9];

describe("what an answer proves", () => {
  it("raises the chance when right, and lowers it when wrong, whatever was asked", () => {
    for (const id of formIds)
      for (const p of chances) {
        expect(afterRight(p, forms[id])).toBeGreaterThan(p);
        expect(afterWrong(p, forms[id])).toBeLessThan(p);
      }
  });
  it("says less when it is right the lighter the form is", () => {
    const order = ["choose", "recall", "spot", "explain", "use", "solve"] as const;
    for (const p of chances) {
      const after = order.map((id) => afterRight(p, forms[id]));
      expect(after).toEqual(after.toSorted((a, b) => a - b));
    }
    expect(order.map((id) => ceiling(forms[id]))).toEqual(order.map((id) => ceiling(forms[id])).toSorted((a, b) => a - b));
  });
  it("takes a missed easy question for much, and a missed whole problem for little", () => {
    expect(afterWrong(0.9, forms.recall)).toBeCloseTo(0.43, 2);
    expect(afterWrong(0.9, forms.solve)).toBeCloseTo(0.78, 2);
    // Unless it was seen that this piece was the reason.
    expect(afterWrong(0.9, testOf("solve", "reason"))).toBeCloseTo(0.47, 2);
  });
  it("counts a piece used rightly in a problem that failed elsewhere as right in a new case", () => {
    expect(testOf("solve", "within")).toEqual({ guess: forms.use.guess, slip: forms.use.slip });
    // Never for more than the question it was in.
    expect(testOf("plan", "within")).toEqual({ guess: forms.plan.guess, slip: forms.plan.slip });
    expect(testOf("recall", "reason").slip).toBe(forms.recall.slip);
  });
  it("calls those short that can't make a piece likely by themselves", () => {
    expect(formIds.filter(isShort)).toEqual(["choose", "recall", "order", "spot", "next", "plan"]);
    expect(stronger(undefined, "recall")).toBe("recall");
    expect(stronger("recall", "use")).toBe("use");
    expect(stronger("use", "recall")).toBe("use");
  });
});

describe("the forms", () => {
  it("offer something for every demand, on a phone and on a computer", () => {
    for (const place of places) for (const demand of demands) expect(formsFor(demand, place), demand + " " + place).not.toHaveLength(0);
  });
  it("ask for the whole thing only where somebody can write it, and there for nothing less", () => {
    expect(formsFor("solve", "keys")).toEqual(["solve"]);
    expect(formsFor("solve", "touch")).toEqual(["order", "spot", "next", "plan"]);
  });
  it("ask for the idea itself where somebody can write, and let them pick it on a phone", () => {
    expect(formsFor("recall", "keys")).toEqual(["recall"]);
    expect(formsFor("recall", "touch")).toEqual(["choose", "recall"]);
  });
  it("ask how sure they are only where a guess could pass for knowledge", () => {
    for (const id of formIds) if (forms[id].sure) expect(isShort(id), id).toBe(true);
  });
});
