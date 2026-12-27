# Voice: dictation and conversations

Two ways to talk, both in the message box (`lib/voice`, `components/voice`):

- **Dictation.** The microphone in the message box, and the one in a question
  card's own box. The words go in at the caret, to be read and edited. Nothing is
  sent. Enter or the tick finishes, Esc or the cross throws it away. The box keeps
  its size. An answer with dictated words is marked `dictated: true`.
- **Conversation.** The waveform, where Send is while the box is empty. It
  listens, sends when the person has finished, reads the reply aloud while it
  streams and listens again. The box says what it is doing; the pill with the
  three dots ends it. Talking over it, or a tap on the box, interrupts. What is
  said and answered are ordinary messages, so typing, attaching, drawing and
  answering on a card work as always.

Ctrl/⌘+Shift+M starts and finishes dictation where the focus is. In a
conversation it closes and opens the microphone.

## When it stops

One thing at a time, in one tab at a time: the newest tab gets the microphone.
Leaving the chat ends a conversation (a reply under way goes on) and writes
dictation into that chat's draft. So does a phone hiding the page. Signing out or
closing the page throws it away. Ten minutes without a word end a conversation.

## Whose turn it is

`conversation.ts` decides, from loudness (`hearing.ts`) and words (`words.ts`):

- ElevenLabs notices the end of a turn itself. The page then waits another 1.5 s,
  and 4.2 s when the words sound unfinished ("because", "um"), as people who
  explain stop to think. If the service says nothing for 8 s of quiet, the page
  decides after all.
- With the browser's recognition a turn ends after 1.7 s of quiet, or 4.2 s when
  unfinished. Going on while the text is being made joins the two pieces.
- The page's own voice mustn't interrupt it. The microphone is opened with echo
  cancellation, what is left of the voice is learnt as loudness and has to be
  exceeded, and words that were just read aloud are recognised as an echo. After a
  false alarm it goes back to the sentence it stopped at.

## ElevenLabs, or the browser

With a key, ElevenLabs hears (Scribe v3 live) and reads (Eleven v4 Turbo). Without
one, or for ten minutes after it refused (quota, limit, an error), the browser
does both: free, but some browsers can't, and most send the sound to their maker. A
note says so quietly. Where there is neither, the buttons aren't there.

- **The key** is `ELEVENLABS_API_KEY`, in `.env.local` for local development. In
  production the server reads it from the secret `ELEVENLABS_SECRET_ARN` names
  (`cloud/terraform`, `elevenlabs_secret_arn`). It needs the scopes Text to
  Speech, Speech to Text and Voices (read). With Voices (write) somebody can also
  choose a voice for a language straight from ElevenLabs' library; without it they
  add the voice at elevenlabs.io first. Give it no other scope, and a credit limit:
  a pass opens one connection, and how much is read on it can't be capped.
- **Passes.** `POST /v2/voice` gives the page a pass for one connection, for
  hearing or for reading, 500 a day for each account. The page then talks to
  `wss://api.elevenlabs.io` directly, which `proxy.ts` allows only with a key.
- **What it costs** counts towards the account's monthly AI budget; see below.
- **What it gets**: sound while someone dictates or talks, the words that are read
  aloud, phrases of a language someone is learning, and up to 30 technical terms of
  the chat (below). No name, address, notes
  or ids. Fillament never keeps the sound.
- **Hearing** (`elevenlabs-speech.ts`): connected only from the first sound of a
  voice to the end of the turn. It is paid by the time of the sound sent.
  In a conversation it asks for the times of the words (`include_timestamps`), for the
  list of what happened when (TEACHER.md). ElevenLabs doesn't say whether the end of a
  segment then comes once or twice, nor what the times count from, so either is taken,
  and times that can't be are replaced by when the words came. Not tried with the real service.
- **Reading** (`elevenlabs-voice.ts`): one connection for a reply, so it sounds like
  one piece, opened when the service says that the person has finished, and at the
  latest when the message is sent. A pass takes 0.2-0.6 s, connecting 0.3 s and
  loading the voice 0.8 s; after that a sentence sounds 0.3 s after it is sent
  instead of 1.3 s. A line that is open and not used costs nothing and is hung up
  after a minute. One sentence is
  asked for ahead of the one being read, as every letter sent is paid. To
  interrupt, the connection is closed. The protocol gives square brackets, slashes
  and angle brackets meanings of their own, so they are taken out.

`Transcriber` and `Speaker` in `types.ts` are all the rest knows, so another service
is one file each. `tests/support/elevenlabs.ts` is a strict script of both
protocols. Tests blank the key, and a test that would reach ElevenLabs fails.

## The words it listens for

Each pass to hear comes with the technical terms of the chat (`key-terms.ts`, by
rules, no model): rare words, names such as "Krebs cycle", and what the teacher set
in bold, the newest and most special first, at most 30. They come only from the
teacher's words that the page shows (`publicChat`) and, near what the chat cites,
from propositions that chats alone put in the graph. In a language lesson the newest
phrases that the teacher marked come first, up to ten, so that they are heard right
in the middle of an English sentence. What the person wrote, their
name and address, and replies that read or cite their notes are left out. While a
question is open, nothing comes from the graph, and no phrase is added, and no word of its key or of the
propositions it tests, even if it is in the chat already; options all count alike.

The page sends them as `update_keyterms` before the first sound, not as `keyterms`
in the address: ElevenLabs keeps addresses in a request log. A list it refuses
changes nothing, and if a connection ends for it, the next goes without.

Tried once with eight hard sentences in a synthetic voice (26 December 2026): without
terms seven were right, and "Heteroskedasticity breaks the standard errors" became
"He proved that this breaks the standard errors"; with 18 terms all eight were. They
can also mislead: "The oiler greased the crab's cycle on the bays" became "The
Euler, Grease, the Krebs cycle, and the Bayes" (without: "The Euler-Grease the Krabs
cycle on the bays"). Everyday sentences with "bays" and "crabs … cycle" stayed right.

## What it costs

Sound is $0.22 an hour, $0.05 more with key terms, reading $0.04 per 1,000 characters,
and phrases of a language $0.08 (`VOICE_RATES` in `lib/server/usage.ts`). Both go into the same monthly budget as the model
(`AI_MONTHLY_USD`), and Settings → Usage & limits shows the voice's part. When the
budget is used up there is no pass: the browser listens and reads from the next
sentence on, and a note says why. A connection that is open is never cut for it.

The server doesn't see the sound or the text, so the page says what each pass was
used for (`lib/voice/used.ts`): seconds of sound or characters sent, also when the
connection broke off, was interrupted or was tried again. It says so with the next
pass it asks for, so that this takes no write of its own, or alone after a minute
(`/v2/voice/used`), and at once when the page is hidden or closes. The account's
usage document keeps each pass (`voice.open`) until then:

- A report counts once, only for a pass this account was given, and at most for
  what one connection can use (600 s, 20,000 characters).
- A pass that was made ahead and not used is reported as 0.
- A pass nobody accounts for within 45 minutes is charged: the first ten in a
  month as an ordinary turn (30 s, 500 characters), any more as a page that keeps
  silent (600 s, 2,000 characters; at most $0.08).

**What this can't prevent.** A changed page can report less than it used, even 0,
and the server can't tell. ElevenLabs has no figure to check it with: their
request log lists a connection and how long it was open, but not its sound or
characters, and minutes later. The 500 passes a day bound the hearing (at most
$23 a day), but nothing bounds how much is read on one pass except the credit limit
of the key, so set one. Passes that are open when a month ends aren't charged.

## The voice

Adam Tyler reads, unless the account chose another in **Settings → Voice**. The list
is the voices added to the ElevenLabs account (at most 12, refreshed every ten
minutes): add one there and it can be chosen here. ElevenLabs' premade voices aren't
offered, because they end on 31 December 2026. The choice is in `v2/<account>/voice.json`.
The server names the voice with each pass. When a voice gives no sound, the page
tries Talia, which ElevenLabs keeps for good, and then the browser's. Samples are
ElevenLabs' own, pass through `/v2/voice/sample` and cost nothing.

## Phrases of a language

Somebody who learns a language hears its phrases in a native voice. **Settings →
Voice → Languages you're learning** has the languages, the accent of each and its
voice, kept as `learning` in `voice.json` (`lib/server/voices.ts`, `/v2/voice/learning`).

- **Accents** are in `lib/speech/languages.ts`, with how ElevenLabs' voices are
  labelled for each. The first is where a language starts: Hanoi for Vietnamese. They
  are those the judge knows (SPEECH.md): it would mark down a phrase learnt from a
  voice with another accent.
- **Voices to choose from** (`/v2/voice/library`): first those in the account at
  ElevenLabs that are labelled with the language, then up to 30 of its library, the
  most used first. Left out are voices of another main language, those that cost more
  than the usual rate, and those that check each text. Many owners label theirs only
  "standard", so voices that name the city in their description are searched for too,
  and those come first.
- **Choosing one of the library** adds it to the account at ElevenLabs, only then
  and only by the person's click, which needs Voices (write). Voices that are in the
  account already need nothing, and show up when the list is opened again.
- **Saying it** (`lib/server/speaking.ts`, `/v2/voice/say`): Eleven v4, which says a
  language best, where replies are read by the quicker v4 Turbo. The language is
  always given, since one or two words could be of several. The sound is kept in
  `v2/<account>/speech/`, under a key made of the model, voice, language and words, so
  the same phrase is paid for once. The server makes it and knows its length, so
  nobody has to report what was used.
- **Without a voice for the language** the usual voice says it: every voice speaks
  all languages of v4, and one of another language doesn't bring its accent along.
  The same when the chosen one was withdrawn.

A phrase of 20 characters costs $0.0016. Half an hour with 30 new phrases is about
600 characters, or $0.05, and hearing them again is free.

**In a conversation** the usual voice reads marked phrases like the rest of a reply.
For the native one, a reply would have to be cut at each mark, since v4 takes one
voice per connection; the phrases asked for ahead of time, as each takes a second or
two; and two sources of sound played in turn, which stop together when somebody
interrupts. Hearing expects one language. Scribe v3 Live can follow a change of
language inside a sentence (`multilang_mode`), but ElevenLabs says that short phrases
are then more often wrong and other people's talk gets in: try it on real speech first.

## Words for the ear

`aloud.ts` cuts a streaming reply into sentences: no Markdown, and a short mention
of code, tables, pages, diagrams and sketches. A question is read with its options from the
public question only, so its key can't be heard. `numbers.ts` puts numbers, money,
dates, units and abbreviations in words, and `maths.ts` formulas, by rules.

A sentence with maths is also given to Claude Haiku 5.5 (`lib/server/spoken-maths.ts`,
`/v2/voice/maths`), which says it as a teacher would. It is asked up to three
sentences ahead of the voice (`phrasing.ts`), and counts towards the account's
monthly AI budget. The rules' words are read when it takes longer than 1.5 s of
silence, fails, the budget is used up, or its answer looks wrong: LaTeX left in
it, a number or the lesson's words missing, or far too long. Sentences it has said
are remembered.

## What the model is told

A turn from a conversation has `aloud: "spoken" | "typed"`. The `ChatFeature` in
`lib/server/conversation.ts` turns it into a note for that turn: the reply will be
read aloud, so keep it short and speakable, and spoken words may be misheard. It
is not stored with the message or shown.

## Older messages

Until 26 December 2026 a microphone could be left on, and what it heard went with
the next message as `spoken`. Chats keep it, the page shows it as "Said aloud",
and `lib/server/spoken.ts` still quotes it for the model in `<user_spoken>`.
Extraction still reads it. Nothing sends it any more.
