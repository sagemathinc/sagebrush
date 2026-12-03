#!/usr/bin/env bash
# CI's `pnpm install --frozen-lockfile` (in the current directory), bounded like scripts/ci-npm-ci.sh: each attempt
# killed after PNPM_INSTALL_TIMEOUT seconds (default 180), and one retry.  (Dec 2 2026: a checks job sat 14.5 min after
# pnpm had printed its summary, run 46839716005: something the install left running held the step open.)
#
# Each attempt runs in its own process group (timeout makes one, its id the attempt's pid); when the attempt ends,
# however it ends, whatever it left in that group is killed and waited for, so nothing of an attempt outlives it: not
# into the retry, and not into the step after a success.
# The step's own end (a cancelled run, the step's timeout: SIGTERM, SIGINT or SIGHUP to the step's process group) never
# reaches the attempt's group, so the wrapper passes it on: it kills the running attempt's group and exits.
set -u
cur=""
stop() { [ -n "$cur" ] && kill -KILL -- "-$cur" 2>/dev/null; exit "$1"; }
trap 'stop 143' TERM; trap 'stop 130' INT; trap 'stop 129' HUP
attempt() {
  timeout --kill-after=10 "${PNPM_INSTALL_TIMEOUT:-180}" pnpm install --frozen-lockfile &
  local pid=$! rc
  cur=$pid
  wait "$pid"; rc=$?
  kill -KILL -- "-$pid" 2>/dev/null
  for _ in $(seq 1 100); do kill -0 -- "-$pid" 2>/dev/null || break; sleep 0.1; done
  cur=""
  if kill -0 -- "-$pid" 2>/dev/null; then echo "::warning title=pnpm install::$PWD: attempt's process group still alive after SIGKILL"; return 1; fi
  return "$rc"
}
for n in 1 2; do
  if attempt; then exit 0; fi
  echo "::warning title=pnpm install::$PWD: pnpm install failed or timed out (attempt $n of 2)"
done
exit 1
