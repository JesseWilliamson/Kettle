# Design brief: AI-made interactive diagrams in Learnbetter

**Repository:** https://github.com/JesseWilliamson/kettle (the product is called Learnbetter)
**Written against:** commit `22cc0f0`, 26 December 2026. If the code has moved on, trust the code and tell the owner what differs.
**Read first:** `CLAUDE.md`, `cloud/TEACHER.md`, `cloud/GRAPH.md`, `cloud/ai.mjs`

## 1. Goal

A user says "teach me X" and Claude can include an interactive page made for that idea, for **any** topic, including ones nobody planned for. The learner changes something, sees what happens, and talks about it with Claude.

**Example.** For "teach me herd immunity", Claude makes a page of moving dots with a vaccination slider. It asks the learner to predict what happens at 80 %, lets them try it, then asks them to explain the result.

### What good looks like
- **Novel:** topics are never limited to a list of diagram types.
- **Consistent:** every page looks and behaves like part of Learnbetter.
- **Checked:** broken or blank pages never reach the learner.
- **Correct:** the page is tested against facts stated before it was written.
- **Safe:** generated code can't read the account, use the network or hang the app.

### Not in scope
- A public gallery, or sharing one user's pages with another user.
- The Electron app, the iOS shell and the MCP endpoint.
- Audio, video, or loading libraries from the internet.

## 2. Main decisions

The owner has agreed to the two paths, with custom code as a main path. The remaining rows are this brief's design choices; raise a concern before departing from one.

| Decision | Why |
|---|---|
| Custom pages are full HTML, CSS and JavaScript | A fixed set of diagram types can't cover unpredicted topics |
| Editable graphs are data | Users should be able to change `sin(x)` to `2*sin(x)` themselves |
| A small kit is supplied but optional | It gives consistency without limiting what can be built |
| A separate builder call writes the code | The chat request has `max_tokens: 16000`, and code would fill the chat's context |
| No retrieval in the first version | There is nothing worth retrieving until good pages exist |

## 3. How it works

```text
Teacher Claude ── create_interactive(goal, brief, facts) ──▶ Builder Claude
                                                                │ page + checks
                                                                ▼
                                              Verifier: run, test, screenshot
                                                │ problems        │ passes
                                                ▼                 ▼
                                         repair (max 2)     save version in S3
                                                                  │
Teacher Claude ◀──────────── id, summary, controls ───────────────┘
      │ writes prose containing [[i_…]]
      ▼
Chat shows the page in a sandboxed frame ── learner's state ──▶ next chat turn
```

## 4. Tools for the teacher

Add these in a new `cloud/interactive.mjs`. Use the existing tool shape in `ai.mjs`: `{ name, description, inputSchema, run(input, ctx), label }`.

- Pass them to `createAi` only. `handler.mjs` builds one `tools` list for both chat and MCP, so don't add them there.
- Keep the tool list identical on every request. Changing it breaks the prompt cache.

```ts
create_interactive({
  title: string,        // ≤ 80 chars
  goal: string,         // the one idea the learner should take away
  brief: string,        // what they see, what they can change, what should surprise them
  facts: string[],      // 1–5 checkable claims, e.g. "With 0 % vaccinated, nearly everyone is infected"
  base?: string         // id of an existing page to change; brief then describes the change
}) → { id, version, title, summary, controls }

read_interactive({ id }) → { id, version, title, summary, controls, state }

create_graph(GraphSpec) → { id, version, title }     // phase 3
```

**Placement.** Claude puts `[[i_…]]` in its reply, as it does with `[[n_…]]` citations. In a turn that ends with a question, the token goes in the question's `message` field, so the page appears above the question card. The question tools need no schema change.

**Order matters.** Longer text written before a tool call is lost (see `TEACHER.md`). Tell Claude to call the tool first and write its explanation afterwards. A question must also be the only tool call in its round, so the page is made in an earlier round.

**Prompt section.** Add a short, constant section covering:
- Use a graph when editing the maths would help. Otherwise build whatever teaches the idea best.
- Make a page only when *changing something* teaches more than words. Most replies need none.
- Prefer **predict → try → explain**. Ask for the prediction before showing a page that gives the answer away.
- Never put a pending question's answer in the page, its title or its source.
- If building fails, teach without it. Don't mention internal errors.

## 5. The builder

One Claude call with its own system prompt, using the same model setting, refusal fallbacks and streaming pattern as `ai.mjs`. Use `max_tokens: 64000`. It returns its work through a tool:

```ts
submit_page({
  html: string,         // complete document, ≤ 200 KB
  summary: string,      // what it shows and how to use it; the teacher reads this
  controls: string[],   // e.g. "Vaccinated (0–100 %)"
  checks: Check[]       // at least one for each fact
})
type Check = {
  fact: number,                                    // index into facts
  set: Record<string, number | string | boolean>,  // values given to kit.set
  waitMs?: number,                                 // ≤ 3000, for simulations
  read: string,                                    // a key in the page's state
  op: "<" | "<=" | "==" | ">=" | ">",
  value: number | string | boolean,
  tolerance?: number                               // for == on numbers
}
```

- Validate the input yourself, and never run a call when `stop_reason` isn't `tool_use`.
- When repairing, the builder must fix the page, not loosen a check. It may change a check only if the check misstates its fact.
- **Time:** the chat Lambda and the browser both stop at 300 seconds. Give building and repairs 180 seconds in total.
- **Money:** record every call with `usage.recordModel`, and add its cost to the turn's `spent` so the `AI_TURN_USD` limit (default $1) still holds. `spent` is local to `run()` today, so expose something like `ctx.spend(usd)`.

## 6. The kit

One small script and stylesheet, inlined into every page. Aim for under 30 KB. Pages may ignore everything except `kit.ready`, `kit.state` and `kit.set`, which the checks need.

```ts
kit.slider({ key, label, min, max, step, value, unit })
kit.toggle({ key, label, value })
kit.choice({ key, label, options, value })
kit.button({ label, onClick })
kit.player({ step, reset })                  // play, pause, step, reset
kit.draggable(svgElement, { key, constrain }) // pointer and arrow keys
kit.onChange((state) => void)
kit.set(values)                              // same effect as using the controls
kit.state(extra?)                            // controls plus values the page computes
kit.ready()                                  // call after the first draw
```

- Expose Learnbetter's look as CSS variables, taken from `ui/app/app.css`: `--bg`, `--raised`, `--line`, `--text`, `--muted`, `--accent`, `--danger`, `--ok`, `--font` and `--r`. Support light and dark.
- Controls work by keyboard and touch, have labels, and respect reduced motion.
- Later, add `dsviz` (the owner's MIT-licensed diagram library). **npm has 2.1.0, which lacks the `dsviz/plot`-style imports in the 3.1.0 source**, so it must be published first.

## 7. Sandbox

Treat all generated code as hostile. Everything in this section marked *tested* was run in Chromium 159 only.

### Required layers
1. **Frame:** `<iframe sandbox="allow-scripts">`. Never add `allow-same-origin`. *Tested: the page couldn't read the parent or storage.*
2. **Separate site:** serve one static loader page from a different registrable domain. A subdomain of `learnbetter.dev` doesn't count, because browsers treat it as the same site.
3. **Policy on the loader's response:**
   `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; frame-ancestors <app origin>`
   *Tested (without `font-src`): fetches and image requests were blocked.*
4. **Policy on the app:** add `frame-src <sandbox origin>`. The app's `default-src 'none'` blocks frames today. This also stops the page navigating itself elsewhere to leak data (*tested*). The policy is assembled in `vite.config.ts`, `cloud/build.mjs`, `cloud/handler.mjs` and `cloud/dev.mjs`.
5. **Loop guards:** rewrite the page's scripts before saving so that a loop running over one second throws. Working code is in the appendix.

### Why loop guards are essential
| Case | Result |
|---|---|
| Infinite loop, same-site frame | **Froze the whole app** |
| Infinite loop, separate site, default headless Chromium | **Froze the whole app** |
| Infinite loop, separate site, `--site-per-process` | App kept working |
| Infinite loop with loop guards, same-site frame | Stopped after about 1 second |

A separate site helps only where the browser gives it its own process, so don't rely on it alone. Safari and Firefox still need testing.

### Limits on generated pages
Reject module scripts, external URLs, nested frames, inline event attributes such as `onclick`, and scripts that don't parse. The guard rewrites only inline classic scripts, so anything else would escape it.

### Messages between the app and the page
- Accept a message only if `event.source` is that frame's window. Its origin is always `"null"`, so it proves nothing.
- Allow only `ready`, `state`, `height` and `error`. Validate each, limit it to 4 KB, and rate-limit it.
- Never send the page account data, chat text or graph content.
- `document.open()` removes the loader's listeners, so the kit sets up its own.

## 8. Verifier

Runs each page in headless Chromium with all network requests blocked, and returns a report with screenshots. Put it behind one function, `verify(html, checks) → Report`.

1. The page parses, meets the limits above and calls `kit.ready` within 5 seconds.
2. There are no uncaught errors, including after every control is moved to its minimum, middle and maximum.
3. Every check passes.
4. It isn't blank and has no sideways scrolling at 360 px and 760 px wide, in light and dark.
5. Claude reviews the screenshots for overlap, unreadable labels and anything misleading.

If it fails, send the report to the builder, at most twice. If it still fails, return an `is_error` tool result and show the learner nothing.

- **Locally and in tests:** use `playwright-core` and `@sparticuz/chromium`, which are already dev dependencies.
- **In production:** use a separate Lambda with no access to S3, secrets or Claude, because it runs untrusted code.

These checks reduce mistakes but don't prove a page is right, since Claude writes both the facts and the page.

## 9. Storage, events and routes

**Storage.** Save each version at `v2/<account>/interactives/<id>/<version>.json`. Make ids with `newId("i_")`. Don't put page code in the chat document, which is limited to 4 MB.

```ts
type Interactive = {
  id: string; version: number; chatId: string; kind: "page" | "graph";
  title: string; goal: string; summary: string; controls: string[]; facts: string[];
  html?: string; checks?: Check[]; spec?: GraphSpec;
  report: object; usd: number; createdAt: string;
}
```

**Chat message.** Use `ctx.reply` to add `interactives: { id, version, title, kind }[]`. A message keeps the version it was created with.

**Stream event.** `{ type: "interactive", id, title, state: "building" | "checking" | "repairing" | "ready" | "failed" }`. Handle it in `onEvent` in `ui/app/sessions.ts`, and include it in the condition that sets `taken`.

**Routes.** Add each to the body-size table in `handler.mjs`:
- `/v2/interactives/get` `{ id, version }`
- `/v2/interactives/state` `{ id, version, state }`
- `/v2/interactives/feedback` `{ id, version, vote: 1 | -1 | 0, reason? }`

Deleting a chat deletes its interactives.

**Learner's state.** A chat turn may include `interactives: { id, version, state }[]` for pages the learner has used. Check they belong to the chat, limit their size, and add them to the message's existing `context`, quoted as data and never as instructions.

**Knowledge graph.** Using a page isn't evidence of understanding. Only answers to questions may enter the graph, as today.

## 10. In the chat

- **Don't put the frame inside the Markdown HTML.** `Markdown` in `ui/app/Message.tsx` replaces its HTML as text streams in, which would reload the page each time. Split the text at `[[i_…]]` and render keyed React components between the pieces.
- Hide a token that is still arriving, as `render()` does for `[[n_…]]`. Handle the token in `plain()` too.
- Show a token only if the message's `interactives` lists it.
- While building, show a card with the title and current stage.
- When ready, show the title, page, Reset, Full screen, and thumbs up or down with an optional reason: *confusing, wrong, broken, not my style*.
- Load a page only when it is near the screen. Keep its height between 120 and 900 px.
- If a page reports an error, replace it with a short message and a "Fix this" button, which sends a normal chat message.

## 11. Editable graph

```ts
type GraphSpec = {
  title: string;
  x: [number, number]; y: [number, number];
  sliders: { name: string; min: number; max: number; step: number; value: number }[];
  curves: { id: string; expr: string; label?: string }[];   // e.g. "a * sin(b * x)"
  points: { id: string; x: string; y: string; drag?: boolean }[];
}
```

- It runs in the app, not in a frame. Each expression is an editable field, and the curve updates as the user types.
- Parse expressions with a small parser that allows only numbers, listed variables, operators and named functions. Never use `eval` or `new Function`; the app's policy blocks them anyway.
- For an invalid expression, keep the last good curve and explain the problem beside the field.
- Edits are the learner's state. They don't create a new version.

## 12. Learning from feedback

- **Record for each page:** vote, reason, controls used, whether the next question was answered correctly, and confidence. Answers matter more than votes, because liking a page isn't the same as learning from it.
- **Personal preferences:** keep a short summary, such as "prefers stepping through". Add it to the user's turn, not the system prompt, which must stay constant for caching.
- **Reusing good pages (phase 4):** find up to three similar pages by goal and summary, using the existing embeddings and S3 Vectors. Give them to the builder as **examples to adapt**.
- **Between users:** never reuse automatically. Shared examples are files in the repository that the owner has reviewed and stripped of personal content.
- **Ranking:** smooth the scores, for example `(up + 3) / (votes + 6)`, so one vote doesn't beat many.

## 13. Build order

Each phase ends with passing tests and a demo on `npm run dev:account`.

### Phase 1: a page in a chat
Tools, builder, kit, sandbox, storage and chat display. Locally, serve the app from `localhost:8787` and the loader from `127.0.0.1:8788`, which count as different sites.
- [ ] A scripted builder reply appears at its token and survives a page reload.
- [ ] The page doesn't reload while the rest of the reply streams.
- [ ] Tests prove a page can't read the parent, use storage, fetch or navigate away.
- [ ] `while(true)` in a page doesn't freeze the app.
- [ ] Builder spending counts towards the turn and monthly limits.

### Phase 2: verification
**Don't deploy phase 1 without this.**
- [ ] Pages that throw, stay blank, overflow or fail a fact are caught, each with its own test.
- [ ] A repaired page is shown. A page that can't be repaired never is.
- [ ] "Make it show friction" creates version 2, and the earlier message still shows version 1.

### Phase 3: editable graph
- [ ] Changing `sin(x)` to `2*sin(x)` updates the curve.
- [ ] Claude knows about the edit in the next turn.
- [ ] Hostile expressions such as `constructor.constructor("…")()` are rejected.

### Phase 4: feedback and examples
- [ ] Votes, reasons and later answers are recorded.
- [ ] Retrieval is kept only if it improves the evaluation below.

## 14. Evaluation

Before tuning prompts, write 24 "teach me X" requests: 8 maths and science, 8 computing, and 8 unusual, such as how a bill becomes law, voice leading in music, or why bridges sway. Include some where a page would *not* help.

For each, record whether a page was right to use, first-try and final pass rates, time, cost, and a score from 1 to 5 for correctness, clarity and whether changing something teaches the idea. The owner scores a sample by hand.

Runs cost real money, so give the owner an estimate and get approval first.

## 15. Working rules

- Follow `CLAUDE.md`: commit each finished change with its tests passing. Push or deploy only when the owner asks.
- Add new test files to the `test` scripts in `package.json` and `cloud/package.json`. Use the fakes in `cloud/fakes.mjs` and scripted Claude replies as in `cloud/v2-test.mjs`.
- Record the final contracts in `cloud/INTERACTIVE.md`, in the style of `TEACHER.md`.
- The owner wants to learn from this work. At the end of each phase, explain the main design choice and one alternative you rejected, in a few plain sentences.

## 16. Questions for the owner

None of these block phase 1.

| Question | Needed by | Suggested default |
|---|---|---|
| Which separate domain will host the sandbox? | First deployment | A new, cheap domain used for nothing else |
| Will you publish dsviz 3.1.0 to npm? | Phase 3 | Yes; otherwise draw graphs with a small SVG plotter |
| What is the most one page may cost? | Phase 2 | $0.50, then adjust from measured costs |

## Appendix: tested code

### Loader page
Send it with the policy from section 7.

```html
<!doctype html>
<script>
addEventListener("message", (e) => {
  if (e.source !== parent) return;
  const { html } = e.data;
  document.open(); document.write(html); document.close();
}, { once: true });
parent.postMessage({ ready: 1 }, "*");
</script>
```

The `ready` here means the loader is waiting. Give it a different name from the kit's `ready` message.

### Loop guard
This needs `acorn` and `acorn-walk`. It stopped `while(true)` and `for(;;)` after about one second, and let a finite loop of 30 million steps finish.

```js
import { parse } from "acorn";
import { full } from "acorn-walk";

export function guard(src) {
  const edits = [];
  full(parse(src, { ecmaVersion: "latest", sourceType: "script" }), (n) => {
    if (!/^(While|DoWhile|For|ForIn|ForOf)Statement$/.test(n.type)) return;
    if (n.body.type === "BlockStatement") edits.push([n.body.start + 1, "__tick();"]);
    else edits.push([n.body.start, "{__tick();"], [n.body.end, "}"]);
  });
  edits.sort((a, b) => b[0] - a[0]);
  for (const [at, text] of edits) src = src.slice(0, at) + text + src.slice(at);
  return src;
}

// Inline this before the page's own scripts.
export const prelude = `(() => {
  let start = 0, n = 0;
  const channel = new MessageChannel();
  channel.port1.onmessage = () => { start = 0; };
  window.__tick = () => {
    if (++n & 255) return;
    const now = performance.now();
    if (!start) { start = now; channel.port2.postMessage(0); return; }
    if (now - start > 1000) throw new Error("Loop ran for over 1 s");
  };
})();`;
```

Nested loops without braces were also checked and rewrite correctly.

**Known gap:** time is checked only every 256 passes, so a loop whose body is very slow can run well past one second. Test this and adjust the interval if needed.
