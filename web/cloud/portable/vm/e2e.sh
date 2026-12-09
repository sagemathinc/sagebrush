#!/bin/bash
# The fresh-VM end-to-end: RUNBOOK on a new Ubuntu 24.04 machine, adapted for the drill, timed phase by phase, then the
# same-VM backup DRILL (SeaweedFS on loopback: not disaster recovery).  Run as a sudoer from ~/e2e, which holds:
#   sagebrush-server-nN-linux-x64.tar.zst and .sha256   the download (CI's artifact, copied over by scp)
#   browser             vm/browser.ts compiled (bun build --compile): the sign-ins, the second account, sync
#   s3up, weed          vm/s3up.ts compiled, and SeaweedFS 4.53 (its sha256 checked below against the suites' pin)
#   e2e.sh, lib.sh      this, and its phase bookkeeping and cleanup
# A manual, release-time test for a throwaway VM, not a CI job.  No production, account or cloud-provider credential is
# copied to the VM.  The run makes disposable test credentials on it (the one-time and chosen passwords, the browser
# sessions, the drill's S3 keys; the site's own config secrets and backup key, as init makes them; Caddy's local CA), and
# at its end (cleanup, on success or failure; KEEP=1 keeps them, for a RESUME) removes the CA from the browser's trust
# store, stops the services and deletes the credential files.  The site's data directory and Caddy's CA stay until the
# VM is deleted, which this script doesn't do.  None of them goes into out/.
# Output: ~/e2e/out/phases.jsonl (one line a phase: name, start, end, seconds, exit code), the logs beside it.
#   cd ~/e2e && ./e2e.sh 2>&1 | tee out.log
set -uo pipefail
E=$HOME/e2e; O=$E/out; S=$E/state; mkdir -p "$O"; mkdir -m 700 -p "$S"
WEED_SHA=fa936e61bfb11f33c1f823045c4007e7da4b8b38bb6adc3b970f132d832e805b
SITE=https://site.test FILES=https://files.test
TAR=$(ls "$E"/sagebrush-server-n*-linux-x64.tar.zst | head -1); NAME=$(basename "$TAR" .tar.zst)
BIN=/opt/sagebrush/current/bin/sagebrush-server
# (the phase bookkeeping and the cleanup boundary: lib.sh, beside this script)
. "$(dirname "$0")/lib.sh"
# ---- the cleanup boundary: on success and on failure (the EXIT trap), unless KEEP=1 (the only way to keep state, for a
# RESUME): Caddy's CA out of Chromium's trust store, sagebrush and caddy stopped, the drill's SeaweedFS stopped, and the
# credential files listed in SECRETS (and the browser profiles) deleted.  The cleanup phase at the end runs it and then
# checks it.  What stays until the VM is deleted: the site's data directory, its sibling backup key and Caddy's own CA.
NSSDB=$HOME/snap/chromium/current/.pki/nssdb NICK=caddy-local-drill PROFILES=$E/profiles S3PIDFILE=$S/s3up.pid
SERVICES="sagebrush caddy" WEED=$E/weed
SECRETS=("$S/init.out" "$S/admin.otp" "$S/admin.pw" "$S/user.pw" "$S/old-cookies.json" "$S/backup.env" /etc/sagebrush/backup.env)
trap cleanup EXIT
waitfor() { # <seconds> <command...>: until it succeeds
  local n=$1; shift
  for _ in $(seq 1 $((n * 5))); do "$@" > /dev/null 2>&1 && return 0; sleep 0.2; done; return 1
}

# ---- the machine, recorded
{ uname -a; cat /etc/os-release | head -2; nproc; free -m | head -2; df -h / | tail -1; } > "$O/machine.txt"

# (RESUME=drill: the drill and what follows only, after a run whose setup phases passed: their state is kept;
# RESUME=verify: only the browser's verify, after a finished drill)
if [ -z "${RESUME:-}" ]; then
# ---- 1. the download, checked (RUNBOOK step 1, after the download itself, which scp did)
p_check() { cd "$E" && sha256sum -c "$NAME.tar.zst.sha256" && echo "$WEED_SHA  weed" | sha256sum -c; }
phase download-check p_check || exit 1

# ---- the test's own tools (not RUNBOOK): Chromium (a snap on Ubuntu), certutil, sqlite3, Caddy is RUNBOOK's
p_tools() {
  sudo apt-get update -q && sudo apt-get install -y -q libnss3-tools sqlite3 && sudo snap install chromium && /snap/bin/chromium --version
}
phase test-tools p_tools || exit 1

# ---- 2-3. unpack, the user and its directory (RUNBOOK, verbatim but for the release's name)
p_install() {
  sudo apt-get install -y zstd &&
  sudo mkdir -p /opt/sagebrush/releases &&
  sudo tar --zstd -xf "$TAR" -C /opt/sagebrush/releases &&
  sudo ln -sfn "/opt/sagebrush/releases/$NAME" /opt/sagebrush/current &&
  $BIN --version &&
  sudo useradd --system --home /var/lib/sagebrush --shell /usr/sbin/nologin sagebrush &&
  sudo install -d -o sagebrush -g sagebrush -m 0700 /var/lib/sagebrush
}
phase install p_install || exit 1

# ---- 4. init (the one-time password kept in the state directory, 0600, never printed)
p_init() {
  sudo -u sagebrush $BIN init --data /var/lib/sagebrush/site --admin-email admin@example.org --public-url $SITE --files-url $FILES > "$S/init.out" 2>&1
  local c=$?
  sed -n 's/.*shown only now): \([0-9A-Z-]*\).*/\1/p' "$S/init.out" > "$S/admin.otp"; chmod 600 "$S"/*
  grep -v "One-time password" "$S/init.out"; [ $c = 0 ] && [ -s "$S/admin.otp" ]
}
phase init p_init || exit 1

# ---- 5. the service (RUNBOOK's unit, verbatim)
p_service() {
  sudo tee /etc/systemd/system/sagebrush.service > /dev/null <<'UNIT'
[Unit]
Description=Sagebrush (self-hosted)
After=network-online.target
Wants=network-online.target

[Service]
User=sagebrush
Group=sagebrush
ExecStart=/opt/sagebrush/current/bin/sagebrush-server serve --data /var/lib/sagebrush/site
Restart=on-failure
UMask=0077
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
ReadWritePaths=/var/lib/sagebrush

[Install]
WantedBy=multi-user.target
UNIT
  sudo systemctl daemon-reload && sudo systemctl enable --now sagebrush &&
  waitfor 30 sh -c "sudo journalctl -u sagebrush --no-pager | grep -q 'Serving $SITE'" && sudo systemctl status sagebrush --no-pager | head -5
}
phase service p_service || exit 1

# ---- 6. HTTPS with Caddy (RUNBOOK's, with `tls internal`: this drill has no public names; site.test and
# files.test are this machine, and Caddy's own CA is trusted in Chromium's certificate store, never an error ignored)
p_caddy() {
  echo "127.0.0.1 site.test files.test" | sudo tee -a /etc/hosts > /dev/null &&
  sudo apt-get install -y caddy &&
  sudo tee /etc/caddy/Caddyfile > /dev/null <<'CADDY'
site.test {
	tls internal
	reverse_proxy 127.0.0.1:8787
}

files.test {
	tls internal
	reverse_proxy 127.0.0.1:8788
}
CADDY
  sudo systemctl reload caddy &&
  waitfor 30 sudo test -f /var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt &&
  sudo cp /var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt "$S/caddy-root.crt" && sudo chown "$USER" "$S/caddy-root.crt" &&
  import_ca "$S/caddy-root.crt" &&
  waitfor 30 curl -fsS --cacert "$S/caddy-root.crt" -o /dev/null "$SITE/" &&
  curl -sS --cacert "$S/caddy-root.crt" -o /dev/null -w "files: %{http_code}\n" "$FILES/p/nothing"
}
phase caddy p_caddy || exit 1

fi
# ---- 7-8 and sync: the browser half (the admin's sign-in and forced change, a second account from the web admin
# page, a notebook and a data file synced between two devices of one account)
# (the harness's own requests outside the browser trust Caddy's CA the same way: never an error ignored)
export CHROME=/snap/bin/chromium SB_PROFILE_ROOT=$E/profiles NODE_EXTRA_CA_CERTS=$S/caddy-root.crt
mkdir -p "$SB_PROFILE_ROOT"
if [ -z "${RESUME:-}" ]; then
phase browser-setup "$E/browser" setup --site $SITE --state "$S"

# ---- 10. check
after browser-setup check sudo -u sagebrush $BIN check --data /var/lib/sagebrush/site
else
# (a resumed run takes the setup phases as passed: they did, in the run it resumes, which kept its state with KEEP=1;
# Caddy started and its CA trusted again)
resume_trust() { sudo systemctl start caddy && import_ca "$S/caddy-root.crt"; }
# (the resumed run's prerequisites count only once its trust is back)
phase resume-trust resume_trust && PASSED[browser-setup]=1 PASSED[check]=1
fi

# ---- 12. the backup DRILL: stop; SeaweedFS on loopback with credentials made here, in RUNBOOK's env file
if [ "${RESUME:-}" != verify ]; then
p_s3() {
  sudo install -d -o sagebrush -g sagebrush -m 0700 /etc/sagebrush &&
  mkdir -p "$E/s3" &&
  (SAGEBRUSH_TEST_S3_BIN=$E/weed "$E/s3up" "$E/s3" drill "$S/backup.env" > "$O/s3up.out" 2>&1 & echo $! > "$S/s3up.pid") &&
  waitfor 120 grep -q "s3 up" "$O/s3up.out" &&
  sudo install -o sagebrush -g sagebrush -m 0600 "$S/backup.env" /etc/sagebrush/backup.env
}
after check stop sudo systemctl stop sagebrush
after stop drill-s3 p_s3
after drill-s3 backup sudo -u sagebrush sh -c 'set -a; . /etc/sagebrush/backup.env; set +a; exec /opt/sagebrush/current/bin/sagebrush-server backup --data /var/lib/sagebrush/site --to s3://drill/site --s3-endpoint "$ENDPOINT" --loopback-drill'
after backup restore sudo -u sagebrush sh -c 'set -a; . /etc/sagebrush/backup.env; set +a; exec /opt/sagebrush/current/bin/sagebrush-server restore --from s3://drill/site --s3-endpoint "$ENDPOINT" --loopback-drill --latest --into /var/lib/sagebrush/restored --key /var/lib/sagebrush/site.backup-key'
p_swap() {
  # (only a finished restore is swapped in: no marker left, a config there)
  sudo test -f /var/lib/sagebrush/restored/config.json && ! sudo test -e /var/lib/sagebrush/restored.RESTORE-INCOMPLETE &&
  sudo mv /var/lib/sagebrush/site /var/lib/sagebrush/site.old &&
  sudo mv /var/lib/sagebrush/restored /var/lib/sagebrush/site &&
  sudo -u sagebrush $BIN check --data /var/lib/sagebrush/site
}
after restore swap-check p_swap
# (the harness's own second look: quick_check on every database of the restored site, then fsync what that left)
p_verify_dbs() {
  local bad=0 n=0
  while IFS= read -r f; do n=$((n + 1)); r=$(sudo -u sagebrush sqlite3 -readonly "$f" "PRAGMA quick_check;"); [ "$r" = ok ] || { echo "FAIL $f: $r"; bad=$((bad + 1)); }; done < <(sudo find /var/lib/sagebrush/site -name '*.sqlite')
  sudo sync -f /var/lib/sagebrush/site; echo "quick_check: $n databases, $bad failed"; [ $bad = 0 ] && [ $n -gt 0 ]
}
after swap-check verify-dbs p_verify_dbs
# (the restored service's own "Serving": the journal read only after a cursor taken before this start, so the first
# start's line can't answer for it)
p_start() {
  local cur; cur=$(sudo journalctl -u sagebrush -n 0 --show-cursor --no-pager | sed -n 's/^-- cursor: //p')
  [ -n "$cur" ] && sudo systemctl start sagebrush &&
  waitfor 30 sh -c "sudo journalctl -u sagebrush --after-cursor='$cur' --no-pager | grep -q 'Serving $SITE'" &&
  sudo journalctl -u sagebrush --after-cursor="$cur" --no-pager | grep 'Serving'
}
after swap-check start p_start
else
# (RESUME=verify takes the restored service as started: it was, in the run it resumes; only once its trust is back)
[ -n "${PASSED[resume-trust]:-}" ] && PASSED[start]=1
fi
after browser-setup,start browser-verify "$E/browser" verify --site $SITE --state "$S"

# ---- collect
{ $BIN --version; /snap/bin/chromium --version; caddy version; "$E/weed" version 2>&1 | head -1; } > "$O/versions.txt" 2>&1
sudo journalctl -u sagebrush --no-pager > "$O/sagebrush.journal" 2>&1
sudo du -sb /var/lib/sagebrush/site /var/lib/sagebrush/site.old > "$O/sizes.txt" 2>&1
df -h / >> "$O/sizes.txt"
grep -v -i -E "password|otp|secret|cookie" "$S/init.out" > "$O/init.out" 2>/dev/null
# ---- cleanup, then the check that it happened (skipped, not failed, with KEEP=1)
if [ "${KEEP:-}" = 1 ]; then
  echo "{\"phase\":\"cleanup\",\"skipped\":true,\"why\":\"KEEP=1\",\"code\":0}" | tee -a "$O/phases.jsonl"
else
  phase cleanup cleanup
  phase cleanup-check cleanup_check
fi
echo "{\"failed_phases\":$FAILED}" | tee -a "$O/phases.jsonl"
exit $((FAILED > 0))
