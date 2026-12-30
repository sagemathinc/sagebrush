#!/bin/bash
# A Worker that only the site can reach (prod-settings.mjs WORKERS, `inner`), built for DEV and for PROD into the artifact.
# Run by build-release.sh after the site's builds, as a process of its own: when it fails neither output is left, the
# MANIFEST says so, and the site's build goes on (README.md).
#   build-inner.sh <its folder> <dev-out> <prod-out>
# Installed from its own lockfile, without install scripts.
set -euo pipefail
DIR=${1:?folder}; DEV=${2:?dev-out}; PROD=${3:?prod-out}
die() { echo "FAILED ($DIR): $*" >&2; exit 1; }
[ ! -e "$DEV" ] && [ ! -e "$PROD" ] || die "its output is there already"
[ -f "$DIR/package-lock.json" ] || die "it has no package-lock.json"
trap 'r=$?; [ "$r" = 0 ] || rm -rf "$DEV" "$PROD"' EXIT
(cd "$DIR" && npm ci --silent --ignore-scripts)
build() { # <out> <mode-args...>
  local out=$1; shift
  rm -rf "$DIR/.cloudflare"
  (cd "$DIR" && npx cf build "$@")
  [ -f "$DIR/.cloudflare/output/v0/config.json" ] || die "cf build made no Build Output"
  mkdir -p "$out" && cp -a "$DIR/.cloudflare/output" "$out/output"
}
build "$DEV" --mode dev
build "$PROD"
echo "$DIR: built, for DEV and for PROD"
