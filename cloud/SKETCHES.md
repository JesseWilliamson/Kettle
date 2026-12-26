# Sketches

Still pictures in a reply, in the hand of the drawing pad: for when seeing is
enough and nothing has to change ([DIAGRAMS.md](DIAGRAMS.md) is for that). The
teacher writes a few lines, or Mermaid, in one tool call. The server checks and
lays them out at once; the browser paints the result with Excalidraw's own
export. There is no second AI call and no editor.

| Where | What |
| --- | --- |
| `lib/schema/sketch.ts` | The stored form: marks (rect, ellipse, path, text, maths) in named colours |
| `lib/sketch/read.ts` | The language: lines to a scene, or what is wrong with each line |
| `lib/sketch/lay.ts` | The scene to marks: scale, boxes, axes, where labels go |
| `lib/sketch/text.ts`, `font.ts` | Labels laid out: words, and formulas on the same line |
| `lib/maths` | `$LaTeX$` to letters and strokes in the handwriting, here and on the pad |
| `lib/sketch/check.ts` | Both layouts, or all that is wrong; advice |
| `lib/server/mermaid.ts` | Mermaid to the same marks |
| `lib/server/sketches.ts`, `sketch-prompt.ts` | `draw_sketch`, `draw_mermaid` and the prompt |
| `components/sketch`, `lib/sketch/paint.ts` | Shows and paints one |

Write "show me a sketch" in `npm run dev:account`; a name from
`lib/sketch/examples.ts`, such as "circuit" or "lanes", gives another.
`npm run test:area sketch server` runs the tests.

## The language

One thing per line: what, where, how it looks: label.

```
A = (0, 0); B = (5, 0); C = (0, 12)
line A B extend muted
line A C thick accent: ?
line C B: 13 m
line A B thick: 5 m
angle B A C
dot B
```

It is text and not JSON because Claude wrote the same six pictures correctly at
once in both, and the text took 838 characters against 1,914. The full list of
words is in the tool's description. Scale, frame, sizes, the side of a label and
the square in a right angle are the app's work, so the teacher can't set them,
apart from a label's side (`left`, `right`, `above`, `below`, `inside`).

To add a thing: an entry in `KINDS` (`read.ts`), a few lines in `lay.ts` that put
marks, a word in the tool's description, and an example. Nothing in the browser
changes, because it only knows marks.

## Maths

`$…$` in a label is LaTeX, by the same rule as in chats, so "$5 and $6" stays
words; `$$…$$` sets it large. [MathJax](https://www.mathjax.org) 4 finds where
everything goes, and only that: it is given our letters' widths and heights, and
its drawing is read for places and never sent anywhere. Letters are Excalifont's
outlines; bars, roots, brackets, arrows, accents and signs are strokes as thick
as the letters. Fraktur, calligraphic and rare signs keep MathJax's outline, a
little bolder. So a formula is paths, the same in every browser and on the server.

| `lib/maths/` | |
| --- | --- |
| `find.ts` | Where the maths is in a text |
| `check.ts` | What LaTeX is let in, before MathJax sees it: a list of allowed commands, and limits |
| `set.ts`, `output.ts` | MathJax to a `Formula` |
| `formula.ts` | The stored form, checked again wherever one comes in |
| `lines.ts` | Words and formulas on lines, for the pad |
| `draw.ts` | Paints one on a canvas |
| `load.ts` | Loads the parts when there is maths |
| `signs.ts` | Our strokes for signs, brackets and arrows |
| `hand.ts`, `frame.ts` | Made: the outlines (`make-hand.py`) and the letters for MathJax (`letters.ts`) |

The LaTeX isn't trusted. Macros that load, link, run, style or define aren't on
the list, and only numbers, letters of a fixed table and paths leave `set.ts`.
What is wrong goes back to the teacher with its line. In the browser a reply needs
`hand.ts` only; MathJax itself loads on the server, and on the pad once somebody
types a `$`.

## Mermaid

Mermaid 13 reads and lays out on the server without a browser. `convert` takes
the shapes and words from its drawing by position and gives them the page's
colours; a colour given with `style` or `classDef` becomes the nearest named one.
Excalidraw's own converter needs a browser and doesn't do lanes.

Flowcharts with subgraphs, swimlanes, sequence, state, class and ER diagrams,
mind maps and timelines. Others are refused. `swimlane LR` is Mermaid's
`swimlane-beta`: each subgraph is a lane. On a phone, mind maps and timelines
become an indented list, and lanes turn if that is narrower.

Maths in a label gets a box of its true size through Mermaid's own hook for that,
and `convert` puts the formula in the box. Labels with braces or brackets need quotes.

The source isn't trusted. Settings (`%%{…}%%`, front matter) are refused, sizes
are limited, and links, clicks, HTML and styles have no way into a mark. Learners
never see a parse error: it goes back to the teacher with its line.

## Stored and sent

A reply keeps `sketches: [{ id: "s_…", version, alt, source, wide, narrow }]` and
places each with `[[s_…]]`. Both layouts are finished pictures of 1 to 7 kB
together, so an old chat looks the same whatever happens to the layout or to
Mermaid. The source stays on the server; `read_diagram` gives it to the teacher.
`base` makes a new version on the new reply.

`{ type: "sketch" }` says that one is being drawn, `{ type: "sketch", ref }`
brings it. At most three in a reply and five tries; [the lab](LAB.md) can change
that, and all sizes. One that is much too wide for a phone, or has labels without
room, goes back once and is then shown as it is.

The browser takes `narrow` when `wide` would have to shrink below 85%. The hand's
chance is seeded from each mark, so a sketch is the same picture every time.
`alt` is its text for screen readers, in a copied reply and when it can't load.
