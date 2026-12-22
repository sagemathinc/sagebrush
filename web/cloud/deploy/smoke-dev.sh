#!/bin/bash
# After the DEV deploy: cloud-deploy-v3r3.sh's DEV smoke checks (a failure means the deployed site is wrong), and the
# paths the site no longer serves (with --removed, after a deploy of this commit; a restored older version may still
# serve them): the atlas, the demos, the old precompiled file.
# The site's static files may be answered from the version before for a while after a deploy (or a rollback), so theirs
# (smoke_static) are asked again every 5 s until 2 minutes after the start, all of them together; what the Worker itself
# answers is asked once.
#   smoke-dev.sh [--removed]
set -uo pipefail
SITE=https://dev.sagebrush.space
fails=0
WAIT=120 POLL=5
again=$((WAIT / POLL)) # (reads left to repeat, for all the static files together: bounded whatever the clock says)
answered() { # <path> <status> <text the body must contain; empty: the body must be empty; "-": any body> [curl option...]
  code=$(curl -s "${@:4}" -o "$body" -w '%{http_code}' "$SITE$1")
  [ "$code" = "$2" ] && { if [ "$3" = - ]; then true; elif [ -z "$3" ]; then [ ! -s "$body" ]; else grep -qF -- "$3" "$body"; fi; }
}
failed() { echo "SMOKE FAILED: $1 answered $code, wanted $2 with \"$3\": $(head -c 120 "$body")"; fails=$((fails + 1)); }
smoke() { # (answered's arguments)
  local code body; body=$(mktemp)
  if answered "$@"; then echo "smoke ok: $1 $code"; else failed "$@"; fi
  rm -f "$body"
}
smoke_static() { # (the same, waited for)
  local code body reads=1; body=$(mktemp)
  until answered "$@" --max-time 15; do
    if [ "$again" -le 0 ] || [ $((SECONDS + POLL)) -gt "$WAIT" ]; then
      failed "$@"; [ "$reads" = 1 ] || echo "  (still so after $reads reads, $SECONDS s after the start)"
      rm -f "$body"; return
    fi
    sleep "$POLL"; again=$((again - 1)) reads=$((reads + 1))
    : > "$body"
  done
  echo "smoke ok: $1 $code$([ "$reads" = 1 ] || echo " (read $reads times, $SECONDS s after the start)")"
  rm -f "$body"
}
Z=0000000000000000000000000000000000000000000000000000000000000000
smoke_static /s/aaaaaaaaaaaa 200 '<!doctype html>'
smoke "/pkgset/$Z.json" 404 'no such package file'
[ "${1:-}" != --removed ] || for p in /atlas/ /atlas/data/stats.json /demo/jfm/ /demo/jfm/pitch-889020819b14.json /sagebrush-precompiled.json; do smoke_static "$p" 404 -; done
smoke_static /katex/katex.min.css 200 'katex'
smoke_static /icons/icon-192.png 200 'PNG'
smoke /api/share/me 401 'sign in first'
smoke /api/sync/v1/account 403 'cross-site request'
[ "$fails" = 0 ] || { echo "FAILED: $fails smoke checks on $SITE"; exit 1; }
