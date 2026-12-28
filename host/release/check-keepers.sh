#!/bin/sh
# The keepers' programs just built (keepers.sh), in hosts built with them: a host for each platform given is built with its
# own, and the one for this computer is started, puts its program beside it, and that one runs.
#   sh host/release/check-keepers.sh DIR PLATFORM...     (this computer's first; needs Bun, and pnpm install done)
# On a Mac also: no program needs a newer macOS than the host it's in.
set -eu
dir=$(cd "$1" && pwd); shift
here=$(cd "$(dirname "$0")/.." && pwd); native=$1
# (a short place: a socket of the host's goes in it, and its path may have 103 bytes)
tmp=$(mktemp -d /tmp/sbk.XXXXXX); host=
trap 'if [ -n "$host" ]; then kill "$host" 2>/dev/null || true; wait "$host" 2>/dev/null || true; fi; rm -rf "$tmp"' EXIT
version=$("$dir/sb-keeper-$native" version) && [ -n "$version" ] || { echo "the program for $native doesn't run here" >&2; exit 1; }
# (keys of its own: no released host has them)
bun "$here/build.ts" --version 0.0.1 --out "$tmp/out" --targets "$(IFS=,; echo "$*")" --keys BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=, --keepers "$dir"
if [ "$(uname -s)" = Darwin ]; then
  needs() { otool -l "$1" | awk '$1 == "minos" { print $2; exit }'; }
  for p in "$@"; do
    k=$(needs "$dir/sb-keeper-$p") h=$(needs "$tmp/out/sagebrush-host-$p")
    echo "$p: the keepers' program needs macOS ${k:-?}, its host $h"
    [ -n "$k" ] && [ "$(printf '%s\n' "$k" "$h" | sort -t. -k1,1n -k2,2n | tail -1)" = "$h" ] || { echo "the program for $p needs a newer macOS than its host" >&2; exit 1; }
  done
fi
mkdir "$tmp/home" "$tmp/work"
HOME="$tmp/home" "$tmp/out/sagebrush-host-$native" run --dir "$tmp/h" --work "$tmp/work" --port 0 --keepers=on > "$tmp/said" 2>&1 & host=$!
i=0; until grep -q "is running" "$tmp/said"; do
  i=$((i + 1)); [ $i -lt 60 ] && kill -0 "$host" 2>/dev/null || { echo "the host doesn't start:" >&2; cat "$tmp/said" >&2; exit 1; }
  sleep 1
done
put=$tmp/h/versions/0.0.1/sb-keeper
cmp "$put" "$dir/sb-keeper-$native" && [ "$("$put" version)" = "$version" ] || { echo "the host didn't put its program there:" >&2; cat "$tmp/said" >&2; exit 1; }
if grep -e --keepers "$tmp/said" >&2; then exit 1; fi
echo "$native: a host with it starts, and has it"
