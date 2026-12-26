// Where the maths is in a text: between $ signs, by the rule that chats use
// (lib/markdown.ts), so that "$5 and $6" stays an amount of money.

/** `$$…$$` for a formula set large, `$…$` for one in a line of words. */
export const MATHS = /\$\$([\s\S]+?)\$\$|\$(\S(?:[^$\n]*?\S)?)\$(?!\d)/g;

export type Part = { text: string } | { tex: string; display: boolean; source: string };
export function partsOf(text: string): Part[] {
  const out: Part[] = [];
  let from = 0;
  for (const m of text.matchAll(MATHS)) {
    if (m.index > from) out.push({ text: text.slice(from, m.index) });
    out.push({ tex: m[1] ?? m[2], display: m[1] !== undefined, source: m[0] });
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push({ text: text.slice(from) });
  return out;
}
export const holdsMaths = (text: string) => partsOf(text).some((p) => "tex" in p);
