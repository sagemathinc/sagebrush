#!/bin/bash
# Local rehearsal of the VM end-to-end, without what needs root (the user, systemd, Caddy): the extracted download's
# own binary on http://site.localhost, the browser half (browser.ts setup), stop, backup to SeaweedFS on loopback
# (--loopback-drill), restore into a new directory, swap, check, serve, browser.ts verify.  One JSON line a phase to
# stdout; a phase whose prerequisite failed is skipped (never a backup, restore or swap after a failure) and counted;
# the exit status is 1 if any phase failed or was skipped.  The servers it starts are stopped however it ends.
#   local-e2e.sh <extracted download dir> <run dir>        (KEEP=1: keep the run's credential files; its servers stop either way)
# bun on PATH; BROWSER and S3UP: the compiled executables the VM runs (default: the sources, through bun).
set -uo pipefail
ART=$1; RUN=$2; HERE=$(cd "$(dirname "$0")" && pwd)
rm -rf "$RUN"; mkdir -p "$RUN"; chmod 755 "$RUN"
BIN=$ART/bin/sagebrush-server; DATA=$RUN/site; STATE=$RUN/state; mkdir -m 700 "$STATE"
free() { bun -e 'const l = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } }); console.log(l.port); l.stop(true)'; }
P=$(free); F=$(free); SITE=http://site.localhost:$P
O=$RUN
. "$HERE/lib.sh"
# (the cleanup boundary, as on the VM: no trust store here (http on loopback) and no system service; the credentials it
# makes and the processes it starts go at its end, unless KEEP=1)
NSSDB=$RUN/no-nssdb NICK=none PROFILES=$RUN/profiles S3PIDFILE=$RUN/s3up.pid SERVICES="" WEED=${SAGEBRUSH_TEST_S3_BIN:-weed}
SECRETS=("$STATE/init.out" "$STATE/admin.otp" "$STATE/admin.pw" "$STATE/user.pw" "$STATE/old-cookies.json" "$STATE/backup.env")
export SB_PROFILE_ROOT=$PROFILES; mkdir -p "$PROFILES"
SERVE_PID=""
stop_serve() { if [ -n "$SERVE_PID" ]; then kill "$SERVE_PID" 2>/dev/null; wait "$SERVE_PID" 2>/dev/null; fi; SERVE_PID=""; return 0; }
trap 'stop_serve; cleanup' EXIT

p_init() {
  "$BIN" init --data "$DATA" --admin-email admin@example.org --public-url "$SITE" --files-url "http://files.localhost:$F" --listen "127.0.0.1:$P" --listen-files "127.0.0.1:$F" > "$STATE/init.out" 2>&1
  local c=$?
  sed -n 's/.*shown only now): \([0-9A-Z-]*\).*/\1/p' "$STATE/init.out" > "$STATE/admin.otp"; chmod 600 "$STATE"/*
  [ $c = 0 ] && [ -s "$STATE/admin.otp" ]
}
p_serve() { # <data dir> <log name>
  "$BIN" serve --data "$1" > "$RUN/serve-$2.log" 2>&1 & SERVE_PID=$!
  for _ in $(seq 1 100); do grep -q Serving "$RUN/serve-$2.log" && return 0; sleep 0.1; done; return 1
}
p_s3() {
  ${S3UP:-bun $HERE/s3up.ts} "$RUN" drill "$STATE/backup.env" > "$RUN/s3.log" 2>&1 & echo $! > "$S3PIDFILE"
  for _ in $(seq 1 300); do grep -q "s3 up" "$RUN/s3.log" && { chmod 600 "$STATE/backup.env"; return 0; }; sleep 0.3; done; return 1
}
p_swap() { # (only a finished restore: a config there, no marker beside it)
  [ -f "$RUN/restored/config.json" ] && [ ! -e "$RUN/restored.RESTORE-INCOMPLETE" ] && mv "$DATA" "$RUN/site.old" && mv "$RUN/restored" "$DATA" && "$BIN" check --data "$DATA"
}
export SB_CHROME_FLAGS='["--host-resolver-rules=MAP *.localhost 127.0.0.1"]'

phase init p_init
after init serve p_serve "$DATA" 1
after serve browser-setup ${BROWSER:-bun $HERE/browser.ts} setup --site "$SITE" --state "$STATE"
after browser-setup check "$BIN" check --data "$DATA"
after check stop stop_serve
after stop drill-s3 p_s3
after drill-s3 backup sh -c "set -a; . '$STATE/backup.env'; set +a; exec '$BIN' backup --data '$DATA' --to s3://drill/site --s3-endpoint \"\$ENDPOINT\" --loopback-drill"
after backup restore sh -c "set -a; . '$STATE/backup.env'; set +a; exec '$BIN' restore --from s3://drill/site --latest --into '$RUN/restored' --key '$DATA.backup-key' --s3-endpoint \"\$ENDPOINT\" --loopback-drill"
after restore swap-check p_swap
after swap-check serve-restored p_serve "$DATA" 2
after browser-setup,serve-restored browser-verify ${BROWSER:-bun $HERE/browser.ts} verify --site "$SITE" --state "$STATE"
after browser-verify stop-restored stop_serve
if [ "${KEEP:-}" = 1 ]; then echo '{"phase":"cleanup","skipped":true,"why":"KEEP=1","code":0}'; else phase cleanup cleanup; phase cleanup-check cleanup_check; fi
echo "{\"failed_phases\":$FAILED}"
exit $((FAILED > 0))
