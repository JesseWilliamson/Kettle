import { RE2JS } from "re2js";
import { isMap, isScalar, isSeq, LineCounter, parseDocument } from "yaml";

export type SearchHit = { path: string; line: number; snippet: string };
type Span = { text: string; line: number };
type Field = Span & { key: string; empty: boolean };
type Scope =
  | "file"
  | "path"
  | "content"
  | "line"
  | "block"
  | "section"
  | "task"
  | "task-todo"
  | "task-done"
  | "tag";
type Context = Span & {
  doc: Note;
  scope?: Scope | "property" | "key";
  empty?: boolean;
};
type Hit = { line: number; source: boolean };
type Expr = (c: Context) => Hit | null;

const latin: Record<string, string> = {
  ø: "o",
  ł: "l",
  đ: "d",
  ð: "d",
  ħ: "h",
  ı: "i",
  ß: "ss",
  æ: "ae",
  œ: "oe",
  þ: "th",
};
function fold(text: string, sensitive: boolean) {
  if (sensitive) return text;
  const low = text.toLowerCase();
  if (!/[^\x00-\x7f]/.test(low)) return low;
  return low
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[øłđðħıßæœþ]/g, (c) => latin[c]);
}
function linesBefore(text: string, offset: number) {
  let count = 0;
  for (
    let i = text.indexOf("\n");
    i >= 0 && i < offset;
    i = text.indexOf("\n", i + 1)
  )
    count++;
  return count;
}
class Note {
  path: string;
  text: string;
  body: boolean;
  constructor(path: string, text: string) {
    this.path = path;
    this.text = text;
    this.body = /\.(md|canvas)$/i.test(path);
  }
  private fields?: Field[];
  properties(): Field[] {
    if (this.fields) return this.fields;
    const out: Field[] = [];
    this.fields = out;
    const head = this.text.match(
      /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/,
    );
    if (!head || head[1].length > 262144) return out;
    const counter = new LineCounter();
    const doc = parseDocument(head[1], {
      lineCounter: counter,
      logLevel: "silent",
    });
    if (doc.errors.length || !isMap(doc.contents)) return out;
    for (const { key, value } of doc.contents.items) {
      if (!isScalar(key) || typeof key.value !== "string") continue;
      const line = 1 + counter.linePos(key.range?.[0] ?? 0).line;
      const values = isSeq(value) ? value.items : [value];
      if (!values.length)
        out.push({ key: key.value, line, text: "[]", empty: false });
      for (const v of values) {
        const empty = v == null || (isScalar(v) && v.value === null);
        out.push({
          key: key.value,
          line,
          text: isScalar(v) ? String(v.value ?? "") : "",
          empty,
        });
      }
    }
    return out;
  }
  private rows?: string[];
  lines() {
    return (this.rows ??= this.text.split(/\r?\n/));
  }
  private structured?: Map<Scope, Span[]>;
  spans(scope: Scope): Span[] {
    if (scope === "path" || scope === "file")
      return [
        {
          text: scope === "path" ? this.path : this.path.split("/").pop()!,
          line: 1,
        },
      ];
    if (!this.body) return [];
    if (scope === "content") return [{ text: this.text, line: 1 }];

    if (this.structured?.has(scope)) return this.structured.get(scope)!;
    const spans: Span[] = [];
    this.structured ??= new Map();
    this.structured.set(scope, spans);
    const rows = this.lines();
    if (scope === "line") {
      for (let i = 0; i < rows.length; i++)
        spans.push({ text: rows[i], line: i + 1 });
      return spans;
    }
    let begin = 0,
      fence = "",
      headerEnd = rows[0] === "---" ? rows.indexOf("---", 1) : -1;
    const close = (i: number) => {
      if (i > begin)
        spans.push({ line: begin + 1, text: rows.slice(begin, i).join("\n") });
      begin = i;
    };
    if (scope === "tag") {
      if (!/\.md$/i.test(this.path)) return [];
      for (const f of this.properties())
        if (/^tags?$/i.test(f.key)) {
          for (const tag of f.text.split(/[,\s]+/))
            if (tag) spans.push({ line: f.line, text: tag.replace(/^#/, "") });
        }
    }
    for (let i = 0; i < rows.length; i++) {
      const line = rows[i];
      if (i <= headerEnd) continue;
      if (fence) {
        if (line.trim().startsWith(fence)) fence = "";
        continue;
      }
      const delimiter = line.match(/^ {0,3}(`{3,}|~{3,})/);
      if (delimiter) {
        fence = delimiter[1];
        continue;
      }
      if (scope === "section") {
        if (/^#{1,6}\s/.test(line)) close(i);
        continue;
      }
      if (scope === "block") {
        if (!line.trim()) {
          close(i);
          begin = i + 1;
        } else if (/^\s*(?:[-*+]|\d+[.)]|#{1,6})\s/.test(line)) close(i);
        continue;
      }
      if (scope === "tag") {
        const source = line.replace(/`[^`]*`/g, " ");
        for (const m of source.matchAll(
          /(?:^|[^\\\p{L}\p{N}_])#([\p{L}\p{M}\p{N}_\-/]+)/gu,
        )) {
          if (!/^\d+$/.test(m[1])) spans.push({ text: m[1], line: i + 1 });
        }
        continue;
      }
      const task = line.match(/^\s*(?:[-*+]|\d+[.)])\s+\[([^\]])\](?:\s|$)/);
      if (
        task &&
        (scope === "task" || (scope === "task-todo") === (task[1] === " "))
      ) {
        let end = i + 1;
        while (
          end < rows.length &&
          /^\s+\S/.test(rows[end]) &&
          !/^\s*(?:[-*+]|\d+[.)])\s/.test(rows[end])
        )
          end++;
        spans.push({ line: i + 1, text: rows.slice(i, end).join("\n") });
      }
    }
    if (scope === "section" || scope === "block") close(rows.length);
    return spans;
  }
}
function combine(nodes: Expr[], or: boolean): Expr {
  if (nodes.length === 1) return nodes[0];
  return (c) => {
    let best: Hit | null = null;
    for (const expr of nodes) {
      const hit = expr(c);
      if (!hit) {
        if (!or) return null;
        continue;
      }
      if (
        !best ||
        (hit.source && !best.source) ||
        (hit.source === best.source && hit.line < best.line)
      )
        best = hit;
      if (or && best.source && best.line === 1) break;
    }
    return best;
  };
}
const scopes = new Set([
  "file",
  "path",
  "content",
  "line",
  "block",
  "section",
  "task",
  "task-todo",
  "task-done",
  "tag",
]);
function compile(q: string, sensitive: boolean): Expr {
  if (q.length > 2048) throw Error("Search is limited to 2,048 characters.");
  let i = 0,
    count = 0,
    regexBudget = 140000000,
    scanBudget = 250000000;
  function whitespace() {
    while (i < q.length && /\s/.test(q[i])) i++;
  }
  function delimited(token: string) {
    let value = "";
    i++;
    while (i < q.length) {
      const ch = q[i++];
      if (ch === token) return value;
      if (ch === "\\" && i < q.length) {
        if (token === "/") value += "\\";
        value += q[i++];
      } else value += ch;
    }
    throw Error(
      token === "/"
        ? "Close the regular expression with a slash."
        : "Close the quoted phrase.",
    );
  }
  function atom(cs: boolean, depth: number, prop = false): Expr {
    if (depth > 24 || ++count > 128)
      throw Error("Search expression is too complex.");
    whitespace();
    if (q[i] === "-") {
      i++;
      const inner = atom(cs, depth + 1, prop);
      return (c) => (inner(c) ? null : { line: c.line, source: false });
    }
    if (q[i] === "(") {
      i++;
      const inner = expression(cs, depth + 1, prop);
      if (q[i] !== ")") throw Error("Missing closing parenthesis.");
      i++;
      return inner;
    }
    if (q[i] === "[" && !prop) {
      i++;
      const key = expression(cs, depth + 1, true);
      let value: Expr | undefined;
      if (q[i] === ":") {
        i++;
        value = expression(cs, depth + 1, true);
      }
      if (q[i] !== "]") throw Error("Missing closing bracket.");
      i++;
      return (c) => {
        if (c.scope)
          throw Error("Use property filters outside field operators.");
        for (const f of c.doc.properties())
          if (
            key({ doc: c.doc, scope: "key", text: f.key, line: f.line }) &&
            (!value || value({ ...f, doc: c.doc, scope: "property" }))
          )
            return { line: f.line, source: true };
        return null;
      };
    }
    const operator = !prop && q.slice(i).match(/^([a-z-]+):/i);
    if (operator) {
      const name = operator[1].toLowerCase();
      if (name === "match-case" || name === "ignore-case") {
        i += operator[0].length;
        return atom(name === "match-case", depth + 1);
      }
      if (scopes.has(name)) {
        i += operator[0].length;
        const inner = atom(cs, depth + 1);
        const scope = name as Scope;
        return (c) => {
          if (c.scope)
            throw Error(
              "Use one field operator per scope. Combine restrictions outside parentheses.",
            );
          for (const span of c.doc.spans(scope)) {
            const hit = inner({ ...span, doc: c.doc, scope });
            if (hit) return hit;
          }
          return null;
        };
      }
    }
    let literal = "",
      regex: RE2JS | undefined;
    const quote = q[i] === '"';
    if (quote) literal = delimited('"');
    else if (q[i] === "/") {
      const pattern = delimited("/");
      if (pattern.length > 240)
        throw Error("Shorten the regular expression to 240 characters.");
      if ((pattern.match(/\{\d/g) || []).length > 6)
        throw Error("Too many counted repetitions.");
      let flags = cs ? 0 : RE2JS.CASE_INSENSITIVE;
      while (i < q.length && /[imsu]/.test(q[i])) {
        const flag = q[i++];
        if (flag === "i") flags |= RE2JS.CASE_INSENSITIVE;
        if (flag === "m") flags |= RE2JS.MULTILINE;
        if (flag === "s") flags |= RE2JS.DOTALL;
      }
      try {
        regex = RE2JS.compile(pattern, flags);
      } catch {
        throw Error(
          "Invalid or unsupported regex. Lookarounds and backreferences are unavailable.",
        );
      }
      if (regex.programSize() > 512)
        throw Error("Regular expression is too large.");
    } else {
      while (
        i < q.length &&
        !/[\s()[\]]/.test(q[i]) &&
        (!prop || q[i] !== ":")
      ) {
        if (q[i] === "\\" && i + 1 < q.length) i++;
        literal += q[i++];
      }
      if (!literal) throw Error("Expected a search term.");
    }
    const term = fold(literal, cs);
    const comparison = prop && literal.match(/^(<=|>=|<|>|=|!=)(.+)$/);
    return (c) => {
      const source = c.scope !== "file" && c.scope !== "path";
      if (!c.scope && !c.doc.body) return null;
      if ((scanBudget -= c.text.length) < 0)
        throw Error("Narrow this search with a path filter.");
      if (c.scope === "property") {
        if (!quote && !regex && term === "null")
          return c.empty ? { line: c.line, source } : null;
        if (c.empty) return null;
        if (comparison) {
          const [, op, rhs] = comparison;
          const a = fold(c.text, cs),
            b = fold(rhs, cs);
          const delta =
            a && b && isFinite(+a) && isFinite(+b)
              ? +a - +b
              : a.localeCompare(b);
          const yes =
            op === ">"
              ? delta > 0
              : op === "<"
                ? delta < 0
                : op === ">="
                  ? delta >= 0
                  : op === "<="
                    ? delta <= 0
                    : op === "!="
                      ? delta !== 0
                      : delta === 0;
          return yes ? { line: c.line, source } : null;
        }
      }
      let normalized = c.text;
      function find(text: string) {
        if (regex) {
          if ((regexBudget -= regex.programSize() * (text.length + 1)) < 0)
            throw Error(
              "Narrow this regular expression with a file or path filter.",
            );
          const m = regex.matcher(text);
          return m.find() ? m.start() : -1;
        }
        const str = (normalized = fold(text, cs));
        if (c.scope === "tag") {
          const tag = term.replace(/^#/, "");
          return str === tag || str.startsWith(tag + "/") || !tag ? 0 : -1;
        }
        if (c.scope === "key") return str === term ? 0 : -1;
        if (c.scope === "property" && quote) return str === term ? 0 : -1;
        return str.indexOf(term);
      }
      const index = find(c.text);
      if (index >= 0)
        return { line: c.line + linesBefore(normalized, index), source };
      if (!c.scope && find(c.doc.path) >= 0) return { line: 1, source: false };
      return null;
    };
  }
  function expression(cs: boolean, depth: number, prop = false): Expr {
    let terms: Expr[] = [];
    const groups: Expr[] = [];
    while (true) {
      whitespace();
      if (
        i >= q.length ||
        q[i] === ")" ||
        q[i] === "]" ||
        (prop && q[i] === ":")
      )
        break;
      if (/^OR(?:\s|\(|$)/.test(q.slice(i))) {
        if (!terms.length) throw Error("Expected a search term before OR.");
        groups.push(combine(terms, false));
        terms = [];
        i += 2;
        continue;
      }
      terms.push(atom(cs, depth + 1, prop));
    }
    if (!terms.length) throw Error("Expected a search term.");
    groups.push(combine(terms, false));
    return combine(groups, true);
  }
  const expr = expression(sensitive, 0);
  if (i !== q.length) throw Error("Unexpected closing bracket or parenthesis.");
  return expr;
}
export function runSearch(
  v: Record<string, string>,
  query: string,
  caseSensitive = false,
): { matches: SearchHit[]; error?: string } {
  const matches: SearchHit[] = [];
  try {
    const expr = query.trim() ? compile(query.trim(), caseSensitive) : null;
    for (const [path, text] of Object.entries(v)) {
      const doc = new Note(path, text);
      const hit = expr ? expr({ doc, text, line: 1 }) : { line: 1 };
      if (hit) {
        const line = hit.line;
        const snippet =
          (line === 1
            ? text.slice(0, 301).split("\n")[0]
            : doc.lines()[line - 1]
          )
            ?.trim()
            .slice(0, 300) || "";
        matches.push({ path, line, snippet });
      }
    }
    return { matches };
  } catch (e) {
    return {
      matches: [],
      error: e instanceof Error ? e.message : "Invalid search.",
    };
  }
}
