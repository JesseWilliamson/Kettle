# Hosted AI for Kettle accounts

Select **Chat settings → Neon AI** in the signed-in web app. This enables GPT-5.4 nano for that chat and its Study tutor. Each model call uses the operator's prepaid [Neon AI Gateway credits](https://neon.com/docs/ai-gateway/prepaid-credits). Local extraction stays the default. The desktop ChatGPT plan, Ollama, local OpenAI bridge, ACP, Factory and bot computer remain separate. None falls back to this paid route.

## Starter allowances

| Scope | Limit |
| --- | --- |
| Verified account across devices, bots and vaults | 10 model calls in any 60 seconds, 40 per UTC day |
| Verified account estimated usage | US$0.50 per UTC calendar month |
| All accounts sharing one quota database | 500 calls and US$1 per UTC day, US$5 per UTC calendar month |
| One call | 96 KiB of user and assistant text, 128 KiB JSON body, 1,600 output tokens |

A source check can make eight calls. The minute limit accommodates one full check plus two more requests. The project ceiling limits exposure if someone opens many accounts. A verified account has the same allowance as any other. There is no client-selected tier. The first applicable limit stops the call. Opening settings reads the current account counters without consuming a model call.

The application budgets estimate model spend. They do not limit other clients using the gateway credential, other databases, Neon compute, AWS, storage or billing changes. Keep automatic credit purchases off if you want a fixed prepaid balance. Clearing the secret ARN and updating the stack disables hosted AI. Rotate or revoke the gateway credential separately if compromised.

## Enable on a test branch first

1. Use a Kettle branch in a [supported region](https://neon.com/docs/ai-gateway/models). Singapore is the closest supported region to Sydney at the time of writing. Keep the existing Neon Auth configuration and trusted origin. Never point an existing installation at a different identity store without migrating its users.
2. Apply [ai.sql](ai.sql) once as the migration owner. Create a separate ordinary login role for Lambda, with no elevated memberships, on the same database. Grant that role access only to the private schema and its two functions. Replace `kettle_ai_runtime` with the role's actual name.

   ```sql
   grant usage on schema kettle_ai to kettle_ai_runtime;
   grant execute on function kettle_ai.admit(text, integer) to kettle_ai_runtime;
   grant execute on function kettle_ai.settle(text, uuid, integer) to kettle_ai_runtime;
   ```

3. Obtain a [branch credential and bare gateway URL](https://neon.com/docs/ai-gateway/get-started). Check that the branch's authenticated `GET /v1/models` reports `gpt-5-4-nano` as enabled. Credits are separate from a ChatGPT subscription. No deployment script buys credits.
4. Store these three fields as one JSON secret in AWS Secrets Manager in the Sydney stack account. Use the default Secrets Manager encryption key. The stack grants read access to this single ARN. Use the database connection URI for the restricted role. Never include a credential in a client bundle, Terraform input, repository or log.

   | Secret field | Value |
   | --- | --- |
   | `DATABASE_URL` | Neon Postgres URI for the quota database and restricted role |
   | `NEON_AI_GATEWAY_BASE_URL` | Bare HTTPS branch host from Neon, without a trailing slash or API path |
   | `NEON_AI_GATEWAY_TOKEN` | Branch credential kept on the server |

5. Follow [the build and deployment guide](terraform/README.md). Supply the existing secret's ARN as `neon_ai_secret_arn` alongside `neon_auth_url`. Direct CloudFormation users supply `NeonAiSecretArn`. An empty ARN hides the provider and blocks calls. Warm Lambda instances cache credentials for up to one minute.
6. On the test site, sign in with a verified test account and check the allowance. Send one short message using synthetic text with vault and memory off. Reopen settings to confirm one call was consumed. Check a second account still has its own allowance. Review the Neon usage report before wider rollout.

## Request and privacy boundaries

The existing server checks the session, verified email, account header and request origin. The browser sends up to four matching previous exchanges and the current message to `POST /v1/ai/chat`. Vault and memory sharing start off. When enabled, Kettle's existing bot permissions filter note paths, passages and recalled memories on the device. Shared text leaves the device in plaintext over HTTPS for inference. Sync encryption cannot protect context a user chooses to send. Review [Neon data retention](https://neon.com/docs/ai-gateway/data-retention) before sharing sensitive material.

Only the server sets the system prompt, model and output limit. The quota database records a random request ID, hashed account identifier, time, cost estimate and settlement flag. It stores no prompts or replies. A successful admission prunes entries older than 35 days. `GET /v1/ai/usage` reports only the signed-in account's counters and reset times. A local quota refusal returns HTTP 429 and Retry-After. No automatic retry or model fallback occurs.

## Cost accounting

[ai.sql](ai.sql) checks all limits and records a reservation in one short read-committed transaction. A transaction-scoped advisory lock serializes admissions across Lambda instances. The database lock ends before inference starts. A database failure before admission blocks the request.

[ai.mjs](ai.mjs) uses the [Neon model catalog](https://neon.com/models.json) rates of US$0.20 per million input tokens and US$1.25 per million output tokens for GPT-5.4 nano. Recheck rates before enabling or changing the model. The hold allows one token per UTF-8 byte of text plus 512 tokens for message framing and the full output allowance. A result with usage replaces the hold with the reported token counts at the full rates, rounded up to a millionth of a dollar. Cache discounts are ignored. A known rejection releases the cost hold but still counts as an attempt. Timeouts, missing usage or unsuccessful settlement leave the hold in place. The usage screen includes these holds.

## Local verification

Build the web bundle from the repository root and run `npm ci --ignore-scripts && node build.mjs && npm test` in this directory. The suite exercises the SQL in an in-memory Postgres engine, tests provider failures with simulated responses, and runs the account UI on desktop and phone viewports without cloud credentials.
