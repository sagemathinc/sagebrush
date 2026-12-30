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
# - An upgrade that fails after that puts the release and Caddy's files from before back (--signup and the relay stay as
#   given).
# - A first install cut short goes on where it stopped when the same command is run again.
# It's in the download, and RUNBOOK.md ("The short way") says how to get it out.  Tested by vm/install-site-e2e.sh.
set -euo pipefail
umask 022
S=/opt/sagebrush D=/var/lib/sagebrush UNIT=/etc/systemd/system/sagebrush.service
CADDY=/etc/caddy/Caddyfile OURS=/etc/caddy/sagebrush.caddy CRT=/etc/caddy/sagebrush.crt PEM=/etc/caddy/sagebrush.key
BEGUN="$S/first-install"   # there from a first install's first change to its last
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
finish() {
  local rc=$?
  trap - EXIT; trap '' INT TERM HUP; set +e
  [ -z "$UNDO_CADDY" ] || undo_caddy
  [ -z "$UNDO_SERVER" ] || undo_server
  rm -rf "$T"; [ -z "$TRY" ] || rm -f "$TRY"
  exit $rc
}
trap finish EXIT; trap 'exit 130' INT; trap 'exit 143' TERM HUP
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
TRY=$(mktemp /etc/caddy/.sagebrush-try.XXXXXX); chgrp caddy "$TRY"; chmod 0640 "$TRY"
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
listening() { [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -H "Host: $SITE" "http://127.0.0.1:$P1/")" != 000 ]; }
restart() { # the server, answering within a minute
  systemctl daemon-reload; systemctl reset-failed sagebrush 2> /dev/null || true
  systemctl restart sagebrush || return 1
  for _ in $(seq 60); do
    systemctl is-active -q sagebrush || { sleep 1; systemctl is-active -q sagebrush || return 1; }
    ! listening || return 0
    sleep 1
  done
  return 1
}
undo_server() {
  echo "Putting the release before back." >&2
  cp -a "$T/own/unit" "$UNIT"; ln -sfn "$OLD" "$S/current"
  if restart; then
    echo "The site runs $(basename "$OLD") again." >&2
    # (a release starts on a database newer than itself, and only its check says so)
    as "$OLD/bin/sagebrush-server" check --data "$D/site" > "$T/own/check.log" 2>&1 || { grep FAIL "$T/own/check.log" >&2; echo "But its own check finds a problem (above). If it's the database, which the new release may have changed, restore your backup: RUNBOOK.md, section 12." >&2; }
  else echo "It doesn't start either (journalctl -u sagebrush says why). If it's the database, which the new release may have changed, restore your backup: RUNBOOK.md, section 12." >&2; fi
}
if [ -z "$NEW" ]; then
  PREV=$(sed -n 's/^ExecStart=.*\( --previous [^ ]*\).*/\1/p' "$UNIT"); [ "$OLD" = "$R" ] || PREV=" --previous $OLD"
  cp -a "$UNIT" "$T/own/unit"
  sed -E "/^ExecStart=/{s| --previous [^ ]*||g;s|\$|$PREV|}" "$UNIT" > "$T/own/unit.new"
  UNDO_SERVER=1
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
MODE=$(stat -c %a "$UNIT" 2> /dev/null || echo 644); install -m "$(printf %o $((8#$MODE & 8#644)))" "$T/own/unit.new" "$UNIT"; ln -sfn "$R" "$S/current"
restart || { journalctl -u sagebrush -n 15 --no-pager -o cat | cut -c1-300 >&2; die "the server doesn't start (above)"; }
systemctl enable -q sagebrush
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
  [ -z "$NEW" ] || echo "Once that's put right, run the same command again." >&2
  exit 1
fi
UNDO_SERVER='' UNDO_CADDY=''; rm -f "$BEGUN"
echo "Both answer."
if [ -n "${CA[*]}" ] && [ "$TLS" != internal ] && ! curl -fsS --max-time 5 --resolve "$SITE:443:127.0.0.1" -o /dev/null "https://$SITE/" 2> "$T/curl.log"; then
  echo "This machine doesn't accept your certificate: $(head -1 "$T/curl.log"). That's right if a CA of your own made it. Otherwise look at the file: it needs the whole chain, the site's certificate first."
fi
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
