#!/usr/bin/env bash
# Builds Learnbetter and deploys it to the kettle-notes-staging stack only.
# --plan stops after the checked plan.
set -euo pipefail
case "${1:-}" in "" | --plan) ;; *) echo "Usage: deploy.sh [--plan]" >&2; exit 2 ;; esac

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
root=$(cd "$here/../.." && pwd -P)
# Settings and state live in the main checkout, whichever worktree this runs from.
main=$(dirname "$(git -C "$root" rev-parse --path-format=absolute --git-common-dir)")
# Not terraform.tfstate: init takes a file of that name for old local state and
# empties it.
state="$main/cloud/terraform-staging/staging.tfstate"

# Inherited Terraform settings could point this at another root, state or stack.
for name in $(compgen -e); do
  case "$name" in TF_*) unset "$name" ;; esac
done

vars=(-var-file="$main/cloud/terraform/terraform.tfvars")
own="$main/cloud/terraform-staging/terraform.tfvars"
# Staging's password lives only in this ignored file.
if ! grep -qs '^site_password' "$own"; then
  (umask 077 && mkdir -p "$(dirname "$own")" && printf 'site_password = "%s"\n' "$(openssl rand -hex 16)" >>"$own")
  echo "Created a staging password in $own"
fi
chmod 600 "$own"
vars+=(-var-file="$own")

aws sts get-caller-identity --query Account --output text >/dev/null || {
  echo "Sign in to AWS first (aws login)." >&2
  exit 1
}

(cd "$root" && npm test && npm run package)

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$(dirname "$state")"
tf() { terraform -chdir="$here" "$@"; }
tf init -input=false -reconfigure -backend-config="path=$state"
if aws cloudformation describe-stacks --region ap-southeast-2 --stack-name kettle-notes-staging >/dev/null 2>&1 &&
  ! tf state list 2>/dev/null | grep -qx aws_cloudformation_stack.staging; then
  echo "Staging exists in AWS but not in $state. Restore that file before deploying." >&2
  exit 1
fi
tf plan -input=false "${vars[@]}" -out="$tmp/staging.tfplan"
tf show -json "$tmp/staging.tfplan" | node "$here/check-plan.mjs"
if [ "${1:-}" = --plan ]; then exit; fi
tf apply -input=false "$tmp/staging.tfplan"

site=$(tf output -raw site)
# Passed to curl in a file, so the password never shows in the process list.
sed -nE 's/^site_password *= *"([^"]+)".*/user = "staging:\1"/p' "$own" >"$tmp/login"
open() { curl -sS -o "$tmp/body" -w '%{http_code}' "$@"; }
code() { curl -sS -K "$tmp/login" -o "$tmp/body" -w '%{http_code}' "$@"; }
expect() { if [ "$2" = "$3" ]; then echo "ok $1"; else echo "FAILED $1: $2, expected $3" >&2; exit 1; fi; }
expect "health" "$(code --retry 5 --retry-all-errors "$site/health")" 200
expect "no password" "$(open "$site/auth/login")" 401
expect "wrong password" "$(open -u staging:wrong "$site/")" 401
expect "sign-in page" "$(code --compressed "$site/auth/login")" 200
grep -q "Welcome to Learnbetter" "$tmp/body"
expect "signed-out session" "$(code "$site/v1/session")" 401
expect "signed-out graph" "$(code -H "origin: $site" --json '{}' "$site/v2/graph")" 401
expect "signed-out chat" "$(open -H "origin: $site" --json '{}' "$(tf output -raw chat_url)chat")" 401
expect "registration" "$(code -H "origin: $site" --json '{}' "$site/auth/registration")" 200
grep -q '"allowed":false' "$tmp/body"
echo "Staging: $site"
