# Interactive pages

The teacher can put a page in its reply that the learner plays with. A builder
writes the page, a verifier runs it, and only a page that passes is shown. This
is the contract for `interactive/`. The design and its reasons are in
`docs/interactive-brief.md`; what production needs is in `PRODUCTION.md`.

`npm run dev` here opens a stand-in chat on http://localhost:8797 with scripted
replies. `npm test` runs everything; `BROWSER=<path>` runs the browser tests in
Chrome or Playwright's Firefox, `SHOTS=<folder>` saves screenshots.

## From request to page

1. The teacher calls `create_interactive` with `title`, `goal`, `brief`, one to
   five `facts`, and `base`: empty, or the id of a page in this chat to change.
   One try per reply.
2. The builder (`build.ts`) hands in a page, its controls, and `checks` with at
   least one for each fact: set these controls, wait, compare this value.
3. `checkPage` refuses what can't be made safe. `sealPage` rewrites the scripts
   and puts the guard, the kit and the page's own policy in front.
4. `verify(html, checks)` runs the sealed page. If it passes, a second, cheap
   call looks at the screenshots for what code can't see.
5. Problems go back to the builder, at most twice, and it mends the page with
   small edits. Then the tool fails and nothing is stored or shown.
6. The teacher gets the id and writes `[[i_…]]` where the page belongs.

A check can change only through `check_changes`, with a reason the reviewer
sees. Handing the page in again keeps the old checks.

Limits: $0.50 and 180 seconds a page, 200 KB of HTML. A call's `max_tokens` is
what the money left can buy. Every call is added to the month as it ends, and
reported to the turn through `ctx.spend`.

## Stored

    v2/<account>/interactives/<id>/<n>.json            never changes
    v2/<account>/interactives/<id>/<n>.state.json      the controls as last left
    v2/<account>/interactives/<id>/<n>.feedback.json   { vote, reason?, at }

A changed page is a new version under the same id. Each reply keeps
`interactives: [{ id, version, title, kind }]`, so old replies show old
versions. Deleting a chat calls `forget(account, chat)`.

## Events and routes

`{ type: "interactive", id, title, state, version? }`, where `state` is
`building`, `checking`, `repairing`, `ready` (with `version`) or `failed`. It is
repeated every ten seconds so that nothing closes a silent connection.

| Route | Body | Limit | Answer |
| --- | --- | --- | --- |
| `/v2/interactives/get` | `id, version` | 1 KB | `id, version, title, kind, html, state?, vote?` |
| `/v2/interactives/state` | `id, version, state` | 8 KB | `{}` |
| `/v2/interactives/feedback` | `id, version, vote, reason?` | 1 KB | `{}` |

`get` leaves out the facts, checks and source, which could answer a question the
learner hasn't yet. A chat turn may carry
`interactives: [{ id, version, state, error? }]` for the pages used since the
last message. It becomes `<interactive_state>` in that message's context, only
for pages of this chat, as short plain text called data.

## In the app

`ReplyWithPages` splits a reply at its tokens and gives each piece a fixed key,
so a page never reloads while text arrives after it. `InteractiveContext`
carries what the cards need from the app. `takeUsed(chatId)` goes with each
turn; `withoutTokens` is for copying. A page is loaded when it comes near the
screen.

## Messages with a page

Text only, JSON, from that frame's window. In: `waiting` (the loader), `ready`,
`state`, `height`, `error`. Out: the page itself, then `set`, `theme`
and `enter` (the person tabbed in). Nothing
over 4 KB is read, nor more than 40 a second; at 400 the page is dropped. State
is at most 40 flat values with strings of 60 plain characters. A page is never
sent account data, chat text or graph content.

## What holds a page in

| Layer | Stops |
| --- | --- |
| `sandbox="allow-scripts"`, on the frame and in the loader's policy | Reading the app or storage, opening windows, dialogs, leaving the frame |
| Loader on its own site with `Origin-Agent-Cluster: ?1` | Sharing a process with the app, in browsers that separate sites |
| The loader's policy | Every request |
| The page's own policy, naming the hash of each rewritten script | Code we haven't guarded: injected scripts, `onclick`, `eval`, string timers |
| Trusted Types filter and removed features | `<link>`, frames and WebRTC, which the policies don't stop |
| The app's `frame-src` | Leaking through the address when navigating |
| Time guard in every loop and function | Endless loops, recursion and promises: stopped after about a second |
| Message limits | Flooding the app |
| The frame is `inert` while a text field of the app has the focus, and the page is shown no key until the person presses on it or the app says they tabbed in | Catching what the person types elsewhere |

Why hashes and not a nonce: a page's code can read a nonce off a script and use
it for another. Why the guard is called first in each script: where the guard is
missing, such as in a frame a page made, the script stops before doing anything.

## What is still possible

- **Freezing.** One long call inside the browser, such as a bad regular
  expression or sorting a huge array, never returns to our guard. In Chrome and
  Firefox the page hangs and the app goes on; other pages in the chat share its
  process and hang with it. A browser that keeps both sites in one process
  freezes the tab. Safari is untested. The verifier catches a page that hangs
  while it is tested. After a freeze, the pages that were open wait for a click
  instead of freezing the tab again.
- **Memory.** A page can use a lot of it. Chrome ends the page's process; where
  the process is shared, the tab goes too.
- **A host name.** A page that navigates is blocked before it sends a request,
  but Chrome may already have connected, so the name it chose could be seen. All
  a page knows is itself and its own state.
- **Taking the focus.** Chrome 159 blocks every way we tried. In Firefox and in
  Chromium 138 a page can still take it for a moment, so letters typed in the app
  can be lost until the page is dropped. In Chromium the page is shown to see
  none of them; for Firefox the test tools can't tell.
- **Words to the teacher.** A page's state can hold short strings. They are
  marked as data, cut and stripped, not proven harmless.
- **Being wrong.** The same model writes the facts, the page and the checks. A
  passed page agrees with its facts; that doesn't make them true.
- **Browser bugs.** An escape from the browser's own sandbox is outside this.

## Wiring

1. Dependencies: `acorn`, `acorn-walk`, `parse5`. Use the app's `Invalid`.
2. Add `feature` from `createInteractives` to the chat's features. Give the tool
   context `signal`, `spend(usd)` and `roomUsd()`. Without them a page still
   counts towards the month but not the turn, and stopping a reply doesn't stop
   the builder.
3. Schemas: `interactives` on stored messages and on the chat turn, and the
   `interactive` event.
4. The three routes with their body limits; `forget` when a chat is deleted.
5. Client: `withEvent` for the event, `ReplyWithPages` in the message,
   `withoutTokens` for copying, `takeUsed` when sending, `InteractiveContext`,
   `interactive.css`.
6. `frame-src` with the loader's exact address in the app's policy, and the
   loader itself (`LOADER_HTML`, `loaderHeaders`), on 127.0.0.1:8788 locally.
7. `verify` through the verifier function in production.
8. Move the tests to Vitest and Playwright.
