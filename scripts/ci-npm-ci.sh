#!/usr/bin/env bash
# CI's `npm ci DIR`, bounded: npm's own errors shown (not --silent, which hid why it failed), a stalled registry
# fetch retried by npm rather than waited on, each attempt killed after NPM_CI_TIMEOUT seconds (default 240), and one
# retry in the step.  (Dec 2 2026: web-sync's installs hung 5-9 min, then exited 1 with nothing said, 3 jobs in 143,
# on GitHub's runners and the spot VMs alike, and held the merge queue.)
set -u
dir=$1
for attempt in 1 2; do
  if (cd "$dir" && timeout --kill-after=10 "${NPM_CI_TIMEOUT:-240}" npm ci --no-audit --no-fund --loglevel=error \
        --fetch-retries=4 --fetch-retry-mintimeout=5000 --fetch-retry-maxtimeout=30000 --fetch-timeout=60000); then
    exit 0
  fi
  echo "::warning title=npm ci::$dir: npm ci failed or timed out (attempt $attempt of 2)"
done
exit 1
