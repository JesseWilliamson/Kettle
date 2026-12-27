// Renames a tag in all notes, or takes it out of them. A note says the same
// afterwards, so what was read and checked is told the new words, and nobody
// has to read them again.
import { retag, tagOf } from "../editor/scan";
import type { Checks } from "./checks";
import { Invalid } from "./errors";
import type { createExtraction } from "./extract";
import type { createGraph } from "./graph";
import { publicSummary, type Notes } from "./notes";
import { notePassages } from "./passages";

export function createTags({
  notes,
  graph,
  checks,
  extraction,
}: {
  notes: Pick<Notes, "index" | "changeAll">;
  graph: Pick<ReturnType<typeof createGraph>, "renameParts">;
  checks: Pick<Checks, "renameParts">;
  extraction: Pick<ReturnType<typeof createExtraction>, "cover">;
}) {
  /** `to`: null takes the tag away. */
  async function rename(account: string, from: unknown, to: unknown) {
    const next = to === null ? null : typeof to === "string" ? tagOf(to) : "";
    if (typeof from !== "string" || !from || next === "") throw new Invalid("A tag has letters, digits, - and _, and at least one letter.");
    const was = from.toLowerCase();
    const has = (tag: string) => tag.toLowerCase() === was || (next !== null && tag.toLowerCase().startsWith(was + "/"));
    const ids = (await notes.index(account)).filter((n) => n.tags?.some(has)).map((n) => n.id);
    const changed = await notes.changeAll(account, ids, ({ text }) => ({ text: retag(text, from, next) }));
    const parts = new Map(
      changed.map(({ before, after }) => {
        const [old, now] = [notePassages(before.text), notePassages(after.text)];
        // Only words changed, so the passages are the same ones in the same order.
        const pairs = old.length === now.length ? old.map((p, i) => [p.fp, now[i].fp] as const).filter(([a, b]) => a !== b) : [];
        return [after.id, { parts: new Map(pairs), rev: { from: before.rev, to: after.rev } }];
      }),
    );
    await extraction.cover(account, (doc) => {
      for (const [id, { parts: names }] of parts)
        if (doc.sources[id]) doc.sources[id] = Object.fromEntries(Object.entries(doc.sources[id]).map(([fp, at]) => [names.get(fp) ?? fp, at]));
    });
    await checks.renameParts(account, parts, (words) => retag(words, from, next));
    await graph.renameParts(account, new Map([...parts].map(([id, { parts }]) => [id, parts])));
    return { notes: (await notes.index(account)).filter((n) => parts.has(n.id)).map(publicSummary) };
  }
  return { rename };
}
