#!/bin/bash
# After the DEV deploy: cloud-deploy-v3r3.sh's DEV smoke checks, unchanged (a failure means the deployed site is wrong).
#   smoke-dev.sh
set -uo pipefail
SITE=https://dev.sagebrush.space
fails=0
smoke() { # <path> <status> <text the body must contain; empty: the body must be empty>
  local code body; body=$(mktemp)
  code=$(curl -s -o "$body" -w '%{http_code}' "$SITE$1")
  if [ "$code" = "$2" ] && { if [ -z "$3" ]; then [ ! -s "$body" ]; else grep -qF -- "$3" "$body"; fi; }; then echo "smoke ok: $1 $code"
  else echo "SMOKE FAILED: $1 answered $code, wanted $2 with \"$3\": $(head -c 120 "$body")"; fails=$((fails + 1)); fi
  rm -f "$body"
}
Z=0000000000000000000000000000000000000000000000000000000000000000
smoke /s/aaaaaaaaaaaa 200 '<!doctype html>'
smoke "/pkgset/$Z.json" 404 'no such package file'
smoke /atlas/data/stats.json 200 '{'
smoke /katex/katex.min.css 200 'katex'
smoke /icons/icon-192.png 200 'PNG'
smoke /api/share/me 401 'sign in first'
smoke /api/sync/v1/account 403 'cross-site request'
[ "$fails" = 0 ] || { echo "FAILED: $fails smoke checks on $SITE"; exit 1; }
