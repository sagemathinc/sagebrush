#!/bin/bash
# Builds the Docker image from one download and smoke-tests it as QUICKSTART.md uses it, on a host with Docker:
#   web/cloud/portable/docker/ci-smoke.sh DOWNLOAD_DIR OUT_DIR [IMAGE_TAR]
# DOWNLOAD_DIR holds exactly one sagebrush-server-nN-linux-x64.tar.zst and its .sha256.  Each check is one line of
# OUT_DIR/checks.jsonl; OUT_DIR/image.json records the image (its ID and size: the image's bytes aren't claimed to be
# reproducible, only the download inside it).  Exit 0 only if every check passed.  Everything it makes (the container,
# the two volumes, the image, the temporary directory) is removed at the end, pass or fail.  With IMAGE_TAR, and only if
# every check passed, the tested image is first saved there (docker save) for a later job to load and push: that job
# pushes these exact bytes, after checking the loaded image's ID against image.json, never a rebuild.
set -uo pipefail
DL=$(cd "$1" && pwd) OUT=$2 SAVE=${3:-}; mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd)
HERE=$(cd "$(dirname "$0")" && pwd)
IMG=sagebrush-server:smoke-$$ C=sbsmoke$$ VOL=sbsmoke$$-data BK=sbsmoke$$-backups
SITE=http://site.localhost:8787 FILES=http://files.localhost:8788 D=/var/lib/sagebrush
TMP=$(mktemp -d); FAILED=0
: > "$OUT/checks.jsonl"
cleanup() {
  docker rm -f "$C" "$C-copy" "$C-ports" > /dev/null 2>&1; docker volume rm -f "$VOL" "$VOL-ports" "$VOL-half" "$BK" > /dev/null 2>&1; docker rmi -f "$IMG" > /dev/null 2>&1
  rm -rf "$TMP"
}
trap cleanup EXIT
check() { # <name> <command...>: one line of checks.jsonl; the command's output goes to OUT/<name>.log
  local name=$1 t0 c=0; shift; t0=$(date +%s.%N)
  "$@" > "$OUT/$name.log" 2>&1 || c=$?
  printf '{"check":"%s","code":%d,"s":%s}\n' "$name" "$c" "$(awk "BEGIN{printf \"%.3f\", $(date +%s.%N) - $t0}")" >> "$OUT/checks.jsonl"
  [ $c = 0 ] && echo "ok   $name" || { echo "FAIL $name (exit $c; $OUT/$name.log)"; FAILED=$((FAILED + 1)); }
  return $c
}
anon() { docker volume ls -q --filter label=com.docker.volume.anonymous | wc -l; }
ANON0=$(anon)
curl_site() { curl -sS --resolve site.localhost:8787:127.0.0.1 --resolve files.localhost:8788:127.0.0.1 "$@"; }
wait_health() { # <want>: until the container's health is <want> (healthy) or it stops, 120 s at most
  for _ in $(seq 1 240); do
    local s; s=$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$C" 2>/dev/null)
    echo "$s"; [ "$s" = "running $1" ] && return 0; case $s in exited*|dead*|"") return 1;; esac; sleep 0.5
  done; return 1
}

# ---- the image: the download checked inside the build (the Dockerfile's sha256sum -c), nothing compiled
p_build() {
  local tars=("$DL"/sagebrush-server-n*-linux-x64.tar.zst) tar name rel
  [ ${#tars[@]} = 1 ] && [ -f "${tars[0]}" ] || { echo "not exactly one download in $DL"; return 1; }
  tar=${tars[0]}; name=$(basename "$tar" .tar.zst); rel=${name#sagebrush-server-}; rel=${rel%-linux-x64}
  cp "$HERE/Dockerfile" "$HERE/entrypoint.sh" "$HERE/healthcheck.sh" "$tar" "$tar.sha256" "$TMP/" &&
  chmod 755 "$TMP/entrypoint.sh" "$TMP/healthcheck.sh" &&
  docker build --platform linux/amd64 --pull --build-arg RELEASE="$rel" \
    --build-arg DOWNLOAD_SHA256="$(cut -d' ' -f1 "$tar.sha256")" -t "$IMG" "$TMP" &&
  docker image inspect -f '{"id":"{{.Id}}","bytes":{{.Size}},"release":"{{index .Config.Labels "org.opencontainers.image.version"}}","download_sha256":"{{index .Config.Labels "space.sagebrush.download-sha256"}}","user":"{{.Config.User}}"}' "$IMG" | tee "$OUT/image.json"
}
check build p_build || exit 1
check version docker run --rm "$IMG" --version
check non-root bash -c "[ \"\$(docker run --rm --entrypoint id $IMG -u)\" = 10001 ]"

# ---- the QUICKSTART one-liner, with no configuration at all
check run docker run -d --name "$C" --restart unless-stopped -v "$VOL:$D" -p 127.0.0.1:8787:8787 -p 127.0.0.1:8788:8788 "$IMG"
check healthy wait_health healthy || { docker logs "$C" > "$OUT/container.log" 2>&1; exit 1; }
p_signin() { curl_site -f "$SITE/auth/login" -o "$TMP/login.html" -w '%{http_code}\n' && grep -c -i 'type="password"' "$TMP/login.html"; }
check sign-in-page p_signin
p_files() { local s; s=$(curl_site -o /dev/null -w '%{http_code}' "$FILES/"); echo "files origin: $s"; [ "$s" != 000 ] && [ "$s" != 421 ]; }
check files-origin p_files
p_otp_file() { # the one-time password: in a 0600 file of the container's user, never in its log
  [ "$(docker exec "$C" stat -c '%a %u' $D/first-admin.txt)" = "600 10001" ] || return 1
  local otp; otp=$(docker exec "$C" sed -n 's/.*shown only now): *\([0-9A-Za-z-]*\).*/\1/p' $D/first-admin.txt)
  [ ${#otp} -ge 8 ] || { echo "no one-time password in the file"; return 1; }
  docker logs "$C" > "$TMP/log" 2>&1; ! grep -q -F -- "$otp" "$TMP/log" && ! grep -q -i 'one-time password (' "$TMP/log" &&
  echo "the file holds a one-time password of ${#otp} characters; the log doesn't"
}
check otp-not-in-log p_otp_file
check site-check docker exec "$C" /opt/sagebrush/current/bin/sagebrush-server check --data $D/site
p_stop() { # docker stop: SIGTERM, a clean exit 0 well inside the grace period
  local t0 dt code; t0=$(date +%s); docker stop -t 30 "$C" && dt=$(( $(date +%s) - t0 )) &&
  code=$(docker inspect -f '{{.State.ExitCode}}' "$C") && echo "exit $code after ${dt}s" && [ "$code" = 0 ] && [ $dt -lt 20 ]
}
check stop p_stop

# ---- the cold backup and restore, as QUICKSTART gives them (the key copied out with docker cp, read back on stdin)
check key-out docker cp "$C:$D/site.backup-key" "$TMP/site.backup-key"
check backup docker run --rm -v "$VOL:$D" -v "$BK:/backups" "$IMG" backup --data $D/site --to /backups
p_backups_out() { # QUICKSTART's copy of the backups volume to this computer: a stopped helper container and docker cp
  docker create --name "$C-copy" -v "$BK:/backups" "$IMG" > /dev/null && docker cp "$C-copy:/backups" "$TMP/backups-copy" &&
  docker rm -v "$C-copy" > /dev/null && ls "$TMP"/backups-copy/*/COMPLETE.json "$TMP"/backups-copy/*/backup.tar.age
}
check backups-out p_backups_out
p_no_leak() { # (none of the commands so far leaves an anonymous volume behind: docker create's is removed by rm -v)
  local n; n=$(anon); echo "anonymous volumes: $ANON0 before, $n now"; [ "$n" = "$ANON0" ]
}
check no-volume-left p_no_leak
p_restore() { docker run --rm -i -v "$VOL:$D" -v "$BK:/backups" "$IMG" restore --from /backups --latest --into $D/restored --key - < "$TMP/site.backup-key"; }
check restore p_restore
check swap docker run --rm -v "$VOL:$D" --entrypoint sh "$IMG" -c "cd $D && mv site site.old && mv restored site"

# ---- started again on the same volume: no second init, healthy, the same sign-in page
check restart docker start "$C"
check healthy-again wait_health healthy
check sign-in-page-again p_signin
p_one_init() { local n; n=$(docker logs "$C" 2>&1 | grep -c 'a new site was set up'); echo "init ran $n time(s)"; [ "$n" = 1 ]; }
check one-init p_one_init
p_admin() { # QUICKSTART's account commands, the server running (create's output, a one-time password, isn't kept)
  local S=(docker exec "$C" /opt/sagebrush/current/bin/sagebrush-server admin --data "$D/site")
  "${S[@]}" create someone@example.org > /dev/null && "${S[@]}" reset someone@example.org > /dev/null &&
  "${S[@]}" list | tee /dev/stderr | grep -q someone@example.org
}
check admin-cli p_admin
check otp-file-delete bash -c "docker exec $C rm $D/first-admin.txt && ! docker exec $C test -e $D/first-admin.txt"
check remove-old bash -c "docker run --rm -v $VOL:$D --entrypoint rm $IMG -rf $D/site.old && ! docker run --rm -v $VOL:$D --entrypoint test $IMG -e $D/site.old"
docker logs "$C" > "$OUT/container.log" 2>&1

# ---- QUICKSTART's upgrade path (the same image here: one release): the container stopped and removed, step 1's command again
check recreate bash -c "docker stop $C && docker rm $C && docker run -d --name $C --restart unless-stopped -v $VOL:$D -p 127.0.0.1:8787:8787 -p 127.0.0.1:8788:8788 $IMG"
check healthy-recreated wait_health healthy
p_no_reinit() { docker logs "$C" > "$TMP/log2" 2>&1; cat "$TMP/log2"; grep -q '^Serving ' "$TMP/log2" && ! grep -q 'a new site was set up' "$TMP/log2"; }
check no-reinit p_no_reinit
check sign-in-page-recreated p_signin
check stop-again p_stop

# ---- QUICKSTART's other ports and own admin email: the URLs given at the first start are the ones served
p_ports() {
  docker run -d --name "$C-ports" -v "$VOL-ports:$D" -p 127.0.0.1:9000:8787 -p 127.0.0.1:9001:8788 \
    -e SB_ADMIN_EMAIL=you@example.org -e SB_PUBLIC_URL=http://site.localhost:9000 -e SB_FILES_URL=http://files.localhost:9001 -e SB_RELAY=1 "$IMG" &&
  C="$C-ports" wait_health healthy &&
  curl -sS -f --resolve site.localhost:9000:127.0.0.1 http://site.localhost:9000/auth/login -o /dev/null -w '%{http_code}\n' &&
  docker logs "$C-ports" 2>&1 | grep -F 'set up at http://site.localhost:9000. Its first admin is you@example.org.' &&
  docker logs "$C-ports" 2>&1 | grep -F 'The relay is on, for every account.' && ! docker logs "$C" 2>&1 | grep -F 'The relay is on'
}
check other-ports p_ports
p_half() { # a site/ that isn't empty but has no config.json (a failed first start): refused, nothing in it changed
  docker run --rm -v "$VOL-half:$D" --entrypoint sh "$IMG" -c "mkdir $D/site && echo kept > $D/site/x" &&
  ! docker run --rm -v "$VOL-half:$D" "$IMG" &&
  [ "$(docker run --rm -v "$VOL-half:$D" --entrypoint sh "$IMG" -c "ls -A $D/site; cat $D/site/x")" = "$(printf 'x\nkept')" ]
}
check half-init-refused p_half

echo "{\"failed\":$FAILED}" >> "$OUT/checks.jsonl"
if [ $FAILED = 0 ] && [ -n "$SAVE" ]; then docker save -o "$SAVE" "$IMG" || { echo "FAIL save"; FAILED=1; }; fi
[ $FAILED = 0 ] && echo "all checks passed" || echo "$FAILED check(s) failed"
exit $(( FAILED > 0 ))
