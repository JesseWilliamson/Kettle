// A reading list to look at and test databases with.
const at = "2026-07-20T09:00:00.000Z";
const option = (id, name, color, stage = undefined) => ({ id: "o_" + id.padEnd(8, "0"), name, color, ...(stage && { stage }) });
const p = (id) => "p_" + id.padEnd(8, "0");
export const [status, topic, pages, due, owned, link] = ["status", "topic", "pages", "due", "owned", "link"].map(p);
const o = (id) => "o_" + id.padEnd(8, "0");
export const view = (layout, name, more = {}) => ({ id: "v_" + layout.padEnd(8, "0").slice(0, 8), name, layout, filters: [], sorts: [], shown: [status, topic, pages, due, owned, link], ...more });
export const rowId = (n) => "note_Book" + String(n).padStart(8, "0");
/** Days are counted from today, so that a calendar has something in this month. */
export function readingList(today = "2026-07-20") {
  const day = (n) => new Date(Date.parse(today + "T12:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
  const row = (n, title, values) => ({ id: rowId(n), title, values, createdAt: at, updatedAt: at });
  return {
    id: "db_ReadingList1",
    name: "Reading list",
    label: "Title",
    properties: [
      { id: status, name: "Status", type: "status", options: [option("todo", "To read", "gray", "todo"), option("doing", "Reading", "blue", "doing"), option("done", "Finished", "green", "done")] },
      { id: topic, name: "Topics", type: "multi", options: [option("num", "Number theory", "purple"), option("alg", "Algebra", "orange"), option("his", "History", "pink")] },
      { id: pages, name: "Pages", type: "number" },
      { id: due, name: "Finish by", type: "date" },
      { id: owned, name: "Owned", type: "checkbox" },
      { id: link, name: "Link", type: "link" },
    ],
    views: [
      view("table", "Table"),
      view("board", "By status", { group: status, shown: [topic, due] }),
      view("list", "To do", { shown: [status, due], filters: [{ field: status, test: "not", value: [o("done")] }], sorts: [{ field: due }] }),
      view("calendar", "Calendar", { date: due, shown: [status] }),
      view("gallery", "Gallery", { shown: [topic] }),
    ],
    rows: [
      row(1, "A Friendly Introduction to Number Theory", { [status]: o("doing"), [topic]: [o("num")], [pages]: 432, [due]: day(4), [owned]: true, [link]: "https://example.com/friendly" }),
      row(2, "Prime Obsession", { [status]: o("todo"), [topic]: [o("num"), o("his")], [pages]: 422, [due]: day(9) }),
      row(3, "Fermat’s Enigma", { [status]: o("done"), [topic]: [o("his"), o("num")], [pages]: 315, [due]: day(-6), [owned]: true }),
      row(4, "Visual Group Theory", { [status]: o("doing"), [topic]: [o("alg")], [pages]: 297, [due]: day(1) }),
      row(5, "Why $\\sqrt{2}$ is irrational", { [status]: o("todo"), [topic]: [o("num")], [pages]: 12, [due]: day(1), [link]: "https://example.org/root-two" }),
      row(6, "Abstract Algebra", { [status]: o("todo"), [topic]: [o("alg")], [pages]: 932 }),
    ],
    rev: 1,
    createdAt: at,
    updatedAt: at,
  };
}
export const listNote = { id: "note_ReadingPage1", title: "Reading list", text: "---\nicon: 📚\nwide: true\n---\n\n![[db_ReadingList1]]\n", createdAt: at, updatedAt: at, rev: 1, versions: [] };
export const rowNote = { id: rowId(1), title: "A Friendly Introduction to Number Theory", text: "Chapter 7 proves that every number has **one** factorisation.\n\n- [x] Chapters 1 to 6\n- [ ] Chapter 7\n\n$$\nn = p_1^{a_1} \\cdots p_k^{a_k}\n$$\n", createdAt: at, updatedAt: at, rev: 1, versions: [], database: "db_ReadingList1" };
