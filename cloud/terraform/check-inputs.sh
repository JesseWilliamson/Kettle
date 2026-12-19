#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/check"
cp inputs.tf "$tmp/check/"
cp ../lambda.zip "$tmp/"
cd "$tmp/check"
echo 'output "digest" { value = local.digest }' > output.tf
export TF_VAR_account_id=123456789012
unset TF_VAR_neon_auth_url TF_VAR_neon_ai_secret_arn
terraform validate
terraform plan -input=false -no-color | grep "$(sha256sum ../lambda.zip | cut -d' ' -f1)"
TF_VAR_neon_auth_url=https://example.neon.tech/neondb/auth terraform plan -input=false -no-color >/dev/null
if TF_VAR_neon_auth_url=postgres://example:password@example.neon.tech/db terraform plan -input=false -no-color >log 2>&1; then exit 1; fi
grep 'Use the HTTPS Neon Auth' log
if TF_VAR_account_id=bad terraform plan -input=false -no-color >log 2>&1; then exit 1; fi
grep '12-digit AWS account' log
TF_VAR_neon_ai_secret_arn=arn:aws:secretsmanager:ap-southeast-2:123456789012:secret:kettle/ai-123456 terraform plan -input=false -no-color >/dev/null
for invalid in nt_live_example arn:aws:secretsmanager:ap-southeast-2:999999999999:secret:other; do
  if TF_VAR_neon_ai_secret_arn="$invalid" terraform plan -input=false -no-color >log 2>&1; then exit 1; fi
  grep 'Use a Sydney Secrets Manager ARN' log
done
