# Learnbetter on AWS and Neon

The web app runs at [learnbetter.dev](https://learnbetter.dev). The www address redirects to the root domain. Use [Terraform](terraform/README.md) for changes to the Sydney deployment. The CloudFormation stack keeps its original name, `kettle-notes`, to retain the API and S3 storage.

Sign in with the same Neon account to open synced notes. Browser storage is separate for each address. Finish syncing or export local changes at the previous AWS address before switching. Browser preferences, offline access and study schedules stay with the original address.

## Private access

Learnbetter accepts existing approved accounts only. Each member must have a verified email and a matching Neon user ID. Both the custom domain and the original API use the same policy. An email typed on the login page only filters requests. The server checks the actual identity returned by Neon after Google, GitHub or code verification and on every protected request. Anonymous visits load the home page at `/` (`next.config.ts`) and the sign-in page everywhere else, without a Neon lookup.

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

Agents connect to the remote MCP endpoint `https://learnbetter.dev/mcp` (Streamable HTTP, JSON responses, stateless) with `Authorization: Bearer <token>`. For example:

```sh
claude mcp add --transport http learnbetter https://learnbetter.dev/mcp --header "Authorization: Bearer fil_…"
```

VS Code, GitHub Copilot and other clients take the same URL and header in their MCP server configuration. Tools: `search_notes`, `read_note` and `list_notes`, plus `edit_note` (replace one exact passage), `write_note` and `append_to_note` for agents with write access. `write_note` refuses to replace a note unless the agent passes the `hash` it read, so concurrent edits are never overwritten silently. Agent edits sync to every device like any other change, and the manifest records which agent made each one. Every agent can read every note, and whatever it reads goes to that agent's model provider. Local agents can still use `memory-bridge` against a local folder.

## The desktop app on an account

The desktop app (`desktop/`) can work on somebody's account here. It keeps nothing of it: the account on AWS stays the only copy. Both sides use `lib/schema/desktop-link.ts`.

1. The app listens on a free port of 127.0.0.1 and opens `/auth/desktop?port=&state=&challenge=&name=` in the system's browser. Someone who isn't signed in does that on the same page. What the page was opened with waits in a cookie while they are at Google or GitHub. The page shows the account's address and what the computer calls itself, and connects only on a click.
2. The browser takes a code to `http://127.0.0.1:<port>/connected` and never anywhere else. The code works once and for two minutes, only with the secret behind the challenge (PKCE, S256), at `POST /auth/desktop/token`. The answer is a token, `lbd_…`.
3. The app sends the token as `x-learnbetter-desktop` with every request, and every route for a signed-in account accepts it (`lib/server/auth.ts`). The account still has to be on the approved list, with the same email address. A token can't connect another computer.

Only SHA-256 digests are stored: codes in `v2/desktop-codes/`, tokens in `v2/desktop-tokens/`, and the account's computers in `v2/<account>/desktops.json`. **Settings → Account** lists them, up to 20. Removing one there, or signing out in the app, ends its token with the next request.

Chats with models of one's own run on the person's computer and use the account's storage directly. `POST /v2/desktop-link {action: "open", storage}` gives the app, and never a page, AWS credentials for 15 minutes. They come from `DesktopRole` in `stack.yaml`, narrowed down to the one account by a session policy (`lib/server/desktop-access-aws.ts`):

- Read, write and delete `v2/<account>/*`, list only there, use the account's two vector indexes, and use the KMS key only through S3 and S3 Vectors.
- Never `usage/`, `agents.json` or `desktops.json`: what limits the account and who else has access to it. The role refuses these for every account. It has no permission for object versions, so what is overwritten or deleted can be recovered for 30 days.
- A computer that is removed keeps its credentials until they run out, for up to 15 minutes.
- The storage limit isn't enforced for these writes. S3 has no such limit to set.

`storage` is the number of the storage format (`STORAGE`). Raise it with every change to stored documents that an older app would damage or misread. An app with another number is told to update, and leaves the storage alone.

S3 says that an object doesn't exist (404) only to those who may list the bucket, and answers 403 to others. These credentials may list only under one prefix, which a request for an object doesn't have, so 403 is to be expected. AWS doesn't document that last step. `accountStorage` in `lib/server/desktop-access-storage.ts` works with either answer: after a 403 it finds out with a list whether the object exists.

After the first deployment, check with a connected app:

- `open` gives credentials, so `WebRole` may take `DesktopRole` and AWS accepts the size of the policy.
- With them, `GetObject` of a key of the account that doesn't exist gives 403 or 404, and through `accountStorage` always `NoSuchKey`. Also `HeadObject`.
- `PutObject` with `If-None-Match: *` on an existing object gives 412, and with an old `If-Match` too. The right `If-Match` writes.
- Listing `v2/<account>/` works. Without a prefix, and with that of another account, it gives 403.
- Reading and writing `usage/<month>.json`, `agents.json` and `desktops.json` gives 403, as does any key of another account.
- `QueryVectors` with metadata, `PutVectors` and `DeleteVectors` work on `n-…` and `p-…` of the account, and `CreateIndex` in an account that has none. Another account's index gives 403.
- After removing the computer, its next request gives 401.

## Local development

Run the account site on your machine, with no AWS and no sign-in:

```
npm run dev:account        # from the repo root, then open http://localhost:8787
```

- It runs the real app (`next dev`) over in-memory S3 and S3 Vectors. Notes, usage and search data are saved in `cloud/.dev-data/` (gitignored), so they survive restarts. Delete the folder to start fresh.
- You're signed in as a fixed dev account. Production data is never touched.
- Changes show in the open page when you save.
- Claude is real when the Anthropic SDK finds local credentials (`ant auth login`, or `ANTHROPIC_API_KEY`). API usage is then billed to that Console organization. Without credentials, chat replies with a note saying Claude isn't connected. `FAKE_AI=1` forces the stand-in.
- `PORT=9000 npm run dev:account` changes the port. To run a second server beside the first, also give it its own data and build folders: `PORT=9000 NEXT_DIST_DIR=.next-test LEARNBETTER_DEV_DATA=/tmp/learnbetter-dev npm run dev:account`.

To use the app instead of working on it, run `npm run local`: the finished build on the same address and data, also without a sign-in. Every view opens at once, because nothing is compiled while you wait. It builds only when something changed since the last time (into `.next-local/`). Run it again after a change: the site that is running goes on until the new build is ready, and then gives way to it. `LOCAL_CLAUDE=1 npm run local` uses your Claude plan, as `npm run dev:claude` does. The drawing lab is only in the dev server.

Only one server at a time can have a data folder. The second one says so and stops.

What signs everybody in is put into a build by `LOCAL_SITE` (`next.config.ts`), which only these two have. A normal build drops that code, `cloud/assemble.mjs` and `cloud/package.mjs` refuse one that has any of it, and the code itself refuses to run in a Lambda function or on an address others can reach.

Deploy to learnbetter.dev only when a change is ready (see the deployment guide).

## Staging

`npm run deploy:staging` tests and packages the app, then deploys to a separate `kettle-notes-staging` stack ([terraform-staging](terraform-staging/README.md)). It never changes production.

## AI chat

Signed-in accounts get a built-in chat backed by Claude Opus 5.6 through the Claude API. Claude uses the same tools as MCP agents, on the server, and edits notes directly. There is no review step. Edits sync to every device, and earlier versions stay in File recovery and in S3 object versions for 30 days. Note text is passed to Claude as data, and the system prompt tells it never to follow instructions found inside notes. Refused requests are retried by the API's server-side fallback (`fallbacks: "default"`).

No API key is stored. The Lambda role gets a short-lived token from AWS STS (`sts:GetWebIdentityToken`, outbound web identity federation is enabled on the account) and exchanges it for a Claude API token through workload identity federation. In the Claude Console, under Keys → Workload identity, the rule `learnbetter-ai` trusts only the `kettle-notes-WebRole-…` role, maps it to the `learnbetter-ai` service account and grants `workspace:inference` in the Default workspace. The IDs are stack parameters. If the role is ever recreated, update the rule's role ARN.

Replies stream from a separate Lambda function URL (`kettle-notes-chat`, 300 s timeout), because API Gateway can't stream and stops at 30 s. The signed-in app asks `/v2/ai` for a 15-minute token signed with a Secrets Manager key, then posts to the function URL with it. The function URL accepts requests only from `https://learnbetter.dev`.

## Limits

| Limit | Default | Where |
| --- | --- | --- |
| Estimated AI and voice spend per account per month | $20 | `AiMonthlyUsd` stack parameter |
| AI requests per account per day | 200 | `AI_DAILY_TURNS` |
| AI spend per request | $1 | `AI_TURN_USD` |
| Tool rounds per AI request | 12 | `ai.mjs` |
| AI chat history sent per request | 40 messages, 200,000 characters | `ai.mjs` |
| Agent (MCP) tool calls per account per day | 5,000 | `MCP_DAILY_CALLS` |
| Storage per account | 5 GiB, 50,000 files, 16 MiB per file | `STORAGE_BYTES`, `lib/server/store.ts` |
| Passes for ElevenLabs per account per day | 500 | `VOICE_PASSES` in `lib/server/usage.ts` |
| Phrases to practise per account per day | 1,000 | `SOUNDS_A_DAY` in `lib/server/usage.ts` |
| Languages per account | 10 | `MOST_LANGUAGES` in `lib/server/voices.ts` |
| Agents per account | 20 | `lib/server/agents.ts` |
| Computers with the desktop app per account | 20 | `lib/server/desktop-access.ts` |
| API Gateway | burst 20, 10 requests/s; static files burst 200, 100 requests/s | `stack.yaml` |

Counters live in `v2/<account>/usage/<YYYY-MM>.json`, updated with compare-and-swap. Spend is estimated from the token counts the API returns, at list prices, and for voice from what the page says it used (VOICE.md). Anthropic bills the real amount against the Console organization, so set a spend limit there too. When storage is full, sync can still delete and shrink files. **Settings → Usage & limits** shows every counter against its limit, and the chat shows this month's spend under the composer.

## Google and GitHub

Use the same Neon Auth branch as email sign-in. In the provider's web OAuth settings, set the homepage to `https://learnbetter.dev` and register the exact redirect URI below. Replace `<NeonAuthUrl>` with the branch URL including the final `/auth`.

| Provider | Registered redirect URI |
| --- | --- |
| Google | `<NeonAuthUrl>/callback/google` |
| GitHub | `<NeonAuthUrl>/callback/github` |

Configure both providers in Neon Auth. Keep their client secrets in Neon. GitHub needs its own OAuth app. For a production launch, replace any shared Google development credentials with a web client for Learnbetter. Trust `https://learnbetter.dev` and the exact API origin printed by `terraform output -raw site`. The www host redirects before sign-in.

Learnbetter starts sign-in with a same-origin POST to `/auth/social`. Neon returns the browser to `<Site>/auth/callback`, where Lambda exchanges the verifier with the browser's challenge cookie and redirects to a clean URL. Keep query strings, cookies and sign-in responses out of logs. Test both providers in a fresh browser, including cancellation, a page reload, signing out and signing back in to the same account.

## Deployment

This release adds a KMS key, an S3 Vectors bucket and IAM permissions to the `kettle-notes` stack, and switches the bucket's default encryption to SSE-KMS. Existing objects keep their SSE-S3 encryption; new objects use the KMS key. The deploying identity needs permissions for `kms:*` on the new key, `s3vectors:CreateVectorBucket`, and `kms:GenerateDataKey`. Deploy the stack before publishing the new client. A client from this release cannot sync against an older stack.

Rebuild the archive, then follow the [deployment guide](terraform/README.md). Keep the current Neon project and production branch. Changing identity providers or the account hash namespace can make existing data inaccessible. The public branch auth URL ending in `/auth` is the only Neon configuration the stack needs. With an empty `NeonAuthUrl`, the health endpoint stays available but sign-in and vault access return 503.

## Rebuild

From the source root with Node 24 and zip installed, run npm ci --ignore-scripts there and in cloud, then npm test and npm run package. `v2-test.mjs` covers per-note storage, search, agent tokens, MCP, AI chat with a scripted model, and limits against in-memory S3 and S3 Vectors. The notes test also asks the hosted chat to edit a note and checks the edit syncs back and shows in Settings. The notes test uses two isolated Chromium profiles and a loopback server running the real handlers. From the root, `node sync/cloud-test.mjs` runs the browser sync engine against the handlers, including migration. Run cfn-lint stack.yaml -r ap-southeast-2. The tests use synthetic identities and storage. Rebuild after editing the web client. The standalone web build without the server has no Neon session.
