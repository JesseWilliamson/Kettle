// New databases: empty in a note, as a page of their own, or from a table.
import type { Node } from "prosemirror-model";
import { Selection } from "prosemirror-state";
import type { NoteEditor } from "@/components/notes/editor/engine";
import { newPropertyId } from "@/lib/database/ids";
import { databaseOf } from "@/lib/database/csv";
import { viewFor } from "@/lib/database/view";
import { createDatabase } from "@/lib/databases";
import { schema } from "@/lib/editor/schema";
import { writeBlocks } from "@/lib/editor/text";
import { writeNote } from "@/lib/notes";
import { navigate } from "@/lib/route";
import type { Property } from "@/lib/schema/database";

const { nodes } = schema;
function empty() {
  const properties: Property[] = [{ id: newPropertyId(), name: "Tags", type: "multi", options: [] }];
  return createDatabase({ do: "create", name: "", label: "Name", properties, views: [viewFor({ properties }, "table")], rows: [] });
}
/** The cursor goes to the text below, or else above, so that the new one isn't covered by the selection. */
export const putDatabase = (editor: NoteEditor) =>
  editor.putIn([nodes.embed.create({ target: empty() })], (tr) => {
    const { from, to } = tr.selection;
    const below = tr.doc.nodeAt(to)?.isTextblock;
    const place = Selection.findFrom(tr.doc.resolve(below ? to : from), below ? 1 : -1, true);
    return place ? tr.setSelection(place) : tr;
  });

/** A page that is all database: a note with nothing else in it. */
export function newDatabase() {
  navigate({ view: "note", noteId: writeNote("", `---\nwide: true\n---\n\n![[${empty()}]]\n`) });
}
/** Puts a database in the place of a table. */
export function tableToDatabase(editor: NoteEditor, pos: number) {
  const table = editor.view.state.doc.nodeAt(pos);
  if (table?.type !== nodes.table) return;
  const cells: string[][] = [];
  table.forEach((row) => {
    const line: string[] = [];
    row.forEach((cell) => void line.push(textOf(cell)));
    cells.push(line);
  });
  const id = createDatabase(databaseOf(cells, "", table.firstChild?.firstChild?.type === nodes.head));
  editor.change((tr) => tr.replaceWith(pos, pos + table.nodeSize, nodes.embed.create({ target: id })));
}
const textOf = (cell: Node) => writeBlocks(cell.inlineContent ? [nodes.paragraph.create(null, cell.content)] : cell.children).trim();
