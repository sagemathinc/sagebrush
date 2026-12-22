#!/bin/bash
# install-site.sh: a Sagebrush site on one Linux machine, with HTTPS, as RUNBOOK.md sets it up by hand (sections 1 to 7,
# 11 and 14), for Ubuntu 24.04 or Debian 12, x86-64:
#   sudo bash install-site.sh --download FILE|URL --site HOST --files HOST --admin-email EMAIL [options]
#     --download          sagebrush-server-nN-linux-x64.tar.zst, its .sha256 beside it; a file here, or an https URL
#     --site, --files     the site's hostname and the one users' files are served from: two names, both of this machine
#     --admin-email       the first admin (its one-time password is printed, once)
#   options:
#     --signup            people can make their own accounts (default: only an admin makes them)
#     --relay-for WHO     who may connect agent hosts through this site: EMAIL,EMAIL or everyone (default: the admin);
#                         --no-relay for nobody
#     --cert F --key F    your own certificate, for both names (default: Caddy gets one from Let's Encrypt, which needs
#                         both names in public DNS and ports 80 and 443 reachable from outside)
#     --local-ca          a certificate only this machine's own CA vouches for: a test, no browser trusts it unasked
#     --agent-host DIR    a folder with an agent host release (its install.sh, manifest and executables): served at
#                         https://SITE/agent-host/, so people install the host from this site
# Run again with a newer --download it upgrades the site, and keeps the release before for tabs still open on it; then
# only --download is needed.  The options given change; the others stay.  It never deletes a site's data.
# It's in the download, and RUNBOOK.md ("The short way") says how to get it out.  Tested by vm/install-site-e2e.sh.
set -euo pipefail
S=/opt/sagebrush D=/var/lib/sagebrush UNIT=/etc/systemd/system/sagebrush.service CADDY=/etc/caddy/Caddyfile OURS=/etc/caddy/sagebrush.caddy
die() { echo "install-site.sh: $*" >&2; exit 1; }
step() { echo; echo "== $*"; }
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

# ---- everything that can be is checked before anything changes
[ "$(id -u)" = 0 ] || die "run it with sudo"
[ "$(uname -s)/$(uname -m)" = Linux/x86_64 ] || die "the server is for Linux on x86-64"
command -v apt-get > /dev/null && [ -d /run/systemd/system ] || die "this script is for Ubuntu or Debian with systemd. RUNBOOK.md has the steps by hand"
[ -n "$DOWNLOAD" ] || die "--download FILE|URL"
OLD='' NEW=1
if [ -e "$D/site/config.json" ]; then
  NEW=
  [ -z "$SITE$FILES$EMAIL" ] || die "there's a site here already ($D/site): leave out --site, --files and --admin-email to upgrade it. Nothing was changed"
  [ -L "$S/current" ] && OLD=$(readlink -f "$S/current")
else
  [ -n "$SITE" ] && [ -n "$FILES" ] && [ -n "$EMAIL" ] || die "a new site needs --site HOST, --files HOST and --admin-email EMAIL"
  for h in "$SITE" "$FILES"; do [[ "$h" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ && "$h" == *.* ]] || die "$h isn't a hostname (lowercase, no https:// and no port)"; done
  [ "$SITE" != "$FILES" ] || die "--site and --files must be two different names"
  for h in "$SITE" "$FILES"; do getent hosts "$h" > /dev/null || die "$h isn't in DNS yet, as this machine sees it: point it at this machine first"; done
  if ! systemctl is-active -q caddy; then
    W=$(ss -Hltnp '( sport = :80 or sport = :443 )' | awk '{print $4, $6}')
    [ -z "$W" ] || die "ports 80 and 443 must be free for Caddy, and something else listens there: $W. Nothing was changed"
  fi
  [ ! -e "$UNIT" ] || die "$UNIT is there, but no site is: look at it first. Nothing was changed"
fi
[ -z "$CERT$KEY" ] || { [ -n "$CERT" ] && [ -n "$KEY" ] && [ -r "$CERT" ] && [ -r "$KEY" ] && [ -z "$TLS" ]; } || die "--cert FILE and --key FILE go together, without --local-ca"
if [ -n "$HOSTDIR" ]; then
  for f in install.sh manifest.json manifest.sig; do [ -f "$HOSTDIR/$f" ] || die "$HOSTDIR has no $f: it isn't an agent host release"; done
fi

step "The download"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; trap 'exit 130' INT; trap 'exit 143' TERM HUP
F=$(basename "$DOWNLOAD")
[[ "$F" =~ ^sagebrush-server-n[0-9]+-linux-x64\.tar\.zst$ ]] || die "$F isn't sagebrush-server-nN-linux-x64.tar.zst"
case $DOWNLOAD in
  https://*) command -v curl > /dev/null || { apt-get update -q; apt-get install -y -q curl ca-certificates; } > /dev/null
    curl -fsSL --proto '=https' --proto-redir '=https' -o "$T/$F" "$DOWNLOAD"; curl -fsSL --proto '=https' --proto-redir '=https' -o "$T/$F.sha256" "$DOWNLOAD.sha256" ;;
  *://*) die "--download is a file, or an https URL" ;;
  *) [ -f "$DOWNLOAD" ] && [ -f "$DOWNLOAD.sha256" ] || die "$DOWNLOAD and $DOWNLOAD.sha256 must both be there"; cp "$DOWNLOAD" "$DOWNLOAD.sha256" "$T/" ;;
esac
(cd "$T" && [ "$(awk '{print $2}' "$F.sha256" | tr -d '*')" = "$F" ] && sha256sum -c "$F.sha256") || die "the download isn't what its .sha256 says. Nothing was changed"
R="$S/releases/${F%.tar.zst}"
[ "$OLD" != "$R" ] || OLD=

step "Packages (zstd, curl, caddy)"
P=; for p in zstd curl caddy; do command -v $p > /dev/null || P="$P $p"; done
if [ -n "$P" ]; then apt-get update -q > "$T/apt.log" 2>&1 && DEBIAN_FRONTEND=noninteractive apt-get install -y -q $P >> "$T/apt.log" 2>&1 || { tail -20 "$T/apt.log" >&2; die "couldn't install:$P"; }; fi

step "The server, in $R"
if [ ! -d "$R" ]; then
  mkdir -p "$S/releases" "$T/x"
  tar --zstd -xf "$T/$F" -C "$T/x" --no-same-owner
  # (moved in whole: an install cut short leaves no half release)
  rm -rf "$R.new"; cp -r "$T/x/${F%.tar.zst}" "$R.new"; mv "$R.new" "$R"
fi
BIN="$R/bin/sagebrush-server"; "$BIN" --version
id sagebrush > /dev/null 2>&1 || useradd --system --home "$D" --shell /usr/sbin/nologin sagebrush
[ -d "$D" ] || install -d -o sagebrush -g sagebrush -m 0700 "$D"
as() { (cd / && runuser -u sagebrush -- "$@"); }

if [ -n "$NEW" ]; then
  step "The site"
  # (the admin's one-time password is in what this prints, and nowhere else)
  as "$BIN" init --data "$D/site" --admin-email "$EMAIL" --public-url "https://$SITE" --files-url "https://$FILES"
else
  step "Checking the site with the new release"
  as "$BIN" check --data "$D/site" || die "the new release's check found a problem (above): fix it first. The site goes on as it was"
fi
conf() { as sed -n "s/^ *\"$1\": *\"https:\/\/\([^\"\/]*\)\".*/\1/p" "$D/site/config.json"; }
SITE=$(conf public_url) FILES=$(conf files_url)
[ -n "$SITE" ] && [ -n "$FILES" ] || die "this site isn't on HTTPS with two names of its own: this script doesn't change it"
[ -z "$SIGNUP" ] || as "$BIN" signup --data "$D/site" on
[ -n "$RELAY" ] || [ -z "$NEW" ] || RELAY=$EMAIL
case $RELAY in
  "") ;;
  none) as "$BIN" relay --data "$D/site" off ;;
  everyone) as "$BIN" relay --data "$D/site" on ;;
  *) as "$BIN" relay --data "$D/site" on --accounts "$RELAY" ;;
esac

step "The service"
PREV=; [ -z "$OLD" ] || PREV=" --previous $OLD"
[ -n "$OLD" ] || [ ! -e "$UNIT" ] || PREV=$(sed -n 's/^ExecStart=.*\( --previous [^ ]*\).*/\1/p' "$UNIT")
cat > "$UNIT.new" <<U
[Unit]
Description=Sagebrush (self-hosted)
After=network-online.target
Wants=network-online.target

[Service]
User=sagebrush
Group=sagebrush
ExecStart=$S/current/bin/sagebrush-server serve --data $D/site$PREV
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
mv "$UNIT.new" "$UNIT"; ln -sfn "$R" "$S/current"
systemctl daemon-reload; systemctl enable -q sagebrush; systemctl restart sagebrush

step "HTTPS (Caddy)"
if [ -n "$HOSTDIR" ]; then
  rm -rf "$S/agent-host.new"; mkdir -p "$S/agent-host.new"
  for f in install.sh install.sh.sha256 install.sh.sig manifest.json manifest.sig keys.json keys.sig; do [ ! -f "$HOSTDIR/$f" ] || cp "$HOSTDIR/$f" "$S/agent-host.new/"; done
  cp "$HOSTDIR"/sagebrush-host-* "$S/agent-host.new/"; chmod -R a+rX "$S/agent-host.new"
  rm -rf "$S/agent-host"; mv "$S/agent-host.new" "$S/agent-host"
fi
if [ -n "$CERT" ]; then install -o root -g caddy -m 0640 "$CERT" /etc/caddy/sagebrush.crt; install -o root -g caddy -m 0640 "$KEY" /etc/caddy/sagebrush.key; TLS="/etc/caddy/sagebrush.crt /etc/caddy/sagebrush.key"; fi
# (on an upgrade, the certificate chosen before)
[ -n "$TLS" ] || [ ! -e "$OURS" ] || TLS=$(sed -n 's/^\ttls //p' "$OURS" | head -1)
{
  echo "# written by Sagebrush's install-site.sh, and again each time it runs"
  echo "$SITE {"; [ -z "$TLS" ] || printf '\ttls %s\n' "$TLS"
  [ ! -d "$S/agent-host" ] || printf '\thandle_path /agent-host/* {\n\t\troot * %s\n\t\tfile_server\n\t}\n' "$S/agent-host"
  printf '\thandle {\n\t\treverse_proxy 127.0.0.1:8787\n\t}\n}\n\n'
  echo "$FILES {"; [ -z "$TLS" ] || printf '\ttls %s\n' "$TLS"
  printf '\treverse_proxy 127.0.0.1:8788\n}\n'
} > "$OURS.new"; mv "$OURS.new" "$OURS"
grep -qxF "import $OURS" "$CADDY" || printf '\nimport %s\n' "$OURS" >> "$CADDY"
caddy validate --config "$CADDY" --adapter caddyfile > "$T/caddy.log" 2>&1 || { tail -5 "$T/caddy.log" >&2; die "Caddy doesn't accept $CADDY with $OURS (above)"; }
systemctl enable -q caddy; systemctl reload-or-restart caddy

step "Waiting for https://$SITE"
# (a certificate that isn't Let's Encrypt's may be one this machine doesn't trust, while the people who use the site do)
CA=(); [ -z "$TLS" ] || CA=(-k)
up=
for _ in $(seq 60); do
  systemctl is-active -q sagebrush || { sleep 1; systemctl is-active -q sagebrush || break; }
  curl -fsS "${CA[@]}" --max-time 5 --resolve "$SITE:443:127.0.0.1" -o /dev/null "https://$SITE/" 2> "$T/curl.log" && { up=1; break; }
  sleep 1
done
if [ -z "$up" ]; then
  echo "NOT UP: https://$SITE doesn't answer. $(cat "$T/curl.log" 2> /dev/null)" >&2
  if systemctl is-active -q sagebrush; then echo "The server runs; Caddy has no certificate yet, or can't reach it. Its log:" >&2; journalctl -u caddy -n 8 --no-pager -o cat | cut -c1-300 >&2
  else journalctl -u sagebrush -n 15 --no-pager -o cat | cut -c1-300 >&2; fi
  exit 1
fi
echo "It answers."
if [ -n "$TLS" ] && [ "$TLS" != internal ] && ! curl -fsS --max-time 5 --resolve "$SITE:443:127.0.0.1" -o /dev/null "https://$SITE/" 2> "$T/curl.log"; then
  echo "This machine doesn't accept your certificate: $(head -1 "$T/curl.log"). That's right if a CA of your own made it. Otherwise look at the file: it needs the whole chain, the site's certificate first."
fi
ON=$(as sed -n '/"relay"/p' "$D/site/config.json")
cat <<U

Sagebrush runs at https://$SITE
U
[ -z "$NEW" ] || cat <<U

1. Sign in at https://$SITE/auth/login as $EMAIL, with the one-time password printed above. Choose your own.
2. Copy the backup key off this machine, somewhere safe: $D/site.backup-key
   Without it no backup can be restored (RUNBOOK.md, section 12).
U
[ -z "$ON" ] || [ ! -d "$S/agent-host" ] || cat <<U

To connect an agent host, on this machine or another:
- make its owner a relay token here. It is shown once:
  sudo -u sagebrush $S/current/bin/sagebrush-server admin --data $D/site relay-token EMAIL --label "my computer"
- then, on the host's computer, as its owner (the first line asks for the token):
  read -rs SB_RELAY_TOKEN && export SB_RELAY_TOKEN
  curl -fsSL https://$SITE/agent-host/install.sh | sh -s https://$SITE/agent-host --relay wss://$SITE/relay --site https://$SITE --origin https://$SITE
U
