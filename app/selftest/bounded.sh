#!/bin/bash
# bounded.sh SECONDS COMMAND...: runs COMMAND, and says what the machine was doing when it doesn't end (Dec 28 2026:
# the stripped AppImage's self-test hung twice on one train.  The step's own limit didn't fire, a cancelled run was not
# given up, and no log was kept: the machine itself had stopped answering, and nothing said why).
#   - every minute one line: free memory and disk, the load, the three largest processes.  They are in the log as they
#     are written, so the last of them says how the machine was before it went quiet;
#   - after SECONDS: the command's processes, the machine's largest and the kernel's last lines, then COMMAND's whole group is ended, exit 124.
# COMMAND's output isn't touched (run.mjs passes the app's on as it comes), and its exit code is this script's.
limit=${1:?seconds}; shift
[ $# -gt 0 ] || { echo "usage: bounded.sh SECONDS COMMAND..." >&2; exit 2; }
every=${BOUNDED_EVERY:-60}
state() {
  echo "[bounded] ${SECONDS} s: $(awk '/^MemAvailable/{printf "%d MB of memory free", $2 / 1024}' /proc/meminfo), $(df -Pm . | awk 'NR == 2 {print $4}') MB of disk, load $(cut -d' ' -f1 /proc/loadavg); largest: $(ps -eo rss=,comm= --sort=-rss | head -3 | awk '{printf "%s%s %d MB", (NR > 1 ? ", " : ""), $2, $1 / 1024}')"
}
setsid "$@" &
pid=$!
SECONDS=0 next=$every
state
while kill -0 "$pid" 2>/dev/null; do
  if [ "$SECONDS" -ge "$limit" ]; then
    echo "FAIL [bounded] not ended after $limit s; what is running:"
    state
    echo "[bounded] of the command's own session:"
    ps -s "$pid" -o pid,ppid,stat,etime,rss,wchan:20,args --forest | cut -c1-200 | head -n 60
    echo "[bounded] the largest on the machine:"
    ps -eo pid,ppid,stat,etime,rss,wchan:20,args --sort=-rss | cut -c1-200 | head -n 20
    echo "[bounded] the kernel's last lines:"
    { dmesg 2>/dev/null || sudo -n dmesg 2>/dev/null; } | tail -n 20
    kill -TERM -- "-$pid" 2>/dev/null
    sleep 5
    kill -KILL -- "-$pid" 2>/dev/null
    exit 124
  fi
  if [ "$SECONDS" -ge "$next" ]; then state; next=$((next + every)); fi
  sleep 1
done
wait "$pid"
