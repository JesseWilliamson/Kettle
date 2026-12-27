# Idiolect

An app for learning a language from the words you know: cards that come back just
before you'd forget them, and conversation and stories that Claude keeps to words
you've met. Vietnamese comes with a word list; for other languages Claude writes one.

It is a program of its own. Nothing in it uses Fillament's code, and the folder can
be moved to its own repository as it is.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:8790.

- **Conversation, stories and new lists** need [Claude Code](https://code.claude.com/docs)
  signed in with your plan on the same computer. The app never uses an API key for Claude.
- **Pronunciation** needs [uv](https://docs.astral.sh/uv/) and a microphone. See `SPEECH.md`.
- **A voice** comes from the browser if it has one for the language. For ElevenLabs, set
  `ELEVENLABS_API_KEY` and a voice's id in `ELEVENLABS_VOICE_VI` (or `ELEVENLABS_VOICE`) in `.env.local`.

`IDIOLECT_MODEL` and `IDIOLECT_EFFORT` choose another Claude; `IDIOLECT_DATA` another folder than `.data`.

## Where things are

| Where | What |
| --- | --- |
| `lib/engine/` | The teaching rules, as plain functions: memory, pace, the order of cards, coverage. Start here |
| `lib/decks/` | Word lists that come with the app |
| `lib/talk.ts` | What a conversation is told about the learner, and what it proves they know |
| `lib/server/` | Claude (`claude.ts`, `tutor.ts`), voices, the sounds of a phrase |
| `lib/store.ts`, `lib/db.ts` | Words and reviews, in the browser's own database |
| `lib/speech/`, `sounds/` | Judging pronunciation, in the browser |
| `components/`, `app/` | What is shown |
| `docs/METHOD.md` | Why it teaches this way: each rule, its research, and the function it lives in |

Reviews are only ever added, never changed. How well a word is known is worked out
from them each time, so a better model of memory needs no migration.

## Tests

`npm test` runs everything; `npm run test:unit` and `npm run test:browser` (after
`npm run build`) one part. A stand-in answers for Claude in all of them.

## Limits

- It only answers on this computer, and has no accounts. Words live in one browser:
  save a copy in Settings now and then.
- Tones aren't judged, and Claude reads what you write but doesn't listen.
- No native speaker has checked the Vietnamese list, or anything Claude writes.
