#!/bin/bash
# lib.sh's controls, against stub commands (no root, no VM): phases are recorded and failures counted; a phase whose
# prerequisite failed is skipped and counted, and never runs; cleanup removes the trust-store nickname, stops the
# services and the drill's process, and deletes every credential file, and cleanup_check says so; with KEEP=1 nothing
# is removed and cleanup_check fails; a nickname that can't be removed fails cleanup_check.
#   bash web/cloud/portable/vm/test-lib.sh
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
fails=0 n=0
check() { n=$((n + 1)); if eval "$1"; then :; else fails=$((fails + 1)); echo "FAIL $2"; fi; }

# ---- stubs: certutil keeps nicknames in a file, systemctl keeps services' states, sudo runs its command, pgrep finds
# what a file says is running
mkdir -p "$T/bin" "$T/state"
cat > "$T/bin/certutil" <<'EOF'
#!/bin/bash
db=; nick=; op=
while [ $# -gt 0 ]; do case $1 in -d) db=${2#sql:}; shift;; -n) nick=$2; shift;; -A|-D|-L|-N) op=$1;; esac; shift; done
f=$db/nicks; touch "$f"
case $op in
  -N) touch "$db/cert9.db";;
  -A) echo "$nick" >> "$f";;
  -L) grep -qx "$nick" "$f";;
  -D) [ -n "${CERTUTIL_DELETE_BROKEN:-}" ] && exit 1; grep -vx "$nick" "$f" > "$f.new"; mv "$f.new" "$f";;
esac
EOF
cat > "$T/bin/systemctl" <<EOF
#!/bin/bash
case \$1 in
  stop) shift; for u in "\$@"; do rm -f "$T/state/\$u.active"; done;;
  is-active) [ -f "$T/state/\${!#}.active" ];;
esac
EOF
cat > "$T/bin/sudo" <<'EOF'
#!/bin/bash
exec "$@"
EOF
cat > "$T/bin/pgrep" <<EOF
#!/bin/bash
[ -f "$T/state/weed.pid" ] && kill -0 "\$(cat "$T/state/weed.pid")" 2> /dev/null
EOF
chmod +x "$T/bin/"*
export PATH=$T/bin:$PATH

setup() { # a run's state: the nickname trusted, two services up, the drill's process, the credential files
  rm -rf "$T/run"; mkdir -p "$T/run/out" "$T/run/state" "$T/run/profiles" "$T/run/nssdb"
  O=$T/run/out NSSDB=$T/run/nssdb NICK=caddy-local-drill PROFILES=$T/run/profiles S3PIDFILE=$T/run/state/s3up.pid
  SERVICES="sagebrush caddy" WEED=$T/run/weed
  SECRETS=("$T/run/state/admin.otp" "$T/run/state/admin.pw" "$T/run/state/old-cookies.json" "$T/run/state/backup.env")
  for f in "${SECRETS[@]}"; do echo secret > "$f"; done
  touch "$T/state/sagebrush.active" "$T/state/caddy.active"
  sleep 300 & echo $! > "$S3PIDFILE"; cp "$S3PIDFILE" "$T/state/weed.pid"
  echo cert > "$T/run/root.crt"
  import_ca "$T/run/root.crt"
}

# ---- phases and gating
(
  O=$T/g; mkdir -p "$O"; . "$HERE/lib.sh"
  ran=$T/g/ran
  phase good true > /dev/null
  phase bad false > /dev/null
  after good next sh -c "echo next >> '$ran'" > /dev/null
  after bad destructive sh -c "echo destructive >> '$ran'" > /dev/null
  after good,bad both sh -c "echo both >> '$ran'" > /dev/null
  echo "$FAILED" > "$T/g/failed"
)
check '[ "$(cat "$T/g/failed")" = 3 ]' "a failed phase and two skipped ones count 3 failures (got $(cat "$T/g/failed"))"
check '[ "$(cat "$T/g/ran")" = next ]' "only the phase whose prerequisite passed ran; the skipped ones never ran ($(tr '\n' ' ' < "$T/g/ran"))"
check 'grep -q "\"phase\":\"destructive\",\"skipped\":true,\"unmet\":\"bad\"" "$T/g/phases.jsonl"' "a skipped phase is recorded with its unmet prerequisite"
check 'grep -q "\"phase\":\"bad\".*\"code\":1" "$T/g/phases.jsonl"' "a failed phase is recorded with its exit code"

# ---- cleanup
(
  . "$HERE/lib.sh"; setup
  check 'certutil -d "sql:$NSSDB" -L -n "$NICK"' "(the nickname is trusted before cleanup)"
  cleanup; out=$(cleanup_check); c=$?
  check '[ $c = 0 ] && [[ "$out" == clean:* ]]' "after cleanup, cleanup_check passes ($out)"
  check '! certutil -d "sql:$NSSDB" -L -n "$NICK"' "the nickname is gone"
  check '! ls "${SECRETS[@]}" "$PROFILES" 2> /dev/null' "every credential file and the profiles are gone"
  check '! systemctl is-active sagebrush && ! systemctl is-active caddy' "both services are stopped"
  check '! pgrep -u "$USER" -f "$WEED"' "the drill's process is stopped"
  echo "$fails $n" > "$T/c1"
)
read -r fails n < "$T/c1"
(
  . "$HERE/lib.sh"; setup
  KEEP=1 cleanup; out=$(cleanup_check); c=$?
  check '[ $c != 0 ] && grep -q "still trusted" <<< "$out" && grep -q "still there" <<< "$out" && grep -q "sagebrush still running" <<< "$out"' "with KEEP=1 the trust, the credentials and the services are kept, and cleanup_check fails, naming each"
  echo "$fails $n" > "$T/c2"
)
read -r fails n < "$T/c2"
(
  . "$HERE/lib.sh"; setup
  CERTUTIL_DELETE_BROKEN=1 cleanup; out=$(cleanup_check); c=$?
  check '[ $c != 0 ] && grep -q "caddy-local-drill still trusted" <<< "$out"' "a nickname that can't be removed fails cleanup_check"
  echo "$fails $n" > "$T/c3"
)
read -r fails n < "$T/c3"
echo "$((n - fails))/$n checks passed"
exit $((fails > 0))
