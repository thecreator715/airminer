#!/bin/sh
# Builds the static site and publishes it to the gh-pages branch.
set -e
VITE_STATIC=1 VITE_API=https://airminer-api.aixalpha.workers.dev VITE_PAYOUTS=https://airminer-payouts.aixalpha.workers.dev npx vite build --base=./ --outDir=build/pages --emptyOutDir
touch build/pages/.nojekyll
# /admin is the same app; <base> keeps its relative asset paths working.
mkdir -p build/pages/admin
sed 's#<head>#<head><base href="../">#' build/pages/index.html > build/pages/admin/index.html
REMOTE=$(git remote get-url origin)
cd build/pages
git init -q -b gh-pages
git add -A
git commit -qm "Deploy site"
git push -f "$REMOTE" gh-pages
