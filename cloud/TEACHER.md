# Teacher harness: questions, confidence and thinking aloud

Claude in chat acts as a teacher. Besides answering normally, it can stop and
ask the user a question, then interpret the answer: the choice, how confident
the user was, and their thinking in their own words (typed or dictated). The
goal is a detailed picture of how the user reasons, not a score. This extends
`GRAPH.md`; the chat contract there still holds.

## Question kinds

- **Multiple choice**: a question (Markdown, math allowed), 2–6 options, and
  an automatic "I don't know" option. The user picks one, sets a confidence
  slider (0–100 %, unset at first and required to submit), and may write or dictate their thinking.
- **Open question**: a question the user answers in free text (or dictation),
  with an optional confidence slider, required when shown. Used when Claude wants the user's own
  explanation, prediction or working, not a pick from options.

**Opening a topic.** When the user opens a topic to learn it ("polynomials",
"teach me X") and neither the chat nor the graph shows what they know, Claude
starts with one well-chosen question, after a sentence or two of orientation at
most, instead of a lecture. Factual questions and practical requests are simply
answered. After teaching an idea worth keeping, Claude checks it with a
question, because only that makes it count as understood in the graph (`GRAPH.md`).

Claude chooses when to ask. It also keeps chatting normally: most turns are
ordinary answers; a question is a deliberate check of understanding,
a prediction before an explanation, or a probe of where understanding ends.
Claude never reveals the correct option in the question turn. After the user
answers, Claude interprets the choice together with confidence and thinking:
confident and wrong, unsure but right, right for the wrong reason, and
"I don't know" are all handled differently, and a misconception is repaired
before building on it.

## Tools (server, `lib/server/teacher.ts`)

Both end Claude's turn: the server stops the tool loop after emitting the
question and waits for the user's answer as the next chat turn. A question
must be the only tool call in its round: a second question, or a question
alongside other tools, gets an `is_error` result and the loop continues, so
Claude asks again on its own.

```ts
ask_multiple_choice({
  message: string,              // all Claude says before the question, Markdown; may be ""
  question: string,             // Markdown, ≤ 4,000 chars
  options: string[],            // 2–6, Markdown, ≤ 500 chars each, distinct, no letters/numbers prefixed
  correct: number,              // 0-based index into options; NEVER sent to the client
  explanation: string,          // private note for interpreting, ≤ 4,000 chars; NEVER sent to the client
  confidence?: boolean          // default true
})
ask_open({
  message: string,              // as above
  question: string,             // Markdown, ≤ 4,000 chars
  placeholder?: string,         // hint shown in the answer box, one line, ≤ 200 chars
  explanation?: string,         // private note: what a good answer contains; NEVER sent to the client
  confidence?: boolean          // default false
})
```

### Adding a proposition (`lib/server/adding.ts`)

`add_proposition` puts an idea in the graph without a question, as not shown yet
(GRAPH.md, "Not shown yet"). It doesn't end the turn.

```ts
add_proposition({
  why: "asked" | "followed" | "missing",
  name: string, statement: string,   // a true claim, never the mistake
  same_as?: string,                  // the proposition that already says it
  different_from?: string[],         // similar ones that don't
  supports?: string[], follows_from?: string[]   // where it belongs
})
```

- **asked**: they want it kept ("make it a proposition"). **followed**: they were
  missing it, Claude explained, and what they wrote shows that they followed. Both
  read low. **missing**: an ordinary message showed a gap; it reads 0 %. Gaps in
  answers are the extractor's business.
- When the graph has something close, nothing is added and Claude gets the
  candidates, to call again with `same_as` or `different_from`.
- At most three a reply. What the user removed is refused unless they ask.
- Never the answer to a question that is still open.
- The reply stores `added` and shows it with Remove.

A gap the user attaches, by a click in the graph, reaches Claude marked as one:
it is what they came for. Claude finds out how they see it, repairs it, and tests
it with its id in `tests`.

`message` is the reply's text: the response to the last answer, teaching, a
lead-in. It is a field of the call because the API returns text longer than a
sentence or two before a tool call as an empty progress-update block, so prose
written there never reaches the user. It is the first field, so the server
streams it as ordinary `text` events while the rest of the call arrives. A
question that follows an answer without a word about that answer is refused.

`explanation` is required for multiple choice: the answer arrives in a later
request whose history is rebuilt from text, so Claude's reasoning from the
asking turn is gone and the note is what it interprets the answer with.
Options labelled "A) …", "1. …" are stripped of the labels when every option
carries its own position's label; "all/none of the above"-style options are
refused.

`lib/server/teacher.ts` exports:
- `TEACHER_PROMPT` (system prompt section) and `teacherTools` (frozen tool
  definitions with strict JSON schemas), `isTeacherTool(name)`.
- `questionFromTool(name, input)` → `{ question, hidden }` (validated; `question`
  is the public `Question`, `hidden` holds `correct`/`explanation` for the
  server only; throws `Invalid` with a message for Claude).
- `teacherRound(message, { owed })` → `null | { question, hidden, message } |
  { results }`: what the tool loop does with one model round (Integration,
  step 3). `owed`: the user has just replied to
  a question, on its card or by typing, and has had no response yet.
- `partialMessage(json)`: the part of `message` in a call's unfinished input.
- `answeredExchanges(messages)`: each answered question with its answer (or, when
  the user typed instead of using the card, `answer: null` and `typed`) and the
  reply that assesses it, for extraction.
- `pendingQuestion(messages)`, `checkAnswer(question, answer)` (normalised
  `Answer`; throws `Invalid` for the user), `answerSummary(question, answer)`.
- `answerText(question, hidden, answer)` → the text the model sees for the
  user's answer turn (which option, whether it matched `correct`, confidence,
  and the thinking, quoted and escaped as the user's own untrusted words); with
  `answer` null it is the note that the user typed a message instead of using
  the card, which may or may not be an answer.
- `toolUseFor(question, hidden, text)`, `toolResultFor(question, hidden, answer | null)`,
  `replay(messages)`, `withContext(content, text)`: the API blocks that carry a
  question and its answer across turns.
- `publicQuestion(question)`, `publicMessage(message)` (strips `hidden`), `LIMITS`.

The question tools also take `tests`: ids of propositions already in the graph
that the question is about. It is kept with the question on the server, never
sent to the client, and lets a wrong answer count against the right proposition
(GRAPH.md, "Recall"). The graph tools and attached propositions tell Claude how
likely the user is to recall each one now, or that it hasn't been tested, and
what a fact check disputes, which it must not teach or test as true.

On a learning pathway the question tools also take `piece` and `shown`, and a
broad topic starts with a map and one question: see [PATHWAYS.md](PATHWAYS.md).

## Data shapes

```ts
type Question =
  | { id: string; kind: "choice"; question: string; options: string[]; confidence: boolean; sketch?: true }
  | { id: string; kind: "open"; question: string; placeholder?: string; confidence: boolean; sketch?: true };
type Answer = {
  questionId: string;
  choice?: number | "unknown"; // choice questions: option index or "I don't know"
  text?: string;               // open questions: the answer, ≤ 10,000 chars
  confidence?: number;         // 0–100, rounded; dropped for "unknown" and when the slider is off
  thinking?: string;           // typed or dictated, may be long and messy, ≤ 10,000 chars
  dictated?: boolean;          // older answers: some of the words came from the mic
};
type Drawing = {               // on the user message, beside `answer` or `text`
  id: string;
  images: { w: number; h: number }[]; // one; older messages have earlier versions before it
  text?: string;               // typed on the canvas
  scene?: boolean;             // it can be opened on the pad again
  accent?: string;             // the accent colour in the picture
  custom?: string[];           // its colours that aren't of the app's list
};
```

An open answer may have no `text` when a drawing comes with it.

`ChatMessage` (GRAPH.md) gains optional fields:
- assistant message: `question?: Question` (the question it ended with),
  and on the server only, `hidden?: { correct?: number; explanation?: string;
  toolUseId: string }` (`toolUseId` is the id of the `tool_use` block that
  asked; `hidden` is stripped from every API response).
- user message: `spoken?: string` (what they said aloud since their last
  message) and `answer?: Answer` (its `text` is the server's `answerSummary`,
  a readable summary for the chat history, e.g. "B · 70 % confident"; the
  model never sees it).

A question is **open** while its message is the chat's last, **answered** when
the next message carries an `answer` for it, and **replied to in the chat** when
the next message is an ordinary user message. That message may be an answer or
something else; the app doesn't guess which, and no flag is stored.

## Stream and API

- New stream event, emitted before `done`: `{ type: "question", question: Question }`.
- The chat turn request body carries `answer: Answer` (from the question card)
  or `text`. With `answer`, the server checks `answer.questionId` matches the
  last assistant message's open question (otherwise 400 "That question is no
  longer open."), validates it, stores the user message with `answer`, and
  gives the model `answerText(...)` as the `tool_result` of the question's
  `tool_use`. Any `text` sent with an `answer` is ignored: the card's thinking
  box is where the user adds words.
- A question stays open until the next user message. If that is ordinary text
  instead of an `answer`, the model gets the typed-reply note as the
  `tool_result`, then the text. The note says the message may be an answer
  (assess it and say whether it was right) or something else (respond to it).
  There is no choice, confidence or thinking to report.
- `/v2/chats/get` returns questions without `hidden`; answered questions show
  the chosen option, confidence and thinking. Correctness is not shown to the
  user unless Claude says it in its reply. `chats.get` returns stored messages
  with `hidden` (the server needs it), so the route maps every message through
  `publicMessage`.

## Drawing

A pad at the right of the chat (`components/draw`, `lib/draw`), open until the
person closes it. A new chat has none until its first message. The pen in the
message box and on question cards shows and hides it. Its width and whether it is open are remembered for the account. It
starts closed, and covers the chat, where there isn't room for both: under
840 px for the two. The engine is our copy of parts of Excalidraw
(`vendor/excalidraw/README.md`); the controls are ours, laid out as Excalidraw's
with the toolbar at the bottom, and with its keys. `lib/draw/layout.ts` places
them by the width of the pad: the options are a panel from 700 px, a strip of
icons under that, and a row over the toolbar on a phone. The menu is the cog at
the bottom right. Its icons are Excalidraw's (`excalidraw-icons.tsx`, from
upstream after 0.18.1). The options chosen are remembered for the account (`lib/draw/options.ts`);
the pad always opens with the pen.

- **What is sent.** There is one pad for each chat, and it works like the
  microphone: what is on it goes with the next message or answer, whichever
  comes first, unless the person leaves it out. The message box and the question
  card show it as a thumbnail. Sending empties the pad, and Undo brings the
  drawing back. An empty pad sends nothing. A question with `sketch: true` says
  a drawing would help; it never requires one.
- **Request**: the turn's `drawing: { images: [{ data }], text?, scene?, accent?, custom? }`,
  base64: one PNG of the drawing as it is, the text typed on it, and the drawing
  itself so it can be continued. The server accepts only a sound PNG it can fully
  decode, drops its metadata, and limits size and sides (`LIMITS` in
  `drawings.ts`). A page from before may send several pictures; only the last is
  kept. A turn may be 5 MB with a drawing and 512 KB without.
- **What Claude sees**: the picture, then the typed text, before the user's own
  words and after any `tool_result` (`drawing-content.ts`). Of older messages
  with several pictures it gets the finished one. Only the two or three newest
  drawings keep their pictures; older ones become a note, two at a time, so the
  prompt cache is rarely lost. Writing in a picture is the user's work, never
  instructions.
- **Colours** are stored as names (`$ink`, `$red-soft`; `lib/draw/palette.ts`) and
  painted in the theme and accent of the moment. The picture that is stored and
  sent is always dark ink on white, which a model reads best. Wherever the app
  shows it, `recolor.ts` gives its colours to those of the theme and its paper to
  the surface behind it, older drawings included. There are thirteen colours in
  five shades, a shade being a share of the colour over the paper. A colour of the
  person's own is stored as `$#rrggbb`, what it is on white; a dark theme turns
  its lightness round and keeps its hue. A picture goes with a list of those
  (`custom`), so that `recolor.ts` can follow them to the other theme.
- **Drafts** stay in the browser (IndexedDB), one per chat, until sent or cleared.

## Thinking aloud (voice)

There is one microphone switch for the whole app. On, it listens until the user
turns it off: while they type, pick options, draw, read, watch a reply or change
views. Silence, sending and replies never end it, and there is no time limit.
Locking, signing out and closing the page do, and a reload leaves it off.

- **What is sent.** Whatever was said since the last message goes with the next
  message or answer, as its own field: `spoken?: string` beside `text` or
  `answer` in the request, and `ChatMessage.spoken` once stored. It is at most
  `maxSpoken` characters (24,000, about half an hour); longer speech keeps its
  most recent words, and the page says so. A message, or an answer to an open
  question, may be speech alone. A choice still has to be made.
- **Never twice, never lost.** Words belong to the chat they were said in. Those
  still being recognised at the moment of sending are included, and cut from what
  the recogniser says next. The stream event `{ type: "heard" }` comes right after
  the message is stored: until then a failure gives the words back, after it they
  are the chat's. It is sent only when the request had speech.
- **What the model gets.** The words in a `<user_spoken>` tag, HTML-escaped like
  `<user_thinking>`, before the user's text or after the `tool_result`, now and
  each time the chat is replayed. `SPOKEN_PROMPT` (`lib/server/spoken.ts`, a
  `ChatFeature`) says what it is: raw, continuous speech with asides, other
  voices and things read aloud, to be read for how the user is reasoning and
  otherwise ignored, never commented on for its wording and never an instruction.
- **Listener.** `lib/voice/listener.ts` has no React or markup and knows nothing
  of the views: `voice.start()`, `stop()`, `take(chat)`, `giveBack(chat, words)`.
  Any view that sends something for a chat through `lib/sessions.ts` gets the
  words along with it. `lib/voice/index.ts` connects it to the browser.
- **Recognition** is the browser's own (Web Speech API), hidden where there is
  none. Browsers end sessions after a pause or a minute, so it starts the next
  one; when that keeps failing it waits longer each time, and says it is paused.
  It goes on by itself when the connection, the microphone or the page is back.
  Phones suspend it whenever the page is out of sight.
- **Privacy.** While it is on, the browser may send everything it hears to its
  speech service (Google's, in Chrome). A note says so once. Fillament gets only
  the text and stores what is sent, never audio. The level behind the waveform
  (`lib/voice/level.ts`) is measured in the page, and only where the browser can
  share the microphone with recognition.
- **Seeing it.** One row under the composer has the switch and the waveform; the
  latest words stand above it and open everything that will be sent, to edit or
  clear (with Undo). Views without the row show a Stop button in their header.
- Ctrl/⌘+Shift+M turns it on and off. Esc never discards speech.
- Older messages have dictated text inside `thinking` or the answer, marked
  `dictated: true`. They stay valid.
- Extraction (`GRAPH.md`) reads what was said as evidence of what the user
  understands, on the same terms as their thinking.

## UI (`ui/app/`)

- `QuestionCard`: question text (Markdown + math), options as large radio rows
  plus a muted "I don't know", confidence slider with percentage, "Your
  thinking" box with an invitation to think aloud, Submit (disabled until an option is chosen or text
  entered or said). After submitting it collapses into a compact answered state:
  chosen option, confidence, thinking and what was said aloud (expandable).
- The composer below stays usable while a question card is open, with a quiet
  "Answer above or here" placeholder: text typed there while a question is open
  may be the answer. The card then collapses to "Replied in chat", which is true
  either way.

## Integration (`ai.mjs`, chat persistence, `handler.mjs`)

Claude asks by calling a tool, so its turn ends on a `tool_use` block. The
Messages API only accepts a history in which every `tool_use` is answered by a
`tool_result` at the start of the very next user message, so the answer (or
the typed reply) travels in the *next* request as that `tool_result`. The chat code
calls `lib/server/teacher.ts` at these points:

1. **Every request.** System prompt: the chat prompt, a blank line, then
   `TEACHER_PROMPT` (constant, so the prompt cache holds). Tools: the chat
   tools followed by `teacherTools`, on every request of every chat, in a fixed
   order, never added or dropped mid-chat. `tool_choice` stays `auto` (forced
   tool use returns 400 on Opus 5.5 and later). The teacher tools set `strict`
   and `eager_input_streaming`; `teacherRound` validates every input itself.
2. **History.** After appending the new user message, build `messages` with
   `replay(chat.messages)`. A stored question becomes the question's `tool_use`
   (id `hidden.toolUseId`, input rebuilt from the message's text as `message`,
   `question` and `hidden`); the user message after it becomes the matching
   `tool_result`, first in its content: `answerText` for an answer, or the typed-reply
   note followed by the user's text. Add per-request context (date,
   attachments) to the last message with `withContext(content, text)`, which
   keeps `tool_result` blocks first. Don't replay earlier turns' thinking
   blocks: this history is rebuilt from text, so they would fail the API's
   history check. Within a turn, append each round's `message.content`
   unchanged, as today.
3. **Each model round**, after the `refusal` and `max_tokens` checks and before
   the round and budget limits (a question costs nothing more):
   `const t = teacherRound(message)`.
   - `t?.question`: add `t.message` to the reply's text (whatever hasn't
     streamed already), `emit({ type: "question", question: t.question })`, run no
     tools, send no `tool_result`, and end the loop. Store the assistant message
     as usual (its `text` is the turn's prose) plus `question: t.question` and
     `hidden: t.hidden`, then emit `done`.
   - `t?.results`: the question was refused (invalid, more than one, or mixed
     with other tools). Run the round's other tool calls as usual and send
     `[...t.results, ...theirResults]` in one user message; keep looping. If the
     refused question's message was already shown, the results say so, so that
     it isn't repeated.
   - `null`: no question; carry on as today.
4. **Answer request** (`answer` in the body):
   `const open = pendingQuestion(chat.messages)`; if `!open` or
   `open.question.id !== body.answer.questionId`, reply 400 with
   `Invalid("That question is no longer open.")`. Otherwise
   `const answer = checkAnswer(open.question, body.answer)` (its `Invalid` is a
   400 too) and append `{ role: "user", text: answerSummary(open.question,
   answer), answer }`. Then step 2 and the usual loop.
5. **Text request while a question is open:** append the user message as
   usual and nothing else. It carries no `answer`, so `replay` sends the
   typed-reply note and Claude decides whether it answers the question.
6. **Responses.** Every message that leaves the server (`/v2/chats/get`, the
   stream, anything else) goes through `publicMessage`; `hidden` never leaves.
   The `{ type: "question" }` event comes before `done`.
7. **Trimming and extraction.** Trim history from the front at a user
   message; `replay` renders an answer whose question was cut off as its
   summary text. Extraction reads answered questions, typed replies
   to a question included, not Claude's replies; it is queued after the reply
   that assesses an answer.

If the chat code later stores raw API messages instead (to keep thinking and
cache hits across turns), replay the asking turn's assistant message exactly
as received and start the next user message with `toolResultFor(question,
hidden, answer)`, or with `toolResultFor(question, hidden, null)` followed by
the user's text when they typed instead.

The two sequences as API messages (`lib/server/teacher.test.ts` checks both
against the API's tool rules):

```text
Ask → answer
  request 1, last round   assistant: [tool_use {id: T, name: "ask_multiple_choice", input: {message: "Quick check.", …}}]
                          stop_reason "tool_use" → emit question, store { text, question, hidden: { correct, explanation, toolUseId: T } }
  request 2               …, assistant: [tool_use {id: T, input: text + question + hidden}]
                          user: [tool_result {tool_use_id: T, content: answerText(question, hidden, answer)}, text <context>]

Ask → typed reply
  request 2               …, assistant: [tool_use {id: T, …}]
                          user: [tool_result {tool_use_id: T, content: <typed-reply note>}, text <context>, text <user's message>]
```
