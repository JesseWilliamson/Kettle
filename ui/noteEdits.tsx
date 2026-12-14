import type { Vault } from "../vault";
import { Button } from "./button";

export type Proposal = {
  path: string;
  original: string;
  find: string;
  replacement: string;
  status?:
    "Applied" | "Dismissed" | "Couldn’t apply. Check for unsaved changes.";
};

// Explicit commands work offline, even when the current bot has no model.
export function editCommand(question: string, paths: string[]) {
  const append = question.match(/^\/append\s+([\s\S]+)/i);
  const change = question.match(/^\/replace\s+([\s\S]+?)\s+=>\s*([\s\S]*)$/i);
  if (!append && !change) return;
  if (!paths.length) throw Error("Attach at least one Markdown note to edit.");
  return JSON.stringify({
    kettleEdits: paths.map((path) =>
      append
        ? { path, append: append[1] }
        : { path, find: change![1], replace: change![2] },
    ),
  });
}

export function proposals(
  answer: string,
  vault: Vault,
  excerpts: Map<string, string[]>,
) {
  const json = answer
    .trim()
    .replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
  if (!json.startsWith("{")) return;
  let edits: unknown;
  try {
    edits = JSON.parse(json)?.kettleEdits;
  } catch {
    return;
  }
  if (edits === undefined) return;
  if (!Array.isArray(edits) || !edits.length)
    throw Error("No edits to review. Try a more specific change.");
  const seen = new Set<string>();
  return edits.map((item): Proposal => {
    const path = item?.path;
    const passages = excerpts.get(path);
    if (!passages || seen.has(path) || !Object.hasOwn(vault, path))
      throw Error(
        "Each edit needs a different allowed note shared in this turn.",
      );
    seen.add(path);
    const original = vault[path];
    const nl = original.includes("\r\n") ? "\r\n" : "\n";
    const normalize = (s: string) => s.replace(/\r?\n/g, nl);
    if (typeof item.append === "string" && item.append.trim()) {
      const prefix = !original || original.endsWith(nl) ? "" : nl;
      return {
        path,
        original,
        find: "",
        replacement: prefix + normalize(item.append),
      };
    }
    if (
      typeof item.find !== "string" ||
      !item.find ||
      typeof item.replace !== "string"
    )
      throw Error("The proposed edit is incomplete. Try again.");
    const find = normalize(item.find),
      replacement = normalize(item.replace);
    if (
      find === replacement ||
      !passages.some((s) => s.includes(find)) ||
      original.indexOf(find) !== original.lastIndexOf(find)
    )
      throw Error(
        "The edit needs one exact, unique passage from the shared text. Try including more context.",
      );
    return { path, original, find, replacement };
  });
}

export function EditReview({
  item,
  stale,
  apply,
  finish,
}: {
  item: Proposal;
  stale: boolean;
  apply: (path: string, before: string, after: string) => boolean;
  finish: (status: Proposal["status"]) => void;
}) {
  const { path, original, find, replacement, status } = item;
  function accept() {
    const next = find
      ? original.replace(find, () => replacement)
      : original + replacement;
    finish(
      apply(path, original, next)
        ? "Applied"
        : "Couldn’t apply. Check for unsaved changes.",
    );
  }
  return (
    <div className="sc-edit">
      <strong>{path}</strong>
      {status ? (
        <span role="status">{status}</span>
      ) : stale ? (
        <span role="alert">
          The note or access changed. Ask again for a fresh edit.
        </span>
      ) : (
        <>
          {find && <del>{find}</del>}
          {replacement && <ins>{replacement}</ins>}
          <div className="sc-gpt-actions">
            <Button variant="outline" size="sm" onClick={accept}>
              Apply edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => finish("Dismissed")}
            >
              Dismiss
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
