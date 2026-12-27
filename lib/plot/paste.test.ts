import { expect, test } from "vitest";
import { pastedFormulas, pastedTable } from "./paste";

test("cells of a spreadsheet become a table, without the line of names", () => {
  expect(pastedTable("x\ty\n1\t2\n3\t4,5\n")).toEqual([["1", "2"], ["3", "4.5"]]);
  expect(pastedTable("1,2\n3,4")).toEqual([["1", "2"], ["3", "4"]]);
  expect(pastedTable("1,5;2\n3;4")).toEqual([["1.5", "2"], ["3", "4"]]);
  expect(pastedTable("−1\t\n2\t3")).toEqual([["−1", ""], ["2", "3"]]);
});
test("formulas and text aren't a table", () => {
  expect(pastedTable("y=x^2")).toBeUndefined();
  expect(pastedTable("y=x\ny=2x")).toBeUndefined();
  expect(pastedTable("1\n2\n3")).toBeUndefined();
  // Inside a table one column is enough.
  expect(pastedTable("1\n2\n3", true)).toEqual([["1"], ["2"], ["3"]]);
});
test("formulas come without what marks them in a text", () => {
  expect(pastedFormulas("$y=x^2$\n\n\\[ y=2x \\]\n\\begin{align}\ny &= 3 \\\\\n\\end{align}")).toEqual(["y=x^2", "y=2x", "y = 3"]);
});
