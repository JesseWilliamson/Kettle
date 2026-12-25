# Learning pathways

A broad topic ("trigonometry") becomes a small directed graph of pieces that the
teacher and the user work through. A narrow or factual request gets none.

Status: the modules here and the components in `ui/app/pathway/` are complete
but nothing calls them yet. "Wiring" lists what is left.

## Files

| File | What it holds |
| --- | --- |
| `types.ts` | Stored, public and evidence shapes, shared with the app |
| `model.ts` | Validation, state rules, what comes next, the text Claude sees. Pure |
| `store.ts` | `createPathways({ chats, graph, evidence })`: tools, marks, jumps, questions |
| `tools.ts` | Tool schemas, `withPathway(tool)`, `PATHWAY_PROMPT`. Constant |
| `mermaid.ts` | The map as Mermaid source |
| `invalid.ts` | The error for a refused change |

None of them knows about a framework, S3 or the model API.

## Data

`chat.pathway = { topic, pieces, current }`, inside the chat's document. The
chat's compare-and-swap covers it, and deleting the chat deletes it.

A piece has a permanent slug `id`, a `title`, a one-line `goal`, `needs` (ids),
a `state`, and maybe a `mark`, `because`, `propositions` and `partOf`. `from` and
`spent` are bookkeeping and never leave the server. Pieces are kept in an order
where each follows what it needs.

Limits are in `LIMITS`: 3 to 12 pieces to start, 24 at most. Cycles, unknown or
repeated ids, and repeated titles are refused with a message Claude can act on.
A prerequisite already implied by another is dropped.

## States

- **Not started**, **started**, and **working on it** (the current piece).
- **Shown** needs both keys. The teacher judges that the goal is met and says why
  in a line the user can read. The server accepts it only if the latest answer to
  a question about that piece could show understanding under the graph's rule: not
  "I don't know", not a wrong pick, not an unsure pick without reasoning.
- A reopened piece needs a new answer.
- At the start a piece may be shown already, from a proposition that came from a
  chat (one from a document isn't evidence) or from the opening question. One
  answer shows one piece.
- **You said you know this** and **skipped** are the user's word, kept apart from
  shown. Both let later pieces open. Skipped pieces leave the total.

A `shown` claim inside a question call that has no evidence is dropped quietly,
because the question has already streamed. In `update_pathway` it is an error.

## Tools and context

`start_pathway` and `update_pathway` are strict. The question tools gain optional
`piece` and `shown` through `withPathway`; a tagged question moves the map. The
schemas and prompt are the same for every chat so that caching holds. The
pathway itself goes in the turn's context, whole each time, because earlier
tool calls are not replayed.

A changed pathway is sent as `{ type: "pathway", pathway, map? }`. `map` is a short
line ("Mapped out Trigonometry"), present only when the shape changed; it is also
stored on the reply as `reply.map`.

## In the app

- `PathwayStrip`: always under the chat header. Opens the map, or starts the next
  piece when none is current.
- `PathwayMap still`: the one live map in the conversation, on the latest message
  with `map`. Earlier ones become a `PathwayNote`.
- `PathwayPanel`: the full map or list with the chosen piece. The caller puts it
  in a side panel, or in a dialog on narrow screens.
- `PieceList`: the same information as text, shown while Mermaid loads or if it
  can't.

Mermaid is imported when a map is first drawn and only lays the pieces out. We
write its source; Claude never does. Ids become `p0`, `p1`…, and every character
of a title except letters, marks, digits and spaces is written as a character
code. `securityLevel` is strict. States are attributes on the drawing, styled by
`pathway.css`, so progress never redraws or moves the map.

A jump is sent as a visible message with the piece's id beside it. The teacher
mentions missing prerequisites once and doesn't block.

## Wiring

1. Dependency: `mermaid` 13 (MIT). Then delete `ui/app/pathway/mermaid.d.ts`.
2. `evidence(messages)`: the chat's answered questions as `{ question, piece,
   counts }`, where `counts` is the graph's own `mayShow` rule. Share that rule,
   don't copy it. Typed and open answers count; the teacher judges them.
3. Chat turn: append `PATHWAY_PROMPT`, map the question tools through
   `withPathway`, add `tools`, put `arrive()`'s text in the context, call
   `asked()` before a question is sent, store its `piece` on the message and
   replay it in the question's input.
4. Routes: mark a piece (`mark()`; `Invalid` is a 400), `publicPathway` when a chat
   is read, `pathwaySummary` in the chat list.
5. Client: the `pathway` event, `jump` on a sent message (kept on retry), marks,
   `map` and `piece` on messages, the strip, panel and inline map, "3 of 8" in the
   chat list.
6. Swap the buttons and the narrow dialog for the shared components.

## Learnharness

The idea follows [learnharness](https://github.com/amosblomqvist/learnharness)
(AGPL-3.0). We worked from our own notes on how it behaves; no code, prompts,
copy or assets were taken.

Followed: measure before mapping; the smallest prerequisite graph back from the
goal; permanent slugs; landmarks rather than chapters; questions that move the
map; a map that is revised as evidence comes in; one checked step at a time; a
live map always in reach.

Different:

| Learnharness | Here | Why |
| --- | --- | --- |
| The model writes Mermaid | Checked data, we write Mermaid | Safe, and always valid |
| Several probe questions | One, then the map | The user sees it early |
| Waits for approval of the plan | Starts teaching at once | They can jump or mark pieces instead |
| Pieces are visited, never finished | Shown is earned | Honest progress |
| No size ceiling | 3 to 12, splittable | Readable on a phone |
| Frozen copies in the transcript | One live map | Old copies don't compete |
