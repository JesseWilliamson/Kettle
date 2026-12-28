#!/bin/bash
set -eu
test "$(uname -sm)" = "Linux x86_64"
node -e "require('electron')"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -a node_modules/electron/dist "$work/Learnbetter"
app="$work/Learnbetter/resources/app"
mkdir -p "$app/dist"
mkdir -p "$app/hosted"
cp hosted/*.cjs hosted/filament.png "$app/hosted/"
mkdir -p "$app/ai"
cp ai/chatgpt.cjs ai/Learnbetter.md ai/acp.cjs ai/desktop-acp.cjs "$app/ai/"
cp electron.cjs preload.cjs attachment.mjs web-viewer.cjs package.json "$app/"
cp dist/index.html "$app/dist/"
cp README.md THIRD-PARTY.txt "$work/Learnbetter/"
mv "$work/Learnbetter/electron" "$work/Learnbetter/slate"
ln -s slate "$work/Learnbetter/learnbetter"
mkdir -p "$work/Learnbetter/ai"
cp ai/bridge.mjs ai/Learnbetter.md ai/Unslop-LICENSE.txt ai/README.md "$work/Learnbetter/ai/"
if [[ "${KETTLE_LOCAL_CHATGPT:-0}" == 1 ]]; then
  test -f .chatgpt-runtime/dist/index.js
  mkdir -p "$app/computer"
  cp computer/*.{mjs,py,cjs,txt} "$app/computer/"
  cp -R .chatgpt-runtime "$app/"
fi
tar -C "$work" -cf - Learnbetter | gzip -2 >Learnbetter-1.6.12-linux-x64.tar.gz
