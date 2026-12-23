#!/bin/bash
# After the DEV deploy: cloud-deploy-v3r3.sh's DEV smoke checks (a failure means the deployed site is wrong), and the
# paths the site no longer serves (with --removed, after a deploy of this commit; a restored older version may still
# serve them): the atlas, the demos, the old precompiled file.
#   smoke-dev.sh [--removed]
set -uo pipefail
SITE=https://dev.sagebrush.space
fails=0
smoke() { # <path> <status> <text the body must contain; empty: the body must be empty; "-": any body>
  local code body rc; body=$(mktemp)
  # (a stuck answer fails: the whole run has a limit too when dev-state.mjs recover starts it)
  code=$(curl -s --max-time 15 -o "$body" -w '%{http_code}' "$SITE$1"); rc=$?
  # (an answer that stops partway has its status and its first bytes already: curl's own exit status counts too)
  if [ $rc = 0 ] && [ "$code" = "$2" ] && { if [ "$3" = - ]; then true; elif [ -z "$3" ]; then [ ! -s "$body" ]; else grep -qF -- "$3" "$body"; fi; }; then echo "smoke ok: $1 $code"
  else echo "SMOKE FAILED: $1 answered $code (curl exited $rc), wanted $2 with \"$3\": $(head -c 120 "$body")"; fails=$((fails + 1)); fi
  rm -f "$body"
}
Z=0000000000000000000000000000000000000000000000000000000000000000
smoke /s/aaaaaaaaaaaa 200 '<!doctype html>'
smoke "/pkgset/$Z.json" 404 'no such package file'
[ "${1:-}" != --removed ] || for p in /atlas/ /atlas/data/stats.json /demo/jfm/ /demo/jfm/pitch-889020819b14.json /sagebrush-precompiled.json; do smoke "$p" 404 -; done
smoke /katex/katex.min.css 200 'katex'
smoke /icons/icon-192.png 200 'PNG'
smoke /api/share/me 401 'sign in first'
smoke /api/sync/v1/account 403 'cross-site request'
[ "$fails" = 0 ] || { echo "FAILED: $fails smoke checks on $SITE"; exit 1; }
