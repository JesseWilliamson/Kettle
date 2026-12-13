#!/usr/bin/env bash
# Optional noncommercial builds only. No provider code in the default app.
set -euo pipefail
cd "$(dirname "$0")/.."
revision=0a36fefeb913055c8c7a1a29b63d82b96b2e841a
digest=b7da19d0f72a3e04312d1a131aebc4c095094a198ffe5e9b78f6c4b5a6907d4b
target="$PWD/.chatgpt-runtime"
if test -e "$target"; then echo "Move the existing .chatgpt-runtime directory before reinstalling." >&2; exit 1; fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
curl --fail --show-error --silent --location --proto '=https' "https://codeload.github.com/openai/sign-in-with-chatgpt-devkit/tar.gz/$revision" -o sdk.tgz
node -e 'if(require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync("sdk.tgz")).digest("hex")!==process.argv[1])throw Error("Unexpected SDK archive")' "$digest"
tar -xzf sdk.tgz --strip-components=1
npm ci -w @siwc/local --include-workspace-root --ignore-scripts --no-audit --no-fund
npm run build -w @siwc/local
node --test packages/local/test/*.test.mjs
npm ci -w @siwc/local --omit=dev --ignore-scripts --no-audit --no-fund
mkdir runtime
cp -R packages/local/dist runtime/
cp packages/local/package.json LICENSE THIRD_PARTY_NOTICES.md runtime/
rm -f node_modules/@siwc/local
mv node_modules runtime/
node -e 'import("./runtime/dist/index.js").then(m=>{if(typeof m.createChatGPT!=="function")process.exit(1)})'
mv runtime "$target"
