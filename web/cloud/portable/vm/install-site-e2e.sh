#!/bin/bash
# install-site.sh on a new Ubuntu 24.04 or Debian 12 machine: what it refuses (and that nothing was changed), a first
# install, the same again, an upgrade, and a certificate of one's own.  Run as a sudoer, on a throwaway VM only:
#   ./install-site-e2e.sh OLD.tar.zst NEW.tar.zst     two downloads (each with its .sha256 beside it), OLD's number lower
# Names in /etc/hosts and Caddy's own CA stand in for public DNS and Let's Encrypt, which this doesn't test.
# A manual test, as e2e.sh is.  Prints ok/FAIL lines, and exits 1 if any failed.
set -uo pipefail
OLD=$(realpath "$1") NEW=$(realpath "$2") W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
[ ! -e /opt/sagebrush ] && [ ! -e /var/lib/sagebrush ] || { echo "this machine has a site already: use a new VM" >&2; exit 2; }
name() { basename "$1" .tar.zst; }
command -v zstd > /dev/null || sudo apt-get install -y -q zstd > /dev/null
tar --zstd -xf "$OLD" -C "$W" --strip-components=1 "$(name "$OLD")/install-site.sh" || exit 2
I="$W/install-site.sh" n=0 bad=0
ok() { n=$((n+1)); if [ "$1" = 0 ]; then echo "ok   $2"; else bad=$((bad+1)); echo "FAIL $2"; tail -n 12 "$W/out" | grep -vi password; fi; }
run() { sudo bash "$I" "$@" > "$W/out" 2>&1; }
untouched() { [ ! -e /opt/sagebrush ] && [ ! -e /var/lib/sagebrush ] && [ ! -e /etc/systemd/system/sagebrush.service ] && ! id sagebrush > /dev/null 2>&1; }
refuses() { local why=$1 re=$2; shift 2; ! run "$@" && grep -qE "$re" "$W/out" && untouched; ok $? "refused, nothing changed: $why"; }
answers() { [ "$(curl -s -o /dev/null -w '%{http_code}' -k --max-time 10 --resolve "$1:443:127.0.0.1" "https://$1$2")" = "$3" ]; }
A=(--site sage.test --files files.test --admin-email admin@example.org)

! bash "$I" --download "$OLD" "${A[@]}" > "$W/out" 2>&1 && grep -q "with sudo" "$W/out" && untouched; ok $? "refused, nothing changed: not root"
refuses "names not in DNS" "isn't in DNS yet" --download "$OLD" "${A[@]}"
echo "127.0.0.1 sage.test files.test" | sudo tee -a /etc/hosts > /dev/null
refuses "no --files" "a new site needs" --download "$OLD" --site sage.test
refuses "an address, not a name" "isn't a hostname" --download "$OLD" --site https://sage.test --files files.test --admin-email a@example.org
refuses "one name for both" "two different names" --download "$OLD" --site sage.test --files sage.test --admin-email a@example.org
refuses "an option it doesn't have" "not understood" --download "$OLD" --bogus
refuses "a certificate without its key" "go together" --download "$OLD" "${A[@]}" --cert /etc/hostname
refuses "a folder that's no host release" "isn't an agent host release" --download "$OLD" "${A[@]}" --agent-host /etc
refuses "not a download" "isn't sagebrush-server-nN" --download /etc/passwd "${A[@]}"
mkdir "$W/d"; cp "$OLD" "$OLD.sha256" "$W/d/"; echo x >> "$W/d/$(basename "$OLD")"
refuses "a download that isn't what its .sha256 says" "isn't what its .sha256 says" --download "$W/d/$(basename "$OLD")" "${A[@]}"
rm -r "$W/d"
sudo timeout 60 python3 -m http.server 80 > /dev/null 2>&1 & sleep 1
refuses "port 80 taken" "must be free for Caddy" --download "$OLD" "${A[@]}"
sudo kill "$(sudo ss -Hltnp 'sport = :80' | sed -n 's/.*pid=\([0-9]*\).*/\1/p' | head -1)"; sleep 1

S=/opt/sagebrush D=/var/lib/sagebrush/site
run --download "$OLD" "${A[@]}" --local-ca; ok $? "a first install"
grep -qi "one-time password" "$W/out" && grep -q "Copy the backup key" "$W/out"; ok $? "…prints the admin's one-time password, and to copy the backup key"
answers sage.test / 200 && [ "$(readlink -f $S/current)" = "$S/releases/$(name "$OLD")" ]; ok $? "…the site answers over HTTPS"
[ "$(sudo stat -c '%U %a' /var/lib/sagebrush)" = "sagebrush 700" ] && systemctl is-enabled -q sagebrush && systemctl is-enabled -q caddy; ok $? "…its data only its own user's, and both services start with the machine"
sudo grep -q admin@example.org $D/config.json; ok $? "…the relay for the admin's account only"
! run --download "$OLD" "${A[@]}" && grep -q "a site here already" "$W/out"; ok $? "the first install's options again: refused, says what to leave out"
B=$(sudo sha256sum $D/config.json)
run --download "$OLD" && answers sage.test / 200 && [ "$B" = "$(sudo sha256sum $D/config.json)" ] && ! grep -q -- --previous /etc/systemd/system/sagebrush.service; ok $? "the same download again: the site as it was"
sudo tee -a /etc/caddy/Caddyfile > /dev/null <<< $'\nother.test {\n\ttls internal\n\trespond "another site"\n}'
run --download "$NEW"; ok $? "a newer download"
answers sage.test / 200 && [ "$(readlink -f $S/current)" = "$S/releases/$(name "$NEW")" ] && grep -q -- "--previous $S/releases/$(name "$OLD")\$" /etc/systemd/system/sagebrush.service; ok $? "…the site runs it, and keeps the release before for open tabs"
[ "$B" = "$(sudo sha256sum $D/config.json)" ] && sudo grep -q "tls internal" /etc/caddy/sagebrush.caddy; ok $? "…its settings and certificate as they were"
[ "$(curl -sk --resolve other.test:443:127.0.0.1 https://other.test/)" = "another site" ] && [ "$(grep -c "^import .*sagebrush.caddy" /etc/caddy/Caddyfile)" = 1 ]; ok $? "…another site of this Caddy still answers"
run --download "$NEW" && grep -q -- "--previous $S/releases/$(name "$OLD")\$" /etc/systemd/system/sagebrush.service; ok $? "the newer one again: the release before is still kept"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout "$W/k.pem" -out "$W/c.pem" -days 2 -subj /CN=sage.test -addext "subjectAltName=DNS:sage.test,DNS:files.test" 2> /dev/null
run --download "$NEW" --cert "$W/c.pem" --key "$W/k.pem" && grep -q "doesn't accept your certificate" "$W/out"; ok $? "a certificate of one's own that this machine doesn't trust: installed, and said"
curl -sf --cacert "$W/c.pem" --resolve sage.test:443:127.0.0.1 -o /dev/null https://sage.test/; ok $? "…and served"
sudo cp "$W/c.pem" /usr/local/share/ca-certificates/own.crt && sudo update-ca-certificates > /dev/null 2>&1; run --download "$NEW" && ! grep -q "doesn't accept" "$W/out"; ok $? "…kept on the next run, with nothing said once this machine trusts it"
[ "$(sudo stat -c '%U:%G %a' /etc/caddy/sagebrush.key)" = "root:caddy 640" ]; ok $? "…its key only root's and Caddy's to read"
run --download "$NEW" --no-relay && answers sage.test /relay/ 404; ok $? "--no-relay: the relay is off"
echo "install-site-e2e: $((n-bad)) of $n passed"; [ "$bad" = 0 ]
