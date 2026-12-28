# Interactive diagrams

**Since 28 December 2026 the teacher makes no more of these.** It shows things with
sketches, the whiteboard and the graphing calculator. What is described here still
shows those in older chats.

The teacher's normal way to show something the learner can change. It describes
the diagram as data in one `draw_diagram` call and the app draws it. There is no
second AI call, no generated code, no frame and no extra domain, so it shows
within seconds, costs little more than the reply around it, and works in
production as it is. Programmed pages ([INTERACTIVE.md](INTERACTIVE.md)) are for
what data can't express, such as many agents that meet. A picture that needn't
change is a sketch ([SKETCHES.md](SKETCHES.md)).

| Where | What |
| --- | --- |
| `lib/schema/diagram.ts` | The stored form |
| `lib/diagram/expression.ts` | The expressions: a parser and closures over a list of numbers |
| `lib/diagram/text.ts` | Labels and notes: words, `$maths$`, `{{live values}}` |
| `lib/diagram/model.ts` | Puts one together: order of the values, cycles, one state's shapes |
| `lib/diagram/{frame,lay,labels,drag}.ts` | The view, the pixels, where labels go, dragging |
| `lib/diagram/check.ts` | The teacher's call to the stored form, or what is wrong with it |
| `lib/server/diagrams.ts`, `diagram-prompt.ts` | The tools, the prompt and how it was left |
| `components/diagram` | The card, the drawing and the controls |

Write "show me a diagram" in `npm run dev:account`; "circle", "tangent",
"similar" or "market" in the message gives another (`lib/diagram/examples.ts`).
`npm run test:area diagram server` runs the tests.

## The format

- `controls`: sliders, choices and switches. They are the only state, all numbers.
- `values`: numbers worked out from others, and functions such as `f(x)`. With
  `edit`, the learner can rewrite a function's formula.
- `points`: named places. `drag` names the one or two controls that dragging
  changes. The point is drawn where its expressions put it, and dragging looks
  for the control values that bring it nearest to the pointer. So one rule covers
  points that move freely, along a line, round a circle or on a curve.
- `shapes`: line, polygon, rect, circle, arc, angle, curve, text. `show` hides
  one, `repeat` draws it several times.
- `notes`: up to six lines under the drawing. `view`: axes and ranges, for graphs.

Left out on purpose, because the app does it better: positions of labels, sizes
in pixels, the frame of a drawing, right-angle squares, ticks. The frame holds
all that the controls can reach and doesn't move while they do. A label keeps its
side until another is clearly better.

An expression can name only what the diagram declares and the listed functions.
Compiled, it reads and writes a list of numbers and never touches an object, so
`constructor.constructor("…")()` is a mistake in a formula like any other. The
same parser reads the learner's own formulas. Work per state is limited too.

## What is checked

`checkDiagram` returns up to eight problems at once, each with its place and what
to do, so that one more call puts it right: names, cycles, sizes, maths that
can't be typeset, controls and drags that change nothing. It then tries about 150
settings of the controls. Whatever is visible must have a value in all of them;
the teacher narrows a range, or hides the shape with `show`. Curves may have gaps.

`advice` lays the diagram out 340 px wide. Labels without room, or a start that
fills little of the view, are sent back once per reply; after that it is shown as
it is. After five calls the teacher goes on in words. ([The lab](LAB.md) can change
both.) A diagram that fails is never sent to the browser.

The tool's schema is plain, not `strict`: strict mode limits a schema's
complexity, doesn't check lengths or meaning, and we validate anyway. The result
gives the values at the start and at each control's ends, so that the teacher can
see a wrong formula before the learner does.

## Stored and sent

A reply keeps `diagrams: [{ id: "d_…", version, title, diagram }]` and places each
with `[[d_…]]`. With `base`, a new version goes on the new reply and the old reply
keeps its own. `publicDiagrams` lists the fields that leave the server.

`{ type: "diagram" }` says that one is being drawn, `{ type: "diagram", ref }`
brings it. How it was left goes with the next message in the turn's
`interactives`, as pages' states do. The server takes only declared controls and
formulas that parse, works out the values itself, and quotes the result as data in
`<diagram_state>`. In the browser it lasts until the app is reloaded.
