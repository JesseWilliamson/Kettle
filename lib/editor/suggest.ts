// What is being asked for with /, @, [[, : or # while typing. The menu that
// shows it is in components/notes/editor.
import { Plugin, PluginKey, type EditorState } from "prosemirror-state";
import { isCursor } from "./selection";

export type Asking = { kind: "slash" | "mention" | "emoji" | "tag"; from: number; to: number; query: string };
type State = { asking: Asking | null; /** Where it was sent away. */ closed: number | null };
const key = new PluginKey<State>("suggest");

const FORMS: [Asking["kind"], RegExp][] = [
  ["mention", /\[\[([^[\]\n|]{0,60})$/],
  ["slash", /(?:^|\s)\/((?:[^\s/][^/\n]{0,30})?)$/],
  ["mention", /(?:^|[\s(])@([^@\n]{0,60})$/],
  ["emoji", /(?:^|[\s(])(?<!:):([a-z][a-z0-9_+ -]{1,30})$/i],
  ["tag", /(?:^|[\s(])#([\p{L}][\p{L}\p{M}\p{N}_/-]{0,60})$/u],
];
function ask(state: EditorState): Asking | null {
  if (!isCursor(state.selection)) return null;
  const { $cursor } = state.selection;
  const { parent, parentOffset, pos } = $cursor;
  if (!parent.inlineContent || parent.type.spec.code || $cursor.marks().some((m) => m.type.spec.code)) return null;
  const text = parent.textBetween(Math.max(0, parentOffset - 80), parentOffset, null, "\ufffc");
  for (const [kind, form] of FORMS) {
    const m = form.exec(text);
    if (!m || m[1].includes("\ufffc")) continue;
    const sign = kind === "mention" && m[0].startsWith("[[") ? 2 : 1;
    return { kind, from: pos - m[1].length - sign, to: pos, query: m[1] };
  }
  return null;
}
export const suggest = () =>
  new Plugin<State>({
    key,
    state: {
      init: () => ({ asking: null, closed: null }),
      apply(tr, was, _, state) {
        const meta = tr.getMeta(key);
        if (meta === "close") return { asking: null, closed: was.asking?.from ?? null };
        if (!tr.docChanged && !tr.selectionSet) return was;
        const closed = was.closed === null ? null : tr.mapping.map(was.closed, -1);
        const asking = ask(state);
        // Only typing opens it, not passing by.
        const typed = tr.docChanged && !tr.getMeta("paste") && !tr.getMeta("history$") && !tr.getMeta("quiet");
        if (!asking || (!was.asking && !typed)) return { asking: null, closed: asking ? closed : null };
        return asking.from === closed ? { asking: null, closed } : { asking, closed: null };
      },
    },
  });
export const askingOf = (state: EditorState) => key.getState(state)?.asking ?? null;
export const closeAsking = (state: EditorState) => state.tr.setMeta(key, "close");
