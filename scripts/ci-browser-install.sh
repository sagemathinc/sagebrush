#!/usr/bin/env bash
# scripts/ci-browser-install.sh LIMIT_SECONDS -- COMMAND...
#
# Runs COMMAND (CI's Playwright browser install, whose --with-deps step runs apt-get).  When it exits 0, so does this.
# When it fails, or is still running after LIMIT_SECONDS (a package mirror that hangs instead of failing), this:
#   1. stops that install's own processes only (it and its descendants: never another apt-get on the machine);
#   2. waits, bounded, for apt's and dpkg's locks to be free (apt-get fails at once on a held list or archive lock,
#      and DPkg::Lock::Timeout covers dpkg's frontend lock only);
#   3. finishes interrupted package setup with dpkg --configure -a, retried after the locks are free, failing loudly;
#   4. restores the runner's own apt mirrors (ci-apt-mirror.sh --restore) and runs COMMAND again, up to 3 times,
#      waiting for the locks before each.
# It changes no apt or dpkg setting.  The commands it uses come from the environment so the test can stub them:
# SB_SUDO (default sudo; empty runs them directly), SB_DPKG (dpkg), SB_RESTORE (the restore command), SB_LOCKS (the
# lock files, space-separated), SB_LOCK_WAIT (seconds, default 180), SB_STOP_WAIT (seconds between TERM and KILL, 5).
set -u
limit=$1
shift
[ "${1:-}" = "--" ] && shift
sudo=${SB_SUDO-sudo}
dpkg=${SB_DPKG:-dpkg}
restore=${SB_RESTORE:-"$GITHUB_WORKSPACE/scripts/ci-apt-mirror.sh --restore"}
locks=${SB_LOCKS:-/var/lib/dpkg/lock-frontend /var/lib/dpkg/lock /var/lib/apt/lists/lock /var/cache/apt/archives/lock}
lock_wait=${SB_LOCK_WAIT:-180}
stop_wait=${SB_STOP_WAIT:-5}

descendants() { # every process below $1, deepest first
  local kid
  for kid in $(ps -o pid= --ppid "$1" 2>/dev/null); do
    descendants "$kid"
    echo "$kid"
  done
}
locks_free() { # apt and dpkg take fcntl locks: try each one without blocking, exactly as apt would
  local f
  for f in $locks; do
    [ -e "$f" ] || continue
    $sudo python3 -c 'import fcntl, sys; fcntl.lockf(open(sys.argv[1], "r+"), fcntl.LOCK_EX | fcntl.LOCK_NB)' "$f" 2> /dev/null || return 1
  done
  return 0
}
wait_locks() {
  local waited=0
  until locks_free; do
    if [ "$waited" -ge "$lock_wait" ]; then
      echo "::error::apt or dpkg locks still held after ${lock_wait}s"
      return 1
    fi
    sleep 1
    waited=$((waited + 1))
  done
}

"$@" &
pid=$!
waited=0
while kill -0 "$pid" 2> /dev/null && [ "$waited" -lt "$limit" ]; do
  sleep 1
  waited=$((waited + 1))
done
if kill -0 "$pid" 2> /dev/null; then
  echo "::warning::the browser install was still running after ${limit}s; stopping its own processes"
  # shellcheck disable=SC2046
  $sudo kill -TERM $(descendants "$pid") "$pid" 2> /dev/null || true
  sleep "$stop_wait"
  # shellcheck disable=SC2046
  $sudo kill -KILL $(descendants "$pid") "$pid" 2> /dev/null || true
  wait "$pid" 2> /dev/null || true
elif wait "$pid"; then
  exit 0
else
  echo "::warning::the browser install failed"
fi

for attempt in 1 2 3; do
  wait_locks || exit 1
  if $sudo "$dpkg" --configure -a; then break; fi
  if [ "$attempt" = 3 ]; then
    echo "::error::dpkg --configure -a failed three times"
    exit 1
  fi
done
echo "::warning::trying again on the runner's own apt mirrors"
$restore
for attempt in 1 2 3; do
  wait_locks || exit 1
  if "$@"; then exit 0; fi
  echo "::warning::browser install retry $attempt failed"
done
exit 1
