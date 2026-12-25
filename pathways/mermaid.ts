// The map as a Mermaid flowchart, written from the pathway's data: Claude
// never writes Mermaid. States aren't in it, since the app applies them to the
// drawing itself, so progress never redraws the map.
import type { Pathway } from "./types.ts";

/**
 * Text that Mermaid can only read as text. Anything but letters, digits and
 * spaces becomes a character code, so no title can end its label, start
 * Markdown or HTML, or add a statement.
 */
export const escapeLabel = (text: string) =>
  text
    .replace(/\p{Cs}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[^\p{L}\p{M}\p{N} ]/gu, (c) => "#" + c.codePointAt(0) + ";");

/**
 * Pieces are named p0, p1, … by position, so an id such as "end" or "click"
 * can't be read as syntax.
 */
export function mermaidSource(pathway: Pick<Pathway, "pieces">) {
  const at = new Map(pathway.pieces.map((p, i) => [p.id, "p" + i]));
  const lines = ["flowchart TD"];
  pathway.pieces.forEach((p, i) => lines.push(`  p${i}["${escapeLabel(p.title)}"]`));
  for (const p of pathway.pieces)
    for (const need of p.needs) if (at.has(need)) lines.push(`  ${at.get(need)} --> ${at.get(p.id)}`);
  return lines.join("\n");
}
