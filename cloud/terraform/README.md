# Kettle Notes on Terraform

This directory is the entry point for the Sydney web app. Use this workflow instead of deploying the CloudFormation template by hand. Terraform owns a private release bucket, the Lambda ZIP object and one stack. CloudFormation owns API Gateway, Lambda, logs, IAM and encrypted snapshots. The Neon project, email settings, Factory and bot computers remain separate.

## Before applying

Build from the repository root with Node 24 and zip installed. Run `npm ci --ignore-scripts && npm run build`, then `(cd cloud && npm ci --ignore-scripts && node build.mjs && npm test)`. The generated ZIP stays outside Git.


Use Terraform 1.12 or newer within 1.x and temporary AWS credentials. Verify the target account and check for an existing kettle-notes stack and retained vault buckets. If a stack exists, import it into aws_cloudformation_stack.notes by its stack name before planning. Stop if a change replaces the API or vault bucket. A newly created stack does not reconnect retained data automatically.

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

Review the IAM policy and costs. The plan includes the stack template. Review its contents because Terraform does not plan individual stack resources. Applying creates a public setup page with sign-in and sync disabled. API throttles do not cap charges.

Only after review, run `terraform apply setup.tfplan`. Get the exact origin from `terraform output -raw site`. Follow the Neon setup in ../README.md and trust only this origin. Save the public URL in terraform.tfvars as `neon_auth_url = "https://example.neon.tech/neondb/auth"` using your actual branch URL. Keep that file for all later plans. Omitting the URL disables login. Plan and review again before applying. Verify /health, email OTP, logout, account isolation and encrypted sync with test data.

For optional hosted chat and Study, follow [Neon AI setup](../AI.md) and set `neon_ai_secret_arn` to the Sydney secret ARN. Only the ARN goes into Terraform. An empty value leaves the provider disabled. Review the additional secret read permission and changes to the request timeout.

Keep the previous ZIP for rollback. Restore it as ../lambda.zip and plan again. The stack has prevent_destroy enabled. Removing its resource block removes that safeguard. Deleting the stack retains the data bucket, which can continue to incur charges. Never destroy the stack as a routine pause.

## Verification

Run `bash check-inputs.sh` to validate the input constraints without the AWS provider. Full validation and the mock-provider tests require a local Terraform provider socket. Neither the isolated checks nor the mock tests deploy resources.
