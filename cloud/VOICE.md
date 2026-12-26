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

- A turn ends after 1.7 s of quiet, or 4.2 s when the words so far sound
  unfinished ("because", "um"). Going on while the text is being made joins the
  two pieces into one message.
- A service that notices the end of a turn itself (`turns`) decides instead. If it
  says nothing for 8 s of quiet, the page decides after all.
- The page's own voice mustn't interrupt it. The microphone is opened with echo
  cancellation, what is left of the voice is learnt as loudness and has to be
  exceeded, and words that were just read aloud are recognised as an echo. After a
  false alarm it goes back to the sentence it stopped at.

## Speech to text

`Transcriber` in `types.ts` is the whole interface. Today there is one, the
browser's own recognition (`browser-speech.ts`): free, but some browsers have
none, and most send the sound to their maker. A note says so once. Where there is
none, the buttons aren't there. Fillament gets only text and never keeps sound.

To add a service, write one file that returns a `Transcriber` and put it first in
`findTranscriber` (`index.ts`). It is expected to look like this: our server makes
a pass that lasts minutes, and the page opens a WebSocket with it, sends 16 kHz
sound, and gets words while they are said and an event when the person has
finished. `tests/support/transcriber.ts` is a scripted service of that shape, and
`conversation.test.ts` runs whole conversations on it. Such a service also needs:

- a `signedIn` route for the pass, with a daily limit and an opaque client id; the
  key never leaves the server, is never logged, and in production comes from
  Secrets Manager as in `lib/server/chat-token.ts`;
- its one host in `connect-src` (`proxy.ts`), only when it is set up;
- its name in the first-time note (`voice-notes.tsx`).

Send it sound, languages and at most a list of technical terms: no names, chat
text or notes.

## Reading aloud

`aloud.ts` cuts a streaming reply into sentences for the ear: no Markdown, maths
in words (`maths.ts`), and a short mention of code, tables, pages and diagrams. A
question is read with its options from the public question only, so its key can't
be heard. `Speaker` in `types.ts` is the interface; `browser-voice.ts` uses the
best voice on the device. Phones play sound only after a tap, so the tap that
starts a conversation unlocks it.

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
