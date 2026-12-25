// Rewrites a page's scripts so that nothing in them can run for long. Every
// loop pass and every call of the page's own functions goes through the guard
// installed by kit/prelude.js, which throws once a task has run for a second.
//
// The brief guarded loops only. Recursion, promise chains and generators spin
// without a loop, so functions and class fields are guarded too.
import { parse, type Node } from "acorn";
import { full } from "acorn-walk";

/** Not available in the sandbox. Said here so the builder gets a clear message. */
const ABSENT = new Set([
  "fetch", "XMLHttpRequest", "WebSocket", "EventSource", "Worker", "SharedWorker", "importScripts", "RTCPeerConnection", "WebTransport",
  "localStorage", "sessionStorage", "indexedDB", "eval", "Function", "alert", "confirm", "prompt", "DOMParser", "customElements",
]);

type Any = Node & Record<string, any>;
const line = (src: string, at: number) => src.slice(0, at).split("\n").length;

/** Problems with one script, and its guarded text when there are none. */
export function guard(src: string, name: string): { problems: string[]; code: string } {
  let tree: Any;
  try {
    tree = parse(src, { ecmaVersion: "latest", sourceType: "script" }) as Any;
  } catch (e) {
    return { problems: ["A script doesn't parse: " + (e as Error).message], code: "" };
  }
  const problems = new Set<string>();
  const tick = name + "();";
  // Children are visited before their parents, so text that closes comes in
  // the order it has to be written, and text that opens in reverse.
  const open: [number, string][] = [];
  const close: [number, string][] = [];
  const wrap = (node: Any, before: string, after: string) => {
    open.unshift([node.start, before]);
    close.push([node.end, after]);
  };
  // After "use strict", which only counts as the first statement.
  const enter = (body: Any[], start: number, extra = "") => {
    let at = start;
    let semicolon = "";
    for (const s of body) {
      if (s.type !== "ExpressionStatement" || typeof s.directive !== "string") break;
      at = s.end;
      semicolon = ";";
    }
    close.push([at, semicolon + tick + extra]);
  };
  const declared = new Set<string>();
  const used = new Map<string, number>();

  full(tree, (node, _state, type) => {
    const n = node as Any;
    switch (n.type) {
      case "WhileStatement":
      case "DoWhileStatement":
      case "ForStatement":
      case "ForInStatement":
      case "ForOfStatement":
        wrap(n.body, "{" + tick, "}");
        break;
      case "FunctionDeclaration":
      case "FunctionExpression":
      case "ArrowFunctionExpression":
        if (n.id) declared.add(n.id.name);
        if (n.body.type === "BlockStatement") enter(n.body.body, n.body.start + 1);
        else wrap(n.body, "(" + name + "(),", ")");
        break;
      case "PropertyDefinition":
        if (n.value) wrap(n.value, "(" + name + "(),", ")");
        break;
      case "ClassDeclaration":
      case "VariableDeclarator":
        if (n.id?.name) declared.add(n.id.name);
        break;
      case "WithStatement":
        // Could put another function in the guard's place.
        problems.add(`Line ${line(src, n.start)}: "with" isn't allowed.`);
        break;
      case "ImportExpression":
        problems.add(`Line ${line(src, n.start)}: a page can't import anything.`);
        break;
      case "DebuggerStatement":
        problems.add(`Line ${line(src, n.start)}: remove "debugger".`);
        break;
      case "Identifier":
        if (type === "VariablePattern") declared.add(n.name);
        else if (ABSENT.has(n.name) && !used.has(n.name)) used.set(n.name, n.start);
        break;
      case "MemberExpression":
        if (n.object.name === "document" && /^(write|writeln|open|cookie|execCommand)$/.test(n.property.name ?? ""))
          problems.add(`Line ${line(src, n.start)}: document.${n.property.name} isn't available in the sandbox.`);
        break;
    }
  });
  for (const [word, at] of used) if (!declared.has(word)) problems.add(`Line ${line(src, at)}: ${word} isn't available in the sandbox.`);
  if (problems.size) return { problems: [...problems], code: "" };

  // The first call fails, before any of the page's own code, wherever the
  // guard isn't installed.
  enter(tree.body, 0);
  const edits = new Map<number, string>();
  for (const [at, text] of [...close, ...open]) edits.set(at, (edits.get(at) ?? "") + text);
  let code = "";
  let from = 0;
  for (const at of [...edits.keys()].sort((a, b) => a - b)) {
    code += src.slice(from, at) + edits.get(at);
    from = at;
  }
  return { problems: [], code: code + src.slice(from) };
}
