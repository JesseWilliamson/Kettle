# Learnbetter staging

A second copy of the app from the same `../stack.yaml`, in the `kettle-notes-staging` stack in Sydney. It has its own state, release bucket, notes bucket, vectors, KMS key, functions and role. It shares only the Neon Auth branch and the list of approved accounts with production. Staging starts with an empty workspace.

```sh
aws login
npm run deploy:staging -- --plan   # build, test and show the checked plan
npm run deploy:staging             # the same, then apply and smoke test
```

`deploy.sh` works from the main checkout or any worktree. State is always `cloud/terraform-staging/staging.tfstate` in the main checkout (ignored by Git; keep it backed up). It reads the account, Neon URL and approved accounts from production's ignored `cloud/terraform/terraform.tfvars`. `check-plan.mjs` stops the deployment if the plan touches anything other than the staging resources, or deletes anything except the previous release ZIP. Don't run `terraform apply` here directly: that skips the check.

The whole site is behind a password, asked for by the browser before the usual sign-in. The first deployment generates it as `site_password` in the ignored `cloud/terraform-staging/terraform.tfvars`; use any username. To change it, edit that line (20 or more random characters) and deploy again. Only its hash is sent to AWS. `/health`, the closed registration hook and `/mcp`, which needs an agent token, don't ask for it.

Compared with production, staging has no custom domain, a $5 monthly AI budget per account, and lower API throttling (burst 10, 5 requests/s).

## Set up once, after the first deployment

Run `terraform -chdir=cloud/terraform-staging output` from the main checkout for the values. If the directory isn't initialised there, run `npm run deploy:staging -- --plan` first.

1. **Sign-in (Neon console).** In the production Auth branch, add the `site` origin to the trusted origins. Leave the registration webhook, the Google and GitHub redirect URIs and closed sign-up as they are.
2. **AI (Claude Console, Keys → Workload identity).** Add a separate rule, for example `learnbetter-staging-ai`, with the same issuer, service account, workspace and `workspace:inference` scope as `learnbetter-ai`. Trust only the `web_role_arn` output, with audience `https://api.anthropic.com`. Then put its ID in the ignored `cloud/terraform-staging/terraform.tfvars` in the main checkout and deploy again:

   ```hcl
   anthropic_federation_rule_id = "fdrl_..."
   ```

A `staging.learnbetter.dev` address is optional. DNS is at Namecheap, so it needs a certificate validation record and a CNAME there, plus template and Terraform changes.

The KMS key and the chat secret cost about $1.40 a month while idle. Everything else is pay per use. Deleting the stack keeps its notes bucket, vectors and key.
