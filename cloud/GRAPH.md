# Knowledge graph: propositions and reasoning chains

Fillament replaces Markdown notes with a knowledge graph. It is fed by two
kinds of **source**, under different rules:

- **Imported files**: what the file says. Importing is a deliberate act.
- **Chats**: only what the user has **demonstrated**, by answering one of
  Claude's questions (`TEACHER.md`) in a way that shows they understand it.
  Nothing Claude explains enters the graph because Claude explained it.

**Notes the user writes** in Fillament are stored apart from sources (`notes/`).
Saving one starts no extraction; chats and agents can read them, as they read
imported files.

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
  `{ source: "chat:<chatId>" | "src:<sourceId>", messageId?: string }`. For a
  chat, `messageId` is the assistant message that holds the question card the
  user answered: the answer has no bubble of its own to scroll to.
- **Exchange**: a question Claude asked with its card, the user's answer, and
  Claude's first complete reply after it, which assesses the answer.
- **Source**: an imported file (`src_…`) or a chat (`c_…`).

## Data shapes (JSON)

```ts
type Provenance = { source: string; messageId?: string };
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
type Source = {
  id: string;            // "src_" + first 16 hex of sha256(path)
  name: string;          // file name without extension
  path: string;          // folder-relative path as imported, e.g. "Maths/Primes.md"
  chars: number;
  importedAt: string;
  status: "queued" | "extracting" | "done" | "partial" | "failed";
  error?: string;
  stats?: { propositions: number; chains: number; linked: number };
};
type Note = {             // written in Fillament; lib/schema/notes.ts
  id: string;            // "note_" + 12 random base62 chars, chosen by the page
  title: string;         // ≤ 200 characters, may be empty
  text: string;          // Markdown, ≤ 500,000 characters
  createdAt: string;
  updatedAt: string;
  rev: number;           // goes up with every change
};
type Job = {
  id: string;            // "job_…"
  kind: "source" | "chat";
  target: string;        // source id or chat id
  state: "queued" | "running" | "done" | "failed";
  createdAt: string;
  updatedAt: string;
  error?: string;
};
type ChatMessage = {
  id: string;            // "m_…"
  role: "user" | "assistant";
  text: string;          // Markdown. [[n_xxx]] links a proposition.
  at: string;
  steps?: { tool: string; label: string; detail?: string }[]; // assistant only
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
| `graph/graph.json` | `{ version: 1, nodes: Record<id, Proposition>, chains: Record<id, Chain>, sources: Record<id, Source> }` |
| `graph/coverage.json` | `{ chats: Record<chatId, Record<messageId, fp>>, sources: Record<sourceId, Record<partFp, at>> }`. A chat entry is one exchange: the id of its question message, and fp = sha256 of the question, its hidden fields and the answer |
| `graph/jobs.json` | `{ jobs: Job[] }` newest first, at most 100 kept |
| `sources/<sourceId>.md` | the imported text |
| `notes/<noteId>.json` | `Note` |
| `notes/index.json` | `{ notes: (NoteSummary & { rev })[], removed?: string[] }` newest `updatedAt` first |
| `chats/<chatId>.json` | `Chat` |
| `drawings/<chatId>/<drawingId>/<n>.png`, `scene.json.gz` | the pictures of a drawing sent in the chat and the drawing itself; written before the message, removed with the chat |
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
  //   origin: { source: "chat:c_…" | "src:src_…" }
  //   Creates unlinked propositions, appends provenance/aliases to linked ones,
  //   resolves chain endpoints, drops invalid or self-concluding chains,
  //   deduplicates chains by (premises, conclusion) unioning provenance, and
  //   simplifies redundant chains (a chain whose premises are a strict superset
  //   of another chain with the same conclusion is dropped). Updates vectors.
  upsertSource(account, source), sourceText(account, id), putSourceText(account, id, text)
  deleteNode(account, id)      // removes chains that use it
  deleteSource(account, id)    // removes its provenance; nodes/chains left with no provenance are removed
  jobs: { add(account, job), update(account, id, patch), list(account) }
}
```

### `lib/server/extract.ts` — extractor and auditor agents

```js
createExtraction({ client, model = "claude-sonnet-5-6", graph, chats, usage, now }) => {
  extractSource(account, sourceId, signal) => stats
  extractChat(account, chatId, signal) => stats     // only uncovered exchanges
  uncovered(account, chatId) => number              // exchanges still to be read
}
assessesAnswer(messages, replyId) => boolean        // whether that reply completes an exchange worth reading
```

- Text is split into chunks of about 12,000 tokens (chars / 4) on paragraph or
  exchange boundaries, processed oldest first, serially per source. An
  exchange is never split.
- **Extractor**: sees only the chunk. Must call one tool, `submit_findings`,
  with `{ propositions, chains }` (local ids `p1…`). Lonely but relevant
  propositions are allowed. No learner, teacher, author or session references
  in statements. Documents and chats have separate instructions (`EXTRACTOR`,
  `CHAT_EXTRACTOR`).
- **Chat evidence**: each exchange is given with its message id as the
  question (options and private explanation), the facts of the answer (choice,
  confidence), the user's own words, what they said aloud (`<user_spoken>`, raw
  and on the same terms as their thinking), Claude's assessment, and a little of what
  came just before the question. Ordinary messages and replies are not sent.
  Everything written by the user or Claude is HTML-escaped inside its tag, and
  is material to judge, never instructions.
- **Drawings**: an answer's drawing is evidence like its words. The extractor gets
  the finished picture and the states marked as erased, in `<user_drawing>`. Only
  what the finished work shows counts, never an abandoned attempt.
- **What counts from a chat**: a proposition the choice or the user's own words
  show they understand, stated as a true, self-contained claim, no further
  than shown. A chain only for reasoning the user made or clearly used.
  Never: what only Claude said; anything from a wrong answer or its
  correction; "I don't know"; a typed message that doesn't answer the question; a
  right answer for a wrong reason; a lucky guess. A later correct answer about a corrected idea counts.
- Settled without a model call, because they can't show anything: "I don't
  know", a wrong choice, and a right choice below 50 % confidence with no
  thinking or speech. These are never counted as uncovered.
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

### `cloud/chats.mjs` — server-side chat history

```js
createChats({ s3, bucket, now }) => { list(account), get(account, id), create(account, title), append(account, id, message), rename(account, id, title), remove(account, id) }
```

### Chat turn (`ai.mjs`, streaming function URL)

Request body: `{ chatId?: string, text: string, attachments?: string[] /* proposition ids */, spoken?: string, drawing? }`
(`spoken`: what the user said aloud since their last message; `drawing`: from the thinkpad; see TEACHER.md for both).
The server loads history from `chats/`, appends the user message, runs Claude
(Opus 5.6) with graph tools and appends the assistant message. When that
message is the one that assesses an answer that could show understanding, it
triggers extraction (asynchronous invoke of the worker function). An ordinary
reply never does, however long.

Chat tools: `search_graph(query)`, `get_proposition(id)`, `list_sources()`,
`read_source(id, offset?)`. The last two also cover the user's own notes. Claude cites propositions as `[[n_…]]`.

NDJSON events, in order:
`{type:"chat", id, title}` (first; the chat id, new or existing) →
`{type:"heard"}` (the request's `spoken` is stored)? →
`{type:"text", text}` / `{type:"tool", name, label, detail?}` … →
`{type:"error", message}`? → `{type:"done", messageId, usd}`.

### Worker (`handler.mjs` export `worker`, its own Lambda, 900 s)

Event `{ account, job }`. Runs `extractSource` or `extractChat`, updating the
job and source status. Invoked asynchronously by the API and the chat function.
A chat has one active job at a time; an answer assessed while it runs is picked
up by a new job as soon as it ends.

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
| `/v2/graph` | `{}` | `{ nodes, chains, sources, jobs }` |
| `/v2/graph/node` | `{ id }` | `{ node, supports, supportedBy }` |
| `/v2/graph/search` | `{ query, limit? }` | `{ nodes }` |
| `/v2/graph/import` | `{ path, text }` | `{ source, job }` (≤ 2 MB text; extraction runs in the worker) |
| `/v2/graph/source` | `{ id }` | `{ text }` of an imported file |
| `/v2/notes` | `{}` | `{ notes: NoteSummary[] }` |
| `/v2/notes/get` | `{ id }` | `Note` |
| `/v2/notes/save` | `{ id, title, text, rev }` | `Note`. `rev` is the version changed from, 0 to create. 409 `{ error, note }` when it has changed since, 404 when it was deleted |
| `/v2/notes/delete` | `{ id }` | `{ ok: true }` |
| `/v2/graph/extract` | `{ chatId }` | `{ job }` or `{ job: null }` when no assessed answer is uncovered |
| `/v2/graph/delete` | `{ nodeId }` or `{ sourceId }` | `{ ok: true }` |
| `/v2/usage` | `{}` | as today; extraction spend counts in `ai.usd` |
| `/v2/ai` | `{}` | as today: `{ url, token, expires }` for the chat stream |

The remote MCP endpoint (`/mcp`) exposes the chat tools plus
`import_source(path, text)` for write-scoped agents.

## Web app

- Sidebar: Home (New chat, New note, Library, Graph, then recent chats and notes)
  or Chats (the full chat history), and the account.
- Main window: a chat. A new chat is a blank composer centred in the window.
- Graph: canvas of propositions and chains (joint premises meet at a junction),
  search, and a detail panel with statement, aliases, chains in and out, and
  provenance links back to chats and sources.
- Library: a table of chats and notes. "Notes" are imported files and the notes
  the user writes. Import files or folders here and follow their extraction.
- Note: an imported file, read-only because its propositions were extracted from
  that text, with what the graph has from it; or a written note, with autosave.
- Settings: account, usage & limits, agent access (MCP tokens), appearance.
