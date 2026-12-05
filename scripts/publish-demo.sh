#!/usr/bin/env bash
# Builds the read-only demo from frontend/src/demo/data.json and publishes it to the gh-pages branch.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
remote=$(git -C "$root" remote get-url origin)
(cd "$root/frontend" && MSYS_NO_PATHCONV=1 npm run build:demo -- --base=/AgentOps-AI-Incident-Response/ --outDir=dist-demo)
out="$root/frontend/dist-demo"
touch "$out/.nojekyll"
cd "$out"
git init -q -b gh-pages
git add -A
git commit -q -m "Publish read-only demo from $(git -C "$root" rev-parse --short HEAD)"
# gh-pages holds only generated files, so each publish replaces it.
git push -q --force "$remote" gh-pages
rm -rf "$out/.git"
