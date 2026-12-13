#!/bin/bash
set -eu
test "$(uname -sm)" = "Linux x86_64"
node -e "require('electron')"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -a node_modules/electron/dist "$work/Kettle"
app="$work/Kettle/resources/app"
mkdir -p "$app/dist"
mkdir -p "$app/hosted"
cp hosted/*.cjs hosted/filament.png "$app/hosted/"
mkdir -p "$app/ai"
cp ai/acp.cjs ai/desktop-acp.cjs "$app/ai/"
cp electron.cjs preload.cjs attachment.mjs web-viewer.cjs package.json "$app/"
cp dist/index.html "$app/dist/"
cp AUDIT.md COVERAGE.md PARITY.md RESEARCH.md README.md THIRD-PARTY.txt "$work/Kettle/"
mkdir -p "$work/Kettle/sync"
cp sync/README.md "$work/Kettle/sync/"
mv "$work/Kettle/electron" "$work/Kettle/slate"
ln -s slate "$work/Kettle/kettle"
mkdir -p "$work/Kettle/ai"
cp ai/bridge.mjs ai/Kettle.md ai/Unslop-LICENSE.txt ai/README.md "$work/Kettle/ai/"
tar -C "$work" -cf - Kettle | gzip -2 >Kettle-1.6.11-linux-x64.tar.gz
