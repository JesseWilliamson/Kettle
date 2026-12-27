# Fillament on Terraform

This directory is the entry point for the Sydney web app. Use this workflow instead of deploying the CloudFormation template by hand. Terraform owns a private release bucket, the Lambda ZIP object, one stack, the regional HTTPS certificate and the API Gateway domain mappings. CloudFormation owns API Gateway, Lambda, logs, IAM and encrypted snapshots. The Neon project, email settings, Factory and bot computers remain separate.

## Before applying

Build from the repository root with Node 24 and zip installed. Run `npm ci --ignore-scripts && (cd cloud && npm ci --ignore-scripts) && npm test && npm run package`. The generated ZIP stays outside Git.

Use Terraform 1.12 or newer within 1.x and temporary AWS credentials. Verify the target account and check for an existing kettle-notes stack and retained vault buckets. Use the existing state for updates. Only import the stack if it exists in AWS and is missing from state. Stop if a change replaces the API or vault bucket. A newly created stack does not reconnect retained data automatically.

State defaults to local storage. Keep it secure and backed up. For shared automation configure a separate encrypted, versioned S3 backend with locking before init. Never commit plans, state, keys or tokens.

From this directory run these checks. Replace the example ID first.

```sh
export TF_VAR_account_id=123456789012
(cd .. && sha256sum -c SHA256SUMS)
terraform init
terraform fmt -check -recursive
terraform validate
terraform test
terraform plan -out=setup.tfplan
terraform show setup.tfplan
```

Review the template and the plan. Routine releases change the Lambda ZIP and update the stack in place. Preserve the original API ID, vault bucket and Neon Auth endpoint. Verify the expected account and `neon_auth_url` in the ignored `terraform.tfvars` file before applying. Omitting the URL disables sign-in. After review, apply the saved plan with `terraform apply setup.tfplan`.

## Private accounts

Keep `allowed_accounts` in the ignored `terraform.tfvars` file. It maps each lowercase email address to the exact user ID from the production Neon Auth branch. Terraform sends only paired hashes to the application. Do not commit the private mapping, plans or state.

```hcl
allowed_accounts = {
  "member@example.org" = "existing-neon-user-id"
}
```

Only add a member after approval. Provision the account through Neon administration, verify the address and ID, and add that pair. Keep self-registration disabled and the blocking `user.before_create` webhook configured at the original API URL followed by `/auth/registration`. Removing a pair blocks that identity on the next protected request after deployment. A previously issued S3 transfer URL can remain valid for up to 90 seconds. Revoke active sessions in Neon for removed members.

Run `terraform test` and review the deployment plan. When a stack update leaves the API ID unknown during planning, Terraform can propose replacing both domain mappings. For an in-place update with an unchanged API, review and apply a saved plan targeting `aws_cloudformation_stack.notes`, then run a full plan and verify no drift remains. Test rejected sign-in attempts, the registration hook, and an approved session on both origins. A rollback must preserve the access checks.

## Namecheap and Neon

The certificate and both API Gateway mappings are regional in Sydney. The DNS zone remains on Namecheap BasicDNS.

- Keep both ACM validation CNAMEs. The names and values are in `terraform output -json certificate_dns`. Namecheap appends the zone name to the Host field, so enter just the underscore label for the root record and the underscore label plus `.www` for the other.
- For a first deployment, request the certificate first with a reviewed plan targeting `aws_acm_certificate.site`, add its validation records, then run the full plan. The mappings wait for ACM to issue the certificate.
- Read `terraform output -json dns_targets`. Point the Namecheap ALIAS for `@` at the root target and the CNAME for `www` at the www target. Use hostnames without URL schemes. Leave mail records alone.
- Trust the exact `https://fillament.xyz` and `terraform output -raw site` origins in Neon Auth. The API remains usable for people who need to sync or export work from its browser storage. The www host redirects to the root domain.
- Verify `terraform output -raw public_site`, both HTTPS addresses, `/health`, login and account isolation. Verify encrypted sync using a test account. The automated tests use synthetic identities and storage.

## Interactive pages

`interactive_domain` gives interactive pages their own host, with its own certificate and mapping. It is empty by default and nothing is made. [INTERACTIVE-PRODUCTION.md](../INTERACTIVE-PRODUCTION.md) has the steps and DNS records in order.

## Voice

`elevenlabs_secret_arn` turns on ElevenLabs for dictation and conversations. It is empty by default, and then the browser does both. Make a key as [VOICE.md](../VOICE.md) says, store it in Secrets Manager by hand as plain text, and put only its ARN in `terraform.tfvars`. The key never goes through Terraform or its state.

## Speaking practice

`speech_sounds = true` makes the function that works out how a phrase sounds. It is off by default. Run `npm run package:sounds` first; it needs uv and zip. The function has a role of its own that may only log. [SPEECH.md](../SPEECH.md) says what it is for.

## Rollback

Keep the previous ZIP for rollback. Restore it as ../lambda.zip and plan again. The stack has prevent_destroy enabled. Removing its resource block removes that safeguard. Deleting the stack retains the data bucket, which can continue to incur charges. Never destroy the stack as a routine pause.
