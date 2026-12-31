#!/bin/bash
# Puts .cloudflare/output live without breaking phones that open the page meanwhile.
#
# For a minute or two after a deploy, Cloudflare answers from the old and the new version at random, so a new page
# can ask for a script that the old version doesn't have. So: first the new scripts next to the old page, then, once
# they are everywhere, the new page next to the old scripts.
#
#   CLOUDFLARE_ACCOUNT_ID=... [SECRETS_FILE=...] bash scripts/release.sh "What changed"
#
# SECRETS_FILE is only for the first time, or to change a secret: a dotenv file with SESSION_SECRET=...
set -e
cd "$(dirname "$0")/.."
SITE=${SITE:-https://play.oddofrancesco.com}
NEW=$PWD/.cloudflare/output
LIVE=$PWD/.cloudflare/live # what the last release published, kept for this
ASSETS=v1/workers/default/assets/assets
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

deploy() { (cd "$1" && cf deploy --prebuilt --message "$2" "${@:3}" 2>&1 | grep -E 'rror|Version ID|complete'); }
answers() { [ "$(curl -sI -o /dev/null -m 5 -w '%{http_code}' "$1")" = 200 ]; }
# Good when every new file answers 40 times in a row, and never sooner than 75 seconds.
settle() {
  local good=0 from=$SECONDS
  while [ $good -lt 40 ] || [ $((SECONDS - from)) -lt 75 ]; do
    local ok=1 asks=()
    # Only the headers, all files at once: downloading them in full 40 times doesn't fit in 5 minutes on a slow line.
    for f in "$NEW/$ASSETS"/*; do answers "$SITE/assets/$(basename "$f")?$RANDOM" & asks+=($!); done
    for ask in "${asks[@]}"; do wait "$ask" || ok=0; done
    if [ $ok = 1 ]; then good=$((good + 1)); else good=0; fi
    [ $((SECONDS - from)) -gt 300 ] && { echo "still not everywhere after 5 minutes"; return 1; }
    sleep 0.3
  done
  echo "new files everywhere after $((SECONDS - from)) s"
}

if [ -d "$LIVE" ]; then
  mkdir -p "$WORK/first/.cloudflare" && cp -r "$LIVE" "$WORK/first/.cloudflare/output"
  cp -n "$NEW/$ASSETS"/* "$WORK/first/.cloudflare/output/$ASSETS/"
  deploy "$WORK/first" "New files for: $1"
  settle
fi
mkdir -p "$WORK/second/.cloudflare" && cp -r "$NEW" "$WORK/second/.cloudflare/output"
[ -d "$LIVE" ] && cp -n "$LIVE/$ASSETS"/* "$WORK/second/.cloudflare/output/$ASSETS/"
deploy "$WORK/second" "$1" ${SECRETS_FILE:+--secrets-file "$SECRETS_FILE"}
rm -rf "$LIVE" && cp -r "$NEW" "$LIVE"
