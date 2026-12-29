# Learnbetter agent rules

- Commit after every change the user asks for, as soon as it works and its tests pass: one commit per request, with a message that says what changed and why. Don't leave finished work uncommitted. Committing doesn't mean pushing: push only when asked.
- Try changes on the local dev server (`npm run dev:account`, http://localhost:8787) before deploying. Deploy to learnbetter.dev only when the user asks.

# Map

Learnbetter is a Next.js app (App Router, TypeScript, Tailwind, shadcn/ui) on AWS Lambda. Read the docs of the installed versions, not your memory: Next's are in `node_modules/next/dist/docs/`.

| Where | What |
| --- | --- |
| `app/` | Routes only. `(app)/[[...view]]` is the one page behind every address of the signed-in app; the rest are route handlers |
| `components/{shell,chat,graph,questions,speech,interactive,sketch,diagram,draw,plot,pathway,voice,library,notes,settings,auth}` | One folder per area. `components/ui` is shadcn's: add with `npx shadcn add`, don't restyle in place |
| `lib/` | Browser code without markup: stores (zustand), API calls (`api.ts`), addresses (`route-path.ts`) |
| `lib/plot/` | The graphing calculator's maths and store. It runs in a worker (`engine.ts`), and `components/plot` shows it |
| `lib/speech/` | A language somebody learns: marked phrases, the words they know, and judging how they said a phrase. `cloud/sounds` (Python) works out the sounds it should have. See `cloud/SPEECH.md` |
| `lib/timeline/` | What happened on the whiteboard and the calculator while somebody talked, and the pictures of it that go to the teacher |
| `lib/schema/` | zod schemas and types both sides share |
| `components/lab`, `lib/figures` | The drawing lab at http://localhost:8787/lab, only in dev: every drawing, the options of their style (`lib/figures/style.ts`), and what is hard to read in them. See `cloud/LAB.md` |
| `lib/server/` | Server code. `services.ts` builds everything once; never import this from a client component |
| `proxy.ts` | Runs before every request: hosts, origins, staging password, content security policy |
| `cloud/` | AWS template, Terraform, packaging, and the old server (`*.mjs`), which uses the modules in `lib/server` |
| `tests/` | `browser/*.spec.ts` (Playwright), `support/` (mock account, page controls), `server/` |

The old app (`ui/`, `cloud/handler.mjs`) stays until every view is ported, then goes. Don't add to it. The old desktop app (`electron.cjs`), iOS, `factory/`, `kettlebot/`, `computer/` and `sync/` are separate, older programs.

## Conventions

- Colours, radii and shadows come from the variables in `app/globals.css`. `brand` is the user's accent colour; shadcn's `accent` is the hover colour.
- Move between views with `lib/route.ts`, never a full page load: a streaming reply has to survive it.
- Keep browser storage under the account's own scope (`lib/account.ts`).
- Answer keys and message context never leave the server: chats go out through `lib/server/public.ts`.
- Change stored documents with the `update` functions, which compare and swap. Don't change storage formats without a migration.

## The desktop app (`desktop/`)

`npm run dev:desktop`, in any checkout or worktree, opens the app on the code as it is, and keeps it so: components and CSS change in the open window, a route with its next request. Code the server uses from its start on (`instrumentation.ts` and all it imports, most of `lib/server`) starts the server again and the page loads anew; the app's own files start the app again. Run it again by hand after `npm install` and after a change to `desktop/live.mjs`.

- Its data is in `~/.config/Learnbetter/Dev`, never the installed app's, and both can be open at once. Two checkouts can't share it: give the second `LEARNBETTER_FOLDER`.
- Agents: a folder of your own in `LEARNBETTER_FOLDER`, and `desktop/tests/headless.sh npm run dev:desktop -- --ozone-platform=wayland` for a window nobody sees.
- `npm run desktop` builds and opens the finished app; `npm run desktop:test` tests both and needs that build and the site's (`npm run build`).

## Adding things

- **API route**: `app/v2/<name>/route.ts` with `export const POST = signedIn(async ({ account, input }) => …)` from `lib/server/http.ts`, and a typed call in `lib/api.ts`. Mock it in `tests/support/account.ts`.
- **Something Claude can do in a chat** (tool, prompt section, per-turn context, pictures, extra fields): a `ChatFeature` (`lib/server/ai.ts`) listed in `lib/server/services.ts`.
- **Stream event or message field**: add it to `lib/schema/chat.ts`, handle it in the one switch in `lib/sessions.ts`, and show it in `components/chat/message.tsx`.
- **View**: an entry in `lib/route-path.ts`, a folder in `components/`, a line in `components/shell/app.tsx`, and an area in `tests/run.mjs`.

## Tests

- `npm run test:changed`: what your uncommitted changes can affect (`npm run test:changed main` for a whole branch). Use this while working.
- `npm run test:area graph`: one area (`server`, `chat`, `graph`, `questions`, `speech`, `language`, `interactive`, `draw`, `plot`, `sketch`, `pathway`, `library`, `notes`, `at-work`, `settings`, `sign-in`, `dev`).
- `npm test`: everything, before committing.
- `npm run test:watch`: server and unit tests on save.
- `npm run test:visual -- -u` updates the pictures. Only for an intended change to the design.
- Views not ported yet are listed in `playwright.config.ts`; take one off the lists to port it. `npm run test:old` runs the suite on the old app.

Trials with a real Claude run locally on the user's own plan, never on billed API calls: `PORT=… NEXT_DIST_DIR=… LEARNBETTER_DEV_DATA=… npm run dev:claude` (`lib/server/local-claude.ts` says how it differs from the API).

Ports and temporary files are picked per run, so worktrees can test at the same time.
