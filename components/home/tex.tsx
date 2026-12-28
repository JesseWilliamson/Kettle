// Words with formulas between dollars, for the page as it is sent and for the graph.
import katex from "katex";
import "katex/dist/katex.min.css";

const macros = { "\\R": "\\mathbb R", "\\N": "\\mathbb N" };
/** Every other part is a formula, and one between two dollars stands on its own line. */
type Part = { words?: string; tex?: string; own?: boolean };
const partsOf = (text: string): Part[] =>
  text.split(/(\$\$[^$]+\$\$|\$[^$]+\$)/).map((part) => (part.startsWith("$$") ? { tex: part.slice(2, -2), own: true } : part.startsWith("$") ? { tex: part.slice(1, -1) } : { words: part }));

export function Tex({ children }: { children: string }) {
  const parts = partsOf(children);
  return parts.map((part, i) => {
    // The comma after a formula stays on its line.
    const after = !part.own && "tex" in part ? (parts[i + 1]?.words?.match(/^(?:[.,;:?)]|’s)+/)?.[0] ?? "") : "";
    const before = parts[i - 1];
    if ("words" in part) return before && "tex" in before && !before.own ? part.words!.replace(/^(?:[.,;:?)]|’s)+/, "") : part.words;
    return (
      <span key={i} className={part.own ? "tex-own" : after ? "whitespace-nowrap" : undefined}>
        <span dangerouslySetInnerHTML={{ __html: katex.renderToString(part.tex!, { displayMode: !!part.own, macros: { ...macros }, throwOnError: false }).replace(/<annotation\b[\s\S]*?<\/annotation>/g, "") }} />
        {after}
      </span>
    );
  });
}
