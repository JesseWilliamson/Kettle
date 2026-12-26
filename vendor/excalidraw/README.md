# The drawing engine

The parts of [Excalidraw](https://github.com/excalidraw/excalidraw) 0.18.1 (MIT, see `LICENSE`) that the pad beside the chat uses, as source. The folders are upstream's `packages/{excalidraw,math,utils}` with the same paths, so a file here compares with the same file there. The app imports it through `excalidraw/index.ts`, which is ours and lists everything it uses. The controls are ours too, in `components/draw`.

**Kept as it was:** the canvas and its rendering, elements, freehand strokes, arrows and binding, shapes, text editing, selection, eraser, snapping, groups, history, copy and paste, export to a canvas, touch and pen handling, restoring stored drawings, and the actions behind every option in our panel (colours, fill, strokes, sloppiness, edges, arrows, text, layers, align, distribute, flip, styles, lock, text in shapes, editing points).

**Removed:** the interface (toolbar, menus, dialogs, colour and font pickers, sidebar, hints, styles), images, embeds, links, frames as a tool, collaboration, libraries, Mermaid, AI, charts, stats, search, command palette, laser pointer, image cropping, flowcharts, view and zen mode, SVG export, files and JSON, translations, analytics, and any function nothing here calls. The types of frames and embeds and the helpers for frames are still there: too much of the engine names them.

**Changed:**

- *Colours are names.* `$ink`, `$accent`, `$red-soft` and so on are stored, and `paint()` in `lib/draw/palette.ts` gives their colour in the current theme when they are drawn. The selection, handles, grid and snap lines use it too. There is no dark mode filter. `data/restore.ts` turns the colours of older drawings into names, and drops images, embeds and frames.
- *Fonts.* They come from `public/excalidraw/fonts` and nowhere else. Excalifont, the handwriting, is the default as upstream, with Inter for the Greek letters and signs it lacks; Nunito, Lilita One and Comic Shanns are for older drawings, and Inter, the site's own, for those that were made with it. Retired fonts turn into the nearest of these.
- A transparent canvas. The hand-drawn lines are upstream's (roughness 1).
- Actions have no label, icon or panel of their own: those are in `components/draw`. Changing the font doesn't try fonts on while hovering. The opacity takes `{ opacity, live }`, so that Undo takes back a whole move of the slider. *Zoom to the selection* is on Shift+2 as well as Shift+3.
- `components/App.tsx`: `render()` draws the canvases and then its children, our controls. `state.contextMenu` says where our menu opens. The keys that opened upstream's panels (`?`, S, G, Shift+F) call `onAsk`, and `covered` says what our controls cover when a drawing is brought into view. The page's pinch gestures are only taken on the canvas, and there is no `unload` listener.
- *Snap points.* A straight or curved arrow snaps to the middle of a shape's sides (`snapArrowEnd` in `element/binding.ts`), as upstream does since after 0.18.1. The binding then has a `fixedPoint` beside `focus` and `gap`, so the arrow stays there when the shape moves.
- *Keys.* As upstream after 0.18.1: Tab changes a shape (`actionConvertShape`), I, Shift+S and Shift+G take a colour from the screen, Ctrl+Delete clears, Alt+W fits a box to its text, E gives the last tool back, and Escape selects nothing.
- Strokes follow the pressure of a pen only: fingers drew twice as thick as a mouse.
- Text on the canvas gives the focus up when something else takes it.
- *Maths.* A text with `$LaTeX$` is set when it is finished. It stays a text element, so binding, fonts, colours, alignment, copying and editing are the engine's own: `text` and `originalText` keep the source, and `typeset` (`element/types.ts`) holds the finished lines, or null. `element/setText.ts` lays it out, `renderer/renderElement.ts` paints it, and `data/restore.ts` checks it. LaTeX that is wrong or half typed stays as it was written. `lib/maths` does the rest.
- An element may have `headScale` and `once`: the size of its arrowheads, and lines drawn once and not twice. Only sketches set them (`lib/sketch/paint.ts`).
- `scene/export.ts` paints with the colours it is given, and waits for the letters of maths.
- `import.meta.env` became `process.env.NODE_ENV`, and `lodash.throttle`, `es6-promise-pool`, `open-color` and `clsx` aren't needed.

**To compare with upstream:**

    git clone --depth 1 --branch v0.18.1 https://github.com/excalidraw/excalidraw /tmp/excalidraw
    for f in excalidraw math utils; do diff -rwu /tmp/excalidraw/packages/$f vendor/excalidraw/$f; done | grep -v '^Only in /tmp'

The commit that added this folder has the files untouched, so `git diff` from it shows every change since.
