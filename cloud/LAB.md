# The drawing lab

One page to look at every drawing the teacher made, change how drawings look,
and see what is wrong with them. With `npm run dev:account` it is at
http://localhost:8787/lab. A build has neither the page nor its calls, because
they show prompts and the sources of drawings.

It is laid out like Storybook, but it isn't Storybook: that lists examples
written in files, and the drawings that matter here come out of chats as they
are made. So the page asks the server for them.

| Where | What |
| --- | --- |
| `lib/figures/style.ts` | Every option with its usual value, its range and its name |
| `lib/figures/style.json` | The values kept in the lab instead of the usual ones |
| `lib/figures/issues.ts`, `look.ts` | Finds places that are hard to read; `look.ts` measures labels in the browser |
| `lib/server/lab.ts`, `app/v2/lab` | The drawings, laying them out in a style, notes, what the teacher is told |
| `lib/lab.ts`, `components/lab`, `app/lab` | The page |
| `lib/speech/sounds/all.ts` | The speech sounds that can be listened to |

`npm run test:area dev` runs its tests with those of the dev server.

## What it shows

- **Drawings**: from your chats, newest first, and the examples in
  `lib/sketch/examples.ts` and `lib/diagram/examples.ts`. Each is laid out again
  from its source, as a reply would show it on a computer and on a phone.
- **Style**: the options. A change is only seen in the lab and stays there after a
  reload. "Keep for the app" writes `style.json`, which goes into Git like any
  other change; the running server follows at once.
- **To look at**: what the finder found. Press a line to see the place, with the
  controls moved to where it shows. Below it is a field for your own words, kept in
  `drawing-notes.json` in the dev server's data folder (`cloud/.dev-data`).
- **Source**: what the teacher wrote. Change it to see the drawing, and what the
  teacher would hear about it. It is stored nowhere.
- **The teacher**: its instructions, tools and limits, read from the running
  server. Instructions are changed in `lib/server/*-prompt.ts` and `teacher.ts`.
- **Speech sounds**: every sound that a card of the speaking practice can show
  ([speaking practice](SPEECH.md)), to be listened to by somebody who can.

## Listening to the speech sounds

http://localhost:8787/lab/sounds shows one card after the other with its recording,
hum or example word. Vietnamese comes first, then its tones, then the sounds of other
languages by how often they come up. "Fine" goes on to the next and plays it; "Bad"
asks what is wrong. By keyboard: F, B, Space to hear it again, ↑ and ↓ for others.

What you said stays in this browser. The bad ones are listed at the bottom right,
and "Copy the list" copies them as text. When a sound gets another recording, it is
to be listened to again. Behind it are `components/lab/sounds.tsx` and
`lib/speech/sounds/all.ts`, which puts the list together.

## What a kept style changes

The hand, and everything about interactive diagrams, is applied where a drawing is
shown, so it also changes old ones. Sketches and box diagrams are stored laid
out: sizes and distances are for new ones.

## What is looked for

Words that touch each other, a line or a dot; words cut off, left out, under
10 px or showing code; a box diagram too wide for a phone; a drawing that takes
less than about half of its room. Interactive diagrams are looked through with
each control at its ends and in the middle.

Not whether a drawing is right, or clear. The teacher isn't told of these either:
it hears only what `advice` says (`lib/diagram/check.ts`, `lib/sketch/check.ts`).

## Adding an option

An entry in `OPTIONS` (`style.ts`) is all the page needs. Read the value from the
style that is passed along, or from `useStyle()` in a component, and never from
`style()` in the middle of a layout: then the lab can't try it.
