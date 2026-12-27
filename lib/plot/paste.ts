// What comes from the clipboard: cells of a spreadsheet, or several formulas.

/** Cells, if this looks like a part of a table. Inside a table one column is enough. */
export function pastedTable(text: string, inTable = false): string[][] | undefined {
  const lines = text.replace(/\r/g, "").replace(/\n+$/, "").split("\n");
  if (lines.length > 1000 || (lines.length < 2 && !text.includes("\t"))) return;
  const by = text.includes("\t") ? /\t/ : /;/.test(text) ? /;/ : inTable && !text.includes(",") ? /\n/ : /,/;
  const cells = lines.map((l) => l.split(by).map((c) => c.trim()));
  const wide = Math.max(...cells.map((c) => c.length));
  if (wide > 8 || (wide < 2 && !inTable)) return;
  const isNumber = (c: string) => /^[−-]?\d*[.,]?\d+(e[+-]?\d+)?$/i.test(c);
  const numbers = cells.filter((line) => line.some(isNumber) && line.every((c) => !c || isNumber(c)));
  // A first line of names isn't kept: columns have names of their own.
  if (numbers.length < cells.length - 1 || !numbers.length) return;
  const by1000 = (c: string) => (text.includes("\t") || by.source === ";" ? c.replace(",", ".") : c);
  return numbers.map((line) => Array.from({ length: wide }, (_, i) => by1000(line[i] ?? "")));
}

/** Formulas, one a line, without what marks them as such in a text. */
export function pastedFormulas(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim().replace(/^(\$\$?|\\\[|\\\()\s*|\s*(\$\$?|\\\]|\\\))$/g, "").replace(/\s*\\\\$/, "").replace(/&/g, ""))
    .filter((l) => l && !/^\\(begin|end)\{/.test(l))
    .slice(0, 50);
}
