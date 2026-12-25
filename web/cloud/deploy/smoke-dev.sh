#!/bin/bash
# After the DEV deploy: cloud-deploy-v3r3.sh's DEV smoke checks (a failure means the deployed site is wrong), and the
# paths the site no longer serves (with --removed, after a deploy of this commit; a restored older version may still
# serve them): the atlas, the demos, the old precompiled file.
# The site's static files may be answered from the version before for a while after a deploy (or a rollback).  So each is
# read once (smoke_static), and those that were wrong again every 5 s until 90 s after the start (static_again), by when
# the last read has ended too.  What the Worker itself answers is asked once.  Every request has 15 s: a stuck one fails.
# (dev-state.mjs recover ends the whole run after 2 minutes: its 6 first reads, stuck every one, end within 90 s)
#   smoke-dev.sh [--removed]
set -uo pipefail
SITE=https://dev.sagebrush.space
fails=0
WAIT=90 POLL=5 READ=15 # (seconds: for all the files together; between two rounds; for one request)
answered() { # <path> <status> <text the body must contain; empty: the body must be empty; "-": any body> [seconds]
  # (an answer that stops partway has its status and its first bytes already: curl's own exit status counts too)
  : > "$body"
  code=$(curl -s --max-time "${4:-$READ}" -o "$body" -w '%{http_code}' "$SITE$1") || { code="$code (curl exited $?)"; return 1; }
  [ "$code" = "$2" ] && { if [ "$3" = - ]; then true; elif [ -z "$3" ]; then [ ! -s "$body" ]; else grep -qF -- "$3" "$body"; fi; }
}
told() { echo "$1 answered $code, wanted $2 with \"$3\": $(head -c 120 "$body")"; }
failed() { echo "SMOKE FAILED: $1"; fails=$((fails + 1)); }
smoke() { # (answered's arguments)
  local code body; body=$(mktemp)
  if answered "$@"; then echo "smoke ok: $1 $code"; else failed "$(told "$@")"; fi
  rm -f "$body"
}
wrong=() # (the static files to read again: path, status and text of each, one after the other)
declare -A said=() # (path: what it answered last)
smoke_static() { # <path> <status> <text>
  local code body; body=$(mktemp)
  if answered "$@"; then echo "smoke ok: $1 $code"; else wrong+=("$@"); said[$1]=$(told "$@"); echo "not yet: ${said[$1]}"; fi
  rm -f "$body"
}
static_again() {
  local code body round left k still file; body=$(mktemp)
  # (bounded whatever the clock says.  SECONDS counts whole ones: a read is cut off up to a second early, never late)
  for ((round = 1; round <= WAIT / POLL && ${#wrong[@]}; round++)); do
    [ $((SECONDS + POLL + 1)) -lt "$WAIT" ] || break
    sleep "$POLL"
    still=()
    for ((k = 0; k < ${#wrong[@]}; k += 3)); do
      file=("${wrong[@]:k:3}") left=$((WAIT - SECONDS - 1))
      if [ "$left" -le 0 ]; then still+=("${file[@]}")
      elif answered "${file[@]}" $((left < READ ? left : READ)); then echo "smoke ok: ${file[0]} $code (round $round, $SECONDS s after the start)"
      else still+=("${file[@]}"); said[${file[0]}]=$(told "${file[@]}"); fi
    done
    wrong=("${still[@]}")
  done
  for ((k = 0; k < ${#wrong[@]}; k += 3)); do failed "${said[${wrong[k]}]} (still so $SECONDS s after the start)"; done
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
static_again
[ "$fails" = 0 ] || { echo "FAILED: $fails smoke checks on $SITE"; exit 1; }
