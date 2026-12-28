# Voice: dictation, conversations and reading aloud

Two ways to talk, both in the message box, and one to listen (`lib/voice`,
`components/voice`):

- **Dictation.** The microphone in the message box, and the one in a question
  card's own box. The words go in at the caret, to be read and edited. Nothing is
  sent. Enter or the tick finishes, Esc or the cross throws it away. The box keeps
  its size. An answer with dictated words is marked `dictated: true`. When each word
  was said stays with the draft, for who worked on the whiteboard or the calculator
  meanwhile: see "What the model is told". It is known only from when the words arrived.
- **Conversation.** The waveform, where Send is while the box is empty. It
  listens, sends when the person has finished, reads the reply aloud while it
  streams and listens again. The box says what it is doing; the pill with the
  three dots ends it. Talking over it, or a tap on the box, interrupts. What is
  said and answered are ordinary messages, so typing, attaching, drawing and
  answering on a card work as always.
- **Read aloud.** The speaker under every reply, old or new, reads that reply from
  its start, with the voice of a conversation. While it does, the button says Stop.

Ctrl/⌘+Shift+M starts and finishes dictation where the focus is. In a
conversation it closes and opens the microphone.

## When it stops

One thing at a time, in one tab at a time: the newest tab gets the microphone.
Leaving the chat ends a conversation (a reply under way goes on) and writes
dictation into that chat's draft. So does a phone hiding the page. Signing out or
closing the page throws it away. Ten minutes without a word end a conversation.

A reply that is read aloud stops for all of that too: leaving the chat, a phone hiding
the page, signing out, voice in another tab. So it does for its button, Esc (anywhere
in the chat, unless a menu or a dialog there needs the key), another reply's button,
dictating, starting a conversation, and sending a message. A desktop tab that is only
out of sight reads on.

## Reading one reply

`voice.read` starts it in the click itself, because browsers let no sound play
otherwise. `reading.ts` goes from one sentence to the next. What is said comes from
`aloud.ts` as in a conversation: a question with its options, a diagram by its name.
Replies in a conversation are written to be heard, others aren't, so here a small table
(at most 12 rows and 4 columns, such as one of words to learn) is read row by row, without
a column of phonetic spelling.

- **The button** (`components/voice/read-aloud.tsx`): its dots pulse until the voice
  can be heard and move while it reads. A long reply is read from its top while the
  button is at its end, so while that is far out of sight a second one stands above the
  message box, and in the header of a pad that covers the chat. Nearer than 160 px it would
  lie over what one presses on a question's card. There is no button while a reply is still
  being written, for a picture on its own, and where the browser has no voice.
- **Again.** The sound of the reply that was read last is kept in the page (`again.ts`, ten
  minutes of it at most), whether a conversation or the button read it. So it begins at once
  the next time and isn't paid for again. Another voice chosen in Settings empties it; one
  chosen on another device is heard from the next reply on.
- **iPhones** with their ringer off mute what a page plays, unless it says that this is what
  people came for (`heard.ts`, Safari's Audio Session). Whoever borrows the voice to play
  something says so, and takes it back before a microphone opens, which it would prevent.
  Not tried on a real one.
- **During a conversation** the conversation waits, with its microphone closed so that
  it can't hear the voice (`voice.lend`). Afterwards it goes on at the sentence it
  stopped at, or listens. The button of the very reply it is reading starts that from
  the top instead, and what the conversation had left of it is dropped.
- **Others that play or record** on the page borrow the voice with `voice.lend` too,
  and give it what stops them: there is one of them at a time.
- **Not covered:** the app can't tell whether an interactive page makes a sound, as it
  runs in a sandbox. The sentence being read isn't marked in the text: rendered text
  doesn't know where in the reply it came from, and a mark looks torn across formulas.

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
  choose any voice of ElevenLabs' library in Settings, and remove one; without it
  they do that at elevenlabs.io. Give it no other scope, and a credit limit:
  a pass opens one connection, and how much is read on it can't be capped.
- **Passes.** `POST /v2/voice` gives the page a pass for one connection, for
  hearing or for reading, 500 a day for each account. The page then talks to
  `wss://api.elevenlabs.io` directly, which `proxy.ts` allows only with a key.
- **What it costs** counts towards the account's monthly AI budget; see below.
- **What it gets**: sound while someone dictates or talks, the words that are read
  aloud, phrases of a language someone is learning, and up to 30 technical terms of
  the chat (below). No name, address, notes
  or ids. Learnbetter never keeps the sound.
- **Hearing** (`elevenlabs-speech.ts`): connected only from the first sound of a
  voice to the end of the turn. It is paid by the time of the sound sent.
  In a conversation it asks for the times of the words (`include_timestamps`), for the
  list of what happened when (TEACHER.md). ElevenLabs doesn't say whether the end of a
  segment then comes once or twice, nor what the times count from, so either is taken,
  and times that can't be are replaced by when the words came. Not tried with the real service.
  In a language lesson it is told to expect that language too (below).
- **Reading** (`elevenlabs-voice.ts`): one connection for a reply, so it sounds like
  one piece, opened when the service says that the person has finished, and at the
  latest when the message is sent. For Read aloud it is opened by the click, so all of
  the following comes before the first word. A pass takes 0.2-0.6 s, connecting 0.3 s and
  loading the voice 0.8 s; after that a sentence sounds 0.3 s after it is sent
  instead of 1.3 s. A line that is open and not used costs nothing and is hung up
  after a minute. One sentence is
  asked for ahead of the one being read, as every letter sent is paid. To
  interrupt, the connection is closed. One that breaks off while it reads is replaced once in
  a reply, from the sentence it was in; after that the browser's voice goes on. The protocol
  gives square brackets, slashes and angle brackets meanings of their own, so they are taken
  out.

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
question is open, nothing comes from the graph, no phrase is added, and no word of its key or of the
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
sentence on, and a note says why. For an hour after that the page doesn't ask again. A
connection that is open is never cut for it. Read aloud costs the same as a reply read in
a conversation: 2,000 characters are $0.08, and nothing when it is the last one again.
Sentences that aren't reached aren't paid, except the one after the sentence it is stopped
in, and up to three phrases, which are kept.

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

Adam Tyler reads, unless the account chose another in **Settings → Voice**
(`lib/server/voices.ts`, `components/settings/voice-*.tsx`). The choice is in
`v2/<account>/voice.json`. The server names the voice with each pass. When the chosen
one is gone, Adam Tyler reads. When a voice gives no sound, the page tries Talia, which
ElevenLabs keeps for good, and then the browser's.

- **All voices** is ElevenLabs' whole library, searched, filtered and sorted there and
  loaded 40 at a time (`/v2/voice/library`; 12,000 in English in December 2026). A page is
  kept for ten minutes. Left out are voices that cost more than usual, refuse texts on terms
  of their own, or can't be added. The list of accents is ElevenLabs' too.
- **Yours** are the voices in the ElevenLabs account, which everybody who uses this server
  shares. ElevenLabs' premade voices aren't offered, because they end on 31 December 2026.
- **Choosing** one that isn't there adds it first, as only those can read. The plan
  limits how many there are, so another can be removed (`/v2/voice/remove`): only one that
  came from the library, not the chosen one, not one that says the phrases of a language
  (below), and not Adam Tyler or Talia. Somebody else here who had chosen it hears Adam
  Tyler.
- **Samples** are ElevenLabs' own and cost nothing. The page gives the id of a voice, and
  `/v2/voice/sample` fetches it, without the key, from ElevenLabs' addresses only and at
  most 3 MB. The one after it in the list is fetched ahead.

Adding and removing were tested only against a scripted service. ElevenLabs doesn't document
its error for a full plan, so any code with "limit" is taken for one, and a refusal
without a known code mentions it as a possible reason.

## Phrases of a language

Somebody who learns a language hears its phrases in a voice of its own, best a native
one. **Settings → Languages** (`components/settings/language-settings.tsx`) has the languages,
the accent of each and its voice, kept as `learning` in `voice.json`
(`lib/server/voices.ts`, `/v2/voice/learning`). Claude saves a language there too, with
how much they know and what they want it for (TEACHER.md, "Teaching a language").

- **Accents** are in `lib/speech/languages.ts`, with how ElevenLabs' voices are
  labelled for each. The first is where a language starts: Hanoi for Vietnamese. They
  are those the judge knows (SPEECH.md): it would mark down a phrase learnt from a
  voice with another accent. So another accent also needs another voice, and the one
  before is let go.
- **Choosing a voice** goes the way above: the same library, limits and errors
  (`components/settings/voice-picker.tsx`). It opens with the language and the accent as
  filters, and any other voice can still be found, since every voice speaks all
  languages of the model. "Northern" is wider than Hanoi: a search for "hanoi" finds those
  whose description names it.
- **Saying it** (`lib/server/speaking.ts`, `/v2/voice/say`): Eleven v4, which says a
  language best, where replies are read by the quicker v4 Turbo. The language is
  always given, since one or two words could be of several. The sound is kept in
  `v2/speech/<account>/`, under a key made of the model, voice, language and words, so
  the same phrase is paid for once in the 90 days that it stays there. The server makes it and knows its length, so
  nobody has to report what was used. What a question has them listen to is fetched
  with the chat's and the question's id instead: the page must not know the words yet.
- **Without a voice for the language** the one that reads replies says it: one of another
  language doesn't bring its accent along. The same when the chosen one was withdrawn or taken out.

A phrase of 20 characters costs $0.0016. Half an hour with 30 new phrases is about
600 characters, or $0.05, and hearing them again is free.

**In a reply that is read aloud**, each marked phrase is said by the voice of its language,
in the middle of what the usual voice reads. `aloud.ts` cuts a sentence at its marks
("The word", "xin chào", "means hello."). `phrases.ts` puts the two voices together, since
v4 Turbo takes one voice for each connection:

- A phrase that the teacher forgot to mark is one too when the page underlines it: both ask
  `forgottenIn` in `lib/markdown.ts`, with the words that the page has by then. In a
  conversation the words that a card introduces come after the text, which is read by then.
- A phrase is the sound that a press on it plays, so it is made and paid for once.
- Both go through the same `sound.ts`, a phrase about as loud as the usual voice. So one
  stop ends both, and a conversation doesn't take a phrase for the learner.
- Making a phrase takes a second or two. Up to three are asked for ahead, in a
  conversation as soon as their mark has arrived. A reply that begins with only a few words
  before a phrase waits for it at the very start, 1.5 s at most, and not after those words.
- The usual voice reads a phrase that can't be made or is more than 2.5 s late.
- Phrases in the browser's language stay in their sentence, unless they are learning that.
- The browser's own voices do the same, where it has one for the language.
- Of something to write, the heading is read, what stands there in their own language, and
  a sentence to understand or to copy in its voice (`sayQuestion`), never the answer. What
  is to be listened to is played by the card itself, since the page doesn't have the words.

**Hearing two languages.** Where someone talks in a chat about a language they learn, the
address names it as a further one (`secondary_languages`), next to the browser's. A chat is
about a language when its last four replies have a marked phrase or something to say in it
(`lib/speech/lesson.ts`). ElevenLabs says that this makes it surer which language it hears.
`multilang_mode` would follow any change of language, but they say that it mishears short
phrases more often. If a connection with further languages is refused, the page connects
once more without them, and leaves them out until it is loaded again. The browser's own
recognition takes one language only, so there foreign words arrive garbled.

Not tried with the real service: how short pieces such as "or" sound between two phrases,
and whether further languages go together with `turn_prediction`, the times of words and key
terms in another language. Its documentation doesn't say.

## Words for the ear

`aloud.ts` cuts a streaming reply into sentences: no Markdown, no phonetic spelling
(/sin˧ tɕaːw˨˩/), and a short mention of code, tables, pages, diagrams and sketches.
A question is read with its options from the public question only, so its key can't be
heard. `numbers.ts` puts numbers, money, dates, units and abbreviations in words, and
`maths.ts` formulas, by rules.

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

Who works on the whiteboard or the calculator and talks or dictates sends more: what they
did and when, between their words, and pictures of what stood there meanwhile, also of what
they have erased since. See "What happened when" in TEACHER.md.

## Older messages

Until 26 December 2026 a microphone could be left on, and what it heard went with
the next message as `spoken`. Chats keep it, the page shows it as "Said aloud",
and `lib/server/spoken.ts` still quotes it for the model in `<user_spoken>`.
Extraction still reads it. Nothing sends it any more.
