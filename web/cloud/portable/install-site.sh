#!/bin/bash
# install-site.sh: a Sagebrush site on one Linux machine, with HTTPS, as RUNBOOK.md sets it up by hand (sections 1 to 7,
# 11 and 14), for Ubuntu 24.04 or Debian 12, x86-64:
#   sudo bash install-site.sh --download FILE|URL --site HOST --files HOST --admin-email EMAIL [options]
#     --download          sagebrush-server-nN-linux-x64.tar.zst, its .sha256 beside it; a file here, or an https URL
#     --site, --files     the site's hostname and the one users' files are served from: two names, both of this machine
#     --admin-email       the first admin (its one-time password is printed, once)
#   options:
#     --signup            people can make their own accounts (default: only an admin makes them); refused at once by a
#                         release that can't do it yet
#     --relay-for WHO     who may connect agent hosts through this site: EMAIL,EMAIL or everyone (default: the admin);
#                         --no-relay for nobody
#     --cert F --key F    your own certificate, for both names (default: Caddy gets one from Let's Encrypt, which needs
#                         both names in public DNS and ports 80 and 443 reachable from outside)
#     --local-ca          a certificate only this machine's own CA vouches for: a test, no browser trusts it unasked
#     --agent-host DIR    a folder with an agent host release (its install.sh, manifest and executables): served at
#                         https://SITE/agent-host/, so people install the host from this site
# Run again with a newer --download it upgrades the site, and keeps the release before for tabs still open on it; then
# only --download is needed.  The options given change; the others stay.  It never deletes a site's data.
# - Everything is checked before the site is changed: the options tried on a scratch site, the new release's own check,
#   and Caddy's opinion of the new configuration.  Until then only missing packages are installed, and it says which.
# - An upgrade copies the site, which is off for that moment only, and runs the new release on the copy, where nobody can
#   reach it.  Only when that release has changed the copy's databases, answered for both names and passed its own check
#   does the site change over to it.  If it fails, or the machine stops, the release before goes on (--signup and the
#   relay stay as given).
# - The site's own data is never replaced by a copy: whatever is saved during an upgrade stays.
# - If the new release then doesn't start as the site's service, the release before goes on, if its own check accepts the
#   databases as they are now.
# - A first install cut short goes on where it stopped when the same command is run again.
# It's in the download, and RUNBOOK.md ("The short way") says how to get it out.  Tested by vm/install-site-e2e.sh.
set -euo pipefail
umask 022
S=/opt/sagebrush D=/var/lib/sagebrush UNIT=/etc/systemd/system/sagebrush.service
CADDY=/etc/caddy/Caddyfile OURS=/etc/caddy/sagebrush.caddy CRT=/etc/caddy/sagebrush.crt PEM=/etc/caddy/sagebrush.key
BEGUN="$S/first-install"   # there from a first install's first change to its last
COPY="$D/.upgrade-try"      # the copy of the site that a new release is tried on; nothing is ever put back from it
# (this script's line in the Caddyfile, as caddy fmt or a hand may have left it)
IMPORT="^[[:space:]]*import[[:space:]]+[\"\`]?${OURS//./\\.}[\"\`]?([[:space:]]+#.*)?[[:space:]]*\$"
PKGS='' T='' TRY='' UNDO_SERVER='' UNDO_CADDY=''
die() { echo "install-site.sh: $*" >&2; exit 1; }
# (before the site is changed: what was, if anything)
refuse() { die "$*. The site wasn't changed${PKGS:+; installed on this machine:$PKGS}"; }
step() { echo; echo "== $*"; }
host() { [[ "$1" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ && "$1" == *.* && "$1" != *..* ]]; }
as() { (cd / && runuser -u sagebrush -- "$@"); }
as_caddy() { (cd / && runuser -u caddy -- env XDG_DATA_HOME="$T/caddy" XDG_CONFIG_HOME="$T/caddy" caddy "$@"); }
need() { # COMMAND... : their packages, where they're missing
  local c p new=''
  for c in "$@"; do command -v "$c" > /dev/null || { p=$c; [ "$c" != ss ] || p=iproute2; new="$new $p"; }; done
  [ -n "$new" ] || return 0
  apt-get update -q > "$T/apt.log" 2>&1 && DEBIAN_FRONTEND=noninteractive apt-get install -y -q ca-certificates $new >> "$T/apt.log" 2>&1 || { tail -20 "$T/apt.log" >&2; refuse "couldn't install:$new"; }
  PKGS="$PKGS$new"; echo "installed:$new"
}

DOWNLOAD='' SITE='' FILES='' EMAIL='' SIGNUP='' RELAY='' CERT='' KEY='' TLS='' HOSTDIR=''
while [ $# -gt 0 ]; do
  case $1 in
    --signup) SIGNUP=1; shift; continue ;;
    --no-relay) RELAY=none; shift; continue ;;
    --local-ca) TLS=internal; shift; continue ;;
    --download|--site|--files|--admin-email|--relay-for|--cert|--key|--agent-host) [ $# -ge 2 ] && [ -n "$2" ] || die "$1 needs a value" ;;
    *) die "$1: not understood (the options are at the top of this script)" ;;
  esac
  case $1 in
    --download) DOWNLOAD=$2 ;; --site) SITE=$2 ;; --files) FILES=$2 ;; --admin-email) EMAIL=$2 ;; --relay-for) RELAY=$2 ;;
    --cert) CERT=$2 ;; --key) KEY=$2 ;; --agent-host) HOSTDIR=$2 ;;
  esac
  shift 2
done
# (the server takes an address without the spaces around it)
EMAIL=$(sed 's/^[[:space:]]*//;s/[[:space:]]*$//' <<< "$EMAIL")

# ======== 1. checks: nothing of the site's changes here
[ "$(id -u)" = 0 ] || die "run it with sudo"
[ "$(uname -s)/$(uname -m)" = Linux/x86_64 ] || die "the server is for Linux on x86-64"
command -v apt-get > /dev/null && [ -d /run/systemd/system ] || die "this script is for Ubuntu or Debian with systemd. RUNBOOK.md has the steps by hand"
exec 9> /run/sagebrush-install.lock; flock -n 9 || die "another install-site.sh is running"
[ -n "$DOWNLOAD" ] || die "--download FILE|URL"
F=$(basename "$DOWNLOAD")
[[ "$F" =~ ^sagebrush-server-n[0-9]+-linux-x64\.tar\.zst$ ]] || refuse "$F isn't sagebrush-server-nN-linux-x64.tar.zst"
N=${F%.tar.zst} R="$S/releases/${F%.tar.zst}"
OLD='' NEW=1 RESUME=''
[ ! -e "$BEGUN" ] || RESUME=1
if [ -e "$D/site/config.json" ] && [ -z "$RESUME" ]; then
  NEW=
  [ -z "$SITE$FILES$EMAIL" ] || refuse "there's a site here already ($D/site): leave out --site, --files and --admin-email to upgrade it"
  [ -L "$S/current" ] && [ -d "$S/current/" ] || refuse "there's a site here ($D/site), but $S/current isn't a release: this script upgrades only a site set up as RUNBOOK.md says. If you removed the program and kept the data, section 15 says how to bring the site back"
  OLD=$(readlink -f "$S/current")
  [ ! -L "$UNIT" ] || refuse "$UNIT is a link, to $(readlink "$UNIT"): this script changes only a service file of its own. Put the file itself there, or upgrade by hand (RUNBOOK.md, section 11)"
  [ "$(grep -c "^ExecStart=" "$UNIT" 2> /dev/null)" = 1 ] && grep -q "^ExecStart=$S/current/bin/sagebrush-server serve --data $D/site\( \|\$\)" "$UNIT" || refuse "$UNIT doesn't run $S/current on $D/site, as RUNBOOK.md, section 5 has it: this script doesn't change it"
else
  AGAIN=''; [ -z "$RESUME" ] || AGAIN=" (the first install here didn't finish: run the same command again)"
  [ -n "$SITE" ] && [ -n "$FILES" ] && [ -n "$EMAIL" ] || refuse "a new site needs --site HOST, --files HOST and --admin-email EMAIL$AGAIN"
  for h in "$SITE" "$FILES"; do host "$h" || refuse "$h isn't a hostname (lowercase, no https:// and no port)"; done
  [ "$SITE" != "$FILES" ] || refuse "--site and --files must be two different names"
  [ -n "$RESUME" ] || [ ! -e "$UNIT" ] || refuse "$UNIT is there, but no site is: look at it first"
fi
in_dns() { local h; for h in "$SITE" "$FILES"; do getent hosts "$h" > /dev/null || refuse "$h isn't in DNS, as this machine sees it: point it at this machine first"; done; }
[ -z "$NEW" ] || in_dns
if [ -n "$CERT$KEY" ]; then [ -n "$CERT" ] && [ -n "$KEY" ] && [ -f "$CERT" ] && [ -f "$KEY" ] && [ -z "$TLS" ] || refuse "--cert FILE and --key FILE go together, without --local-ca"; fi
if [ -n "$HOSTDIR" ]; then
  for f in install.sh manifest.json manifest.sig; do [ -f "$HOSTDIR/$f" ] || refuse "$HOSTDIR has no $f: it isn't an agent host release"; done
  exe=''; for f in "$HOSTDIR"/sagebrush-host-*; do [ ! -f "$f" ] || [[ "${f##*/}" == *.* ]] || exe=1; done
  [ -n "$exe" ] || refuse "$HOSTDIR has no sagebrush-host-* executable: it isn't an agent host release"
fi
case $DOWNLOAD in
  https://*) ;;
  *://*) refuse "--download is a file, or an https URL" ;;
  *) [ -f "$DOWNLOAD" ] && [ -f "$DOWNLOAD.sha256" ] || refuse "$DOWNLOAD and $DOWNLOAD.sha256 must both be there" ;;
esac

# (a folder of its own beside the releases, so a release moves in whole: others may pass through it, not list it)
T=$(mktemp -d /opt/.sagebrush-install.XXXXXX); chmod 0711 "$T"
# (what this run makes outside the releases, by name: a later run removes only what such a list names)
echo "$T" > "$T/made"
# (sudo passes on a closed terminal as HUP and TERM at once, and 2 seconds later kills the process group: what's put back
# and removed here is done in a group of its own, and a second signal doesn't cut it off)
# (a signal that comes as this begins does it itself; one that comes later changes nothing: `exit` in a trap would skip it)
ENDING=''
finish() {
  [ -z "$ENDING" ] || return 0
  ENDING=1; trap '' INT TERM HUP PIPE TTOU; trap - EXIT; set +e
  set -m
  {
    [ -z "$UNDO_CADDY" ] || undo_caddy
    [ -z "$UNDO_SERVER" ] || undo_server
    [ -z "$TRY" ] || rm -f "$TRY"; rm -rf "$T"
  } < /dev/null &
  while kill -0 $! 2> /dev/null; do wait $!; done
  exit "$1"
}
trap 'finish $?' EXIT; trap 'finish 130' INT; trap 'finish 143' TERM HUP; trap 'finish 141' PIPE
need ss
# (80 and 443 are Caddy's, 8787 and 8788 the server's: whatever else listens there would keep the site from working)
taken() { ss -Hltnp "$1" | grep -vF "$2" | awk '{print $4, $6}' || true; }
W=$(taken '( sport = :80 or sport = :443 )' '"caddy"')
[ -z "$W" ] || refuse "ports 80 and 443 must be free for Caddy, and something else listens there: $W"
if [ -n "$NEW" ]; then
  # (a first install going on: its own server may be running)
  OWN='no such line'; [ -z "$RESUME" ] || OWN='"sagebrush-serv'
  W=$(taken '( sport = :8787 or sport = :8788 )' "$OWN")
  [ -z "$W" ] || refuse "ports 8787 and 8788 must be free for the server, and something else listens there: $W"
fi

step "The download"
case $DOWNLOAD in
  https://*) need curl
    for f in "$F" "$F.sha256"; do curl -fsSL --proto '=https' --proto-redir '=https' -o "$T/$f" "${DOWNLOAD%"$F"}$f" || refuse "couldn't download ${DOWNLOAD%"$F"}$f"; done ;;
  *) cp "$DOWNLOAD" "$DOWNLOAD.sha256" "$T/" ;;
esac
(cd "$T" && [ "$(awk '{print $2}' "$F.sha256" | tr -d '*')" = "$F" ] && sha256sum -c "$F.sha256") || refuse "the download isn't what its .sha256 says"
need zstd curl openssl python3 caddy
id caddy > /dev/null 2>&1 && [ -f "$CADDY" ] || refuse "Caddy is here, but not as its package sets it up (a caddy user, and $CADDY): this script doesn't change it"
mkdir "$T/x"; tar --zstd -xf "$T/$F" -C "$T/x" --no-same-owner; chmod -R go-w "$T/x"; rm "$T/$F"
BIN="$T/x/$N/bin/sagebrush-server"; [ -x "$BIN" ] || refuse "$F has no $N/bin/sagebrush-server"
[ -s "$T/x/$N/MANIFEST.json" ] || refuse "$F has no $N/MANIFEST.json, the list of its files: it isn't a whole release"
"$BIN" --version
if [ -d "$R" ] && ! diff -rq "$T/x/$N" "$R" > "$T/diff.log" 2>&1; then
  head -3 "$T/diff.log" >&2
  refuse "$R is installed already, and this download has other files under the same number (above). A corrected release needs a number of its own"
fi

if [ -e "$D/site/config.json" ]; then
  step "Checking the site here${NEW:- with the new release}"
  # (read as its own user, as JSON; each value printed only if it's exactly what's expected, for they go into files root
  #  writes: a name on https, no port, and a port on this machine)
  as python3 -I -c '
import json, re, sys
c = json.load(open(sys.argv[1]))
for k in ("public_url", "files_url"):
    m = re.fullmatch(r"https://([a-z0-9][a-z0-9.-]*[a-z0-9])", str(c.get(k)))
    print(m.group(1) if m else "-")
for k in ("listen", "listen_files"):
    m = re.fullmatch(r"127\.0\.0\.1:([0-9]{1,5})", str(c.get(k)))
    print(m.group(1) if m else "-")
print("on" if c.get("relay") else "off")' "$D/site/config.json" > "$T/conf" || refuse "$D/site/config.json can't be read"
  { read -r s; read -r f; read -r P1; read -r P2; read -r ON; } < "$T/conf"
  host "$s" && host "$f" && [ "$s" != "$f" ] || refuse "this site isn't on HTTPS with two names of its own: this script doesn't change it"
  [ -z "$NEW" ] || { [ "$s" = "$SITE" ] && [ "$f" = "$FILES" ]; } || refuse "the install begun here is for --site $s --files $f: run it again with those"
  SITE=$s FILES=$f; in_dns
  [ "$P1" != - ] && [ "$P2" != - ] || refuse "this site's server doesn't listen on 127.0.0.1: this script doesn't change it"
  [ -n "$NEW" ] || as "$BIN" check --data "$D/site" || refuse "the new release's check found a problem (above): fix it first"
else P1=8787 P2=8788; fi

# (what the server says to these options, on a scratch site: a bad address is refused here, not half way)
step "Trying the options"
[ -n "$RELAY" ] || [ -z "$NEW" ] || RELAY=$EMAIL
relay() { case $RELAY in "") ;; none) "$@" off ;; everyone) "$@" on ;; *) "$@" on "--accounts=$RELAY" ;; esac; }
try() { "$@" > "$T/try.log" 2>&1; }
said() { grep -vi password "$T/try.log" | head -5 >&2 || true; }
try "$BIN" init --data "$T/scratch" --admin-email "${EMAIL:-admin@example.org}" --public-url "https://$SITE" --files-url "https://$FILES" || { said; refuse "the server doesn't accept these names or this email (above)"; }
try relay "$BIN" relay --data "$T/scratch" || { said; refuse "the server doesn't accept --relay-for $RELAY (above)"; }
[ -z "$SIGNUP" ] || try "$BIN" signup --data "$T/scratch" on || refuse "--signup isn't in this release yet: leave it out, and make the accounts as the admin"
# (a first install: the release's own files are compared here with its list of them, as an upgrade's check does above)
[ -z "$NEW" ] || try "$BIN" check --data "$T/scratch" || { grep FAIL "$T/try.log" | head -5 >&2 || true; refuse "the release's own check found a problem (above)"; }
rm -rf "$T/scratch" "$T/scratch.backup-key" "$T/try.log"
# (what may hold secrets of the owner's, a Caddyfile's say: in own, only root's; in keep, Caddy's too)
install -d -m 0700 "$T/own"; install -d -o root -g caddy -m 0750 "$T/keep"; install -d -o caddy -g caddy -m 0700 "$T/caddy"
if [ -n "$CERT" ]; then
  install -o root -g caddy -m 0640 "$CERT" "$T/keep/crt"; install -o root -g caddy -m 0640 "$KEY" "$T/keep/key"
  pub=$(openssl x509 -in "$T/keep/crt" -noout -pubkey 2> /dev/null) || refuse "$CERT isn't a certificate (PEM)"
  [ "$pub" = "$(openssl pkey -in "$T/keep/key" -passin pass: -pubout 2> /dev/null)" ] || refuse "$KEY isn't the key of $CERT (PEM, with no passphrase)"
  openssl x509 -in "$T/keep/crt" -noout -checkend 0 > /dev/null || refuse "$CERT has expired"
  for h in "$SITE" "$FILES"; do openssl x509 -in "$T/keep/crt" -noout -checkhost "$h" | grep -q "does match" || refuse "$CERT isn't for $h"; done
  TLS="$CRT $PEM"
fi
if [ -n "$HOSTDIR" ]; then
  mkdir "$T/agent-host"
  for f in install.sh install.sh.sha256 install.sh.sig manifest.json manifest.sig keys.json keys.sig; do [ ! -f "$HOSTDIR/$f" ] || cp "$HOSTDIR/$f" "$T/agent-host/"; done
  cp "$HOSTDIR"/sagebrush-host-* "$T/agent-host/"; chmod -R u=rwX,go=rX "$T/agent-host"
fi

# (Caddy: as its own user, on a copy beside its Caddyfile, so what that imports is found)
TRY=$(mktemp /etc/caddy/.sagebrush-try.XXXXXX); echo "$TRY" >> "$T/made"; chgrp caddy "$TRY"; chmod 0640 "$TRY"
# (Caddy takes no empty file; at the end, for a mark at a file's start belongs there)
{ grep -vE "$IMPORT" "$CADDY" || true; printf '\n# a copy, to try\n'; } > "$TRY"
as_caddy adapt --config "$TRY" --adapter caddyfile > "$T/own/adapted" 2> "$T/own/caddy.log" || { tail -5 "$T/own/caddy.log" >&2; refuse "Caddy doesn't accept $CADDY as it is (above)"; }
THEIRS=$(python3 -I -c '
import json, sys
found = set()
def walk(x):
    if isinstance(x, dict):
        if isinstance(x.get("host"), list): found.update(h for h in x["host"] if isinstance(h, str))
        for v in x.values(): walk(v)
    elif isinstance(x, list):
        for v in x: walk(v)
walk(json.load(open(sys.argv[1])))
print(len(found & set(sys.argv[2:])))' "$T/own/adapted" "$SITE" "$FILES")
HAND=
if [ "$THEIRS" != 0 ]; then
  # (a site set up by hand has both names in the Caddyfile itself: that goes on working as it is)
  [ -z "$NEW" ] && [ "$THEIRS" = 2 ] && ! grep -qE "$IMPORT" "$CADDY" || refuse "$CADDY has $SITE or $FILES in it already: take that out first"
  [ -z "$TLS$HOSTDIR" ] || refuse "this site's names are in your own $CADDY, so --cert, --local-ca and --agent-host don't apply: change that file, or take both names out of it and run this again"
  HAND=1
else
  # (on an upgrade, the certificate chosen before)
  [ -n "$TLS" ] || [ ! -e "$OURS" ] || TLS=$(sed -n 's/^\ttls //p' "$OURS" | head -1)
  write() { # the certificate to name
    echo "# written by Sagebrush's install-site.sh, and again each time it runs"
    echo "$SITE {"; [ -z "$1" ] || printf '\ttls %s\n' "$1"
    [ ! -d "$S/agent-host" ] && [ ! -d "$T/agent-host" ] || printf '\thandle_path /agent-host/* {\n\t\troot * %s\n\t\tfile_server\n\t}\n' "$S/agent-host"
    printf '\thandle {\n\t\treverse_proxy 127.0.0.1:%s\n\t}\n}\n\n' "$P1"
    echo "$FILES {"; [ -z "$1" ] || printf '\ttls %s\n' "$1"
    printf '\treverse_proxy 127.0.0.1:%s\n}\n' "$P2"
  }
  if [ -n "$CERT" ]; then write "$T/keep/crt $T/keep/key"; else write "$TLS"; fi > "$T/keep/try.caddy"
  printf '\nimport %s\n' "$T/keep/try.caddy" >> "$TRY"
  as_caddy validate --config "$TRY" --adapter caddyfile > "$T/own/caddy.log" 2>&1 || { tail -5 "$T/own/caddy.log" >&2; refuse "Caddy doesn't accept $CADDY with this site added (above)"; }
fi
rm -f "$TRY"; TRY=

# ======== 2. changes
step "The server, in $R"
install -d -m 0755 "$S" "$S/releases"
[ -z "$NEW" ] || : > "$BEGUN"
[ -d "$R" ] || mv "$T/x/$N" "$R"
BIN="$R/bin/sagebrush-server"
id sagebrush > /dev/null 2>&1 || useradd --system --home "$D" --shell /usr/sbin/nologin sagebrush
[ -d "$D" ] || install -d -o sagebrush -g sagebrush -m 0700 "$D"
MADE=
if [ -n "$NEW" ]; then
  step "The site"
  # (the admin's one-time password is in what this prints, and nowhere else.  3: set up before, with this admin)
  rc=0; as "$BIN" init --data "$D/site" --admin-email "$EMAIL" --public-url "https://$SITE" --files-url "https://$FILES" 2> "$T/own/init.log" || rc=$?
  case $rc in 0) MADE=1; cat "$T/own/init.log" >&2 ;; 3) echo "It's set up already." ;; *) cat "$T/own/init.log" >&2; die "the site can't be set up (above)" ;; esac
fi
[ -z "$SIGNUP" ] || as "$BIN" signup --data "$D/site" on
relay as "$BIN" relay --data "$D/site"
case $RELAY in "") ;; none) ON=off ;; *) ON=on ;; esac

step "The service"
# (each changed in one step, so a machine that stops finds the one or the other)
point() { rm -f "$S/current.new"; ln -s "$1" "$S/current.new" && mv -T "$S/current.new" "$S/current"; }
publish() { cp -a "$1" "$UNIT.new" && mv -T "$UNIT.new" "$UNIT"; }
flush() { sync -f "$S" && sync -f "$UNIT" && sync -f "$D"; }
listening() { [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -H "Host: $SITE" "http://127.0.0.1:$P1/")" != 000 ]; }
restart() { # the server, until it answers
  systemctl daemon-reload; systemctl reset-failed sagebrush 2> /dev/null || true
  systemctl restart sagebrush && answers
}
answers() { within sagebrush listening listening; }
# how many bytes a service's processes have read and written
work() {
  local n=0 p k v
  for p in $(cat "/sys/fs/cgroup$(systemctl show -p ControlGroup --value "$1")/cgroup.procs" 2> /dev/null); do
    while read -r k v; do case $k in rchar:|wchar:) n=$((n+v)) ;; esac; done 2> /dev/null < "/proc/$p/io" || true
  done
  echo "$n"
}
# whether the release before can go on with the databases as they are now
fits() { as "$OLD/bin/sagebrush-server" check --data "$D/site" > "$T/own/check.log" 2>&1; }
# UNIT OPEN READY: waits until READY, while the service runs, for 3 minutes.  Until it's OPEN (it listens), they count from
# when it was last seen at work, 256 KB more read or written: a large site's databases may take a new release longer.  Half
# an hour in all, and as long for a new release that has changed the site's databases: the one before can't take over then.
# (A server that was started again by itself isn't getting on, whatever it reads)
within() {
  local unit=$1 open=$2 ready=$3 start=$SECONDS last=$SECONDS first='' opened='' was=0 stay='' now pid
  while systemctl is-active -q "$unit" || { sleep 1; systemctl is-active -q "$unit"; }; do
    ! "$ready" || return 0
    if [ -n "$opened" ]; then :
    elif "$open"; then opened=1 last=$SECONDS
    else
      pid=$(systemctl show -p MainPID --value "$unit"); [ "${pid:-0}" = 0 ] || first=${first:-$pid}
      now=$(work "$unit")
      if [ "$pid" = "$first" ] && { [ $((now-was)) -ge 262144 ] || [ $((was-now)) -ge 262144 ]; }; then was=$now last=$SECONDS; fi
    fi
    if [ -z "$stay" ] && [ $((SECONDS-last)) -ge 180 ]; then
      if [ "$unit" = sagebrush ] && [ "$UNDO_SERVER" = open ] && ! fits; then stay=1; echo "No answer for 3 minutes. The release before can't go on with the databases as they are now, so the new one gets half an hour."
      else echo "No answer for 3 minutes, and no work on the databases seen." >&2; return 1; fi
    fi
    [ $((SECONDS-start)) -lt 1800 ] || { echo "No answer for half an hour." >&2; return 1; }
    sleep 1
  done
  return 1
}
# (the databases, the config and the state are copied; every other file is written once, under a name of its own, and never
#  changed in place, so it's shared, by a hard link, not copied.  A release that did change one in place would change the
#  site's too, even while it's only tried)
copy() {
  as python3 -I - "$D/site" "$COPY" <<'P'
import os, shutil, stat, sys
src, d = sys.argv[1:]
own = lambda rel: rel.split("/")[0] not in ("data", "bucket") or ".sqlite" in os.path.basename(rel)
rows, need = [], 0
for at, dirs, files in os.walk(src, onerror=lambda e: sys.exit(str(e))):
    for n in sorted(dirs) + sorted(files):
        f = os.path.join(at, n); rel = os.path.relpath(f, src); st = os.lstat(f)
        if stat.S_ISDIR(st.st_mode): rows.append((rel, "dir"))
        elif stat.S_ISREG(st.st_mode):
            if rel.startswith(("init.lock", "server.lock")): continue
            rows.append((rel, "copy" if own(rel) else "link")); need += st.st_size if own(rel) else 0
        elif not stat.S_ISSOCK(st.st_mode): sys.exit(f"{rel} is neither a file nor a folder")
v = os.statvfs(os.path.dirname(src)); free = v.f_bavail * v.f_frsize
# (the copy, once more for what the new release changes in it, and some room)
want = need * 2 + (64 << 20)
if free < want: sys.exit(f"trying the new release on a copy takes {want >> 20} MB of free disk space, and {free >> 20} MB are free")
os.mkdir(d, 0o700)
for rel, how in rows:
    a, b = os.path.join(src, rel), os.path.join(d, rel)
    if how == "dir": os.mkdir(b, stat.S_IMODE(os.lstat(a).st_mode))
    elif how == "link": os.link(a, b)
    else: shutil.copy2(a, b)
P
}
clean() { as grep -q '"state":"clean"' "$D/site/state/disk-state.json"; }
# whether the try is over: stopped, and seen to be
try_stop() {
  systemctl stop sagebrush-try 2> /dev/null || true
  case $(systemctl show -p ActiveState --value sagebrush-try) in inactive|failed) ;; *) return 1 ;; esac
  systemctl reset-failed sagebrush-try 2> /dev/null || true
}
# the new release on the copy, as the service runs it, but in a network of its own: nobody can reach it, Caddy neither.
# It can write the copy only, and can't see the site itself
rehearse() {
  local up='' since
  since=$(date +%s)
  systemd-run -q --unit=sagebrush-try -p PrivateNetwork=yes -p User=sagebrush -p Group=sagebrush -p UMask=0077 -p NoNewPrivileges=yes \
    -p ProtectSystem=strict -p ProtectHome=yes -p PrivateTmp=yes -p ReadWritePaths="$COPY" -p InaccessiblePaths="$D/site" \
    "$BIN" serve --data "$COPY" --previous "$OLD" || return 1
  code() { nsenter -t "$(systemctl show -p MainPID --value sagebrush-try)" -n curl -s -o /dev/null -w '%{http_code}' --max-time 5 -H "Host: $1" "http://127.0.0.1:$2/" 2> /dev/null || true; }
  open() { case $(code "$SITE" "$P1") in ''|000) return 1 ;; esac; }
  both() { case $(code "$SITE" "$P1") in 2*|3*) case $(code "$FILES" "$P2") in ''|000|5*) return 1 ;; esac ;; *) return 1 ;; esac; }
  ! within sagebrush-try open both || up=1
  [ -n "$up" ] || { journalctl -u sagebrush-try --since "@$since" -n 15 --no-pager -o cat | cut -c1-300 >&2; echo "The new release doesn't answer for both names (above)." >&2; }
  try_stop && [ -n "$up" ]
}
# whether the server running now is the new release's
changed() { [[ "$(readlink -f "/proc/$(systemctl show -p MainPID --value sagebrush)/exe")" = "$R"/* ]]; }
# UNDO_SERVER, how far an upgrade got: try, the link still names the release before; open, it may name the new one; failed,
# the new one runs and was waited for in vain
undo_server() {
  try_stop || true; rm -rf "$COPY"
  # (a link that can't be read may name the new one)
  local now; if [ "$UNDO_SERVER" = failed ]; then :; elif now=$(readlink -f "$S/current") && [ "$now" = "$OLD" ]; then UNDO_SERVER=try; else UNDO_SERVER=open; fi
  if [ "$UNDO_SERVER" = open ]; then
    # (one that runs is waited for once, not started again for as long once more: the site is off meanwhile)
    if if changed; then answers; else restart && changed; fi; then echo "The site runs $N." >&2; return; fi
  fi
  if [ "$UNDO_SERVER" != try ]; then
    # (the release before may go on only if it knows these databases: nothing in them is taken back)
    # (its check reads the shared database, not each account's own.  Before a release that changes those is published, this
    # has to ask every one of them, or not go back by itself)
    # (asked before the new one is stopped, which else goes on, and once it is: it may have changed them until then)
    local stopped='' armed=''
    if ! fits || { ! systemctl is-active -q sagebrush || stopped=1; systemctl stop sagebrush 2> /dev/null || true; ! fits; }; then
      grep FAIL "$T/own/check.log" >&2 || true
      UNDO_SERVER=open
      # (not stopped cleanly, killed perhaps: no release may use the files before a server has compared them with the disk)
      [ -z "$stopped" ] || ! grep -q "^FAIL the disk-state record: armed" "$T/own/check.log" || armed=1
      if [ -n "$stopped" ] && restart && changed; then echo "The site runs $N." >&2; return; fi
      if [ -n "$armed" ]; then
        echo "$N didn't answer. When it was stopped, its record of the disk stayed \"armed\", and its new start wasn't confirmed. A server that starts first compares its files with the disk, which can take minutes: journalctl -u sagebrush says how far it is, or what it found. Then go by RUNBOOK.md, section 13: if it names a fault of the disk, put that right before you restart this machine; restore a backup only if it found damage, not because the site doesn't answer yet." >&2
        return
      fi
      echo "$N doesn't answer (journalctl -u sagebrush says why), and the release before can't go on with the databases as they are now (above). $(systemctl is-active -q sagebrush && echo "$N is left running, and may still get there. If it doesn't, put" || echo Put) right what keeps it from starting, or restore your backup: RUNBOOK.md, section 12." >&2
      return
    fi
  fi
  echo "Putting the release before back." >&2
  publish "$T/own/unit" && point "$OLD" && flush || { echo "The release before couldn't be put back." >&2; return; }
  systemctl daemon-reload
  if { [ "$UNDO_SERVER" = try ] && listening; } || restart; then echo "The site runs $(basename "$OLD") again." >&2
  else echo "It doesn't start either: journalctl -u sagebrush says why." >&2; fi
}
if [ -z "$NEW" ]; then
  PREV=$(sed -n 's/^ExecStart=.*\( --previous [^ ]*\).*/\1/p' "$UNIT"); [ "$OLD" = "$R" ] || PREV=" --previous $OLD"
  cp -a "$UNIT" "$T/own/unit"
  sed -E "/^ExecStart=/{s| --previous [^ ]*||g;s|\$|$PREV|}" "$UNIT" > "$T/own/unit.new"
  # (what a run that was cut short left)
  try_stop || die "the try of an earlier upgrade can't be stopped: restart this machine"
  rm -rf "$COPY"
  UNDO_SERVER=try
  if [ "$OLD" != "$R" ]; then
    echo "Copying the site, to try the new release on the copy. The site is off for this moment."
    systemctl stop sagebrush
    clean || die "the server didn't stop cleanly: it checks its files when it starts. Try again once it runs"
    copy || die "the site can't be copied (above)"
    restart || die "the site's server doesn't start again: journalctl -u sagebrush says why"
    echo "The site runs. Trying the new release on the copy."
    rehearse || die "the new release doesn't work with this site (above)"
    as "$BIN" check --data "$COPY" > "$T/own/try.log" 2>&1 || { grep FAIL "$T/own/try.log" | head -5 >&2; die "the new release's check of the copy found a problem (above)"; }
    rm -rf "$COPY"
    echo "It works."
  fi
else cat > "$T/own/unit.new" <<U
[Unit]
Description=Sagebrush (self-hosted)
After=network-online.target
Wants=network-online.target

[Service]
User=sagebrush
Group=sagebrush
ExecStart=$S/current/bin/sagebrush-server serve --data $D/site
Restart=on-failure
UMask=0077
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
ReadWritePaths=$D

[Install]
WantedBy=multi-user.target
U
fi
# (as private as it was, and never for others to write)
MODE=$(stat -c %a "$UNIT" 2> /dev/null || echo 644); chown root:root "$T/own/unit.new"; chmod "$(printf %o $((8#$MODE & 8#644)))" "$T/own/unit.new"
publish "$T/own/unit.new" || die "the service file can't be written"
# (before the link changes: from then on anything that restarts the service starts the new release)
[ -n "$NEW" ] || UNDO_SERVER=open
point "$R" && flush || die "the link to the release can't be written"
restart || { [ -n "$NEW" ] || ! changed || UNDO_SERVER=failed; journalctl -u sagebrush -n 15 --no-pager -o cat | cut -c1-300 >&2; die "the server doesn't start (above)"; }
systemctl enable -q sagebrush
# (from here on only Caddy's files are put back)
UNDO_SERVER=''
echo "It runs."

step "HTTPS (Caddy)"
# (the Caddyfile itself, where that's a link to it)
MINE=("$(readlink -f "$CADDY")" "$OURS" "$CRT" "$PEM")
undo_caddy() {
  echo "Putting Caddy's files from before back." >&2
  local f
  for f in "${MINE[@]}"; do if [ -e "$T/own/was/$(basename "$f")" ]; then cp -a "$T/own/was/$(basename "$f")" "$f"; else rm -f "$f"; fi; done
  if [ -d "$T/agent-host.old" ]; then rm -rf "$S/agent-host"; mv "$T/agent-host.old" "$S/agent-host"; elif [ -n "$HOSTDIR" ] && [ ! -d "$T/agent-host" ]; then rm -rf "$S/agent-host"; fi
  systemctl reload-or-restart caddy || echo "Caddy doesn't take them: journalctl -u caddy says why." >&2
}
if [ -n "$HAND" ]; then echo "$CADDY has this site's names in it already: left as it is."
else
  mkdir "$T/own/was"; for f in "${MINE[@]}"; do [ ! -e "$f" ] || cp -a "$f" "$T/own/was/"; done
  UNDO_CADDY=1
  if [ -n "$HOSTDIR" ]; then [ ! -d "$S/agent-host" ] || mv "$S/agent-host" "$T/agent-host.old"; mv "$T/agent-host" "$S/agent-host"; fi
  if [ -n "$CERT" ]; then cp -a "$T/keep/crt" "$CRT"; cp -a "$T/keep/key" "$PEM"; fi
  write "$TLS" > "$OURS.new"; mv "$OURS.new" "$OURS"
  grep -qE "$IMPORT" "$CADDY" || printf '\nimport %s\n' "$OURS" >> "$CADDY"
  systemctl enable -q caddy; systemctl reload-or-restart caddy || { journalctl -u caddy -n 8 --no-pager -o cat | cut -c1-300 >&2; die "Caddy doesn't take the new configuration (above)"; }
  # (a new site's certificate may take longer than this waits: its configuration stays)
  [ -z "$NEW" ] || UNDO_CADDY=
fi

step "Waiting for https://$SITE and https://$FILES"
# (a certificate that isn't Let's Encrypt's may be one this machine doesn't trust, while the people who use the site do)
CA=(); [ -z "$TLS$HAND" ] || CA=(-k)
get() { curl -sS "${CA[@]}" --max-time 5 --resolve "$1:443:127.0.0.1" -o /dev/null -w '%{http_code}' "https://$1/" 2> "$T/curl.log" || true; }
up=
for _ in $(seq 60); do
  a=$(get "$SITE"); case $a in 2*|3*) a=$(get "$FILES"); case $a in 000|5*) ;; *) up=1; break ;; esac ;; esac
  sleep 1
done
if [ -z "$up" ]; then
  echo "NOT UP: https://$SITE and https://$FILES don't both answer (status $a). $(cat "$T/curl.log" 2> /dev/null)" >&2
  echo "The server runs; Caddy has no certificate yet, or can't reach it. Its log:" >&2; journalctl -u caddy -n 8 --no-pager -o cat | cut -c1-300 >&2
  [ -n "$NEW" ] || echo "The site's data and the server are $N's now: only Caddy's files are put back." >&2
  [ -z "$NEW" ] || echo "Once that's put right, run the same command again." >&2
  exit 1
fi
UNDO_CADDY=''; rm -f "$BEGUN"
echo "Both answer."
if [ -n "${CA[*]}" ] && [ "$TLS" != internal ] && ! curl -fsS --max-time 5 --resolve "$SITE:443:127.0.0.1" -o /dev/null "https://$SITE/" 2> "$T/curl.log"; then
  echo "This machine doesn't accept your certificate: $(head -1 "$T/curl.log"). That's right if a CA of your own made it. Otherwise look at the file: it needs the whole chain, the site's certificate first."
fi
# (before the last lines, after which a window is closed: copies of the Caddyfile and of a certificate's key are in it.  And
# what a run left that was killed: no other runs now, the lock says so.  Its agent-host.old stays while it's the only one)
rm -rf "$T"
for f in /opt/.sagebrush-install.??????; do
  [ ! -L "$f" ] && [ -d "$f" ] && [ "$(stat -c %u "$f")" = 0 ] && [ "$(head -n 1 "$f/made" 2> /dev/null)" = "$f" ] || continue
  t=$(sed -n 2p "$f/made"); [[ "$t" != /etc/caddy/.sagebrush-try.?????? ]] || rm -f "$t" || true
  if [ -d "$f/agent-host.old" ] && [ ! -d "$S/agent-host" ]; then echo "Kept: $f/agent-host.old, the agent host's files from before a run that was killed."; continue; fi
  rm -rf "$f" || true
done
cat <<U

Sagebrush ($N) runs at https://$SITE${PKGS:+
Installed on this machine for it:$PKGS}
U
[ -z "$NEW" ] || cat <<U

1. Sign in at https://$SITE/auth/login as $EMAIL, with the one-time password $([ -n "$MADE" ] && echo "printed above" || echo "an earlier run printed (lost it? RUNBOOK.md, section 8: admin reset)"). Choose your own.
2. Copy the backup key off this machine, somewhere safe: $D/site.backup-key
   Without it no backup can be restored (RUNBOOK.md, section 12).
U
[ "$ON" != on ] || [ ! -d "$S/agent-host" ] || [ -n "$HAND" ] || cat <<U

To connect an agent host, on this machine or another:
- make its owner a relay token here. It is shown once:
  sudo -u sagebrush $S/current/bin/sagebrush-server admin --data $D/site relay-token EMAIL --label "my computer"
- then, on the host's computer, as its owner (the first line asks for the token):
  read -rs SB_RELAY_TOKEN && export SB_RELAY_TOKEN
  curl -fsSL https://$SITE/agent-host/install.sh | sh -s https://$SITE/agent-host --relay wss://$SITE/relay --site https://$SITE --origin https://$SITE
U
