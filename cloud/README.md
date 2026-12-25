# Fillament on AWS and Neon

The web app runs at [fillament.xyz](https://fillament.xyz). The www address redirects to the root domain. Use [Terraform](terraform/README.md) for changes to the Sydney deployment. The CloudFormation stack keeps its original name, `kettle-notes`, to retain the API and S3 storage.

Sign in with the same Neon account to open synced notes. Browser storage is separate for each address. Finish syncing or export local changes at the previous AWS address before switching. Browser preferences, offline access and study schedules stay with the original address.

## Private access

Fillament accepts existing approved accounts only. Each member must have a verified email and a matching Neon user ID. Both the custom domain and the original API use the same policy. An email typed on the login page only filters requests. The server checks the actual identity returned by Neon after Google, GitHub or code verification and on every protected request. Anonymous visits load the sign-in page without a Neon lookup.

Neon Auth has email registration disabled. Its blocking `user.before_create` webhook points at the original API plus `/auth/registration`. The endpoint always denies new registrations, including first-time social logins. It ignores request data and has no side effects. Keep this hook active even when changing the app. Do not route OTP delivery through it.

The [deployment guide](terraform/README.md) explains how to maintain membership. Public sign-in traffic can still incur request charges. Only approved users can retrieve the workspace, request its keys, get S3 transfer URLs or create agent tokens. Agent tokens work only while their account stays on the approved list. Removing access cannot erase files previously saved on a device.

## How it works

- API Gateway HTTP API forwards the app, sign-in and sync requests to one ARM64 Lambda. Lambda serves a compressed HTML bundle with a verified account scope. No always-on server, NAT gateway, load balancer or separate auth database is needed on AWS.
- Neon Auth handles Google, GitHub and email code sign-in. The public branch auth URL is the only Neon setting in the stack. No Postgres password is required. Each protected request checks the upstream session against the private account list. Session cookies use Secure, HttpOnly and SameSite=Lax.
- My notes saves to an account-specific browser directory and syncs automatically. Each file is stored as its own S3 object under `v2/<account>/blobs/<sha256>`, and `v2/<account>/manifest.json` maps paths to those objects. Only changed files transfer, directly between the browser and S3 through signed URLs that expire after 90 seconds. A rename uploads nothing. Each file can be up to 16 MiB stored, which allows attachments of up to 12 MiB.
- Notes are encrypted in transit (TLS only; the bucket policy denies plain HTTP) and at rest with a customer-managed KMS key (`alias/kettle-notes-notes`) with S3 Bucket Keys. The service can read notes. That is what makes server-side search and agents work. CloudTrail records every use of the key. Disabling the key makes the data unreadable.
- A commit applies to exactly one manifest revision. A device whose revision is stale merges again: an edit on both sides keeps the server version at the original path and the local version in a conflict copy. Bodies no longer referenced are deleted seven days after their last reference. The bucket also keeps noncurrent versions for 30 days.
- After each commit the Lambda chunks changed Markdown notes, embeds them locally with the bundled potion-base-8M model (96 dimensions) and stores the vectors in S3 Vectors. Each account has its own index, `n-<account prefix>`, in the vector bucket `kettle-notes-vectors-<aws account>`. The vector bucket uses the same KMS key. Search is hybrid: vector similarity plus S3 Vectors full-text (BM25) on the chunk text, plus title matches. No note text goes to a third-party embedding service.
- The first time a device syncs after this release, it moves from the encrypted snapshot to per-note storage. The first device to move folds in the last snapshot from other devices before uploading. Later devices merge against their last snapshot baseline, so deletions and edits made elsewhere apply correctly. Once an account has a manifest, the server refuses snapshot writes with 410, so an outdated tab cannot publish changes that nobody would see. `/v1/notes-key` and the `v1/` objects remain only for this migration.
- Use Account sync → Enable offline launch only on a trusted device. The service worker can return the cached editor page on a failed navigation to the site root. It never caches the account key or API responses. Sign-out, session lock or switching accounts clears the offline page. Browser files and local recovery history remain readable to someone with access to this browser profile.
- Back up notes and attachments before moving unsynced work. Keep the recovery key outside the vault. Signing out leaves device files and recovery history on disk. FSRS scheduling state remains local. The iOS project and desktop app have not been migrated to this login.

## Agents over MCP

Open **Account sync → Agent access**, name the agent and choose **Read only** or **Read and write**. The token is shown once. The server stores only its SHA-256 digest. Revoking takes effect on the next request. Up to 20 agents per account.

Agents connect to the remote MCP endpoint `https://fillament.xyz/mcp` (Streamable HTTP, JSON responses, stateless) with `Authorization: Bearer <token>`. For example:

```sh
claude mcp add --transport http fillament https://fillament.xyz/mcp --header "Authorization: Bearer fil_…"
```

VS Code, GitHub Copilot and other clients take the same URL and header in their MCP server configuration. Tools: `search_notes`, `read_note` and `list_notes`, plus `edit_note` (replace one exact passage), `write_note` and `append_to_note` for agents with write access. `write_note` refuses to replace a note unless the agent passes the `hash` it read, so concurrent edits are never overwritten silently. Agent edits sync to every device like any other change, and the manifest records which agent made each one. Every agent can read every note, and whatever it reads goes to that agent's model provider. Local agents can still use `memory-bridge` against a local folder.

## Local development

Run the account site on your machine, with no AWS and no sign-in:

```
npm run dev:account        # from the repo root, then open http://localhost:8787
```

- It runs the real server code (`handler.mjs`) over in-memory S3 and S3 Vectors. Notes, usage and search data are saved in `cloud/.dev-data/` (gitignored), so they survive restarts. Delete the folder to start fresh.
- You're signed in as a fixed dev account. Production data is never touched.
- The web app rebuilds when you save (`vite build --watch`). Reload the page to see changes. Server code restarts automatically.
- Claude is real when the Anthropic SDK finds local credentials (`ant auth login`, or `ANTHROPIC_API_KEY`). API usage is then billed to that Console organization. Without credentials, chat replies with a note saying Claude isn't connected. `FAKE_AI=1` forces the stand-in.
- `PORT=9000 npm run dev:account` changes the port. To run a second server beside the first, also give it its own data folder: `PORT=9000 FILLAMENT_DEV_DATA=/tmp/fillament-dev npm run dev:account`.

Deploy to fillament.xyz only when a change is ready (see the deployment guide).

## Large libraries

The page is one HTML file, so a large library that few visits need stays out of it. Each folder in `lazy/` is built on its own and loaded the first time something asks for it, from `/lazy/` on the same origin. Files have a content hash in their names and are cached for good, apart from `manifest.json`, which names the current ones. They ship inside `lambda.zip`, so a deploy needs nothing extra.

To add one:

1. Add the package to the root `devDependencies` and create `lazy/<name>/index.ts` (or `.tsx`). Its exports are the interface to the app. Import the library's CSS there; fonts and images that the CSS or code refers to are included. An optional `lazy/<name>/vite.config.mjs` adds Vite settings, for example to leave out parts of the library.
2. Load it with `loadLibrary<typeof import("../../lazy/<name>")>("<name>")` from `ui/app/lazy.ts`. Use the import as a type only, or the library ends up in the page. The promise rejects when the library can't be loaded, for example offline: show that, with a button that calls it again.

`npm run build` and `npm run dev:account` build every library. Each becomes one script, which must stay under 4 MB compressed (a Lambda response is at most 6 MB). The content policy allows scripts, styles and fonts from `/lazy/` only, so remove any address on another site that a library loads from. A library that includes React has its own copy: give it an element to render into instead of returning components.

## Staging

`npm run deploy:staging` builds the app, runs the cloud tests and deploys to a separate `kettle-notes-staging` stack ([terraform-staging](terraform-staging/README.md)). It never changes production.

## AI chat

Signed-in accounts get a built-in chat backed by Claude Opus 5.6 through the Claude API. Claude uses the same tools as MCP agents, on the server, and edits notes directly. There is no review step. Edits sync to every device, and earlier versions stay in File recovery and in S3 object versions for 30 days. Note text is passed to Claude as data, and the system prompt tells it never to follow instructions found inside notes. Refused requests are retried by the API's server-side fallback (`fallbacks: "default"`).

No API key is stored. The Lambda role gets a short-lived token from AWS STS (`sts:GetWebIdentityToken`, outbound web identity federation is enabled on the account) and exchanges it for a Claude API token through workload identity federation. In the Claude Console, under Keys → Workload identity, the rule `fillament-ai` trusts only the `kettle-notes-WebRole-…` role, maps it to the `fillament-ai` service account and grants `workspace:inference` in the Default workspace. The IDs are stack parameters. If the role is ever recreated, update the rule's role ARN.

Replies stream from a separate Lambda function URL (`kettle-notes-chat`, 300 s timeout), because API Gateway can't stream and stops at 30 s. The signed-in app asks `/v2/ai` for a 15-minute token signed with a Secrets Manager key, then posts to the function URL with it. The function URL accepts requests only from `https://fillament.xyz`.

## Limits

| Limit | Default | Where |
| --- | --- | --- |
| Estimated AI spend per account per month | $20 | `AiMonthlyUsd` stack parameter |
| AI requests per account per day | 200 | `AI_DAILY_TURNS` |
| AI spend per request | $1 | `AI_TURN_USD` |
| Tool rounds per AI request | 12 | `ai.mjs` |
| AI chat history sent per request | 40 messages, 200,000 characters | `ai.mjs` |
| Agent (MCP) tool calls per account per day | 5,000 | `MCP_DAILY_CALLS` |
| Storage per account | 5 GiB, 50,000 files, 16 MiB per file | `STORAGE_BYTES`, `store.mjs` |
| Agents per account | 20 | `agents.mjs` |
| API Gateway | burst 20, 10 requests/s | `stack.yaml` |

Counters live in `v2/<account>/usage/<YYYY-MM>.json`, updated with compare-and-swap. Spend is estimated from the token counts the API returns, at Opus 5.6 list prices. Anthropic bills the real amount against the Console organization, so set a spend limit there too. When storage is full, sync can still delete and shrink files. **Settings → Usage & limits** shows every counter against its limit, and the chat shows this month's spend under the composer.

## Google and GitHub

Use the same Neon Auth branch as email sign-in. In the provider's web OAuth settings, set the homepage to `https://fillament.xyz` and register the exact redirect URI below. Replace `<NeonAuthUrl>` with the branch URL including the final `/auth`.

| Provider | Registered redirect URI |
| --- | --- |
| Google | `<NeonAuthUrl>/callback/google` |
| GitHub | `<NeonAuthUrl>/callback/github` |

Configure both providers in Neon Auth. Keep their client secrets in Neon. GitHub needs its own OAuth app. For a production launch, replace any shared Google development credentials with a web client for Fillament. Trust `https://fillament.xyz` and the exact API origin printed by `terraform output -raw site`. The www host redirects before sign-in.

Fillament starts sign-in with a same-origin POST to `/auth/social`. Neon returns the browser to `<Site>/auth/callback`, where Lambda exchanges the verifier with the browser's challenge cookie and redirects to a clean URL. Keep query strings, cookies and sign-in responses out of logs. Test both providers in a fresh browser, including cancellation, a page reload, signing out and signing back in to the same account.

## Deployment

This release adds a KMS key, an S3 Vectors bucket and IAM permissions to the `kettle-notes` stack, and switches the bucket's default encryption to SSE-KMS. Existing objects keep their SSE-S3 encryption; new objects use the KMS key. The deploying identity needs permissions for `kms:*` on the new key, `s3vectors:CreateVectorBucket`, and `kms:GenerateDataKey`. Deploy the stack before publishing the new client. A client from this release cannot sync against an older stack.

Rebuild the archive, then follow the [deployment guide](terraform/README.md). Keep the current Neon project and production branch. Changing identity providers or the account hash namespace can make existing data inaccessible. The public branch auth URL ending in `/auth` is the only Neon configuration the stack needs. With an empty `NeonAuthUrl`, the health endpoint stays available but sign-in and vault access return 503.

## Rebuild

From the source root with Node 24 and zip installed, run npm ci --ignore-scripts and npm run build. In cloud run npm ci --ignore-scripts, node build.mjs, then npm test. `v2-test.mjs` covers per-note storage, search, agent tokens, MCP, AI chat with a scripted model, and limits against in-memory S3 and S3 Vectors. The notes test also asks the hosted chat to edit a note and checks the edit syncs back and shows in Settings. The notes test uses two isolated Chromium profiles and a loopback server running the real handlers. From the root, `node sync/cloud-test.mjs` runs the browser sync engine against the handlers, including migration. Run cfn-lint stack.yaml -r ap-southeast-2. The tests use synthetic identities and storage. Rebuild after editing the web client. The standalone web build without the server has no Neon session.
