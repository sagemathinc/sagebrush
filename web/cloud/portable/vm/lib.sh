# shellcheck shell=bash
# The VM end-to-end's phase bookkeeping and cleanup boundary, sourced by e2e.sh and local-e2e.sh (and tested by
# test-lib.sh against stub commands).  The caller sets O (the output directory) before sourcing.
#   phase <name> <command...>     run it, its output to $O/<name>.log; one JSON line to $O/phases.jsonl and stdout
#   after <a,b,...> <name> <cmd>  the same, only if every named phase passed in this run; else recorded as skipped
#   FAILED                        phases that failed or were skipped; the caller exits nonzero if it isn't 0

FAILED=0
declare -A PASSED
now() { python3 -c 'import datetime as d; print(d.datetime.now(d.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z")'; }
secs() { python3 -c "import sys,datetime as d; f=lambda s: d.datetime.strptime(s,'%Y-%m-%dT%H:%M:%S.%fZ'); print(round((f(sys.argv[2])-f(sys.argv[1])).total_seconds(),3))" "$1" "$2"; }
phase() {
  local n=$1 t0 t1 c; shift
  t0=$(now); "$@" > "$O/$n.log" 2>&1; c=$?; t1=$(now)
  echo "{\"phase\":\"$n\",\"start\":\"$t0\",\"end\":\"$t1\",\"s\":$(secs "$t0" "$t1"),\"code\":$c}" | tee -a "$O/phases.jsonl"
  if [ $c = 0 ]; then PASSED[$n]=1; else FAILED=$((FAILED + 1)); fi
  return $c
}
after() {
  local needs=$1 n=$2 miss=""; shift 2
  for x in ${needs//,/ }; do [ -n "${PASSED[$x]:-}" ] || miss="$miss $x"; done
  if [ -n "$miss" ]; then
    echo "{\"phase\":\"$n\",\"skipped\":true,\"unmet\":\"${miss# }\",\"code\":-1}" | tee -a "$O/phases.jsonl"
    FAILED=$((FAILED + 1)); return 1
  fi
  phase "$n" "$@"
}

# ---- the cleanup boundary (the caller sets NSSDB, NICK, the SECRETS array, PROFILES, S3PIDFILE, SERVICES, WEED)
# Caddy's CA out of the browser's trust store, the services and the drill's SeaweedFS stopped, the files in SECRETS and
# the browser profiles deleted.  KEEP=1 (the only way to keep state, for a RESUME) keeps the trust, the services and
# those files; the drill's SeaweedFS is stopped either way (a RESUME starts its own).
import_ca() { # <root certificate>
  mkdir -p "$NSSDB" && { [ -f "$NSSDB/cert9.db" ] || certutil -d "sql:$NSSDB" -N --empty-password; } &&
  certutil -d "sql:$NSSDB" -A -t "C,," -n "$NICK" -i "$1"
}
cleanup() {
  if [ -n "${S3PIDFILE:-}" ] && [ -f "$S3PIDFILE" ]; then kill "$(cat "$S3PIDFILE")" 2>/dev/null; rm -f "$S3PIDFILE"; fi
  # (s3up stops its SeaweedFS on SIGTERM, after it returns: waited for, up to 10 s)
  if [ -n "${WEED:-}" ]; then for _ in $(seq 1 50); do pgrep -u "$USER" -f "^$WEED mini" > /dev/null || break; sleep 0.2; done; fi
  [ "${KEEP:-}" = 1 ] && return 0
  if [ -d "$NSSDB" ] && certutil -d "sql:$NSSDB" -L -n "$NICK" > /dev/null 2>&1; then certutil -d "sql:$NSSDB" -D -n "$NICK"; fi
  [ -n "${SERVICES:-}" ] && sudo systemctl stop $SERVICES 2>/dev/null
  sudo rm -f "${SECRETS[@]}"; rm -rf "$PROFILES"
  return 0
}
cleanup_check() {
  local bad=0
  if [ -d "$NSSDB" ] && certutil -d "sql:$NSSDB" -L -n "$NICK" > /dev/null 2>&1; then echo "FAIL $NICK still trusted"; bad=1; fi
  for f in "${SECRETS[@]}" "$PROFILES"; do if sudo test -e "$f"; then echo "FAIL $f still there"; bad=1; fi; done
  for u in ${SERVICES:-}; do if systemctl is-active --quiet "$u"; then echo "FAIL $u still running"; bad=1; fi; done
  if [ -n "${WEED:-}" ] && pgrep -u "$USER" -f "^$WEED mini" > /dev/null; then echo "FAIL the drill's SeaweedFS still running"; bad=1; fi
  [ $bad = 0 ] && echo "clean: $NICK not trusted; no credential file; ${SERVICES:-no service}${SERVICES:+ stopped}; the drill's SeaweedFS stopped"
  return $bad
}
