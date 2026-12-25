# Knowledge graph: propositions and reasoning chains

Fillament replaces Markdown notes with a knowledge graph. Chats with Claude and
imported files are **sources**. An **extractor** agent reads a source and
proposes propositions and reasoning chains; an **auditor** agent decides which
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
  `{ source: "chat:<chatId>" | "src:<sourceId>", messageId?: string }`.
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
| `graph/coverage.json` | `{ chats: Record<chatId, Record<messageId, fp>> }` where fp = sha256 of the assistant message text |
| `graph/jobs.json` | `{ jobs: Job[] }` newest first, at most 100 kept |
| `sources/<sourceId>.md` | the imported text |
| `chats/<chatId>.json` | `Chat` |
| `chats/index.json` | `{ chats: ChatSummary[] }` newest `updatedAt` first |

Proposition search uses an S3 Vectors index per account over `name + statement`
(embeddings from `../dense.mjs`, as `search.mjs` does for notes), with a
lexical fallback.

## Server modules

All modules take injected clients (`s3`, `vectors`, Claude `client`) so tests
run on `fakes.mjs` with no AWS or network.

### `cloud/graph.mjs` — graph core (deterministic, no LLM)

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

### `cloud/extract.mjs` — extractor and auditor agents

```js
createExtraction({ client, model = "claude-sonnet-5-6", graph, chats, usage, now }) => {
  extractSource(account, sourceId, signal) => stats
  extractChat(account, chatId, signal) => stats     // only uncovered assistant messages
  uncovered(account, chatId) => { tokens, messages }
}
```

- Text is split into chunks of about 12,000 tokens (chars / 4) on paragraph or
  message boundaries, processed oldest first, serially per source.
- **Extractor**: sees only the chunk. Must call one tool, `submit_findings`,
  with `{ propositions, chains }` (local ids `p1…`). For chats it receives
  assistant messages labelled with their message ids and sets `messageId`.
  Lonely but relevant propositions are allowed. No learner, teacher, author or
  session references in statements.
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

Request body: `{ chatId?: string, text: string, attachments?: string[] /* proposition ids */ }`.
The server loads history from `chats/`, appends the user message, runs Claude
(Opus 5.6) with graph tools, appends the assistant message, then triggers
extraction when the chat's uncovered assistant text is at least 1,500 tokens
(asynchronous invoke of the worker function).

Chat tools: `search_graph(query)`, `get_proposition(id)`, `list_sources()`,
`read_source(id, offset?)`. Claude cites propositions as `[[n_…]]`.

NDJSON events, in order:
`{type:"chat", id, title}` (first; the chat id, new or existing) →
`{type:"text", text}` / `{type:"tool", name, label, detail?}` … →
`{type:"error", message}`? → `{type:"done", messageId, usd}`.

### Worker (`handler.mjs` export `worker`, its own Lambda, 900 s)

Event `{ account, job }`. Runs `extractSource` or `extractChat`, updating the
job and source status. Invoked asynchronously by the API and the chat function.

## HTTP API (POST JSON, same origin, signed-in session)

| Route | Body | Response |
| --- | --- | --- |
| `/v2/chats` | `{}` | `{ chats: ChatSummary[] }` |
| `/v2/chats/get` | `{ id }` | `Chat` |
| `/v2/chats/rename` | `{ id, title }` | `{ ok: true }` |
| `/v2/chats/delete` | `{ id }` | `{ ok: true }` (graph provenance is kept) |
| `/v2/graph` | `{}` | `{ nodes, chains, sources, jobs }` |
| `/v2/graph/node` | `{ id }` | `{ node, supports, supportedBy }` |
| `/v2/graph/search` | `{ query, limit? }` | `{ nodes }` |
| `/v2/graph/import` | `{ path, text }` | `{ source, job }` (≤ 2 MB text; extraction runs in the worker) |
| `/v2/graph/extract` | `{ chatId }` | `{ job }` or `{ job: null }` when nothing is uncovered |
| `/v2/graph/delete` | `{ nodeId }` or `{ sourceId }` | `{ ok: true }` |
| `/v2/usage` | `{}` | as today; extraction spend counts in `ai.usd` |
| `/v2/ai` | `{}` | as today: `{ url, token, expires }` for the chat stream |

The remote MCP endpoint (`/mcp`) exposes the chat tools plus
`import_source(path, text)` for write-scoped agents.

## Web app

The account site is a chat-first app. No Markdown editor, file tree, side AI
chat, Memory or Study. See `ui/app/`.

- Sidebar: New chat, chat history, Graph, Sources, Settings.
- Main window: a chat. A new chat is a blank composer centred in the window.
- Graph: canvas of propositions and chains (joint premises meet at a junction),
  search, and a detail panel with statement, aliases, chains in and out, and
  provenance links back to chats and sources.
- Sources: import files or folders (text, Markdown, PDF text later), status of
  extraction jobs, delete a source.
- Settings: account, usage & limits, agent access (MCP tokens), appearance.
