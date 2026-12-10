#!/usr/bin/env bash
# CI's `npm ci DIR`, bounded: npm's own errors shown (not --silent, which hid why it failed), a stalled registry
# fetch retried by npm rather than waited on, each attempt killed after NPM_CI_TIMEOUT seconds (default 240), and one
# retry in the step.  (Dec 2 2026: web-sync's installs hung 5-9 min, then exited 1 with nothing said, 3 jobs in 143,
# on GitHub's runners and the spot VMs alike, and held the merge queue.)
#
# Each attempt runs in its own process group (timeout, or the Perl stand-in, makes one, its id the attempt's pid); when the attempt ends,
# however it ends, whatever it left in that group is killed and waited for, so no install process of attempt 1 is
# still writing when attempt 2 starts.
# Any further arguments are npm flags for npm ci (--omit=dev ...), given to the post-install check too, so it knows
# what npm left out on purpose.
set -u
dir=$1
shift
npm_args=("$@")
# (GNU timeout where there is one; on macOS, which has none, the same in Perl: its own process group, the command
#  TERMed at the limit and KILLed 10 s later, exit 124)
if command -v timeout > /dev/null; then
  bounded=(timeout --kill-after=10)
else
  bounded=(perl -e 'setpgrp(0, 0); my $t = shift; my $pid = fork() // exit 125; if (!$pid) { exec @ARGV; exit 127 }
    $SIG{ALRM} = sub { kill "TERM", $pid; for (1 .. 100) { exit 124 if waitpid($pid, 1) > 0; select(undef, undef, undef, 0.1) }
      kill "KILL", $pid; waitpid($pid, 0); exit 124 }; alarm $t;
    waitpid($pid, 0); exit($? & 127 ? 128 + ($? & 127) : $? >> 8)')
fi
attempt() {
  (cd "$dir" && exec "${bounded[@]}" "${NPM_CI_TIMEOUT:-240}" npm ci --no-audit --no-fund --loglevel=error \
      --fetch-retries=4 --fetch-retry-mintimeout=5000 --fetch-retry-maxtimeout=30000 --fetch-timeout=60000 ${npm_args[@]+"${npm_args[@]}"}) &
  local pid=$! rc
  wait "$pid"; rc=$?
  kill -KILL -- "-$pid" 2>/dev/null
  for _ in $(seq 1 100); do kill -0 -- "-$pid" 2>/dev/null || break; sleep 0.1; done
  if kill -0 -- "-$pid" 2>/dev/null; then echo "::warning title=npm ci::$dir: attempt's process group still alive after SIGKILL"; return 1; fi
  return "$rc"
}
# (an attempt counts only if every locked package is then on disk at its version: npm ci can exit 0 with node_modules
# incomplete, scripts/check-npm-installed.mjs; so an incomplete install gets the retry too)
for n in 1 2; do
  if attempt && node "$(dirname "$0")/check-npm-installed.mjs" "$dir" ${npm_args[@]+"${npm_args[@]}"}; then exit 0; fi
  echo "::warning title=npm ci::$dir: npm ci failed, timed out, or left node_modules incomplete (attempt $n of 2)"
done
exit 1
