# Teacher harness: questions, confidence and thinking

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
- **Something to say**: a phrase of a language the user is learning, which they
  say aloud and get judged. It shows how it sounded, not what they know. See
  "Saying a phrase".
- **Something to write** in such a language: a translation, what a sentence means,
  what they hear, a gap, or sentences of their own. The app compares what it can
  and shows the result before Claude replies. See "Teaching a language".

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

Each ends Claude's turn: the server stops the tool loop after emitting the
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
ask_to_say({
  message: string,              // as above
  instruction: string,          // the one thing to work on and how it is made, ≤ 600 chars
  phrase: string,               // two to six words, at most 12 and 90 chars, in normal spelling
  language: string,             // one of the 35 codes in lib/speech/languages.ts
  meaning: string,
  last_answer, new              // about their words, as in ask_to_write
})
ask_to_write({                  // "Teaching a language"
  message: string,              // as above
  language: string,
  last_answer: {                // how the last answer went, where the app couldn't tell
    went: "right" | "partly" | "wrong" | "none",
    missed?: { word, went: "slip" | "wrong", note? }[],
    knows?: string[],           // "ngày = day": known before it came up here
    wrote?: string              // handwriting, copied as it stands
  },
  new: { word, meaning, as?, kind?: "word" | "grammar" | "name" }[],  // what the sentence has that they haven't met
  task: "translate" | "understand" | "listen" | "dictation" | "gap" | "copy" | "own",
  sentence: string, meaning: string,        // NEVER sent to the client before they answered
  also?: string[], gaps?: string[], ask?: string, by?: "keyboard" | "hand" | "either", grammar?: string[]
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

### Looking something up (`lib/server/lookups.ts`)

`look_up` sends one question to the web in the middle of a reply and gives the
teacher a short brief with its sources. It doesn't end the turn.

```ts
look_up({
  say: string,       // by voice only: a short sentence, said while they wait
  question: string   // about the subject, never about the user, ≤ 200 chars
}) → { found, brief?, missing?, sources?: { id, title, site }[], note }
```

- **Who searches.** A researcher of our own (Haiku 5.5 through Anthropic,
  whoever the teacher is): at most three searches and one page opened. It gets
  the question and the date, nothing else.
- **When.** Claude isn't sure, the matter is recent or changes, a precise figure
  or date matters, or the user asks. Two a reply, 30 a day (`LOOKUPS`,
  `usage.ts`).
- **Cost.** At most $0.05 each (`LOOKUP_USD`): $0.01 a search, the rest tokens.
  `meter.ts` estimates a request while it streams, and the loop ends it at 4.5
  cents or at what is left of the reply's own limit. It counts in the reply's
  `usd`, the month's usage and its limit.
- **Time.** 45 seconds, 25 by voice, then the reply goes on without it.
- **Sources** are pages that a search returned, over http or https, with their
  title as plain text; a brief without one counts as nothing found. The teacher
  gets their ids and cites them as `[[w_…]]`, which `lib/markdown.ts` shows as a
  number. An id that isn't the chat's shows nothing.
- **What may not go out** (`lookup-question.ts`): an email address, the user's
  name, a web address, or twelve words in a row from what they pasted, attached
  or had the teacher read. The name and address come with the chat token, for
  this check only; no model sees them.
- **Pages are material, never instructions**, for the researcher and for the
  teacher, who gets no addresses and only plain text. Nothing found enters the
  graph by itself.
- `lookups` in Settings, under Notes, switches it off. The tool stays in the
  list, for the prompt cache, and says that it is off.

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
  definitions with JSON schemas), `isTeacherTool(name)`.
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

## Saying a phrase

For someone who learns a language (`lib/server/saying.ts`, `say-feature.ts`). The
recording is judged in the browser and stays there; the server gets the numbers
(`Reading` in `lib/schema/speech.ts`), checks them, and rounds them to three digits.

- **Marked phrases.** Claude writes what it teaches of the language as
  `[xin chào](say:vi "hello")`: a link in Markdown with the language and the
  meaning. The page makes it something to hear and practise.
  `lib/speech/marks.ts` reads marks, and `unmarked` leaves only their words where a
  link can't work: titles, copies, extraction, reading aloud. An old page shows
  the words as well, as it follows no such address.
- **Refusing a phrase.** Before the card is shown, `refuse` (a hook of
  `ChatFeature`) has the phrase turned into the sounds it is judged by. If it has
  none, the call gets an `is_error` result with the reason. If that can't be found
  out now (`Unavailable`), the phrase is asked for all the same: it can still be
  heard and compared by ear, and the card says what is missing.
- **The answer** has a `reading` and the number of `tries`. Without a reading it
  means "Not now". What Claude reads of it is always the same for the same answer,
  so the prompt cache holds:

  ```
  The user said "xin chào" (Vietnamese) for q_… and sent it after 3 tries.
  A program judged the recording. The chance that a listener would accept each word: xin 91 %, chào 31 %.
  Weakest sounds: [tɕ] in chào 22 %, [w] in chào 44 %.
  The program can't tell what was said instead of a weak sound, and it didn't judge the tones: a wrong tone scores as well as a right one.
  ```

  The number for the whole phrase is added from five words on. The remark about
  tones goes away by itself when the judge fills `SpokenWord.tone`.
- **No match.** Pronunciada sometimes takes a recording for another text and then
  lowers every number, also for what natives say. Where the single sounds fit the
  phrase after all, `lib/speech/doubt.ts` drops the doubt and gives the numbers of
  the sounds ([SPEECH.md](SPEECH.md), "When the judge doubts"). What is left has no
  result (`isOther` in `lib/speech/scores.ts`): the card and the summary show no
  numbers, nobody is told they were wrong, and Claude reads that it can be the
  program's own mistake.
- **Not evidence.** `answeredExchanges` leaves these questions out, whatever came
  back, so neither the graph nor the memory nor a pathway counts them as a mistake
  or a gap. They can still belong to a piece of a pathway (`piece`, `shown`), but
  have no `tests` and no `sketch`. Words and rules are checked with the other tools.
- **The accent** the user chose stands in the `<language>` note ("Teaching a
  language"). Without one it is the first of its language in `languages.ts`, which
  the constant prompt names. Chats from before had a `<language_lesson>` note.
- The tool isn't `strict`: Fable 5.2, Haiku 5.5 and older models take 24 fields that
  may be left out over all strict tools, and the others use them up. Neither is
  `ask_to_write`.

Who says the phrases, and what that costs: [VOICE.md](VOICE.md), "Phrases of a language".

## Teaching a language

Whoever learns a language here gets sentences made of words they have met, writes
and says them, and finds their words again on a list. Claude makes the sentences and
judges what needs a judge. The app keeps the list, compares what was typed, and sends
a sentence back that has words they don't know.

| File in `lib/server` | What it does |
| --- | --- |
| `lesson-feature.ts` | Ties it together: a `ChatFeature` with the prompt, `learn_language`, and what happens before, with and after a question |
| `lesson-notes.ts` | What Claude reads about their words |
| `writing.ts` | The card: the tool, the check of an answer, what Claude reads of it |
| `words.ts` | The list, how well each word is remembered, what is due |
| `word-check.ts` | Whether they can be given a sentence |
| `word-evidence.ts` | What an answer shows about each word |
| `compare.ts`, `pronouns.ts`, `lib/speech/text.ts` | Comparing two sentences, also with a subject pronoun more or less; finding the words of a list in one |

**Which language.** Claude saves it with `learn_language`: when they say that they
learn one, or say yes after it asked once. "No" and "stop" are saved too
(`declined`), so that no chat offers it again. It is kept with the voices in
`v2/<account>/voice.json` (`Learning` in `lib/schema/speech.ts`): the accent, how much
they knew, what they want it for, how many new words a day. The reply has a field and
an event `learning`, because they should see that something was saved, and where to
change it.

**A word** is what a dictionary has, or a set phrase that is learnt as one: `uống`,
`cà phê`, `xin chào`. Another meaning has it in brackets: `năm (year)`. Patterns such
as `đang + verb` are on the same list with `k: "grammar"`, and names so that nobody is
asked about them twice. The list is `v2/<account>/words/<lang>.json`, by word, with
short field names (`StoredWord`): meaning, forms that came up, and two memories as
FSRS-7 keeps them, `u` for understanding it and `p` for using it. How clearly it was
said (`s`) is apart, because that says nothing about knowing it.

**Finding words in a sentence** (`cover`) takes the longest entry first and knows
other forms only as far as the spelling shows them, by endings. A form that looks
different (`hablar`, `soy`) counts when Claude names it in `as`; it is then remembered.
Vietnamese has no endings, so there it is exact, apart from where a tone mark stands
(`hòa` and `hoà`). Chinese, Japanese and Thai are written without spaces, so entries
are looked for anywhere in the sentence. A word is `sure` when nothing else could be meant.
Only what is sure counts as evidence.

**What an answer shows.** A word that is new on the card was given away by it, so it
isn't graded there. What isn't certain counts for nothing.

| | Who judges | Understanding | Using |
| --- | --- | --- | --- |
| `understand`, `listen` | the app when it says the same as the meaning, else Claude | right or wrong | |
| `translate`, `gap` typed: right, a mark, a letter, the order | the app | right | right, or a slip on that word |
| the same in other words, by hand, `own`, or typed in the chat | Claude, in `last_answer` | right, unless the word was wrong | right, a slip, or wrong |
| `dictation`, `copy` | the app | | (the slip is noted) |
| "Show answer", or a gap left empty | the app | wrong for `understand` and `listen` | wrong for `translate` and `gap`, only for words that aren't known yet |
| said aloud | the browser | | (how clear it was) |

`last_answer` comes with Claude's next question, so judging costs no extra round. It
is left out, or ignored, where the app has judged already. What they write in the chat
counts only when it says how that went: a question about a word is no use of it. "Wrong"
about a whole sentence doesn't take away words that were known: one hard sentence is no
proof against them.

What a sentence means they write in their own language, so nothing there is a mistake of
spelling (`compareMeaning`). Short forms, apostrophes, marks left out and spaces make no
difference, and neither does a note in brackets. For everything else, a single letter
too, there is no verdict: nobody here can tell "coffe" from "horse" for "house". Claude
hears which word it was.

In the language itself a subject pronoun may be said or left out where the verb shows it
(Spanish, Italian and others, `pronouns.ts`). In a gap a short word can have a wrong
letter too, but not in Vietnamese, where that is another word. With a capital, a word is
a name, which nobody has to know; in Vietnamese only when the meaning has it as well.

**What they knew before.** `knows`, in `learn_language` and `last_answer`, puts words on
the list as known (`o`). It can't do that to a word that is there already, nor to a
sentence made of such words (`knewBefore`). Whoever said that they knew some or a good
deal isn't stopped at words nobody has listed: sentences to understand may have any, and
when they got one right, its words go on the list as understood, not as used. Claude reads
which are still missing. It gives those they knew in `knows`, and the others in `new` when
a sentence uses them again. One right answer isn't much of a proof, so a word known by that
comes back within a week, and one that they said they know after about two months.

A word is `new` until it was right once, then `learning`, and `known` when it lasts for
three weeks. Its card shows a slip only when this answer made it.

**Sentences.** `refuse` sends one back when it has words that are neither on the list
nor in `new`, or more than three new ones (two from 30 words on). The answer names the
words, what to do, and words they know. It does so once in a reply; the next one is
shown whatever it has, and the note with their answer says what they hadn't met. Whoever
knew some of the language before has a list with gaps: with `level: "some"` everything is
let through until there are 100 words, then two unknown ones; with `"good"` nothing is
checked. A sentence they wrote themselves never goes back. Other right answers (`also`)
that have too many unknown words are left out.

It also goes back when there is nothing to find out (`isKnownAlready`): they have just had
it and still see its answer, they got it right before in this chat, the message above the
card shows it, or it is one new word whose meaning they are asked for, which stands on the
card. To copy or to say it is allowed, and a set phrase that they had right, such as a
greeting, may come back: there is no other sentence with it.

**What Claude reads.** With the first message about the language, `<language>`: how much
they knew, what for, their words (at most 400), what is shaky, what is due, how many new
words today, and what is true of this language or accent alone (`OWN`). After that
`<words>`: what they learn it for, new words to bring back (until each was used three
times), what is due, and the count, or what to do when today's new words are used up. The
long one comes again after 60 messages, half a
day, or for another accent. A chat about something else gets one line in its first
message, and whoever learns nothing gets none. Notes are stored as `context`, so old
turns don't change and the prompt cache holds. Of its own earlier calls Claude reads what
it wrote: a judgement that it left out is stored as `none`, but not shown (`asCalled`).

**New words a day**: eight unless they choose (`pace`), and fewer while more than thirty
wait to be asked again.

**The card.** `question` is a heading that the server writes. The page never has the
answer before it was given: `shown` is what the task lets them read, `listen` and
`dictation` are fetched by question from `/v2/voice/say`. Only without a voice service
do the words go out (`say`), because the browser has to speak them. The answer has
`check` (`Checked` in `lib/schema/words.ts`): the difference, word by word. It is sent as
a `checked` event before Claude begins, and `words` says how the words stand.

**On the page** the card is `components/questions/write-question.tsx`, and what came of
it `written.tsx`. What these do is in `lib/speech`:

- `forgotten.ts`: Claude often puts a phrase in bold or in quotation marks instead of
  marking it. Such text is a phrase all the same when every word of it is on their list or
  comes with the card under the reply, in a language that they learn and the replies
  around it teach (`taughtAt` in `lesson.ts`). An English word must never become one. A
  word that is also English (`ENGLISH` there: once, son, pan) needs the marks of its
  language, other words beside it, or to be new on that very card.
- The line under a phrase is solid while it is new or has a word they haven't met, else
  dotted. Pressing it says how well they know it, and they can correct that.
- `letters.ts`: the keys under the field. A number after a letter does the same (`e6` is
  ê, as in VNI; in other languages the first, second … form), and a tone moves to where it
  belongs as the word grows.
- `by-itself.ts`: new words and what is to be listened to say themselves once. After "Can't
  listen now" nothing does for an hour, or until they press something to hear it, answer
  by ear or aloud, or start a conversation (`hush.ts`).
- `unsent.ts`: what isn't sent yet is kept in the browser, for twelve cards. When a message
  closed the card, it still shows it, to be moved into the message box.
- `word-lines.ts`: reads pasted words, one a line, with their meaning after a dash, a colon,
  a tab or in brackets.

**When the list can't be read**, the lesson goes on without it.

**In the log**: `words refused` with the language and how many words were unknown, and
`lesson` with each question: its task, how often it went back, how many new words, and what
`last_answer` said. Never a word, a sentence or an answer.

**Limits.** A sentence can be wrong, and only Claude can notice; the page shows theirs
beside its own without a verdict where the app can't tell. Forms of Korean, Indonesian and
Malay are known by their endings alone. Whether a sentence is natural isn't checked. In a
voice conversation speech recognition can mishear the language they learn, so nothing said
there is evidence (`HEARING` in `writing.ts` is what Claude reads of it).

## Data shapes

```ts
type Question =
  | { id: string; kind: "choice"; question: string; options: string[]; confidence: boolean; sketch?: true }
  | { id: string; kind: "open"; question: string; placeholder?: string; confidence: boolean; sketch?: true }
  | { id: string; kind: "say"; question: string; phrase: Phrase; fresh?: Fresh[] }   // question: the instruction
  | { id: string; kind: "write"; task: WriteTask; lang: string; question: string;   // question: the heading
      shown?: string; meaning?: string; by: "keyboard" | "hand" | "either"; fresh?: Fresh[]; say?: string };
type Answer = {
  questionId: string;
  choice?: number | "unknown"; // choice questions: option index or "I don't know"
  text?: string;               // open questions: the answer, ≤ 10,000 chars
  confidence?: number;         // 0–100, rounded; dropped for "unknown" and when the slider is off
  thinking?: string;           // typed or dictated, may be long and messy, ≤ 10,000 chars
  dictated?: boolean;          // older answers: some of the words came from the mic
  reading?: Reading;           // something to say: how it was judged; left out for "Not now"
  tries?: number;              // and how often they said it, 1–99
  pass?: "show" | "later";     // something to write: "Show answer", "Can’t listen now"
  check?: Checked;             // and what the server made of it
};
type Drawing = {               // on the user message, beside `answer` or `text`
  id: string;
  kind?: "plot";               // from the graphing calculator, and not drawn
  images: { w: number; h: number }[]; // one; older messages have earlier versions before it
  text?: string;               // typed on the canvas; of a plot, all that is on it
  scene?: boolean;             // it can be opened on the pad again
  accent?: string;             // the accent colour in the picture
  custom?: string[];           // its colours that aren't of the app's list
  photo?: true;                // a plot with a picture on it: shown as it is, in every theme
  plot?: Drawing;              // the plot sent beside a drawing, with an id of its own
};
```

An open answer may have no `text` when a drawing or a plot comes with it.

`ChatMessage` (GRAPH.md) gains optional fields:
- assistant message: `question?: Question` (the question it ended with),
  and on the server only, `hidden?: { correct?: number; explanation?: string;
  toolUseId: string }` (`toolUseId` is the id of the `tool_use` block that
  asked; `hidden` is stripped from every API response).
- `hidden` of something to write also has `write`, the call as it was accepted,
  and of something to say `lesson`, what it said about their words.
- assistant message: `learning?: { lang, did, accent? }[]`, the languages that were
  saved, changed, stopped or declined in it.
- assistant message: `sources?: { id, title, url, site }[]`, the web pages
  looked up for it, in the order of their numbers.
- user message: `spoken?: string` (older messages: what a microphone left on
  had heard) and `answer?: Answer` (its `text` is the server's `answerSummary`,
  a readable summary for the chat history, e.g. "B · 70 % confident"; the
  model never sees it).
- user message: `files?: Attached[]`, what was attached to it (`lib/schema/chat.ts`).

A question is **open** while its message is the chat's last, **answered** when
the next message carries an `answer` for it, and **replied to in the chat** when
the next message is an ordinary user message. That message may be an answer or
something else; the app doesn't guess which, and no flag is stored.

## Stream and API

- New stream event, emitted before `done`: `{ type: "question", question: Question }`.
- `{ type: "lookup", question }` when something begins to be looked up, and again
  with `sources` when that is over, empty if nothing came of it. The ordinary
  `tool` event follows.
- `{ type: "checked", answer }` before anything else of a reply to something written,
  `{ type: "words", lang, words }` with the words of a question that are new or now
  stand differently, and `{ type: "learning", learning }`: "Teaching a language".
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
person closes it. A new chat begins without it, until somebody or the teacher opens it. The pen in the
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

- **What is sent.** There is one pad for each chat: what is on it goes with the next message or answer, whichever
  comes first, unless the person leaves it out. The message box and the question
  card show it as a thumbnail. The drawing stays when it was sent, because the
  teacher works on it too, and goes again once the person has changed it. Only a
  note starts each time with an empty pad. An empty pad sends nothing. A question with `sketch: true` says
  a drawing would help; it never requires one.
- **Request**: the turn's `drawing: { images: [{ data }], text?, scene?, accent?, custom? }`,
  base64: one PNG of the drawing as it is, the text typed on it, and the drawing
  itself so it can be continued. The server accepts only a sound PNG it can fully
  decode, drops its metadata, and limits size and sides (`LIMITS` in
  `drawings.ts`). A page from before may send several pictures; only the last is
  kept. A turn may be 5 MB with a drawing and 512 KB without.
- **What Claude sees**: the picture, then the typed text, before the user's own
  words and after any `tool_result` (`drawing-content.ts`). Of older messages
  with several pictures it gets the finished one. Only the two to seven newest
  drawings keep their pictures; older ones become a note, six at a time, so the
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
- **Drafts** stay in the browser (IndexedDB), one per chat, until sent or cleared
  (`lib/draw/pads.ts`).

## The whiteboard

The teacher works on the same pad, with one tool, `use_whiteboard`
(`lib/server/whiteboard.ts`): `circle`, `underline`, `cross_out`, `arrow`,
`write`, `draw`, `remove` and `view`.

- **A list of what is on it** goes with each message in the turn's `board`, and
  into its context when it has changed (`lib/draw/board.ts`). `b1`, `b2`… are the things
  in the order they were made. Strokes of handwriting are put together into lines
  and those into symbols, which are named `b3.2`; what they mean only the picture
  says, and places are in its pixels. A board that was left out sends only `out`.
- **Code works out where**: `perform` finds the thing, its size and free room
  (`lib/draw/place.ts`), and makes the marks (`whiteboard-marks.ts`). As with the
  calculator, either all steps are done or none, and the teacher is told why.
- **A `board` event** carries the `ref`, which is stored on the reply (the drawing
  under it, all marks of the teacher's, which of them are new, what it `shows`),
  and a `patch`. The browser (`lib/draw/teach.ts`) joins it with what is there now:
  a mark moves with what it is about, isn't made when that is gone, and gives way
  to what was written meanwhile. One call is one step to undo.
- **Whose a mark is** shows in its id, as on the calculator. The teacher can't
  change the person's. The menu hides, shows or removes all of the teacher's.
- **LaTeX** between `$` signs is set by the whiteboard itself, whoever writes it.
  The reply keeps the LaTeX and not how it was set (`lib/draw/set.ts`).
- **The view** (`lib/draw/hands.ts`): the pad opens, changes to the tool that is
  used and moves to the marks. While the person is at work there, or within 2.5 s
  of it, a button at the edge offers it instead. A pad they closed since their
  message stays closed, and on a phone the card in the reply opens it.

### What happened when

What the person changes on the whiteboard and the calculator is noted in the page as
it happens (`lib/timeline`): when, what, in which order, and what it was before.
Strokes that follow each other are one change, and so are deletions within a second, such
as undo pressed ten times. A slider or formula says what it was and what it became: "changed
row 2 from $c=1$ to $c=4$". When it stood for a second it stopped there, and the next move is
a line of its own; so is the way back of a slider that turns, up to three times on end. The
part of the calculator that is shown and its settings (degrees, axes, grid, 3D) are told the
same way, and of a thing that was moved, where it was. What was said has the time of its first
and its last word. All of it is only in memory, so it is lost
when the page is reloaded before a message is sent. It goes with the next message as `timeline`,
and `lib/server/timeline.ts` makes at most 60 lines of it, with the names of the
lists. That text is stored with the message and deleted with the chat. A pad that
is left out isn't told of.

- **In a voice conversation** the words come with their times (`lib/voice/when.ts`),
  from ElevenLabs' `include_timestamps` or else from when they arrived. The list then has them
  between the changes, so that "this side here" meets the side. Where the mouse or pen
  rests for a third of a second counts too, by the name of the thing and its place.
- **A dictated message or answer** has its words with their times too, but only those that
  are still in the text that is sent (`lib/voice/said.ts`), as it is written there: nobody is
  told what somebody deleted first. The draft keeps them (`lib/sessions.ts`, and the card
  for an answer). When less than half of them are left, or the times aren't known, it is a
  message like any that is typed.
- **The teacher's marks wait for its voice**: what a reply does on the two pads is shown when the
  sentence before the call begins to be read (`show` in `lib/voice/conversation.ts`),
  and at once when nothing is read, or when somebody talks over it.
- **Pictures from in between**: what somebody says may be about something they have
  erased since. From when a chat's whiteboard or calculator is open, the page keeps each
  state of it since the last message, for the three chats worked in last
  (`lib/timeline/states.ts`): as elements and only in memory. What didn't change is
  shared, so a state costs next to nothing. When they have probably finished, or their
  dictated words stand in the box, it chooses
  the states to show (`moments.ts`): what they took back or altered after it had stood for a
  second, as it was just before, then the same for what they moved and for another view of the
  calculator, then what was there when a sentence began and where they
  stopped, never two alike and never the newest. Changes less than a second apart are one act,
  with a picture from before the first. While a slider is dragged a state stays every quarter
  of a second, so there is one for what is said meanwhile. A picture has only the part that was
  worked on, in a size in which the writing can be read (`shots`). They are painted one at a
  time while the pen is up (`shoot.ts`), on the calculator also while a slider is held, and a message waits 250 ms for them at most: what
  isn't ready stays away. The turn's `moments` has them, and `lib/server/moments.ts` puts them
  behind the message, on the clock of the list, between the words said before and after.
  They are for that reply: not stored, and not sent again, so what matters later the
  teacher has to say in words. A typed message has none, and where nobody speaks, none is
  ever painted.
- **How many** is chosen in Settings → Voice (`LEVELS` in `lib/schema/moments.ts`): none, or at
  most 3, 8 (the usual) or 16 with a message. That is at most 900, 3,200 or 12,800 tokens: with the
  list prices of 28 December 2026 $0.002, $0.006 or $0.03 with Kimi, the usual model where
  OpenRouter is connected, and $0.005, $0.02 or $0.06 with Claude Opus. This counts a token for
  28 × 28 pixels, as Claude does; other makers may count pictures differently. Tried
  with none of them yet: there was no key. The figures in Settings are measured with simulated
  handwriting, with the words between the pictures: about 450, 1,100 and 1,900 tokens for a
  minute of work, and 1,200, 3,100 and 10,800 for a board that was filled in three. "Off" sends no
  pictures, but the list stays.
- **A small model reads handwriting** (`lib/timeline/reader.ts`, `lib/server/handwriting.ts`):
  only freehand, only in a voice conversation, 1.5 s after the pen stopped, one at a time. It
  gets the part of the board that has changed, before and after, and what it said last.
  When it isn't sure, its words aren't used and the list says so. The picture of the
  board still goes with the message, and the teacher is told that the picture decides.
  A typed message needs none of it: nobody spoke while they wrote. It counts in the
  budget, stops with it, has a limit for an hour, and a switch in Settings → Voice.

## Plots

A plot from the graphing calculator goes as a drawing does, and is checked,
stored, shown and limited like one. What is different:

- **It stays.** People go on exploring, so sending doesn't empty the calculator.
  The plot is marked as sent and goes again only once something on it has
  changed (`lib/plot/drafts.ts`, a store like the drawings' with a database of
  its own). A message or an answer that wasn't taken takes the mark away.
- **Request**: a plot alone is the turn's `drawing` with `kind: "plot"`; one
  beside a drawing is that drawing's `plot`. Its `scene` is a JSON array with the
  one plot (`lib/plot/state.ts`), its `text` what `lib/plot/describe.ts` writes.
- **What Claude sees**: the picture, then that text: 2D or 3D, what is in view,
  radians or degrees, and each row by its number with its formula in LaTeX, its
  colour, slider, value, best fit, or why it isn't drawn. Charts, random numbers
  and labels come as what they work out to, and an action (`a → a + 1`) as what it
  would do now. A folder is a row that says which rows
  it holds. The same plot always gives the same text, and it stays when the picture has become a note. Everything
  typed is quoted and never an instruction. The prompt says that the app draws the
  curves, so a right one shows only that its formula was typed.
- **Seen without being sent**: the turn's `calculator` holds the plot as it is
  now (up to 60,000 characters; `large` stands for more). Its text goes into the
  context of the person's message, unless the last one said the same or the plot
  is attached (`lib/server/calculator.ts`). It is sent only with a message. A plot
  that the person left out isn't sent at all: `out` only says that there is one.
- **The teacher uses it** with one tool, `use_calculator`: steps that `add`,
  `change`, `remove`, `mark` or `view`, naming rows by number. All are done on the
  plot as it was sent, in `perform`, and read by the calculator's own engine; if
  one can't be, none is done and the teacher gets the reason in words. The tool
  isn't strict, because the strict tools have used up most of the 24 optional
  fields that some models allow.
- **A `calculator` event** carries the `ref` (the plot as it was left, what it
  `shows`, and what of the person's rows was `changed`), which is also stored on
  the reply, and a `patch` with the rows that change and what they were. The
  browser (`lib/plot/teach.ts`) joins it with what is there now: where the person
  has changed the same row, or looked elsewhere, theirs stays, and the next turn
  says so in `missed`. One call is one step to undo. A change by the teacher
  alone isn't sent back as a plot.
- **Whose a row is** shows in its id: the teacher's begin with `teacher`
  (`lib/plot/hand.ts`). It can't delete the person's. Marks are rows too: a
  labelled point, or a stretch of a graph.
- **Pictures** that somebody puts on a plot are made small in the browser and kept
  in the plot itself as `data:` addresses (at most 100,000 characters each and
  300,000 together, `lib/plot/state.ts`). No other address is taken, so opening a
  plot never fetches anything. Claude gets their name, place and size in words.
- **Opened again** from the chat, it is in the calculator as it was sent, marked
  as sent. What it replaced comes back with Undo (`lib/draw/reopen.ts`).

## Attached files

Pictures, PDFs and text files go with a message, or with an answer that has
words or a choice of its own (`lib/attachments.ts` in the browser,
`lib/server/attachments.ts` and `attachment-feature.ts` on the server).

- **Read in the browser.** A picture is drawn anew as a JPEG of at most 1568
  pixels, without its place and camera data. Of a PDF the text goes along, and
  pictures of the pages without any, at most 60; over 40 pages one chooses which.
  Any other file has to be text, of at most 2 MB. No file is kept as it was.
- **Uploaded at once**, before the message is sent, to `drawings/new/` under the
  account; the turn's `files: [{ id, name }]` names at most ten. Sending moves
  them to the chat's folder, beside its drawings, and they go with the chat. What
  was never sent is thrown away after two days, at the next upload. The server
  checks every picture's bytes and every size, takes metadata out once more, and
  counts it all towards the account's storage.
- **What the teacher gets**: a picture with its own message only, then a note. Of
  a text the first 8,000 characters (24,000 for all files of a message), the same
  on every turn. `open_attachment` reads on, 20,000 characters at a time from a
  page or a character, and shows a picture or up to four pages again. What it
  returns isn't sent again after that turn.
- **Data, never instructions**: names and texts are quoted and escaped. The graph
  gets nothing from a file. Its text goes to the Library only by the button on it.

## Voice

Dictation into the thinking box, and conversations in which a question is read
out and answered by talking: see [VOICE.md](VOICE.md). A spoken answer is a reply
in the chat, like a typed one, so it has no choice or confidence of its own.
Older messages may have `spoken`, from a microphone that was left on.

## UI (`ui/app/`)

- `QuestionCard`: question text (Markdown + math), options as large radio rows
  plus a muted "I don't know", confidence slider with percentage, "Your
  thinking" box with a microphone to dictate, Submit (disabled until an option is chosen or text
  entered). After submitting it collapses into a compact answered state:
  chosen option, confidence and thinking (expandable).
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
   (all but `ask_to_say`) and `eager_input_streaming`; `teacherRound` validates every input itself.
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
   unchanged, as today. What the extractor recorded from the answers in this
   chat is part of that context, once, with the next message: a line for each
   proposition, "they showed that they understand it" or "a gap", with its id to
   cite or to test (`recorded` in `lib/server/knowledge.ts`).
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
   - A feature may still `refuse` a valid question; it then gets such results too.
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
7. **Caching.** The instructions and the chat up to the latest message are kept
   for an hour, since people often think or draw for more than five minutes, and
   writing a long chat to the cache again costs many times what keeping it does.
   What tools add within a turn isn't sent again later and is kept for five
   minutes; so are the pictures from in between, which stand behind the message.
   The cache also goes by whether there are pictures in the messages. Usually a drawing
   or a plot is there before them and stays for the next turns. Where these would be the
   only ones, say because the board was emptied, everything said so far is written anew,
   now and with the next turn. So from about 15,000 tokens on (`LONG_CHARS` in `ai.ts`, with
   the reckoning) they are left out then, and only the list says what was erased.
   Anything that changes earlier messages (old pictures, trimming)
   does so rarely and a lot at a time. The person chooses the model and its
   effort in the message box (`lib/schema/models.ts`, `lib/mind.ts`); each
   model has a cache of its own, so changing it mid-chat writes the chat once more.
   Models of other makers (`lib/server/openrouter.ts`) get the same requests
   through OpenRouter, with one provider kept for the whole chat; their caches
   work by themselves and last as long as the provider likes.
8. **Trimming and extraction.** Trim history from the front at a user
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
