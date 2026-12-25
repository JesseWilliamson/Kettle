// Turns what the builder wrote into what a browser may run. checkPage() lists
// everything wrong with it; sealPage() returns the finished document, whose
// first element is a policy that names the hash of each script we rewrote.
// Any other script, however it got there, doesn't run.
import { createHash, randomBytes } from "node:crypto";
import { parse, serialize, html as ns, type DefaultTreeAdapterTypes as T } from "parse5";
import { guard } from "./guard.ts";
import { Invalid } from "./invalid.ts";
import { KIT_CSS, KIT_JS, PRELUDE } from "./kit/kit.generated.ts";

export const MAX_HTML = 200 * 1024;
/** How every sealed page starts, so the app can set the theme. */
export const HEAD = '<!DOCTYPE html><html lang="en" data-theme="dark">';

const BANNED = new Set([
  "iframe", "frame", "frameset", "object", "embed", "applet", "link", "base", "portal", "fencedframe", "noscript", "noembed", "noframes", "xmp", "plaintext",
]);
const LINKS = new Set(["src", "href", "xlink:href", "action", "formaction", "poster", "data", "srcset", "imagesrcset", "ping", "background", "manifest"]);
const JS_TYPES = new Set(["", "text/javascript", "application/javascript"]);
const local = (url: string) => /^\s*(#|$)/.test(url) || /^\s*data:(image|font)\//i.test(url);
const cssProblems = (css: string) => {
  const found: string[] = [];
  if (/@import/i.test(css)) found.push("CSS can't use @import.");
  for (const m of css.matchAll(/url\(\s*["']?([^"')]*)/gi)) if (!local(m[1])) found.push(`CSS can't load ${m[1].slice(0, 80)}; the page has no network.`);
  return found;
};
const isElement = (node: T.Node): node is T.Element => "tagName" in node;
const textOf = (node: T.Element) => node.childNodes.map((c) => ("value" in c ? c.value : "")).join("");

function read(source: string, name: string) {
  const problems = new Set<string>();
  const bytes = Buffer.byteLength(source, "utf8");
  if (bytes > MAX_HTML) return { problems: [`The page is ${Math.ceil(bytes / 1024)} KB; keep it under 200 KB.`], doc: null, scripts: [] };
  const doc = parse(source.replace(/\r\n?/g, "\n").replaceAll("\0", ""), { scriptingEnabled: true });
  const scripts: string[] = [];
  const visit = (node: T.Node) => {
    if (isElement(node)) {
      const tag = node.tagName.toLowerCase();
      if (BANNED.has(tag)) problems.add(`<${tag}> isn't allowed.`);
      const attr = (key: string) => node.attrs.find((a) => a.name === key)?.value;
      for (const a of node.attrs) {
        const key = (a.prefix ? a.prefix + ":" : "") + a.name.toLowerCase();
        if (key.startsWith("on")) problems.add(`Use addEventListener instead of the ${key} attribute on <${tag}>.`);
        else if (LINKS.has(key) && tag !== "script" && !local(a.value)) problems.add(`<${tag} ${key}="${a.value.slice(0, 80)}">: a page can't load or link to anything outside itself.`);
        else if (key === "style") cssProblems(a.value).forEach((p) => problems.add(p));
        else if (key === "srcdoc") problems.add("srcdoc isn't allowed.");
      }
      if (tag === "meta" && attr("http-equiv") !== undefined) problems.add("<meta http-equiv> isn't allowed.");
      if (tag === "style") cssProblems(textOf(node)).forEach((p) => problems.add(p));
      if (tag === "script") {
        if (node.namespaceURI !== ns.NS.HTML) problems.add("Put scripts outside <svg> and <math>.");
        if (attr("src") !== undefined) problems.add("Scripts must be inline; the page has no network.");
        else if (attr("type")?.trim().toLowerCase() === "module") problems.add('Use a plain <script>, not type="module".');
        else if (!JS_TYPES.has((attr("type") ?? "").trim().toLowerCase())) problems.add(`<script type="${attr("type")}"> isn't allowed. Put data in a plain script.`);
        else {
          const text = textOf(node);
          const done = guard(text, name);
          done.problems.forEach((p) => problems.add(p));
          // An empty script could be filled in later.
          if (text.trim() && !done.problems.length) {
            scripts.push(done.code);
            node.attrs = [];
            node.childNodes = [{ nodeName: "#text", value: done.code, parentNode: node } as T.TextNode];
          } else {
            node.nodeName = node.tagName = "template";
            node.attrs = [];
            node.childNodes = [];
            (node as T.Template).content = { nodeName: "#document-fragment", childNodes: [] } as unknown as T.DocumentFragment;
          }
        }
      }
      if (tag === "template") visit((node as T.Template).content);
    }
    if ("childNodes" in node) node.childNodes.forEach(visit);
  };
  visit(doc);
  if (!scripts.length && !problems.size) problems.add("The page has no script.");
  return { problems: [...problems], doc, scripts };
}

/** What has to change before the page can run; empty when nothing does. */
export const checkPage = (source: string): string[] => read(source, "guard").problems;

const inline = (code: string) => `<script>${code}</script>`;
const hash = (code: string) => `'sha256-${createHash("sha256").update(code, "utf8").digest("base64")}'`;

export function sealPage(source: string): string {
  // A name the page can't have written, so it can't define its own.
  let name: string;
  do name = "__g" + randomBytes(6).toString("hex");
  while (source.includes(name));
  const { problems, doc, scripts } = read(source, name);
  if (problems.length || !doc) throw new Invalid(problems.join("\n"));
  const root = doc.childNodes.find((n): n is T.Element => isElement(n) && n.tagName === "html")!;
  const part = (tag: string) => {
    const node = root.childNodes.find((n): n is T.Element => isElement(n) && n.tagName === tag);
    return node ? serialize(node) : "";
  };
  const attrs = (root.childNodes.find((n) => isElement(n) && n.tagName === "body") as T.Element | undefined)?.attrs ?? [];
  const prelude = PRELUDE.replaceAll("__GUARD__", name);
  const policy = [
    "script-src " + [...new Set([prelude, KIT_JS, ...scripts].map(hash))].join(" "),
    "require-trusted-types-for 'script'",
    "trusted-types default",
  ].join("; ");
  const quote = (v: string) => v.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return (
    HEAD +
    `<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${KIT_CSS}</style>${inline(prelude)}${inline(KIT_JS)}` +
    part("head") +
    "</head><body" +
    attrs.filter((a) => /^[a-z-]+$/.test(a.name)).map((a) => ` ${a.name}="${quote(a.value)}"`).join("") +
    ">" +
    part("body") +
    "</body></html>"
  );
}
