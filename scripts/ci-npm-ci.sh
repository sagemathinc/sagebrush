#!/usr/bin/env bash
# CI's `npm ci DIR`, bounded: npm's own errors shown (not --silent, which hid why it failed), a stalled registry
# fetch retried by npm rather than waited on, each attempt killed after NPM_CI_TIMEOUT seconds (default 240), and one
# retry in the step.  (Dec 2 2026: web-sync's installs hung 5-9 min, then exited 1 with nothing said, 3 jobs in 143,
# on GitHub's runners and the spot VMs alike, and held the merge queue.)
#
# Each attempt runs in its own process group (timeout makes one, its id the attempt's pid); when the attempt ends,
# however it ends, whatever it left in that group is killed and waited for, so no install process of attempt 1 is
# still writing when attempt 2 starts.
set -u
dir=$1
attempt() {
  (cd "$dir" && exec timeout --kill-after=10 "${NPM_CI_TIMEOUT:-240}" npm ci --no-audit --no-fund --loglevel=error \
      --fetch-retries=4 --fetch-retry-mintimeout=5000 --fetch-retry-maxtimeout=30000 --fetch-timeout=60000) &
  local pid=$! rc
  wait "$pid"; rc=$?
  kill -KILL -- "-$pid" 2>/dev/null
  for _ in $(seq 1 100); do kill -0 -- "-$pid" 2>/dev/null || break; sleep 0.1; done
  if kill -0 -- "-$pid" 2>/dev/null; then echo "::warning title=npm ci::$dir: attempt's process group still alive after SIGKILL"; return 1; fi
  return "$rc"
}
for n in 1 2; do
  if attempt; then exit 0; fi
  echo "::warning title=npm ci::$dir: npm ci failed or timed out (attempt $n of 2)"
done
exit 1
