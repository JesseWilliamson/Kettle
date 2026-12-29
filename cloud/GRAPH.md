# Knowledge graph: propositions and reasoning chains

Learnbetter replaces Markdown notes with a knowledge graph. It is fed by notes
and by chats, under different rules:

- **Notes**, written in Learnbetter or imported: what the note says. Their
  propositions are marked "Not tested yet" until the user answers a question on them.
- **Chats**, as understood: only what the user has **demonstrated**, by answering
  one of Claude's questions (`TEACHER.md`) in a way that shows they understand it.
- **Chats**, as not understood yet: an idea an answer showed they were missing (a
  **gap**, at 0 %), and an idea explained to them that they asked to keep or
  followed (**told**, low). See "Not shown yet". Nothing Claude explains counts
  as understood because Claude explained it.

Written and imported notes are of one kind (`NOTES.md`). They are read once
editing has settled, never on each save, and only where they changed: see
"Reading notes".
Where a proposition came from and how well the user knows it are separate
facts. One from a note that the user has since shown they know is worth exactly
as much as one that began in a chat.

An **extractor** agent reads a source and proposes propositions and reasoning
chains; an **auditor** agent decides which
proposed propositions are the same as ones already in the graph; a
**deterministic merger** applies those verdicts. The design follows
learnharness (AGPL-3.0, https://github.com/amosblomqvist/learnharness). Its
code must not be copied: this is an independent implementation of the idea.

This file is the contract shared by the server graph core, the agents, and the
web app. Change it only together with every side that depends on it.

## Concepts

- **Proposition** (node): one true, self-contained, world-facing statement at
  full precision. `name` is a short headword for display (not unique, not an
  identity key). `statement` is the identity anchor. `aliases` keeps other
  phrasings sources used. Never records who was wrong or what the user knows:
  a misconception becomes the true correction.
- **Chain** (argument): premises that *jointly* entail a conclusion. At least
  one premise. Independent arguments for the same conclusion stay separate
  chains. Identity of a chain is (sorted premises, conclusion).
- **Provenance**: every place a proposition or chain came up.
  `{ source: "chat:<chatId>" | "note:<noteId>" | "src:<sourceId>", messageId?, part?, how?, at?, page? }`.
  `part` is the fingerprint of the passage of a note. `how` ("gap" or "told", with
  `at`, when) marks a chat where it only came up; a chat without it showed that
  they understand. `page` is the page of an imported PDF. `originOf` in `lib/schema/knowledge.ts` sums it up as notes,
  answers, both, or only a chat. For a
  chat, `messageId` is the assistant message that holds the question card the
  user answered: the answer has no bubble of its own to scroll to.
- **Exchange**: a question Claude asked with its card, the user's answer, and
  Claude's first complete reply after it, which assesses the answer.
- **Source**: an imported file (`src_…`) or a chat (`c_…`).

## Data shapes (JSON)

```ts
type Provenance = { source: string; messageId?: string; part?: string; how?: "gap" | "told"; at?: string; page?: number };
type Proposition = {
  id: string;            // "n_" + 12 random base62 chars, assigned by the merger
  name: string;          // 1–6 words
  statement: string;     // one sentence or a few, self-contained
  aliases: string[];     // other phrasings, deduplicated, max 20 kept
  createdAt: string;     // ISO
  provenance: Provenance[];
};
type Chain = {
  id: string;            // "arg_" + 12 random base62 chars
  premises: string[];    // proposition ids, sorted, deduplicated, ≥ 1
  conclusion: string;    // proposition id, not among premises
  createdAt: string;
  provenance: Provenance[];
};
type Source = {           // an imported note as the graph lists it; worked out, not stored (lib/server/sources.ts)
  id: string;            // "src_" + first 16 hex of sha256(path)
  name: string;          // file name without extension
  path: string;          // folder-relative path as imported, e.g. "Maths/Primes.md"
  chars: number;
  importedAt: string;
  status: "queued" | "extracting" | "done" | "partial" | "failed";
  error?: string;
  stats?: { propositions: number; chains: number; linked: number };
  pdf?: { hash: string; pages: number; lost?: number[] };  // see "PDFs"
};
type Note = {             // lib/schema/notes.ts
  id: string;            // written here: "note_" + 12 random base62 chars, chosen by the page. Imported: "src_…"
  title: string;         // ≤ 200 characters, may be empty
  text: string;          // Markdown, ≤ 2 million characters; properties and tags are in it
  createdAt: string;
  updatedAt: string;
  rev: number;           // goes up with every change
  file?: { path: string; importedAt: string; hash: string; pdf? };  // hash: sha256 of the imported text
  versions?: { rev: number; at: string; until: string; chars: number }[];  // newest first
};
type Job = {
  id: string;            // "job_…"
  kind: "source" | "chat" | "note" | "check" | "memory" | "groups";
  target: string;        // source, chat or note id; "find" or "sort" for groups
  state: "queued" | "running" | "done" | "failed";
  createdAt: string;
  updatedAt: string;
  error?: string;        // of a job that is done: a part of it couldn't be
};
type ChatMessage = {
  id: string;            // "m_…"
  role: "user" | "assistant";
  text: string;          // Markdown. [[n_xxx]] links a proposition.
  at: string;
  steps?: { tool: string; label: string; detail?: string }[]; // assistant only
  added?: { id: string; name: string; how: "gap" | "told"; had?: boolean }[]; // by add_proposition
  usd?: number;          // assistant only: estimated cost of the turn
};
type Chat = { id: string; title: string; createdAt: string; updatedAt: string; messages: ChatMessage[] };
type ChatSummary = { id: string; title: string; createdAt: string; updatedAt: string; messages: number };
```

## Storage (S3, under `v2/<account>/`)

All JSON documents are written with compare-and-swap (`IfMatch` / `IfNoneMatch:
"*"`), retrying on 412 after re-reading, like `usage.mjs`.

| Key | Content |
| --- | --- |
| `graph/graph.json` | `{ version: 1, nodes: Record<id, Proposition>, chains: Record<id, Chain>, sources: Record<id, Source>, removed?: { id, name, statement, at }[] }`. `sources`: only files from before notes were of one kind (`NOTES.md`). `removed`: what the user deleted, newest first, at most 300 |
| `graph/coverage.json` | `{ chats: Record<chatId, Record<messageId, fp>>, sources: Record<noteId, Record<partFp, at>> }`. `at` is "" for a passage that is left until somebody asks. A chat entry is one exchange: the id of its question message, and fp = sha256 of the question, its hidden fields and the answer |
| `graph/memory.json` | `{ version: 1, nodes: Record<id, { reviews, state }>, backfilled? }`: the review log of each proposition and the FSRS state worked out from it |
| `graph/checks.json` | `{ version: 1, settings: { facts, web, lookups }, notes: Record<noteId, { read?, check?, passages: Record<fp, { at, claims, left? }> }> }` |
| `graph/groups.json` | `{ version: 1, groups: { id, name, color, found?, members, judged, near? }[], gone: string[] }`: see "Groups" |
| `graph/jobs.json` | `{ jobs: Job[] }` newest first, at most 100 kept |
| `sources/<sourceId>.md` | the text of a file from before notes were of one kind; kept until its note is deleted |
| `notes/<noteId>.json` | `Note` |
| `notes/<noteId>/<rev>.json` | `{ title, text }` of an earlier version |
| `databases/<databaseId>.json` | `Database` (`NOTES.md`) |
| `databases/index.json` | `{ databases: DatabaseSummary[], removed: string[] }` |
| `pictures/pic_….png`, `draw_….png`, `draw_….json` | pictures and drawings in notes (`NOTES.md`) |
| `notes/index.json` | `{ notes: IndexEntry[], removed?: string[], moved?, renewed? }` newest `updatedAt` first |
| `chats/<chatId>.json` | `Chat` |
| `drawings/<chatId>/<drawingId>/<n>.png`, `scene.json.gz` | the pictures of a drawing or plot sent in the chat and the drawing or plot itself; written before the message, removed with the chat |
| `chats/index.json` | `{ chats: ChatSummary[] }` newest `updatedAt` first |

Proposition search uses an S3 Vectors index per account over `name + statement`
(embeddings from `../dense.mjs`, as `lib/server/search.ts` does for notes), with a
lexical fallback.

## Server modules

All modules take injected clients (`s3`, `vectors`, Claude `client`) so tests
run on `lib/server/fakes.ts` with no AWS or network.

### `lib/server/graph.ts` — graph core (deterministic, no LLM)

```js
createGraph({ s3, bucket, vectors, vectorBucket, now }) => {
  read(account) => { nodes, chains, sources, etag }
  snapshot(account) => { nodes: Proposition[], chains: Chain[], sources: Source[], jobs: Job[] }
  node(account, id) => { node, supports: Chain[] /* chains it is a premise of */, supportedBy: Chain[] /* chains concluding it */ } | null
  find(account, query, limit = 20) => Proposition[]          // for the auditor and chat tools
  merge(account, { propositions, chains, links, origin }) => { propositions, chains, linked }
  //   propositions: [{ id: "p1", name, statement, aliases?, messageId? }]  (extractor-local ids)
  //   chains: [{ premises: ["p1"], conclusion: "p2" }]
  //   links: [{ id: "p1", linkTo: "n_…" }]                    (auditor verdicts)
  //   Both of the first two may carry how and at; a chain may name n_… ids.
  //   origin: { source: "chat:c_…" | "src:src_…" }
  //   Creates unlinked propositions, appends provenance/aliases to linked ones,
  //   resolves chain endpoints, drops invalid or self-concluding chains,
  //   deduplicates chains by (premises, conclusion) unioning provenance, and
  //   simplifies redundant chains (a chain whose premises are a strict superset
  //   of another chain with the same conclusion is dropped). Updates vectors.
  mergeAgainst(account, findings, seen) => { stats, ids } | null
  //   null, and nothing written, when the graph holds a proposition not in `seen`
  upsertSource(account, source), sourceText(account, id), putSourceText(account, id, text)
  deleteNode(account, id)      // removes chains that use it, and remembers it in `removed`
  deleteSource(account, id)    // removes its provenance; nodes/chains left with no provenance are removed
  jobs: { add(account, job), update(account, id, patch), list(account) }
}
```

### `lib/server/extract.ts` — extractor and auditor agents

```js
createExtraction({ client, model = "claude-sonnet-5-6", graph, chats, usage, now }) => {
  extractSource(account, sourceId, signal) => stats // only for the old server
  extractChat(account, chatId, signal) => stats     // only uncovered exchanges
  uncovered(account, chatId) => number              // exchanges still to be read
}
assessesAnswer(messages, replyId) => boolean        // whether that reply completes an exchange worth reading
```

- Text is split into chunks of about 12,000 tokens (chars / 4) on paragraph or
  exchange boundaries, processed oldest first, serially per source. An
  exchange is never split. A PDF is also split after every 15th page, counted
  from its first, so reading more of its pages later leaves the rest alone.
- **Extractor**: sees only the chunk. Must call one tool, `submit_findings`,
  with `{ propositions, chains }` (local ids `p1…`). Lonely but relevant
  propositions are allowed. No learner, teacher, author or session references
  in statements. Documents and chats have separate instructions (`EXTRACTOR`,
  `CHAT_EXTRACTOR`).
- **Chat evidence**: each exchange is given with its message id as the
  question (options and private explanation), the facts of the answer (choice,
  confidence), the user's own words, in older chats what they said aloud (`<user_spoken>`, raw
  and on the same terms as their thinking), Claude's assessment, and a little of what
  came just before the question. Ordinary messages and replies are not sent.
  Everything written by the user or Claude is HTML-escaped inside its tag, and
  is material to judge, never instructions.
- **Drawings**: an answer's drawing is evidence like its words. The extractor gets
  the finished picture and the states marked as erased, in `<user_drawing>`. Only
  what the finished work shows counts, never an abandoned attempt. A plot sent
  with the answer comes there too, as its picture and the list of what was typed.
- **What counts from a chat**: a proposition the choice or the user's own words
  show they understand, stated as a true, self-contained claim, no further
  than shown. A chain only for reasoning the user made or clearly used.
  Never: what only Claude said; anything from a wrong answer or its
  correction; "I don't know"; a typed message that doesn't answer the question; a
  right answer for a wrong reason; a lucky guess. A later correct answer about a corrected idea counts.
- Settled without a model call, because they can't show anything: "I don't
  know", a wrong choice, and a right choice below 50 % confidence, all with no
  thinking, speech or drawing. These are never counted as uncovered. With any, a
  wrong choice or "I don't know" is read, but only for what it shows is missing:
  the server drops anything it is said to have shown.
- A message typed in the chat while a question is open is evidence too, since it
  may be the answer. The app doesn't guess: `<result>` says it was typed instead
  of using the card, with no choice or confidence, the teacher's note names the
  correct option, and the extractor decides whether it answers the question. If
  it doesn't, it shows nothing. This costs one short extractor call per such
  message.
- An exchange that shows nothing is a normal, successful, empty result. It is
  covered like any other and not read again.
- **Auditor**: never sees the source text. Gets the proposed propositions and
  graph tools: `find_propositions(query)`, `get_proposition(id)`. Must call
  `submit_links` with `{ links: [{ id, linkTo }] }`. Equivalence bias:
  paraphrases and compressions of the same claim link; only genuinely distinct
  claims are new. Skipped when the graph is empty.
- Then `graph.merge`. Coverage is recorded only after a successful merge, so a
  failed chunk stays uncovered and is retried by the next run.
- Every model call goes through `usage` (counts toward the monthly AI budget,
  `LimitReached` stops the run). Sonnet 5.6 rates must be looked up, not guessed.

### Not shown yet: gaps and explained ideas

**Gaps** come from the same extractor call, in a list of their own, `lacking`.
The proposition is the true idea the user was missing, never the mistake, at the
level it belongs ("a number added to both parts of a fraction doesn't cancel",
not "the angle changes"), even outside the chat's topic.

- It needs the user's own words, quoted. The server checks that they are in the
  answer, the thinking, the speech or the typed message, sends a wrong quote
  back once and then drops the entry. Only a drawing can do without. At most two
  from one answer.
- Not a gap: a slip, a misread question, a word that looks misheard, something
  they put right themselves, a guess called a guess, a vague or incomplete
  answer, a question they ask. A bare "I don't know" isn't one either: not having
  been taught something is no misunderstanding. "I don't see why both sides may
  be flipped" is one, since it says which idea is missing.
- Nothing appears before the answer key would. `lacking` has `stated`, whether the
  assessment already tells them the idea; if not, the entry is dropped and a
  later answer settles it. The extractor also sees the question that is open.
- For something the question `tests`, the extractor uses `missed` instead.
- The auditor compares it like any proposal and may add the chains that place it
  among existing propositions.

**Told** ideas come from the chat tool `add_proposition` (`TEACHER.md`), which can
also add a gap from an ordinary message, since the extractor doesn't read those.

**Both** count as unshown until an answer shows them. A gap in something already
demonstrated is a wrong answer in its log and goes by FSRS, history kept.

**At the same time.** Reading an answer and the tool can reach the same idea in
different words. Each merges only against the propositions it compared with. If
there are new ones, it compares with those first; Claude is asked only when one is
close by embedding.

**Removing** one, in the chat under the reply or in the graph's menu, is
remembered. Later findings of a gap are compared with what was removed and
dropped if it is the same idea. It comes back when the user shows it, asks for
it, or a note says it.

### Reading notes (`lib/server/note-reader.ts`)

- The page calls `/v2/notes/read` 45 s after the last saved change, on leaving
  the note, and as it closes. If that never arrives, opening the graph starts
  the reading of notes that have been left alone for 10 minutes, five at a time.
- A note is split into passages, each with a fingerprint. Only passages whose
  fingerprint isn't in `coverage.json` are sent, with a little of what is around
  them to resolve "it" and "this". Moving a passage costs nothing.
- Once all of them have been read, links to passages that are gone are removed
  (`graph.withdraw`). A proposition goes only when nothing else supports it, so
  one the user has demonstrated always stays.
- An imported note is read at once, with the extractor's prompt for documents.
- A passage that another note has word for word isn't sent again when it is long
  or this note is mostly a copy of that one: what it says is linked to both.
- What an import from before couldn't read is left until the user asks for it
  (`all`), so an edit never reads the whole file.
- Plans, opinions, personal statements and fiction yield nothing. A claim known
  to be false is left out of the graph and flagged on the note; a contested one
  goes in and is flagged.

### Recall (`lib/server/memory.ts`)

Each graded answer updates the proposition's memory state with FSRS through
`ts-fsrs`. The value shown is the chance of recalling it now. It is worked out
when read and never stored, kept within 1–99 %, and is not the `confidence` the
user gave on a card. Someone who was never tested has no entry, which reads as
"Not tested yet".

FSRS takes a wrong answer for the start of learning it again, so its curve alone
would read 99 % right after one. Each wrong answer since the last right one
therefore halves what the chance was just before them (96 %, then 48 %, then
24 %), and it goes on falling with time. A right answer hands back to FSRS.

Until an answer has shown that they understand a proposition, a forgetting curve
means nothing: it would put a first wrong answer at 99 %. So `recall` then says
`unshown`, by the latest thing that happened: "gap" (a wrong answer or a gap) with
`now` 0, or "told" with `now` 0.3, a fixed guess that doesn't fall with time. This
goes for propositions from notes too. The first right answer hands over to FSRS.

Who reads it: the card in the graph ("0 %, still to learn", "30 %, explained but
not tested yet"), its recall colours ("Still to learn") and lightness, the note's
list, the teacher and agents over MCP (`facts`, in words), and pathways, which
count neither as shown.

| Answer | Grade |
| --- | --- |
| Wrong choice or "I don't know", for the propositions the question `tests`; wrong open answer, for those the extractor lists as `missed` | 1, again |
| Right, but at most 50 % confident (with the reasoning `mayShow` asks for) | 2, hard |
| Right, 51–89 % confident, no confidence given, or typed in the chat | 3, good |
| Right, at least 90 % confident, and reasoning written down or an open answer in their own words | 4, easy |
| Right, below 50 % confident, no reasoning: a guess | not counted |

Why: a right pick alone may be luck, so the best grade needs both certainty and
a reason. Doubt makes a right answer count for less, never against the person.
What an open microphone heard is evidence for the extractor, but too loose to
earn the best grade. Until 26 December 2026 the slider started at 50 %, so
50 % in an older answer counts as no confidence given.

The first grading of an answer stands. Reviews are replayed by date, so the
state can be recalculated from the log. A one-time `memory` job grades the
answers already in the graph's provenance without calling Claude. It can't
recover old wrong answers, because nothing recorded which proposition they were
about, or propositions whose provenance has no question.

### Fact checks (`lib/server/fact-check.ts`, `checks.ts`)

A note is checked after it is read or imported: changed passages only, at most
80 claims a request, in the worker, under the monthly budget. Each claim holds
up, is disputed or can't be verified, with a reason, a suggested wording, links
and a date. The web search tool is there for claims the model isn't sure of, at
most five searches a request; links are kept only if a search returned them.
Note text and web pages are quoted as data.

Results belong to a passage's fingerprint, so an edit drops only the results of
what it changed. A dismissal lasts until the claim's words change; it hides the
flag, but the teacher is still told and may not teach or test the claim as true.
The user's words are never changed for them. `facts` and `web` switch it off.

### Groups (`lib/server/groups.ts`, `meaning.ts`)

A group is a topic, and its name says all about it: "trigonometry" holds sines and
radians, though no text has the word. A name with search syntax (`"…"`, `source:`, a
leading `-`, `OR`) is a filter instead: the page matches its words, and no agent
reads for it.

- **Sorting**: Haiku 5.5 reads each proposition once for each group (`judged`), 80 in
  a request, all groups that lack the same ones together. A proposition can be in
  several groups or none. It starts by itself after a job that added propositions,
  and when the graph is opened; after a failure only when asked, or a day later.
  Another name is another topic, sorted anew. An answer for a name that has changed
  meanwhile counts for nothing.
- **Finding** ("Find groups"): Haiku reads the propositions (500 at most, spread over
  the graph's time), proposes at most 12 topics, and everything is sorted into
  them. Groups the person made, renamed or recoloured stay, and names they removed
  (`gone`) aren't proposed again. Other found groups (`found`) are replaced, but one
  that is found again keeps its id and colour and isn't read for again.
- **Vectors** decide nothing about who belongs where. They give a first guess while a
  new group is sorted (`sorted: false`), and `near`: how alike groups are, by the
  averages of their members without what all propositions share. All of it goes
  through one function in `meaning.ts`.
- **Cost**: about 0.2 cents to find and sort 75 propositions, 0.1 for one more group.
  With 1,000 about 1 cent for a group, and 1.5 to find them all. Counted in the
  usage and stopped by the budget.
- Groups that a browser kept in its settings, from before 27 December 2026, are
  handed over once (`take`).

### PDFs (`lib/pdf`, `lib/server/page-reader.ts`)

The browser takes the text out with pdf.js and imports it as Markdown. The file
itself, and its password, never leave the browser and aren't kept.

- **pdf.js** is copied to `public/pdfjs/<version>/` by `next.config.ts` and loaded
  when the first PDF is chosen, never with a page: 0.55 MB zipped for the library
  and its worker, more only for scans and rare fonts. It draws and reads; it runs no
  script of the file, follows no link, and needs neither `eval` nor WebAssembly.
- **Text**: `layout.ts` puts letters into lines, columns and blocks, and `text.ts`
  makes Markdown of all pages together: running heads go, headings get their ranks,
  divided words and sentences are joined.
- **Pages** begin with a line of their own, `<!-- page 12 -->`, or
  `<!-- page 12, from the picture -->`. `pages.ts` finds the page of a place in the
  text. It is shared by both sides, and nothing else may write such a line.
- **From the picture**: `needs-picture.ts` finds pages with formulas, scans, and
  letters that say nothing. The browser draws each and `/v2/pdf/page` has Haiku 5.5
  write it down as Markdown with LaTeX, with the file's letters beside it. After
  15 seconds it answers with what there is (`done: false`), and the browser asks
  again with that. A page whose words aren't mostly those of the file isn't
  taken. It keeps its letters and is listed in `source.pdf.lost`; importing the
  file again tries only those.
- **Written pages are kept** in the browser (`kept.ts`, IndexedDB) until the import
  is stored, so nothing is paid for twice after a closed tab or a lost connection.
- **The same file** is known by the SHA-256 in `source.pdf.hash`, whatever its name.
  Its new pages join those that are here.
- **What it costs**: about 7 cents for 15 pages (45,000 letters), 13 with the fact
  check, and 0.1 cent for a page from its picture. Above 40 pages the browser says
  so first and lets the user choose chapters or pages (`choose.ts`), at most 400 at
  a time. A file may have 100 MB and its text 2 MB.

A finding's `messageId` is the number of its page in this case, which becomes
`page` in its provenance; a checked claim has a `page` too.

### `cloud/chats.mjs` — server-side chat history

```js
createChats({ s3, bucket, now }) => { list(account), get(account, id), create(account, title), append(account, id, message), rename(account, id, title), remove(account, id) }
```

### Chat turn (`ai.mjs`, streaming function URL)

Request body: `{ chatId?: string, text: string, attachments?: string[] /* proposition ids */, spoken?: string, aloud?: "spoken" | "typed", drawing? }`
(`spoken`: only from pages opened before 26 December 2026; `aloud`: the turn is part of a voice conversation, see VOICE.md; `drawing`: what was drawn or plotted beside the chat, see TEACHER.md).
The server loads history from `chats/`, appends the user message, runs Claude
(Opus 5.6) with graph tools and appends the assistant message. When that
message is the one that assesses an answer that could show understanding, it
triggers extraction (asynchronous invoke of the worker function). An ordinary
reply never does, however long.

Chat tools: `search_graph(query)`, `get_proposition(id)`, `list_fading()` (for a
review that names no topic: what they are least likely to recall, and what they
have yet to show, out of the whole graph), `list_sources(tag?)`,
`read_source(id, offset?)`, `add_proposition` (`TEACHER.md`; not over MCP). `list_sources` and `read_source` also cover the user's own notes and databases. Claude cites propositions as `[[n_…]]`.
`read_source` also says which claims in that part are disputed: one known to be
false is left out of the graph, so nothing else would tell the teacher.

NDJSON events, in order:
`{type:"chat", id, title}` (first; the chat id, new or existing) →
`{type:"heard"}` (the request's `spoken` is stored)? →
`{type:"text", text}` / `{type:"tool", name, label, detail?}` /
`{type:"added", added: {id, name, how, had?}}` … →
`{type:"error", message}`? → `{type:"done", messageId, usd}`.

### Worker (`handler.mjs` export `worker`, its own Lambda, 900 s)

Event `{ account, job }`. Reads or checks a note, or runs `extractChat`, and
updates the job. Invoked asynchronously by the API and the chat function.
A chat has one active job at a time; an answer assessed while it runs is picked
up by a new job as soon as it ends.

A worker that dies can't say so. A job not heard from for longer than one can
take (16 minutes running, 65 waiting) therefore reads as failed, and so do the
file and the steps of a note it was busy with (`lib/server/jobs.ts`). That is
worked out on reading and never stored.

### Following the jobs (`lib/store.ts`, `lib/at-work`)

While something is at work the page asks `/v2/graph/jobs`, which is one small
read: after 1 s for a job that waits for its worker, then every 3 s, and every
10 s once it has run for over a minute. When a job ends the page loads the whole
graph, once; while someone looks at the graph, the Library or a note it does so
every 10 s as well, to show them growing. It asks nothing while nothing works or
the tab is hidden, and less often while requests fail.

### Learning pathways

A pathway's "shown" follows the same `mayShow` rule as the graph. It is stored in
the chat and adds nothing to the graph itself. See [PATHWAYS.md](PATHWAYS.md).

## HTTP API (POST JSON, same origin, signed-in session)

| Route | Body | Response |
| --- | --- | --- |
| `/v2/chats` | `{}` | `{ chats: ChatSummary[] }` |
| `/v2/chats/get` | `{ id }` | `Chat` |
| `/v2/chats/rename` | `{ id, title }` | `{ ok: true }` |
| `/v2/chats/delete` | `{ id }` | `{ ok: true }` (graph provenance is kept) |
| `/v2/chats/drawing` | `{ id, drawing, part }`, part a picture's position or `"scene"` | the PNG, or the drawing as gzipped JSON; 404 unless it is this account's |
| `/v2/graph` | `{}` | `{ nodes, chains, sources, jobs, notes, groups, recall, disputes, checks }` |
| `/v2/graph/jobs` | `{}` | `{ jobs }`: those at work, those done in the last 10 minutes, and what went wrong in the last day |
| `/v2/graph/groups` | one of `{ save: { id, name, color } }`, `{ remove: id }`, `{ find: true }`, `{ sort: true }`, `{ take: { query, color }[] }` | `{ groups: { id, name, color, members, sorted, near }[], job }`; the job, or null, sorts what is left to sort |
| `/v2/graph/node` | `{ id }` | `{ node, supports, supportedBy }` |
| `/v2/graph/search` | `{ query, limit? }` | `{ nodes }` |
| `/v2/graph/import` | `{ path, text, pdf?, replace? }` | `{ source, job }` (≤ 2 MB text; the worker reads it). 409 `{ error, edited: true }` when the note was edited here since, unless `replace` |
| `/v2/pdf/page` | `{ picture, letters?, written? }`, the picture as JPEG or PNG in base64 | `{ text, done }`: a page written down from its picture |
| `/v2/graph/source` | `{ id }` | `{ text }` of an imported note |
| `/v2/notes` | `{}` | `{ notes: NoteSummary[] }`, written and imported |
| `/v2/notes/get` | `{ id }` | `Note` |
| `/v2/notes/version` | `{ id, rev }` | `{ title, text }` |
| `/v2/notes/tag` | `{ from, to }` | `{ notes: NoteSummary[] }` that changed. `to: null` takes the tag away |
| `/v2/notes/picture` | `{ id, data, drawing? }` or `{ id, scene? }` | `{ ok: true }`, or the picture's bytes (`scene`: JSON) |
| `/v2/notes/save` | `{ id, title, text, rev, keep?, database? }` | `Note`. `database` with the first text of a row. `rev` is the version changed from, 0 to create. 409 `{ error, note }` when it has changed since, 404 when it was deleted |
| `/v2/databases` | `{}` | `{ databases: DatabaseSummary[] }` |
| `/v2/databases/get` | `{ id }` | `Database` |
| `/v2/databases/change` | `Batch`: `{ database, id, at, rev, changes }` | `{ rev, database? }`, with the database when it isn’t what the page made of it. 404 when it was deleted |
| `/v2/notes/delete` | `{ id }` | `{ ok: true }` |
| `/v2/notes/read` | `{ id, all? }` | `{ job }`: reads and checks what changed; `all`: also what was left at the import |
| `/v2/notes/checks` | `{ id }` | `NoteChecks` |
| `/v2/notes/dismiss` | `{ id, claim, dismissed }` | `{ ok: true }` |
| `/v2/notes/settings` | `{ facts?, web?, lookups? }` | `{ facts, web, lookups }`; `lookups` is for chats (TEACHER.md) |
| `/v2/graph/extract` | `{ chatId }` | `{ job }` or `{ job: null }` when no assessed answer is uncovered |
| `/v2/graph/delete` | `{ nodeId }` or `{ sourceId }` | `{ ok: true }` |
| `/v2/chats/attach` | `{ name, kind, … }`: `picture` (JPEG in base64), or `text`, with `pdf` for a PDF; `{ to, page, picture }` adds a page as a picture; `{ drop }` takes one off | what the message will keep of it (`Attached`) |
| `/v2/chats/attachment` | `{ id, file, part }`, part `"picture"`, `"text"` or a page | the JPEG or plain text; 404 unless it is this account's and in this chat |
| `/v2/usage` | `{}` | as today; extraction spend counts in `ai.usd` |
| `/v2/ai` | `{}` | as today: `{ url, token, expires }` for the chat stream |

The remote MCP endpoint (`/mcp`) exposes the chat tools plus
`import_source(path, text, replace?)` for write-scoped agents.

## Web app

- Sidebar, laid out like Obsidian's: under a strip with the button that hides it, a
  ribbon of icons (Library, Graph, Review, and at the bottom the account and its
  usage) and beside it a panel with New chat, New note and fold all, the recent
  chats and notes as folders, and the agents at work. An icon says what it is, and
  how many there are, in a tip beside it. On a phone it is a drawer, with the names
  beside the icons. Its colours are the `--sidebar-…` variables.
- Agents at work: a row for each reply being written (**Teacher**, also in a chat
  that isn't open) and for each kind of job, with what it works on: **Graph
  builder** (`chat`; `source` and `note`), **Fact checker** (`check`), **Review
  planner** (`memory`), **Topic finder** (`groups`). A **PDF reader** is no job but this browser, and counts the
  pages. A click goes there. There is no progress bar, because
  nobody knows how long a job takes. Work that is over within a moment doesn't
  show. What stopped says why for a day, to be tried again or dismissed. With
  nothing at work the list takes no room, and with the sidebar closed a dot on its
  button tells of it. "Agent access" in the settings is something else: other
  programs that use the account.
- Under a reply, what the graph got with it: propositions Claude added, and gaps
  the answer before it showed (from the graph's provenance), each with Remove.
- Main window: a chat. A new chat has today's review and the year of
  days (`cloud/PRACTICE.md`) where its messages will be, and begins without the
  pad. The composer's + button, or typing @, attaches propositions and files.
- Graph: canvas of propositions and chains (each premise has its own arrow to
  the conclusion) and search. The proposition under the pointer, or the selected
  one, has a small card with its statement and how well it is known. A click on
  a note opens it, and on a proposition starts a chat with it attached. A menu
  (right click, or a long press) can delete it.
  Notes are nodes too. The engine knows nothing of them: `withNotes` in
  `lib/graph-data.ts` feeds each as an item linked to its propositions.
  There is no bar: the counts, the search (a button that unfolds, or "/"), the
  settings and the timelapse float over the graph, and so do the sidebar's and
  the account's buttons while the sidebar is hidden (`SidebarButtons` and
  `HeaderAccount`, shared with the other views' header). What looks for a place
  on the canvas (fitting, going to a proposition, the card) stays out from under
  them: `room` in `lib/graph-engine.ts`, which the view measures.
  Dots show how well something is known, in one of two ways, or neither (`recall`
  in the settings):
  - "Lightness by recall", the default: `Recall.now` on a scale of greys
    (`greys`), the better known the further from the background. A proposition
    that was never tested has no number and is an outline.
  - "Colour by recall": a colour for each band (`bands`).
  A small scale at the bottom right, or in the settings on phones, says which end
  is which, once something was tested. Notes are quieter than any proposition.
- Groups give their colour to their dots (`hue` in `lib/graph-engine.ts`). In
  several, a dot has a mix of their colours (`blended`). A link goes from the
  colour of one end to that of the other. With "Lightness by recall" the colour fades towards the
  background the less something is known, and one never tested is an outline in it.
  "Colour by recall" takes the colour's place on dots. A name is always shown. It
  floats at the middle of its dots as on a soft spring, and dots and other names
  press it aside (`drift` in `lib/graph-topics.ts`). It never picks a place, so it
  can't jump.
- Library: a table of chats and notes, filtered by name or tag. Import files or
  folders here (PDF, Markdown, text, ZIP) and follow their extraction.
- Note: title, tags and text, in an editor (`NOTES.md`), saved as it is written.
  A disputed claim is marked in the text. What the note added to the graph, its
  fact check, the notes that link to it and its earlier versions are in a panel
  that is closed at first. What came from a PDF says "p. 12" and leads to
  `/note/<id>#page-12`.
- Settings: account, usage & limits, agent access (MCP tokens), notes (fact checks, web), appearance.

## The graph's layout

One d3-force simulation, `physics()` in `lib/graph-layout.ts`, on the page or, for
a large graph, in a worker. Its forces are sliders in the graph's settings.

- Chains run upwards: "Upward force" moves each conclusion above its premises, and
  foundations towards the bottom. Every link pushes its ends apart, and the centre
  pulls each proposition to a height by its steps from the foundations. What rests
  on itself in a circle is at one height. At 0, chains point any way.
- Groups, if there are any, add a force: members are drawn together, mostly
  sideways since heights belong to the chains; groups keep a distance by how
  little they are alike; what isn't in a group is kept out of it. The first layout
  starts with related groups side by side; later, no dot is hurried to its group.
  Without groups the force isn't there.
- A note's links are `flat`: they aren't reasoning, so nothing rises by them.
