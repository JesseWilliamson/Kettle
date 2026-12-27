# Notes

One kind of note, whether it was written here or imported. The page is its title,
its tags and its text, in an editor that works like Notion's. The stored text is
Markdown in Obsidian's flavour, because the reader, the fact checker, the teacher
and the search all work on it.

## Rules

1. Opening a note changes nothing. Changing a block leaves the characters of every
   other block as they were. Otherwise people lose something, and unchanged
   passages are read again for money.
2. Whatever the editor doesn't know stays in the text and shows as text.
3. Raw HTML never runs. Links are http, https or mailto. Our server fetches no
   address that a note names. Nothing from another site loads unless the person
   put it there, and then only in a frame on the interactive pages' own domain.
4. Folding, widths of the window and the like aren't content: they stay on the
   device and never change the text.

## The text

A line break is a line break; a blank line starts a new block; each further blank
line is an empty block.

| What | How it is written |
| --- | --- |
| Properties | YAML between `---` at the top. `tags`, `icon` (an emoji) and `wide: true` are used; everything else is kept as it is and listed in the panel |
| Headings | `#` to `######`, also underlined ones |
| Lists | `-`, `1.`, `- [ ]`, `- [x]`, nested by indenting |
| Toggle | `> [!toggle]- Title`, the content quoted below it. `<details>` is read too |
| Quote, callout | `> text`, `> [!tip] Title` |
| Columns | `> [!columns]`, in it `> > [!column]` or `> > [!column\|40]` (percent) |
| Code | Fences with a language |
| Formulas | `$…$` in a line, `$$ … $$` as a block |
| Table | GitHub's, `<br>` for a line break in a cell |
| Rule, contents | `---`, `[TOC]` |
| Footnotes | `[^1]` and `[^1]: text` |
| Styles | `**bold**`, `*italic*`, `~~strike~~`, `` `code` ``, `==highlight==`, `<u>`, `<sub>`, `<sup>`, `<kbd>`, `<mark class="yellow">`, `<span class="red">` |
| Tags | `#tag`, `#area/topic`, or in the properties |
| Links | `[words](https://…)`, `[[Note]]`, `[[Note#Heading]]`, `[[Note\|words]]`, `[[note_…\|Note]]` where the name isn't clear, `[[2026-12-27]]` for a date, `[[n_…]]` for a proposition, `[[c_…\|Chat]]` |
| Picture | `![[pic_….png\|caption\|320]]` on a line of its own (width in pixels) |
| Drawing | `![[draw_…\|caption\|320]]` |
| Note, piece of the graph, chat | `![[Note]]`, `![[Note#Heading]]`, `![[n_…]]`, `![[c_…]]` |
| Database | `![[db_…]]` |
| Diagram, page, sketch from a chat | `![[c_…/d_…]]`, `![[c_…/i_…]]`, `![[c_…/s_…]]` |
| Another site | `![title](https://…)` in a frame, `[title](https://… "card")` as a card |
| Page of a PDF | `<!-- page 12 -->` |

## From text to editor and back (`lib/editor`)

- `blocks.ts` cuts the text into blocks, line by line. Each block knows its exact
  characters, the gap before it, and for every line what its container put in front.
- `inline.ts` reads what is inside a line with `marked`, which the chat uses too.
- `schema.ts` is ProseMirror's schema. A list is a row of `item` blocks, each with
  its own content, so that one can be dragged or turned into something else alone.
- `text.ts` joins them. Every block carries a number, `src`, that leads to its
  characters. Writing the text out, a block that is still equal to what was read
  gives back those characters. Any other is written anew and read again at once: if
  it doesn't come out the same, more of it is escaped.

ProseMirror's own modules are used and not Tiptap: its Markdown part (a beta) drops
comments and writes every block anew, its drag handle needs the packages for
collaboration, and what was left would only have been a wrapper.

## The editor (`components/notes/editor`)

It is loaded when the first note opens. `engine.ts` holds ProseMirror for one
note: a moment after a change it writes the text out and hands it to
`lib/notes.ts`, which keeps a draft, saves, and settles conflicts. The text there
stays the truth, and `sync` shows it when somebody else changed it.

| Where | What |
| --- | --- |
| `lib/editor/commands.ts`, `selection.ts` | What keys and menus do, and the selection of whole blocks |
| `lib/editor/rules.ts`, `suggest.ts` | Markdown as it is typed; what `/`, `[[`, `@`, `#` and `:` ask for |
| `lib/editor/clipboard.ts` | Copying (Markdown and rich text) and pasting |
| `lib/editor/marks.ts`, `folds.ts` | Hints, tags and disputed claims in the text; what is folded |
| `items.tsx` | What `/` offers. A new block is a line there, a node in `schema.ts`, its text in `text.ts` and its look in `views.ts` or `embeds.tsx` |
| `overlays.tsx`, `gutter.tsx`, `table-tools.tsx`, `bar.tsx` | Menus, the handle, the tools of a table, the bar of a phone |
| `embeds.tsx`, `inserts.tsx` | What is made with React inside the text, and choosing it |

- **Other sites**: the app's own policy allows none. A video or page is shown by
  `/embed.html` on the interactive pages' domain
  (`lib/server/interactive/embed.ts`), which reads the address from after the `#`
  and puts it in a sandboxed frame. It opens by itself only on the device where it
  was put in or allowed; elsewhere, as in an imported file, it is a card with
  "Show".
- **Pictures** are drawn anew in the browser before they are sent, which makes them
  small and drops where they were taken. SVG from outside is refused.
- **Long notes**: from 250 blocks on, only what is near the window is laid out
  (`data-long` in `editor.css`).

## Storage (`lib/server/notes.ts`)

A note is one JSON document, whichever way it came. `note_…` was written here;
`src_…` was imported, and its id is made from its path, so addresses and what the
graph links to it (`src:<id>`) stay. `file` says where it came from.

- **Versions**: how a note was is kept before the first change here, then at most
  every 10 minutes, and always when a file replaces it or a save says `keep`. All
  of the last day stay, then one a day, at most 60, with the oldest. Going back to
  one is a save of its text with `keep`.
- **Importing again** replaces the text and keeps the title. When the note was
  edited here (its text isn't the one in `file.hash`), the server answers 409 with
  `edited` until it is told to `replace` it.
- **The index** has for each note its icon, tags, links, other names and files, so
  tags, "linked from" and the end of a picture need no other read. `noteAt` and
  `linkedFrom` in `lib/schema/notes.ts` follow links.
- **Renaming a tag** (`note-tags.ts`) changes the text of every note with it, and
  tells what has been read and checked the new words, so nobody reads them again.
- **Pictures** (`pictures.ts`): PNG, JPEG, WebP or GIF by their first bytes, 3.5 MB
  each, 2 GB in all, private to the account. The page chooses the id; what is
  stored under one never changes. They go when the last note that has or had them
  is deleted. A drawing is a picture with what the whiteboard needs to go on.

## Databases (`lib/database`, `components/database`)

A database is one JSON document (`lib/schema/database.ts`): properties, views and
rows with their values. A note shows it by `![[db_…]]`, and several notes can. A
page that is all database is a note with nothing else in it, so its address, icon,
tags and place in the Library are a note's, and its title is the database's name.
A database goes when the last note that has it is deleted, and its rows with it.

- **A row is a note**: its id is a note's id. There is a document for it only once
  it has text. Its title is the database's; the server puts it into the note
  without a new `rev`, so whoever writes there isn't disturbed. The Library lists
  such notes only when one looks for a name.
- **Changes** are small ("set this value of that row") and go in batches, with an
  id each. `change.ts` applies them, in the browser at once and on the server with
  compare-and-swap, so what two devices do at the same time all counts. For the
  same value of the same row the later one counts. A batch that arrives twice
  counts once. A row or property that was removed on one device and changed on
  another comes back.
- **In the browser** (`lib/databases.ts`) one sees the server's version with the
  changes on top that it hasn't heard of. These stay in the browser's storage
  until it has, so closing the page or losing the connection loses nothing. A row's
  first text waits until the server knows the row.
- **Another kind of property** is a new property with what the old values become.
  The old one is kept with what was removed, and Undo brings it back as it was.
- **Views** keep their filters, order, grouping, shown properties and widths. Which
  one is chosen stays on the device.
- **CSV and tables** (`csv.ts`): the first row names the properties, whose kinds are
  guessed from the cells. A cell that begins like a formula is written with a `'`
  in front, because a spreadsheet would run it.
- The graph reads the text of rows as that of any note, and not their values. The
  teacher reads a database as a Markdown table, and with a row its properties.

At most 5,000 rows, 60 properties and 30 views, 4 MB in all.

## Files from before (`lib/server/move-files.ts`)

Imported files had a record in `graph.json`, their text under `sources/`, and what
was read and checked was known by parts of up to 48,000 characters. They become
notes the first time an account's notes are used, in this order: what has been
read, what has been checked, the notes and their index, and last `graph.json`,
where the propositions are tied to passages and the old record goes. Every step can
run again, so it may stop anywhere. Nobody is asked anything.

- What was known of a part is told of the passages in it. A claim goes to the
  passage with its words. A proposition goes to a passage only when that is
  known: a claim quoted from it made the proposition, or the part had no other
  passage. Any other stays with the note as a whole, and goes only when the note
  does, so that editing a passage never loses what may stand elsewhere.
- Passages that were never read or checked are marked as left, so that an edit
  doesn't read the whole file.
- A file that is being read waits, and is listed as it was. A worker of this
  version, or a change by the person, moves it at once; while an old worker runs,
  a change is refused with 503 and the page tries again.
- Properties used to be read as words of written notes. Their passages are renamed
  the same way.
- The old text stays under `sources/` until the note is deleted.
