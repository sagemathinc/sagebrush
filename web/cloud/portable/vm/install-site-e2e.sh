#!/bin/bash
# install-site.sh on a new Ubuntu 24.04 or Debian 12 machine: what it refuses (and that nothing was changed), a first
# install cut short and gone on with, the same again, an upgrade by the newer download's own script, upgrades that fail
# (the site goes on as it was), a site set up by hand, a certificate of one's own, and removing the site, by the commands
# in the RUNBOOK.md beside this folder.  Run as a sudoer, on a throwaway VM only:
#   ./install-site-e2e.sh OLD.tar.zst NEW.tar.zst     two downloads (each with its .sha256 beside it), OLD's number lower
# Names in /etc/hosts and Caddy's own CA stand in for public DNS and Let's Encrypt, which this doesn't test.
# A manual test, as e2e.sh is.  Prints ok/FAIL lines, and exits 1 if any failed.
set -uo pipefail
OLD=$(realpath "$1") NEW=$(realpath "$2") W=$(mktemp -d); trap 'sudo rm -rf "$W"' EXIT
[ ! -e /opt/sagebrush ] && [ ! -e /var/lib/sagebrush ] || { echo "this machine has a site already: use a new VM" >&2; exit 2; }
name() { basename "$1" .tar.zst; }
command -v zstd > /dev/null || { sudo apt-get update -q; sudo apt-get install -y -q zstd; } > /dev/null 2>&1
# (each download is installed by its own script, as RUNBOOK.md says; the newer one's is marked, to see that it ran)
own() { local o="$W/own-$(name "$1")"; [ -e "$o" ] || tar --zstd -xOf "$1" "$(name "$1")/install-site.sh" > "$o"; echo "$o"; }
own "$OLD" > /dev/null; own "$NEW" > /dev/null; sed -i '2i echo "the newer script"' "$(own "$NEW")"
n=0 bad=0
ok() { n=$((n+1)); if [ "$1" = 0 ]; then echo "ok   $2"; else bad=$((bad+1)); echo "FAIL $2"; tail -n 12 "$W/out" | grep -vi password; fi; }
# (for each file the script of its own number; a file elsewhere, or none, the older one's)
run() { local s; s=$(own "$OLD"); [[ "$*" != *"$(name "$NEW")"* ]] || s=$(own "$NEW"); sudo bash "$s" "$@" > "$W/out" 2>&1; }
untouched() { [ ! -e /opt/sagebrush ] && [ ! -e /var/lib/sagebrush ] && [ ! -e /etc/systemd/system/sagebrush.service ] && ! id sagebrush > /dev/null 2>&1 && ! compgen -G '/opt/.sagebrush*' > /dev/null && ! sudo grep -qs sagebrush /etc/caddy/Caddyfile; }
refuses() { local why=$1 re=$2; shift 2; ! run "$@" && grep -qE "$re" "$W/out" && untouched; ok $? "refused, nothing changed: $why"; }
status() { curl -s -o /dev/null -w '%{http_code}' -k --max-time 10 --resolve "$1:443:127.0.0.1" "https://$1$2"; }
answers() { [ "$(status "$1" "$2")" = "$3" ]; }
# a changed copy of a download, with a .sha256 that's right: DOWNLOAD FOLDER COMMAND (run in the release's folder)
changed() { local x; x=$(mktemp -d -p "$W"); mkdir -p "$2"; tar --zstd -xf "$1" -C "$x"; (cd "$x/$(name "$1")" && eval "$3"); tar -I 'zstd -1 -T0' -C "$x" -cf "$2/$(basename "$1")" "$(name "$1")"; (cd "$2" && sha256sum "$(basename "$1")" > "$(basename "$1").sha256"); rm -rf "$x"; echo "$2/$(basename "$1")"; }
cert() { openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout "$W/$1.key" -out "$W/$1.crt" -days 2 -subj /CN=sage.test -addext "subjectAltName=$2" 2> /dev/null; }
A=(--site sage.test --files files.test --admin-email admin@example.org)
S=/opt/sagebrush D=/var/lib/sagebrush/site UNIT=/etc/systemd/system/sagebrush.service

! bash "$(own "$OLD")" --download "$OLD" "${A[@]}" > "$W/out" 2>&1 && grep -q "with sudo" "$W/out" && untouched; ok $? "refused, nothing changed: not root"
refuses "names not in DNS" "isn't in DNS" --download "$OLD" "${A[@]}"
echo "127.0.0.1 sage.test files.test other.test" | sudo tee -a /etc/hosts > /dev/null
refuses "no --files" "a new site needs" --download "$OLD" --site sage.test
refuses "an address, not a name" "isn't a hostname" --download "$OLD" --site https://sage.test --files files.test --admin-email a@example.org
refuses "one name for both" "two different names" --download "$OLD" --site sage.test --files sage.test --admin-email a@example.org
refuses "an option it doesn't have" "not understood" --download "$OLD" --bogus
refuses "a certificate without its key" "go together" --download "$OLD" "${A[@]}" --cert /etc/hostname
refuses "a folder that's no host release" "isn't an agent host release" --download "$OLD" "${A[@]}" --agent-host /etc
mkdir "$W/h"; touch "$W/h/install.sh" "$W/h/manifest.json" "$W/h/manifest.sig" "$W/h/sagebrush-host-linux-x64.sha256"
refuses "a host release without its executables" "no sagebrush-host-\* executable" --download "$OLD" "${A[@]}" --agent-host "$W/h"
refuses "not a download" "isn't sagebrush-server-nN" --download /etc/passwd "${A[@]}"
mkdir "$W/d"; cp "$OLD" "$OLD.sha256" "$W/d/"; echo x >> "$W/d/$(basename "$OLD")"
refuses "a download that isn't what its .sha256 says" "isn't what its .sha256 says" --download "$W/d/$(basename "$OLD")" "${A[@]}"
rm -r "$W/d"
for p in 80 443 8787 8788; do
  sudo timeout 60 python3 -m http.server $p > /dev/null 2>&1 & sleep 1
  refuses "port $p taken" "must be free for .*:$p" --download "$OLD" "${A[@]}"
  sudo kill "$(sudo ss -Hltnp "sport = :$p" | sed -n 's/.*pid=\([0-9]*\).*/\1/p' | head -1)"; sleep 1
done
refuses "a relay account that's no address" "doesn't accept --relay-for.*The site wasn't changed; installed on this machine:.* caddy" --download "$OLD" "${A[@]}" --relay-for nobody
b=$(changed "$OLD" "$W/stale" 'echo changed >> share/site/index.html')
e=$(changed "$OLD" "$W/unlisted" 'rm MANIFEST.json'); refuses "a release without the list of its files" "has no .*MANIFEST.json" --download "$e" "${A[@]}" --local-ca; rm -r "$W/unlisted"
e=$(changed "$OLD" "$W/unlisted" 'echo "{\"files\":{\"MANIFEST.json\":{}}}" > MANIFEST.json'); refuses "a release whose list is empty" "own check found a problem" --download "$e" "${A[@]}" --local-ca; rm -r "$W/unlisted"
refuses "a release whose files aren't those it lists" "own check found a problem" --download "$b" "${A[@]}" --local-ca; grep -q "^FAIL.*share/site/index.html\|^FAIL.*file" "$W/out"; ok $? "…and says what its check found"; rm -r "$W/stale"
refuses "an admin email that's no address" "doesn't accept these names or this email" --download "$OLD" --site sage.test --files files.test --admin-email nobody
no=$(changed "$OLD" "$W/nosignup" 'mv bin/sagebrush-server bin/real; printf "#!/bin/bash\n[ \$1 != signup ] || exit 2\nexec \"\${0%%/*}/real\" \"\$@\"\n" > bin/sagebrush-server; chmod 755 bin/sagebrush-server')
refuses "--signup with a release that can't" "signup isn't in this release yet" --download "$no" "${A[@]}" --signup
rm -r "$W/nosignup"
echo "not a certificate" > "$W/empty"; cert own DNS:sage.test,DNS:files.test; cert one DNS:sage.test; cert second DNS:sage.test,DNS:files.test
refuses "a file that's no certificate" "isn't a certificate" --download "$OLD" "${A[@]}" --cert "$W/empty" --key "$W/own.key"
refuses "another certificate's key" "isn't the key of" --download "$OLD" "${A[@]}" --cert "$W/own.crt" --key "$W/second.key"
refuses "a certificate for one of the names" "isn't for files.test" --download "$OLD" "${A[@]}" --cert "$W/one.crt" --key "$W/one.key"

# a first install that stops half way (init can't make its database: a file is in the way), with a closed umask
# (the admin's address with a space after it, and a relay account that starts like an option: both are addresses the server takes)
A2=(--site sage.test --files files.test --admin-email "admin@example.org ")
sudo useradd --system --home /var/lib/sagebrush --shell /usr/sbin/nologin sagebrush
sudo install -d -o sagebrush -g sagebrush -m 0700 /var/lib/sagebrush $D; sudo -u sagebrush touch $D/data
! run --download "$OLD" "${A[@]}" --local-ca && sudo test -e $D/config.json && [ ! -e $UNIT ]; ok $? "a first install that stops half way"
sudo rm $D/data
# (then one whose disk-state folder can't be made: a file is in the way again)
sudo rm -r $D/state; sudo -u sagebrush touch $D/state; ! run --download "$OLD" "${A2[@]}" --local-ca && ! sudo -u sagebrush test -d $D/state; ok $? "…and again, at another place"
sudo rm $D/state
! run --download "$OLD" && grep -q "run the same command again" "$W/out"; ok $? "…with only --download: refused, says what to run"
! run --download "$OLD" --site other.test --files files.test --admin-email admin@example.org && grep -q "is for --site sage.test --files files.test" "$W/out"; ok $? "…for another name: refused, says which"
sudo sh -c 'umask 077; exec bash "$@"' - "$(own "$OLD")" --download "$OLD" "${A2[@]}" --local-ca > "$W/out" 2>&1; ok $? "the same command again, under umask 077: a first install"
grep -qi "one-time password" "$W/out" && grep -q "Copy the backup key" "$W/out"; ok $? "…prints the admin's one-time password, and to copy the backup key"
answers sage.test / 200 && [ "$(readlink -f $S/current)" = "$S/releases/$(name "$OLD")" ]; ok $? "…the site answers over HTTPS"
[ "$(sudo stat -c '%U %a' /var/lib/sagebrush)" = "sagebrush 700" ] && systemctl is-enabled -q sagebrush && systemctl is-enabled -q caddy; ok $? "…its data only its own user's, and both services start with the machine"
[ "$(stat -c '%U %a' $S $S/releases $S/releases/* | sort -u)" = "root 755" ] && [ ! -e $S/first-install ] && ! compgen -G '/opt/.sagebrush*' > /dev/null; ok $? "…the release root's, for all to read, and nothing left over"
sudo grep -q admin@example.org $D/config.json && answers sage.test /relay/v1/host 426; ok $? "…the relay on, for the admin's account only"
! run --download "$OLD" "${A[@]}" && grep -q "a site here already" "$W/out"; ok $? "the first install's options again: refused, says what to leave out"
B=$(sudo sha256sum $D/config.json)
sudo touch $S/first-install; run --download "$OLD" "${A2[@]}" --local-ca && grep -q "set up already" "$W/out" && [ ! -e $S/first-install ]; ok $? "a first install cut short after the server started, with a space after the address: gone on with"
sudo systemctl kill -s KILL sagebrush; sudo systemctl stop sagebrush; sudo sed -i 's/"state":"clean"/"state":"armed"/' $D/state/disk-state.json; sudo touch $S/first-install
sudo grep -q '"state":"armed"' $D/state/disk-state.json && run --download "$OLD" "${A[@]}" --local-ca && grep -q "set up already" "$W/out" && answers sage.test / 200; ok $? "…and one cut short as its server was killed while it wrote"
run --download "$OLD" --relay-for "--x@example.org" && sudo grep -q -- '--x@example.org' $D/config.json && run --download "$OLD" --relay-for admin@example.org; ok $? "--relay-for an address that starts with two hyphens"
# (Caddy's own formatting, then a comment and spaces: still this script's line, once)
sudo cp -a /etc/caddy/Caddyfile "$W/Caddyfile"; echo "import /etc/caddy/sagebrush.caddy" | sudo tee /etc/caddy/Caddyfile > /dev/null; sudo caddy fmt --overwrite /etc/caddy/Caddyfile > /dev/null
run --download "$OLD" && answers sage.test / 200; ok $? "a Caddyfile with nothing but this script's line, as caddy fmt writes it"
printf '\timport  /etc/caddy/sagebrush.caddy  # the notebooks \n' | sudo tee /etc/caddy/Caddyfile > /dev/null
run --download "$OLD" --local-ca && answers sage.test / 200 && [ "$(sudo grep -c sagebrush.caddy /etc/caddy/Caddyfile)" = 1 ]; ok $? "…and with a comment and spaces: known as its own"
{ printf '\xef\xbb\xbf{\n\tgrace_period 5s\n}\n'; cat <(sudo cat "$W/Caddyfile"); } | sudo tee /etc/caddy/Caddyfile > /dev/null
run --download "$OLD" && answers sage.test / 200; ok $? "a Caddyfile that begins with a byte order mark and Caddy's own options"
sudo cp -a "$W/Caddyfile" /etc/caddy/Caddyfile; sudo systemctl reload caddy
B=$(sudo sha256sum $D/config.json)
run --download "$OLD" && answers sage.test / 200 && [ "$B" = "$(sudo sha256sum $D/config.json)" ] && ! grep -q -- --previous $UNIT; ok $? "the same download again: the site as it was"

# upgrades that are refused, or fail: the site goes on as it was
sudo tee -a /etc/caddy/Caddyfile > /dev/null <<< $'\nother.test {\n\ttls internal\n\trespond "another site"\n}'; sudo systemctl reload caddy
state() { sudo sh -c "sha256sum $UNIT /etc/caddy/*; readlink $S/current; ls $S/releases; sha256sum $D/config.json"; }
as_was() { [ "$1" = "$(state)" ] && answers sage.test / 200 && [ "$(curl -sk --resolve other.test:443:127.0.0.1 https://other.test/)" = "another site" ]; }
keeps() { local why=$1 re=$2 was; shift 2; was=$(state); ! run "$@" && grep -qE "$re" "$W/out" && as_was "$was"; ok $? "the site goes on as it was: $why"; }
# (a Caddyfile and a service file that only root and Caddy may read: another user looks for a copy of what's in them,
# through the upgrades that fail and the one that works)
printf '\nthird.test {\n\ttls internal\n\trespond "SECRET-1234"\n}\n' | sudo tee -a /etc/caddy/Caddyfile > /dev/null; sudo chgrp caddy /etc/caddy/Caddyfile; sudo chmod 0640 /etc/caddy/Caddyfile; sudo chmod 0600 $UNIT
sudo -u nobody bash -c 'n=0; while [ ! -e "$1" ]; do n=$((n+1)); grep -ls SECRET-1234 /etc/caddy/* /etc/caddy/.s* /opt/.sagebrush-install.*/{adapted,caddy.log,own/adapted,keep/Caddyfile}; done; echo "looked $n times"' - "$W.end" > "$W/seen" 2>&1 &
o=$(changed "$OLD" "$W/other" 'echo changed >> RUNBOOK.md')
keeps "other contents under a number it has" "other files under the same number" --download "$o"; rm -r "$W/other"
b=$(changed "$NEW" "$W/broken" 'echo changed >> RUNBOOK.md')
keeps "a release its own check refuses" "check found a problem" --download "$b"; rm -r "$W/broken"
b=$(changed "$NEW" "$W/dead" 'mv bin/sagebrush-server bin/real; printf "#!/bin/bash\n[ \$1 != serve ] || exit 1\n[ \$1 != check ] || exit 0\nexec \"\${0%%/*}/real\" \"\$@\"\n" > bin/sagebrush-server; chmod 755 bin/sagebrush-server')
was=$(state); ! run --download "$b" && grep -q "runs $(name "$OLD") again" "$W/out"; r=$?; sudo rm -r "$S/releases/$(name "$NEW")"; [ $r = 0 ] && as_was "$was"; ok $? "the site goes on as it was: a release that doesn't start"; rm -r "$W/dead"
cat > "$W/stub" <<'U'
#!/bin/bash
# a release that changes the database, and then doesn't start
case $1 in
  check) exit 0 ;;
  serve) python3 -c 'import sqlite3; c = sqlite3.connect("/var/lib/sagebrush/site/data/share.sqlite"); c.execute("INSERT OR IGNORE INTO portable_migrations VALUES (\"share/9999-newer.sql\", 0)"); c.commit()'; exit 1 ;;
  *) exec "${0%/*}/real" "$@" ;;
esac
U
b=$(changed "$NEW" "$W/dead" "mv bin/sagebrush-server bin/real; install -m 755 $W/stub bin/sagebrush-server")
grep -q "own check" "$W/out"; r=$?; ! run --download "$b" && [ $r != 0 ] && grep -q "runs $(name "$OLD") again" "$W/out" && grep -q "own check finds a problem.*restore your backup: RUNBOOK.md, section 12" "$W/out" && grep -q "FAIL.*9999-newer" "$W/out" && answers sage.test / 200; ok $? "…one that changed the database first: the release before runs, and the person is told to restore the backup (not said before)"
sudo rm -r "$S/releases/$(name "$NEW")" "$W/dead"; sudo -u sagebrush python3 -c 'import sqlite3; c = sqlite3.connect("/var/lib/sagebrush/site/data/share.sqlite"); c.execute("DELETE FROM portable_migrations WHERE name LIKE \"%9999%\""); c.commit()'
# (the site answers and the files don't, so Caddy's new files are put back too; the Caddyfile is a link)
cat > "$W/stub" <<'U'
#!/bin/bash
case $1 in
  check) exit 0 ;;
  serve) exec python3 -c 'import http.server as h
class A(h.BaseHTTPRequestHandler):
    def do_GET(s): s.send_response(200); s.end_headers()
h.HTTPServer(("127.0.0.1", 8787), A).serve_forever()' ;;
  *) exec "${0%/*}/real" "$@" ;;
esac
U
b=$(changed "$NEW" "$W/half" "mv bin/sagebrush-server bin/real; install -m 755 $W/stub bin/sagebrush-server")
sudo mv /etc/caddy/Caddyfile /etc/caddy/Caddyfile.e2e; sudo ln -s Caddyfile.e2e /etc/caddy/Caddyfile
was=$(state); ! run --download "$b" --cert "$W/own.crt" --key "$W/own.key" && grep -q "NOT UP" "$W/out" && grep -q "Putting Caddy's files from before back" "$W/out"; r=$?; sudo rm -r "$S/releases/$(name "$NEW")" "$W/half"
[ $r = 0 ] && as_was "$was" && [ "$(readlink /etc/caddy/Caddyfile)" = Caddyfile.e2e ]; ok $? "the site goes on as it was: a release that answers for the site and not for the files, with a new certificate; the Caddyfile still a link"
sudo mv -T /etc/caddy/Caddyfile.e2e /etc/caddy/Caddyfile
sudo mv $UNIT /etc/sagebrush-e2e.service; sudo ln -s /etc/sagebrush-e2e.service $UNIT
keeps "a service file that's a link" "is a link, to /etc/sagebrush-e2e.service" --download "$NEW" && [ -L $UNIT ]; ok $? "…which is still a link"
sudo mv -T /etc/sagebrush-e2e.service $UNIT; sudo chmod 0666 $UNIT; run --download "$OLD" && [ "$(sudo stat -c '%F %a %U' $UNIT)" = "regular file 644 root" ]; ok $? "a service file all could write: after a run, only root can"
sudo chmod 0600 $UNIT
keeps "a certificate that's none" "isn't a certificate" --download "$NEW" --cert "$W/empty" --key "$W/empty"
sudo cp /etc/hosts "$W/hosts"; sudo sed -i 's/ files.test//' /etc/hosts; sleep 5   # (systemd-resolved reads it again after a moment)
keeps "the files' name gone from DNS" "files.test isn't in DNS" --download "$NEW"; sudo cp "$W/hosts" /etc/hosts; sleep 5
sudo tee -a /etc/caddy/Caddyfile > /dev/null <<< $'\nfiles.test {\n\ttls internal\n}'
keeps "one of its names in the Caddyfile too" "in it already" --download "$NEW"
sudo python3 -c 'p="/etc/caddy/Caddyfile"; s=open(p).read(); open(p,"w").write(s.replace("\nfiles.test {\n\ttls internal\n}\n",""))'
sudo cp -a $D/config.json "$W/config"; sudo python3 -c 'import json,sys; p=sys.argv[1]; c=json.load(open(p)); c["public_url"]="https://sage.test {\n}\nevil.test"; open(p,"w").write(json.dumps(c))' $D/config.json
! run --download "$OLD" && ! sudo grep -rq evil /etc/caddy; ok $? "a name in the site's config that isn't one: never in Caddy's files"
sudo python3 -c 'import json,sys; c=json.load(open(sys.argv[1])); open(sys.argv[2],"w").write(json.dumps(c))' "$W/config" $D/config.json
for _ in 1 2 3 4 5 6 7; do sudo systemctl restart sagebrush; done 2> /dev/null

B=$(sudo sha256sum $D/config.json)
run --download "$NEW" && grep -q "the newer script" "$W/out"; ok $? "a newer download, by its own script (the config on one line, the service restarted too often just before)"
answers sage.test / 200 && [ "$(readlink -f $S/current)" = "$S/releases/$(name "$NEW")" ] && sudo grep -q -- "--previous $S/releases/$(name "$OLD")\$" $UNIT; ok $? "…the site runs it, and keeps the release before for open tabs"
touch "$W.end"; wait $!; rm "$W.end"; [ "$(grep -vc '^looked' "$W/seen")" = 0 ] && [ "$(sed -n 's/^looked \([0-9]*\) times/\1/p' "$W/seen")" -gt 50 ] && [ "$(sudo stat -c %a /etc/caddy/Caddyfile $UNIT | tr '\n' ' ')" = "640 600 " ]; ok $? "…what a private Caddyfile holds was never in reach of another user, during these upgrades or after, and it and the service file stay private"
[ "$B" = "$(sudo sha256sum $D/config.json)" ] && sudo grep -q "tls internal" /etc/caddy/sagebrush.caddy; ok $? "…its settings and certificate as they were"
[ "$(curl -sk --resolve other.test:443:127.0.0.1 https://other.test/)" = "another site" ] && [ "$(sudo grep -c "^import .*sagebrush.caddy" /etc/caddy/Caddyfile)" = 1 ]; ok $? "…another site of this Caddy still answers"
run --download "$NEW" && sudo grep -q -- "--previous $S/releases/$(name "$OLD")\$" $UNIT; ok $? "the newer one again: the release before is still kept"

# as RUNBOOK.md, section 6 has it: both names in the Caddyfile itself
sudo cp -a /etc/caddy "$W/caddy"; sudo sed -i '/^import .*sagebrush.caddy/d' /etc/caddy/Caddyfile; sudo rm /etc/caddy/sagebrush.caddy
printf '\nsage.test {\n\ttls internal\n\treverse_proxy 127.0.0.1:8787\n}\n\nfiles.test {\n\ttls internal\n\treverse_proxy 127.0.0.1:8788\n}\n' | sudo tee -a /etc/caddy/Caddyfile > /dev/null; sudo systemctl reload caddy
C=$(sudo sha256sum /etc/caddy/Caddyfile); run --download "$NEW" && [ "$C" = "$(sudo sha256sum /etc/caddy/Caddyfile)" ] && [ ! -e /etc/caddy/sagebrush.caddy ] && answers sage.test / 200; ok $? "a site set up by hand: upgraded, its Caddyfile left as it is"
keeps "a certificate for a site whose Caddyfile is its owner's" "your own /etc/caddy/Caddyfile" --download "$NEW" --cert "$W/own.crt" --key "$W/own.key"
sudo cp -a "$W/caddy/." /etc/caddy/; sudo systemctl reload caddy

run --download "$NEW" --cert "$W/own.crt" --key "$W/own.key" && grep -q "doesn't accept your certificate" "$W/out"; ok $? "a certificate of one's own that this machine doesn't trust: installed, and said"
curl -sf --cacert "$W/own.crt" --resolve sage.test:443:127.0.0.1 -o /dev/null https://sage.test/; ok $? "…and served"
sudo cp "$W/own.crt" /usr/local/share/ca-certificates/own.crt && sudo update-ca-certificates > /dev/null 2>&1; run --download "$NEW" && ! grep -q "doesn't accept" "$W/out"; ok $? "…kept on the next run, with nothing said once this machine trusts it"
[ "$(sudo stat -c '%U:%G %a' /etc/caddy/sagebrush.key)" = "root:caddy 640" ]; ok $? "…its key only root's and Caddy's to read"
answers sage.test /relay/v1/host 426 && run --download "$NEW" --no-relay && answers sage.test /relay/v1/host 404; ok $? "--no-relay: the relay was on, and is off"
echo "a host" > "$W/h/sagebrush-host-linux-x64"; echo "its installer" > "$W/h/install.sh"
hosted() { [ "$(curl -sk --resolve sage.test:443:127.0.0.1 https://sage.test/agent-host/install.sh)" = "its installer" ]; }
mkdir "$W/v[2]"; cp "$W/h"/* "$W/v[2]/"
run --download "$NEW" --agent-host "$W/v[2]" && hosted && run --download "$NEW" --agent-host "$W/h" && hosted && run --download "$NEW" && hosted && answers sage.test / 200; ok $? "--agent-host, also from a folder with brackets in its name: the site serves the host release, on the next run too"

# removing the site, by RUNBOOK.md's own commands: the K-th block of code under the heading that starts with H
block() { awk -v h="$1" -v k="$2" '/^```/ { if (inb) { inb = 0; if (c == k) exit } else if (on) { inb = 1; c++ }; next } inb { if (c == k) print; next } /^##+ / { on = index($0, h) == 1 }' "$BOOK"; }
BOOK=$(realpath "$(dirname "$0")/../RUNBOOK.md"); sites() { [ "$(curl -sk --resolve other.test:443:127.0.0.1 https://other.test/)" = "another site" ]; }
gone() { [ ! -e $UNIT ] && [ ! -e $S ] && ! compgen -G '/etc/caddy/sagebrush.*' > /dev/null && ! sudo grep -q sagebrush /etc/caddy/Caddyfile && ! curl -sk -o /dev/null --max-time 5 http://127.0.0.1:8787/ && routes && sites; }
# (what Caddy serves now, not what its files say: neither name)
routes() { curl -sf http://127.0.0.1:2019/config/ > "$W/active" && [ -s "$W/active" ] && ! grep -qE 'sage\.test|files\.test' "$W/active"; }
# (an account besides the admin's, and the backup key: still there when the site is back)
admin() { sudo -u sagebrush $S/current/bin/sagebrush-server admin --data $D "$@"; }
kept() { sudo sha256sum $D/config.json $D.backup-key && admin list | grep -oE '[a-z]+@example\.org' | sort; }
sudo mv /etc/caddy/Caddyfile /etc/caddy/Caddyfile.e2e; sudo ln -s Caddyfile.e2e /etc/caddy/Caddyfile
admin create member@example.org > /dev/null; kept > "$W/kept"
[ "$(grep -c @example.org "$W/kept")" = 2 ] && [ "$(grep -c site "$W/kept")" = 2 ] && ! routes && grep -q 'sage\.test' "$W/active" && grep -q 'files\.test' "$W/active"; ok $? "before it is removed: two accounts, the backup key, and Caddy serves both of its names"
# (/etc/caddy closed to others, and this script's line with a comment and a space after it)
sudo chgrp caddy /etc/caddy; sudo chmod 0750 /etc/caddy; sudo sed -i --follow-symlinks 's|^import /etc/caddy/sagebrush.caddy$|& # notebooks |' /etc/caddy/Caddyfile
printf 'import /etc/caddy/%s*\n' other-sagebrush.caddy sagebrush.caddy.old | sudo tee -a /etc/caddy/Caddyfile > /dev/null; block "### The program" 1 | grep '^! sudo grep' > "$W/look"; [ "$(bash "$W/look" | grep -c .)" = 1 ]; ok $? "the look at the Caddyfile shows this script's line, and no other site's of a like name"
sudo sed -i --follow-symlinks '/other-sagebrush/d; /caddy\.old/d' /etc/caddy/Caddyfile
{ block "### The program" 1; block "### The program" 2; } > "$W/remove"; block "### The program" 2 | grep -q "rm -r /opt/sagebrush" && sudo grep -q "notebooks $" /etc/caddy/Caddyfile && bash -e "$W/remove" > "$W/out" 2>&1 && sudo chmod 0755 /etc/caddy && gone && [ -L /etc/caddy/Caddyfile ] && [ "$(head -2 "$W/kept")" = "$(sudo sha256sum $D/config.json $D.backup-key)" ]; ok $? "the program removed: the site is off, the data and Caddy's other site stay, a Caddyfile that's a link still one"
sudo chmod 0755 /etc/caddy
sudo mv -T /etc/caddy/Caddyfile.e2e /etc/caddy/Caddyfile
! run --download "$NEW" && grep -q "section 15" "$W/out" && [ ! -e $S ]; ok $? "…the script alone: refused, says where the way back is"
block "## 2. Unpack" 1 | sed "s/sagebrush-server-nN-linux-x64/$(name "$NEW")/g" > "$W/unpack"; block "## 5. Run it as a service" 1 | sudo tee $UNIT > /dev/null; block "## 5. Run it as a service" 2 | sed 's/ status / --no-pager status /' > "$W/start"
(cd "$(dirname "$NEW")" && bash -e "$W/unpack" && bash -e "$W/start") > "$W/out" 2>&1 && run --download "$NEW" --local-ca && answers sage.test / 200 && kept | cmp -s - "$W/kept"; ok $? "…sections 2 and 5, then the script: the site is back, with its accounts and its backup key"
bash -e "$W/remove" > "$W/out" 2>&1
sudo mv /var/lib/sagebrush /var/lib/elsewhere; sudo ln -s /var/lib/elsewhere /var/lib/sagebrush; block "### The data" 1 | bash -e 2>&1 | grep -q -- '-> /var/lib/elsewhere'; ok $? "data that is elsewhere, behind a link: the first command shows it"
sudo rm /var/lib/sagebrush; sudo mv /var/lib/elsewhere /var/lib/sagebrush; [ -z "$(block "### The data" 1 | bash -e 2>&1)" ]; ok $? "…and nothing when it isn't"
block "### The data" 2 > "$W/data"; [ -s "$W/data" ] && bash -e "$W/data" > "$W/out" 2>&1 && gone && untouched; ok $? "the program and the data removed: nothing of it is left"
run --download "$NEW" "${A[@]}" --local-ca && grep -qi "one-time password" "$W/out" && answers sage.test / 200 && sites; ok $? "…and a new site installs on the same machine"
# (the only site of this Caddy, nothing else in its Caddyfile, whose blocks were written by hand and taken out first)
: | sudo tee /etc/caddy/Caddyfile > /dev/null
bash -e "$W/remove" > "$W/out" 2>&1 && routes && sudo -u caddy caddy adapt --config /etc/caddy/Caddyfile > /dev/null 2>&1 && [ ! -e $S ]; ok $? "the only site of this Caddy removed: Caddy serves nothing of it, and accepts its Caddyfile"
echo "install-site-e2e: $((n-bad)) of $n passed"; [ "$bad" = 0 ]
