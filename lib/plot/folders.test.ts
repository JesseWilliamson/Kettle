import { expect, test } from "vitest";
import { asDrawn, insert, listed, moved, step, tidy } from "./folders";
import { maths, type Row } from "./state";

/** "a F( b c ) d": rows, and folders with what is in them. */
function rows(text: string): Row[] {
  let folder: string | undefined;
  return text.split(" ").flatMap((id): Row[] => {
    if (id === ")") return (folder = undefined), [];
    if (!id.endsWith("(")) return [{ ...maths("y=1"), id, ...(folder ? { in: folder } : {}) }];
    folder = id.slice(0, -1);
    return [{ id: folder, kind: "folder", text: "" }];
  });
}
function said(all: readonly Row[]) {
  let folder: string | undefined;
  const out: string[] = [];
  for (const r of all) {
    if (folder && r.in !== folder) out.push(")"), (folder = undefined);
    if (r.kind === "folder") folder = r.id;
    out.push(r.kind === "folder" ? r.id + "(" : r.id);
  }
  return [...out, ...(folder ? [")"] : [])].join(" ");
}
const one = (id: string): Row => ({ ...maths(""), id });
const folder = (id: string): Row => ({ id, kind: "folder", text: "" });

test("new rows go where the one before them is", () => {
  const all = rows("a F( b c ) d");
  expect(said(insert(all, [one("n")], "b"))).toBe("a F( b n c ) d");
  expect(said(insert(all, [one("n")], "F"))).toBe("a F( n b c ) d");
  expect(said(insert(all, [one("n")], "c"))).toBe("a F( b c n ) d");
  expect(said(insert(rows("F( b )"), [one("n")]))).toBe("F( b ) n");
  expect(said(insert(all, [folder("G")], "b"))).toBe("a F( b c ) G( ) d");
  const closed = all.map((r) => (r.kind === "folder" ? { ...r, closed: true } : r));
  expect(said(insert(closed, [one("n")], "F"))).toBe("a F( b c ) n d");
  expect(listed(closed).map((r) => r.id)).toEqual(["a", "F", "d"]);
});

test("a row is moved into a folder and out, and a folder with all in it", () => {
  const all = rows("a F( b c ) d G( e )");
  expect(said(moved(all, "a", { before: "c", folder: "F" }))).toBe("F( b a c ) d G( e )");
  expect(said(moved(all, "a", { folder: "F" }))).toBe("F( b c a ) d G( e )");
  expect(said(moved(all, "b", { before: "d" }))).toBe("a F( c ) b d G( e )");
  expect(said(moved(all, "F", {}))).toBe("a d G( e ) F( b c )");
  expect(said(moved(all, "G", { before: "c" }))).toBe("a F( b c ) G( e ) d");
  expect(said(moved(all, "F", { before: "b" }))).toBe(said(all));
});

test("step by step a row goes through every folder on its way, down and up again", () => {
  const start = rows("a F( b ) G( ) d");
  const walk = (all: Row[], id: string, by: 1 | -1) => {
    const seen = [said(all)];
    for (let to = step(all, id, by); to && seen.length < 20; to = step(all, id, by)) seen.push(said((all = moved(all, id, to))));
    return { all, seen };
  };
  const down = walk(start, "a", 1);
  expect(down.seen).toEqual(["a F( b ) G( ) d", "F( a b ) G( ) d", "F( b a ) G( ) d", "F( b ) a G( ) d", "F( b ) G( a ) d", "F( b ) G( ) a d", "F( b ) G( ) d a"]);
  expect(walk(down.all, "a", -1).seen).toEqual([...down.seen].reverse());
  expect(walk(start, "F", 1).seen).toEqual(["a F( b ) G( ) d", "a G( ) F( b ) d", "a G( ) d F( b )"]);
});

test("what is in a hidden folder is hidden, and strays are in none", () => {
  const all = rows("a F( b ) c").map((r) => (r.kind === "folder" ? { ...r, hidden: true } : r));
  expect(asDrawn(all).map((r) => r.kind === "maths" && !!r.hidden)).toEqual([false, false, true, false]);
  expect(asDrawn(all)).toBe(asDrawn(all));
  expect(said(tidy([{ ...one("x"), in: "F" }, ...all, { ...one("y"), in: "F" }]))).toBe("x a F( b ) c y");
});
