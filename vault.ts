import { deviceFolder, scoped } from "./account.ts";
import {
  attachmentLimit,
  attachmentType,
  validateAttachment,
} from "./attachment.mjs";
import { Lexer, parseDocument } from "yaml";
import { parser } from "@lezer/markdown";
export type Vault = Record<string, string>;
export const title = (s: string) =>
  s
    .split("/")
    .pop()!
    .replace(/\.(md|canvas|base)$/i, "");
export const folder = (s: string) => s.slice(0, s.lastIndexOf("/") + 1);
const frontmatter = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m;
const properties = new Map<string, Record<string, any>>();
let propBytes = 0;
export const props = (s: string): Record<string, any> => {
  if (!s.startsWith("---") && !s.startsWith("\uFEFF---")) return {};
  const match = s.match(frontmatter);
  if (!match || match.index !== 0) return {};
  const key = match[1];
  const saved = properties.get(key);
  if (saved) return structuredClone(saved);
  try {
    const doc = parseDocument(key, { logLevel: "silent" });
    if (doc.errors.length) return {};
    const data = doc.toJS({ maxAliasCount: 50 });
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    if (key.length < 32768) {
      while (properties.size >= 10000 || propBytes > 2000000) {
        const oldest = properties.keys().next().value!;
        propBytes -= oldest.length;
        properties.delete(oldest);
      }
      properties.set(key, data);
      propBytes += key.length;
      return structuredClone(data);
    }
    return data;
  } catch {
    return {};
  }
};
const lower = (name: string) => name.normalize("NFC").toLowerCase();
const base = (s: string) => s.split("/").pop()!;
const strip = (s: string) => s.replace(/\.md$/i, "");
const external = (s: string) => /^(?:[a-z][\w+.-]*:|\/\/)/i.test(s);
function decode(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
function collapse(raw: string) {
  const parts: string[] = [];
  for (const p of raw.split("/")) {
    if (!p || p === ".") continue;
    if (p === "..") {
      if (!parts.length) return;
      parts.pop();
    } else parts.push(p);
  }
  return parts.join("/");
}
function relative(from: string, to: string) {
  const a = folder(from).split("/").filter(Boolean),
    b = to.split("/");
  while (a.length && a[0] === b[0]) {
    a.shift();
    b.shift();
  }
  return "../".repeat(a.length) + b.join("/");
}
type Candidates = Map<string, string[]>;
const indexes = new WeakMap<
  Vault,
  { paths: Candidates; names: Candidates; aliases: Candidates }
>();
function index(v: Vault) {
  const existing = indexes.get(v);
  if (existing) return existing;
  const paths: Candidates = new Map(),
    names: Candidates = new Map(),
    aliases: Candidates = new Map();
  const push = (table: Candidates, n: string, k: string) => {
    const key = lower(n),
      list = table.get(key);
    if (list) {
      if (list.at(-1) !== k) list.push(k);
    } else table.set(key, [k]);
  };
  for (const k of Object.keys(v)) {
    push(paths, k, k);
    push(paths, strip(k), k);
    push(names, base(k), k);
    push(names, title(k), k);
    if (!v[k].startsWith("---") || !k.toLowerCase().endsWith(".md")) continue;
    const p = props(v[k]),
      a = p.aliases ?? p.alias;
    const list = Array.isArray(a)
      ? a
      : typeof a === "string"
        ? a.split(",")
        : [];
    for (const alias of list)
      if (typeof alias === "string" && alias.trim())
        push(aliases, alias.trim(), k);
  }
  const result = { paths, names, aliases };
  indexes.set(v, result);
  return result;
}
function closest(matches: string[] | undefined, from: string, n: string) {
  if (!matches || matches.length <= 1) return matches?.[0];
  const rank = (k: string) => [
    folder(k) === folder(from) ? 0 : 1,
    relative(from, k).split("/").length,
    k.endsWith(".md") ? 0 : 1,
    [k, base(k), strip(k), title(k)].includes(n) ? 0 : 1,
  ];
  return [...matches].sort((a, b) => {
    const ar = rank(a),
      br = rank(b);
    for (let i = 0; i < ar.length; i++)
      if (ar[i] !== br[i]) return ar[i] - br[i];
    return a.localeCompare(b);
  })[0];
}
export function resolve(v: Vault, n: string, from = ""): string | undefined {
  const input = decode(n.split("|")[0].trim());
  if (!input || external(input)) return;
  const ref = input.split("#")[0].trim();
  if (!ref) return Object.hasOwn(v, from) ? from : undefined;
  const { paths, names, aliases } = index(v);
  const lookup = (path: string | undefined) =>
    path ? closest(paths.get(lower(path)), from, path) : undefined;
  if (ref.startsWith("/")) return lookup(collapse(ref));
  if (/^\.\.?\//.test(ref)) return lookup(collapse(folder(from) + ref));
  if (ref.includes("/"))
    return lookup(collapse(ref)) || lookup(collapse(folder(from) + ref));
  return (
    closest(names.get(lower(ref)), from, ref) ||
    closest(aliases.get(lower(ref)), from, ref)
  );
}
type Ref = { start: number; end: number; raw: string; markdown: boolean };
function refs(text: string) {
  if (!text.includes("[")) return [];
  const blocked: { from: number; to: number }[] = [],
    refs: Ref[] = [];
  const mask = (from: number, to: number) => blocked.push({ from, to });
  const add = (from: number, to: number, markdown: boolean) => {
    let raw = text.slice(from, to);
    from += raw.length - raw.trimStart().length;
    raw = raw.split(markdown ? /#/ : /\\?\||#/)[0].trim();
    if (raw && !external(raw))
      refs.push({ start: from, end: from + raw.length, raw, markdown });
  };
  parser.parse(text).iterate({
    enter(node) {
      const { name, from, to } = node;
      if (
        /^(InlineCode|FencedCode|CodeBlock|CommentBlock|Comment|HTMLTag|HTMLBlock|Escape|LinkTitle)$/.test(
          name,
        )
      ) {
        mask(from, to);
        return false;
      }
      if (name === "URL") {
        mask(from, to);
        if (node.node.parent?.name !== "Autolink") {
          const angle = text[from] === "<" && text[to - 1] === ">";
          add(from + Number(angle), to - Number(angle), true);
        }
      }
    },
  });
  const header = text.match(frontmatter);
  if (header?.index === 0) {
    let offset = 0;
    for (const token of new Lexer().lex(header[0])) {
      if (token.length === 1 && /[\x02\x18\x1f]/.test(token)) continue;
      if (token.startsWith("#")) mask(offset, offset + token.length);
      offset += token.length;
    }
    blocked.sort((a, b) => a.from - b.from);
  }
  let pos = 0;
  const allowed = (start: number, end: number) => {
    while (pos < blocked.length && blocked[pos].to <= start) pos++;
    return pos >= blocked.length || blocked[pos].from >= end;
  };
  // Obsidian comment delimiters inside code or escaped text are inert.
  const comments: { from: number; to: number }[] = [];
  let opening = -1;
  for (const m of text.matchAll(/%%/g)) {
    const at = m.index!;
    if (!allowed(at, at + 2)) continue;
    if (opening < 0) opening = at;
    else {
      comments.push({ from: opening, to: at + 2 });
      opening = -1;
    }
  }
  if (opening >= 0) comments.push({ from: opening, to: text.length });
  pos = 0;
  for (const m of text.matchAll(/\[\[([^\[\]\r\n]+)\]\]/g)) {
    const off = m.index!;
    if (allowed(off, off + 2)) add(off + 2, off + 2 + m[1].length, false);
  }
  pos = 0;
  return refs
    .sort((a, b) => a.start - b.start)
    .filter((r) => {
      while (pos < comments.length && comments[pos].to <= r.start) pos++;
      return pos === comments.length || comments[pos].from >= r.end;
    });
}
// Bound repeated graph scans without retaining a second copy of a whole vault.
const cache = new Map<string, string[]>();
let cacheSize = 0;
export function links(text: string) {
  const saved = cache.get(text);
  if (saved) return saved.slice();
  const result = refs(text).map((r) => r.raw);
  if (text.length < 100000) {
    while (cache.size >= 8192 || cacheSize > 4000000) {
      const oldest = cache.keys().next().value!;
      cacheSize -= oldest.length;
      cache.delete(oldest);
    }
    cache.set(text, result);
    cacheSize += text.length;
  }
  return result.slice();
}
function patched(
  text: string,
  changes: { start: number; end: number; value: string }[],
) {
  const chunks: string[] = [];
  let cursor = 0;
  for (const { start, end, value } of changes.sort(
    (a, b) => a.start - b.start,
  )) {
    if (start < cursor) continue;
    chunks.push(text.slice(cursor, start), value);
    cursor = end;
  }
  chunks.push(text.slice(cursor));
  return chunks.join("");
}
export function renameLinks(v: Vault, oldPath: string, newPath: string): Vault {
  return renameMany(v, [[oldPath, newPath]]);
}
// Keep the source index intact until every destination has been assigned.
// Resolving each rename against intermediate states can redirect duplicate names.
export function renameMany(
  v: Vault,
  pairs: ReadonlyArray<readonly [string, string]>,
): Vault {
  const mapping = new Map<string, string>(),
    occupied = new Set(Object.keys(v).map(lower));
  const out = { ...v };
  for (const [oldPath, newPath] of pairs) {
    if (!Object.hasOwn(v, oldPath)) throw Error("The source file is missing");
    if (oldPath === newPath) continue;
    valid(newPath);
    if (mapping.has(oldPath)) throw Error("A source file was selected twice");
    if (occupied.has(lower(newPath)))
      throw Error("A file with this name already exists");
    occupied.add(lower(newPath));
    mapping.set(oldPath, newPath);
    out[newPath] = v[oldPath];
    delete out[oldPath];
  }
  if (!mapping.size) return out;
  function markdown(text: string, source: string, dest: string) {
    const changes = [];
    const header = text.match(frontmatter);
    for (const r of refs(text)) {
      const original = decode(r.raw);
      const target = resolve(v, r.raw, source);
      if (!target) continue;
      const after = mapping.get(target) ?? target;
      if (resolve(out, r.raw, dest) === after) continue;
      const ext = /\.(md|canvas|base)$/i.test(original);
      const full = ext ? after : strip(after);
      let next = full;
      if (original.startsWith("/")) next = "/" + full;
      else if (
        /^\.\.?\//.test(original) ||
        (r.markdown && original.includes("/"))
      ) {
        next = relative(dest, full);
        if (original.startsWith("./") && !next.startsWith("../"))
          next = "./" + next;
      } else if (!original.includes("/")) next = base(full);
      if (resolve(out, next, dest) !== after) next = full;
      if (resolve(out, next, dest) !== after) next = "/" + after;
      if (resolve(out, next, dest) !== after)
        throw Error("Cannot represent a link to " + after + " safely");
      const value =
        r.markdown || /%[0-9a-f]{2}/i.test(r.raw)
          ? next
              .split("/")
              .map((p) =>
                encodeURIComponent(p)
                  .replace(/\(/g, "%28")
                  .replace(/\)/g, "%29"),
              )
              .join("/")
          : next;
      // Literal quotes inside a quoted YAML link can terminate its scalar.
      const safe =
        header?.index === 0 && r.start < header[0].length
          ? value.replaceAll("'", "%27").replaceAll('"', "%22")
          : value;
      changes.push({ ...r, value: safe });
    }
    const result = patched(text, changes);
    if (
      header?.index === 0 &&
      changes.some((c) => c.start < header[0].length)
    ) {
      const after = result.match(frontmatter);
      if (
        !after ||
        parseDocument(after[1], { logLevel: "silent" }).errors.length
      )
        throw Error("Cannot safely update frontmatter in " + source);
    }
    return result;
  }
  for (const [source, text] of Object.entries(v)) {
    const dest = mapping.get(source) ?? source;
    if (/\.md$/i.test(source)) out[dest] = markdown(text, source, dest);
    else if (/\.canvas$/i.test(source)) {
      let canvas;
      try {
        canvas = JSON.parse(text);
      } catch {
        continue;
      }
      if (!Array.isArray(canvas?.nodes)) continue;
      // JSON is a subset of YAML. Use node offsets to preserve all unknown fields and numeric spellings.
      const doc = parseDocument(text, { schema: "json", logLevel: "silent" });
      const changes: { start: number; end: number; value: string }[] = [];
      for (const [i, node] of canvas.nodes.entries()) {
        const field =
          node?.type === "file"
            ? "file"
            : node?.type === "text"
              ? "text"
              : null;
        if (!field || typeof node[field] !== "string") continue;
        const value =
          field === "file"
            ? (mapping.get(node.file) ?? node.file)
            : markdown(node.text, source, dest);
        if (value === node[field]) continue;
        const item = doc.getIn(["nodes", i, field], true) as
          { range?: number[] } | undefined;
        if (
          !item?.range ||
          doc.errors.length ||
          JSON.parse(text.slice(item.range[0], item.range[1])) !== node[field]
        )
          throw Error("Cannot safely update " + source);
        changes.push({
          start: item.range[0],
          end: item.range[1],
          value: JSON.stringify(value),
        });
      }
      if (changes.length) out[dest] = patched(text, changes);
    }
  }
  indexes.delete(out);
  return out;
}
export const first = "Notes/Designing for attention.md";
export function sample() {
  const v: Vault = {};
  const topics = [
    [
      "Design",
      "Visual hierarchy",
      "Contrast",
      "Negative space",
      "Typography",
      "Type scales",
      "Grid systems",
      "Gestalt principles",
      "Proximity",
      "Alignment",
      "Colour theory",
      "Composition",
      "Affordances",
      "Accessibility",
    ],
    [
      "Cognition",
      "Working memory",
      "Cognitive load",
      "Selective attention",
      "Mental models",
      "Perception",
      "Pattern recognition",
      "Change blindness",
      "Flow state",
      "Memory",
      "Chunking",
      "Decision fatigue",
      "Recognition",
      "Recall",
    ],
    [
      "Interaction",
      "Progressive disclosure",
      "Feedback loops",
      "Motion design",
      "Transitions",
      "Latency",
      "Fitts’s law",
      "Hick’s law",
      "Defaults",
      "Direct manipulation",
      "Wayfinding",
      "Navigation",
      "Microinteractions",
      "Focus states",
    ],
    [
      "Reading",
      "The Design of Everyday Things",
      "Don Norman",
      "Thinking, Fast and Slow",
      "Daniel Kahneman",
      "The Humane Interface",
      "Jef Raskin",
      "A Pattern Language",
      "Christopher Alexander",
      "Ways of Seeing",
      "John Berger",
      "The Elements of Typographic Style",
    ],
    [
      "Research",
      "Field observations",
      "Interviews",
      "Notebook study",
      "Usability testing",
      "Synthesis",
      "Prototypes",
      "Journey maps",
      "Design principles",
      "Research questions",
      "User behaviour",
    ],
    [
      "Writing",
      "Evergreen notes",
      "Backlinks",
      "Daily notes",
      "Atomic notes",
      "Note taking",
      "Knowledge graphs",
      "Linking ideas",
      "Maps of content",
      "Outlining",
      "Editing",
      "Drafts",
      "Commonplace book",
    ],
  ];
  topics.forEach(([group, ...xs], i) => {
    const path = i === 3 ? "Library/" : i === 4 ? "Projects/" : "Notes/";
    v[path + group + ".md"] =
      "## " +
      group +
      " index\n\n" +
      xs.map((x) => "- [[" + x + "]]").join("\n") +
      "\n\nSee also [[" +
      topics[(i + 1) % 6][0] +
      "]]";
    xs.forEach(
      (x, j) =>
        (v[path + x + ".md"] =
          "Part of [[" +
          group +
          "]].\n\n## Connections\n\n- [[" +
          xs[(j + 1) % xs.length] +
          "]]" +
          (j % 3 ? "" : "\n- [[" + xs[(j + 4) % xs.length] + "]]") +
          "\n\n#" +
          group.toLowerCase()),
    );
  });
  v[first] =
    `Attention is a limited resource. Every element we add to an interface competes for a little more of it.

The best interfaces make it obvious **what matters now** and let everything else recede into the background.

## Visual hierarchy

A strong [[Visual hierarchy|visual hierarchy]] guides the eye without asking the reader to think about where to look next. Three things do most of the work:

- **Scale** — larger elements draw the eye first.
- **Contrast** — differences in value create a focal point.
- **Space** — isolation gives an element importance.

> The ability to simplify means to eliminate the unnecessary so that the necessary may speak.
>
> — Hans Hofmann

## Reducing cognitive load

Our [[Working memory|working memory]] can only hold a few things at once. [[Progressive disclosure]] helps by revealing complexity as it becomes useful.

### Things to try

- [x] Remove redundant labels from the toolbar
- [ ] Test the layout in grayscale
- [ ] Review the [[Notebook study]] observations

## Related notes

- [[Selective attention]]
- [[The Humane Interface]]
- [[Evergreen notes]]

#design #attention`;
  v["Inbox/Questions.md"] = "How does [[Motion design]] direct attention?";
  v["Daily/2026-12-12.md"] =
    "Reviewed [[Designing for attention]] and [[Questions]].";
  v["Templates/Meeting.md"] =
    "## {{title}} · {{date}}\n\n### Discussion\n\n### Actions\n- [ ] ";
  v["Home.md"] =
    "## Start here\n\n[[Designing for attention]] · [[Design]] · [[Research]] · [[Writing]]";
  v["Reading list.md"] =
    "- [ ] [[Ways of Seeing]]\n- [ ] [[The Humane Interface]]";
  v["Ideas.canvas"] = JSON.stringify({
    nodes: [
      {
        id: "a",
        x: 0,
        y: 0,
        width: 240,
        height: 140,
        type: "text",
        text: "What draws the eye first?",
      },
      {
        id: "b",
        x: 320,
        y: 120,
        width: 255,
        height: 180,
        type: "file",
        file: first,
      },
    ],
    edges: [{ id: "e", fromNode: "a", toNode: "b" }],
  });
  return v;
}
export const desktop = typeof window !== "undefined" && (window as any).slate;
interface StyleSheetInfo {
  name: string;
  css: string;
  author?: string;
  version?: string;
}
async function appearance(dir: any) {
  const themes: StyleSheetInfo[] = [],
    snippets: StyleSheetInfo[] = [];
  const list = async (sub: string) => {
    const entries: any[] = [];
    try {
      const config = await dir.getDirectoryHandle(".obsidian");
      const d = await config.getDirectoryHandle(sub);
      for await (const e of d.values())
        if (!e.name.startsWith(".")) entries.push(e);
    } catch {}
    return entries.sort((a, b) => a.name.localeCompare(b.name));
  };
  const read = async (entry: any, key?: string) => {
    try {
      const f = await (key ? await entry.getFileHandle(key) : entry).getFile();
      if (f.size > 4_000_000) return;
      return (await browserText(f)).replace(/^\uFEFF/, "");
    } catch {
      return;
    }
  };
  for (const e of await list("themes")) {
    if (e.kind !== "directory") continue;
    const css = await read(e, "theme.css");
    if (!css) continue;
    let m;
    try {
      m = JSON.parse((await read(e, "manifest.json")) || "{}");
    } catch {}
    themes.push({
      name: typeof m?.name === "string" ? m.name : e.name,
      css,
      author: typeof m?.author === "string" ? m.author : undefined,
      version: typeof m?.version === "string" ? m.version : undefined,
    });
  }
  for (const e of await list("snippets")) {
    if (e.kind !== "file" || !e.name.toLowerCase().endsWith(".css")) continue;
    const css = await read(e);
    if (css) snippets.push({ name: e.name.slice(0, -4), css });
  }
  return { themes, snippets };
}
export interface Snapshot {
  attachments: string[];
  themes: StyleSheetInfo[];
  snippets: StyleSheetInfo[];
  files: Vault;
  name: string;
  key: string;
  folders: string[];
  created: Record<string, number>;
  modified: Record<string, number>;
}
type Session = {
  folders: Set<string>;
  media: Map<string, number>;
  attachments: string[];
  known: Vault;
  token: string;
  dir?: any;
  styles: Map<string, { bom: string; eol: string }>;
};
let current: Session | undefined;
type Listener = (path: string) => void;
const listeners = new Set<Listener>();
let unsubscribe: () => void = () => {};
function report(s: Session, key: string) {
  if (s === current) for (const fn of listeners) fn(key);
}
function observe() {
  unsubscribe();
  unsubscribe = () => {};
  const s = current;
  if (!s || !listeners.size) return;
  if (desktop) {
    unsubscribe =
      desktop.onExternalChange?.((token: string, path: string) => {
        if (token === s.token) report(s, path);
      }) || (() => {});
    return;
  }
  const Observer = (window as any).FileSystemObserver;
  if (!Observer) return;
  let stopped = false,
    timer: number | undefined;
  const dirty = new Set<string>();
  const flush = async () => {
    const batch = [...dirty];
    dirty.clear();
    timer = undefined;
    await queue;
    if (stopped || s !== current) return;
    for (const key of batch) {
      try {
        if (attachmentType(key)) {
          const d = await parentDir(s.dir, key, false);
          const file = await (await d.getFileHandle(base(key))).getFile();
          if (s.media.get(key) === file.lastModified) continue;
        } else if (/\.(md|canvas|base)$/i.test(key)) {
          await browserCheck(s, key);
          continue;
        } else {
          const d = await parentDir(s.dir, key, false);
          await d.getDirectoryHandle(base(key));
          if (s.folders.has(key)) continue;
        }
      } catch {
        if (
          !attachmentType(key) &&
          !s.folders.has(key) &&
          !/\.(md|canvas|base)$/i.test(key)
        )
          continue;
      }
      if (!stopped) report(s, key);
      break;
    }
  };
  const watcher = new Observer((records: any[]) => {
    for (const r of records)
      for (const parts of [r.relativePathComponents, r.relativePathMovedFrom]) {
        if (
          !parts?.length ||
          parts.some((p: string) => !p || p.startsWith("."))
        )
          continue;
        dirty.add(parts.join("/"));
      }
    if (dirty.size && timer === undefined)
      timer = window.setTimeout(flush, 240);
  });
  unsubscribe = () => {
    stopped = true;
    window.clearTimeout(timer);
    watcher.disconnect();
  };
  void watcher.observe(s.dir, { recursive: true }).catch(() => {});
}
function rememberFolders(s: Session, path: string) {
  let prefix = "";
  for (const part of path.split("/").slice(0, -1)) {
    prefix += part;
    s.folders.add(prefix);
    prefix += "/";
  }
}
export function onExternalChange(listener: Listener): () => void {
  listeners.add(listener);
  if (listeners.size === 1) observe();
  return () => {
    listeners.delete(listener);
    if (!listeners.size) unsubscribe();
  };
}

let queue: Promise<void> = Promise.resolve(),
  switching = false;
function valid(key: string, file = true) {
  if (
    typeof key !== "string" ||
    (file && !/\.(md|base|canvas)$/i.test(key)) ||
    key
      .split("/")
      .some((p) => !p.trim() || p.startsWith(".") || /[\\:\x00-\x1f]/.test(p))
  )
    throw Error("Invalid vault path");
}
const clean = (raw: string) =>
  raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
function style(raw: string) {
  return {
    bom: raw.startsWith("\uFEFF") ? "\uFEFF" : "",
    eol: raw.match(/\r\n?|\n/)?.[0] || "\n",
  };
}
async function browserText(file: File) {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      await file.arrayBuffer(),
    );
  } catch {
    throw Error("Unable to read " + file.name + " as UTF-8");
  }
  if (text.includes("\0")) throw Error("Binary content in " + file.name);
  return text;
}
// Folder names are not unique. Match handles instead of using the name as a settings key.
async function browserKey(handle: any) {
  const id = crypto.randomUUID();
  let db: IDBDatabase | undefined;
  const request = <T>(req: IDBRequest<T>) =>
    new Promise<T>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  try {
    const open = indexedDB.open(scoped("slate-folders"), 1);
    open.onupgradeneeded = () =>
      open.result.createObjectStore("vaults", { keyPath: "id" });
    db = await request(open);
    const entries = await request(
      db.transaction("vaults").objectStore("vaults").getAll(),
    );
    for (const entry of entries)
      if (await handle.isSameEntry(entry.handle)) return entry.id as string;
    await request(
      db
        .transaction("vaults", "readwrite")
        .objectStore("vaults")
        .put({ id, handle }),
    );
  } catch {
    /* Private browsing may disable IndexedDB. Use an ephemeral key. */
  } finally {
    db?.close();
  }
  return id;
}
async function scan(
  reload: boolean,
  device: boolean | "account" = false,
  inspectOnly = false,
): Promise<Snapshot | undefined> {
  if (switching) throw Error("Vault switch in progress");
  if (!inspectOnly) switching = true;
  try {
    if (!inspectOnly) await queue;
    if (reload && !current) throw Error("No vault open");
    const media = new Map<string, number>();
    let result: Snapshot & { token: string }, dir: any;
    if (desktop) {
      result = await (inspectOnly
        ? desktop.inspectVault(current!.token)
        : reload
          ? desktop.reread(current!.token)
          : desktop.open());
      if (!result) return;
    } else {
      if (!device && !reload && !(window as any).showDirectoryPicker)
        throw Error(
          "Open the desktop app or use a Chromium browser to edit local folders.",
        );
      dir = reload
        ? current!.dir
        : device
          ? await deviceFolder(device === "account")
          : await (window as any).showDirectoryPicker({ mode: "readwrite" });
      result = {
        ...(await appearance(dir)),
        name: dir.name,
        key: device === "account" ? "account-notes" : await browserKey(dir),
        files: {},
        created: {},
        modified: {},
        attachments: [],
        folders: [],
        token: crypto.randomUUID(),
      };
      async function walk(d: any, p = "") {
        for await (const entry of d.values()) {
          if (entry.name.startsWith(".")) continue;
          const key = p + entry.name;
          if (entry.kind === "directory") {
            valid(key, false);
            result.folders.push(key);
            await walk(entry, key + "/");
          } else if (attachmentType(key)) {
            valid(key, false);
            const mediaFile = await entry.getFile();
            if (mediaFile.size <= attachmentLimit) {
              media.set(key, mediaFile.lastModified);
              result.attachments.push(key);
            }
          } else if (/\.(md|base|canvas)$/i.test(key)) {
            valid(key);
            const file = await entry.getFile();
            result.files[key] = await browserText(file);
            result.created[key] = result.modified[key] = file.lastModified;
          }
        }
      }
      await walk(dir);
    }
    const { token, files: known, ...rest } = result;
    const styles = new Map<string, ReturnType<typeof style>>(),
      files: Vault = {};
    for (const [k, t] of Object.entries(known)) {
      styles.set(k, style(t));
      files[k] = clean(t);
    }
    rest.attachments.sort();
    if (inspectOnly) {
      const prior = current!;
      if (
        Object.keys(known).length !== Object.keys(prior.known).length ||
        Object.keys(known).some((k) => known[k] !== prior.known[k]) ||
        JSON.stringify(rest.attachments) !==
          JSON.stringify(prior.attachments.slice().sort())
      )
        throw Error(
          "Vault contents changed outside this window. Reload the vault before syncing.",
        );
      return;
    }
    current = {
      folders: new Set(rest.folders),
      media,
      attachments: [...rest.attachments],
      dir,
      known,
      token,
      styles,
    };
    observe();
    return { ...rest, files };
  } finally {
    if (!inspectOnly) switching = false;
  }
}
// Queue inspections with writes so typing during a background sync stays writable.
export const inspectVault = () => enqueue(async () => { await scan(true, false, true); });
export const loadAccount = () => scan(false, "account");
export const loadDevice = () => scan(false, true);
export const load = () => scan(false);
export const readVault = () => scan(true);
function enqueue(fn: (s: Session) => Promise<void>) {
  const session = current;
  if (!session || switching)
    return Promise.reject(
      Error("No active vault. Wait for the vault to finish opening."),
    );
  const op = queue.then(() => {
    if (session !== current) throw Error("Vault session changed");
    return fn(session);
  });
  queue = op.catch(() => {});
  return op;
}
async function parentDir(dir: any, key: string, create: boolean) {
  for (const part of key.split("/").slice(0, -1))
    dir = await dir.getDirectoryHandle(part, { create });
  return dir;
}
export function checkFolder(
  source: string,
  destination: string,
  directories: string[],
  files: string[],
) {
  return enqueue(async (s) => {
    valid(source, false);
    valid(destination, false);
    const expected = [
      ...directories.filter((k) => k !== source).map((k) => k + "/"),
      ...files,
    ];
    if (desktop)
      return desktop.checkFolder(s.token, source, destination, expected);
    try {
      const d = await parentDir(s.dir, destination, false);
      await d.getDirectoryHandle(base(destination));
      throw Error("Destination already exists.");
    } catch (e: any) {
      if (e.name !== "NotFoundError") throw e;
    }
    const entries = new Set(expected);
    for (const dir of directories) {
      const d = await parentDir(s.dir, dir + "/", false);
      for await (const item of d.values()) {
        if (
          !entries.delete(
            dir + "/" + item.name + (item.kind === "directory" ? "/" : ""),
          )
        )
          throw Error(
            "Folder has hidden, unsupported or changed entries. Move it in your file manager.",
          );
      }
    }
    if (entries.size)
      throw Error("Folder changed outside Fillament. Reload the vault.");
  });
}
export function removeEmpty(key: string) {
  return enqueue(async (s) => {
    valid(key, false);
    if (!s.folders.has(key)) throw Error("Unknown directory");
    if (desktop) await desktop.removeEmpty(s.token, key);
    else {
      const parent = await parentDir(s.dir, key, false);
      const d = await parent.getDirectoryHandle(base(key));
      if (typeof d.remove === "function") await d.remove({ recursive: false });
      else await parent.removeEntry(base(key), { recursive: false });
    }
    s.folders.delete(key);
  });
}
export function createDir(key: string) {
  return enqueue(async (s) => {
    valid(key, false);
    if (desktop) await desktop.mkdir(s.token, key);
    else await parentDir(s.dir, key + "/", true);
    rememberFolders(s, key + "/");
  });
}
async function browserCheck(s: Session, key: string) {
  let file: any, raw: string | undefined;
  try {
    const d = await parentDir(s.dir, key, false);
    file = await d.getFileHandle(key.split("/").pop()!);
    raw = await browserText(await file.getFile());
  } catch (e: any) {
    if (e.name !== "NotFoundError") throw e;
  }
  if (raw !== s.known[key]) throw Error("File changed outside Fillament");
  return file;
}
export function preflight(paths: string[]) {
  return enqueue(async (s) => {
    const entries = [...new Set(paths)].map((k) => {
      valid(k);
      return [k, s.known[k]];
    });
    if (desktop) await desktop.preflight(s.token, entries);
    else for (const [k] of entries) await browserCheck(s, k);
  });
}
async function writeHandle(handle: any, raw: string) {
  const stream = await handle.createWritable({ mode: "exclusive" });
  try {
    await stream.write(raw);
    await stream.close();
  } catch (err) {
    await stream.abort().catch(() => {});
    throw err;
  }
}
async function browserWrite(s: Session, key: string, raw: string | null) {
  const name = key.split("/").pop()!,
    file = await browserCheck(s, key);
  const d = await parentDir(s.dir, key, raw !== null);
  if (raw === null) {
    if (!file) throw Error("File changed outside Fillament");
    const trash = await s.dir.getDirectoryHandle(".trash", { create: true });
    const backup = await trash.getFileHandle(crypto.randomUUID() + "-" + name, {
      create: true,
    });
    await writeHandle(backup, s.known[key]);
    await browserCheck(s, key);
    await d.removeEntry(name);
  } else {
    const target = file || (await d.getFileHandle(name, { create: true }));
    const stream = await target.createWritable({ mode: "exclusive" });
    try {
      await stream.write(raw);
      const latest = await browserText(await target.getFile());
      if (latest !== (s.known[key] ?? ""))
        throw Error("File changed outside Fillament");
      await stream.close();
    } catch (err) {
      await stream.abort().catch(() => {});
      throw err;
    }
  }
}
export function persist(
  path: string,
  value: string | null,
  onError: (s: string) => void,
  styleSource?: string,
) {
  return enqueue(async (s) => {
    valid(path);
    const form =
      s.styles.get(path) ||
      s.styles.get(styleSource || "") ||
      style(value || "");
    const raw =
      value === null ? null : form.bom + value.replace(/\r\n?|\n/g, form.eol);
    if (raw !== null && (raw.includes("\0") || /[\ud800-\udfff]/u.test(raw)))
      throw Error("Invalid text");
    if (desktop) await desktop.write(s.token, path, raw, s.known[path]);
    else await browserWrite(s, path, raw);
    if (raw === null) {
      delete s.known[path];
      s.styles.delete(path);
    } else {
      rememberFolders(s, path);
      s.known[path] = raw;
      s.styles.set(path, form);
    }
  }).catch((e) => onError(path + " — " + e.message));
}
export function saveAttachment(path: string, blob: Blob) {
  return enqueue(async (s) => {
    valid(path, false);
    if (!attachmentType(path)) throw Error("Unsupported attachment type");
    if (blob.size > attachmentLimit) throw Error("Attachment exceeds 50 MB");
    if (s.attachments.some((k) => lower(k) === lower(path)))
      throw Error("An attachment with that name already exists");
    const bytes = await blob.arrayBuffer();
    validateAttachment(path, new Uint8Array(bytes));
    if (desktop) await desktop.saveAttachment(s.token, path, bytes);
    else {
      const dir = await parentDir(s.dir, path, true),
        name = base(path);
      try {
        await dir.getFileHandle(name);
        throw Error("An attachment with that name already exists");
      } catch (e: any) {
        if (e.name !== "NotFoundError") throw e;
      }
      const f = await dir.getFileHandle(name, { create: true });
      const w = await f.createWritable({ mode: "exclusive" });
      try {
        await w.write(bytes);
        if ((await f.getFile()).size)
          throw Error("Attachment changed outside Fillament");
        await w.close();
      } catch (e) {
        await w.abort().catch(() => {});
        throw e;
      }
      s.media.set(path, (await f.getFile()).lastModified);
    }
    rememberFolders(s, path);
    s.attachments.push(path);
  });
}
export async function getAttachment(key: string): Promise<string | undefined> {
  const s = current;
  if (!s || switching || !attachmentType(key)) return;
  try {
    valid(key, false);
    let path =
      s.attachments.find((k) => k === key) ??
      s.attachments.find((k) => lower(k) === lower(key));
    if (!path && !key.includes("/")) {
      const matches = s.attachments.filter(
        (k) => lower(base(k)) === lower(key),
      );
      if (matches.length === 1) path = matches[0];
    }
    if (!path) return;
    let bytes: ArrayBuffer;
    if (desktop) bytes = await desktop.readAttachment(s.token, path);
    else {
      const d = await parentDir(s.dir, path, false);
      const f = await (await d.getFileHandle(base(path))).getFile();
      if (f.size > attachmentLimit) return;
      bytes = await f.arrayBuffer();
    }
    if (s !== current || switching) return;
    const type = validateAttachment(path, new Uint8Array(bytes));
    return URL.createObjectURL(new Blob([bytes], { type }));
  } catch {
    return;
  }
}
export async function getImage(key: string) {
  if (attachmentType(key)?.startsWith("image/")) return getAttachment(key);
}
