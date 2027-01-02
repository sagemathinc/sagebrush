#!/bin/sh
# install.sh: the Sagebrush agent host on this computer, as a service of yours (no root):
#   curl -fsSL $B/install.sh | sh -s $B [sagebrush-host install options: --dir D, --name N, --no-start, --relay URL, ...]
# B is the release folder's URL (where manifest.json and the executables are published). It:
#   1. checks the release keys: B/keys.json + keys.sig, if there, must be signed by the RECOVERY key below, and then name
#      the accepted active keys (and the revoked ones); otherwise the ACTIVE key below is the one;
#   2. downloads B/manifest.json + manifest.sig and checks the signature against the accepted active keys, and that the
#      manifest hasn't expired (valid_until);
#   3. downloads this platform's executable and refuses it unless its sha256 and size are the ones the manifest's own
#      entry for this platform names;
#   4. runs `sagebrush-host install --update-url B --channel C` (it copies itself into ~/.sagebrush-host, writes the
#      systemd --user unit or the LaunchAgent and starts it; later versions download by themselves, each checked by the
#      host). C is the channel the manifest names, dev or stable: the host takes only that channel's releases, until the
#      other channel's install.sh is run here. A relative --dir or --work is from the folder this was run in
#      (SB_CALLER_CWD), not this script's temporary one. Once the host answers, it prints the pairing link, for the
#      browser you want to pair (the pairing is in the link's #fragment). This script ends as that command does: 0 only
#      if the version installed is the one running (or with --no-start).
# On Linux without systemd (a CoCalc project, say), --start-from FILE instead: the host is started by a line put in FILE, a
# shell script that computer runs at its start (made if it isn't there; what's in it stays), and kept running by a small
# script, `keep`, in the folder beside the host's (~/.sagebrush-host-start). `keep start`, `stop`, `pair` and `remove` are
# its commands; `remove` takes the line out again. Everything the host is to have goes on the line each time. A host that
# runs with other options is only changed with --now, which stops its running turns.
# In a container where systemd isn't running, and without --start-from (or --no-start), nothing would keep the host running:
# that's said at once, before anything is downloaded, with the page that shows how to run it on the computer itself. Nothing
# is named there to install in the container first: with systemd's package in it, systemd still doesn't run.
# Run again on a computer that has the host: it restarts into the new version, keeping the options it had, once its
# running turns end (--now stops them). An older version than the one there is refused, unless --allow-downgrade is given.
# Signatures are checked with OpenSSL 3. Where no OpenSSL here can check Ed25519, it says so and relies on HTTPS for
# this first download, unless SB_REQUIRE_SIGNATURE=1, which refuses instead. Downloads are HTTPS only, redirects too
# (plain HTTP only for a release folder on this computer). Everything runs from main, at the end, so a download cut
# short runs nothing. The keys below are filled in by the release (host/release/install-sh.ts); this copy has none.
set -eu
ACTIVE_KEY=""
RECOVERY_KEY=""
die() { printf 'install.sh: %s\n' "$*" >&2; exit 1; }
sum() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
b64d() { if base64 -d </dev/null >/dev/null 2>&1; then base64 -d; else base64 -D; fi; }
get() { curl -fsSL --proto "$PROTO" --proto-redir "$PROTO" -o "$2" "$B/$1"; }
flat() { tr -d ' \n\r\t' <"$1"; }

# (an Ed25519 signature: 0 good, 1 bad, 2 can't check here) $1 file, $2 signature file (base64), $3 public key (base64)
check_sig() {
  command -v openssl >/dev/null 2>&1 || return 2
  printf '\060\052\060\005\006\003\053\145\160\003\041\000' >spki.der
  printf '%s' "$3" | b64d >>spki.der 2>/dev/null || return 1
  [ "$(wc -c <spki.der | tr -d ' ')" = 44 ] || return 1
  b64d <"$2" >sig.bin 2>/dev/null || return 1
  openssl pkey -pubin -inform DER -in spki.der -out pub.pem >/dev/null 2>&1 || return 2
  out=$(openssl pkeyutl -verify -pubin -inkey pub.pem -rawin -in "$1" -sigfile sig.bin 2>&1) && return 0
  case $out in *"Signature Verification Failure"*|*"verification failure"*) return 1 ;; esac
  return 2
}
# (a signature that can't be checked here: say so, or refuse with SB_REQUIRE_SIGNATURE=1)
unchecked() {
  [ "${SB_REQUIRE_SIGNATURE:-}" = 1 ] && die "can't check $1's signature here (OpenSSL 3 is needed), and SB_REQUIRE_SIGNATURE=1"
  echo "install.sh: no OpenSSL here that checks Ed25519 signatures: relying on HTTPS for $1 (Sagebrush checks every later version itself)" >&2
}
# (a JSON array of keys, from flattened JSON on stdin: the keys of field $1, one per line)
keys_of() { sed -n "s/.*\"$1\":\[\([A-Za-z0-9+\/=\",]*\)\].*/\1/p" | tr ',' '\n' | tr -d '"'; }

host() {
  os=$(uname -s) arch=$(uname -m)
  # (a Mac's shell under Rosetta says x86_64 on Apple silicon)
  [ "$os/$arch" = Darwin/x86_64 ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ] && arch=arm64
  case $os/$arch in
    Linux/x86_64|Linux/amd64) P=linux-x64 ;;
    Linux/aarch64|Linux/arm64) P=linux-arm64 ;;
    Darwin/arm64) P=darwin-arm64 ;;
    Darwin/x86_64) P=darwin-x64 ;;
    *) die "unsupported: $os/$arch (Linux x86-64 and arm64, and Macs)" ;;
  esac
  E=sagebrush-host-$P
  # 1. the accepted active keys
  accepted=$ACTIVE_KEY
  if get keys.json keys.json 2>/dev/null; then
    get keys.sig keys.sig || die "there's a keys.json but no keys.sig"
    flat keys.json | grep -q '"format":"sagebrush-host-keys"' || die "keys.json isn't a key statement"
    if check_sig keys.json keys.sig "$RECOVERY_KEY"; then echo "keys.json: signed by the recovery key"
    else
      [ $? = 1 ] && die "keys.json isn't signed by the recovery key: refusing it"
      unchecked keys.json
    fi
    accepted=$(flat keys.json | keys_of active)
    printf '%s\n' $accepted | grep -qxF "$RECOVERY_KEY" && die "keys.json names the recovery key as an active key: refusing it"
    for r in $(flat keys.json | keys_of revoked); do accepted=$(printf '%s\n' $accepted | grep -vxF "$r" || true); done
  fi
  [ -n "$accepted" ] || die "no release key: this install.sh isn't a release's (get it from the release folder)"
  # 2. the manifest
  get manifest.json manifest.json || die "couldn't download $B/manifest.json"
  get manifest.sig manifest.sig || die "couldn't download $B/manifest.sig"
  good= cant=
  for k in $accepted; do
    if check_sig manifest.json manifest.sig "$k"; then good=1; break; else [ $? = 2 ] && cant=1; fi
  done
  if [ -n "$good" ]; then echo "manifest.json: signature OK"
  elif [ -n "$cant" ]; then unchecked manifest.json
  else die "manifest.json isn't signed by an accepted release key: refusing it"
  fi
  m=$(flat manifest.json)
  until=$(printf '%s' "$m" | sed -n 's/.*"valid_until":"\([0-9TZ:.-]*\)".*/\1/p')
  [ -n "$until" ] || die "the manifest has no valid_until"
  [ "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \< "$until" ] || die "the manifest expired ($until): an old release, or a frozen one; refusing it"
  # (its channel, which the host then follows; a folder named after a channel serves that one only. As the host reads
  #  it: the manifest's own field, named once, outside any other object, and its value as written, spaces in it too)
  channel= before=${m%%\"channel\":*} rest=${m#*\"channel\":}
  case $m in *\\*) die "the manifest has escaped characters" ;; esac
  case ${before#?} in *[\{\[]*) ;; *)
    case $rest in *'"channel":'*) ;; *)
      channel=$(tr '\n\r\t' '   ' <manifest.json | sed -n 's/.*"channel" *: *"\([a-z]*\)" *[,}].*/\1/p') ;;
    esac ;;
  esac
  case $channel in dev|stable) ;; *) die "the manifest names no channel (dev or stable)" ;; esac
  case ${B##*/} in dev|stable) [ "${B##*/}" = "$channel" ] || die "the manifest is for the $channel channel, not this folder's (${B##*/}): refusing it" ;; esac
  # 3. this platform's own entry in files (entries hold no braces: the complete ones before it, then ours, inside files)
  after=${m#*\"files\":\{}
  [ "$after" != "$m" ] || die "the manifest has no files"
  entry=$(printf '%s' "$after" | grep -oE "^(\"[a-z0-9-]+\":\{[^{}]*\},)*\"$P\":\{[^{}]*\}" | sed "s/.*\"$P\":{//; s/}\$//") || true
  [ -n "$entry" ] || die "the manifest has no executable for $P"
  name=$(printf '%s' "$entry" | sed -n 's/.*"name":"\([A-Za-z0-9._-]*\)".*/\1/p')
  want=$(printf '%s' "$entry" | sed -n 's/.*"sha256":"\([0-9a-f]\{64\}\)".*/\1/p')
  size=$(printf '%s' "$entry" | sed -n 's/.*"size":\([0-9]*\).*/\1/p')
  # (a published release's name has its version in it, so an earlier one's executables stay beside it; a folder of your
  #  own may leave it out. Which bytes it is, the entry's sha256 and size say, not the name)
  printf '%s\n' "$name" | grep -qxE "sagebrush-host-([0-9]+\.[0-9]+\.[0-9]+-)?$P" && [ -n "$want" ] && [ -n "$size" ] || die "the manifest's entry for $P isn't $E (or sagebrush-host-VERSION-$P) with a sha256 and a size"
  E=$name
  get "$E" "$E" || die "couldn't download $B/$E"
  [ "$(sum "$E")" = "$want" ] && [ "$(wc -c <"$E" | tr -d ' ')" = "$size" ] || die "$E isn't the one the manifest names for $P (sha256 or size): refusing it"
  echo "$E: sha256 OK"
  chmod +x "$E"
  # 4. install, start, and the link
  [ -z "$FROM" ] || { kept "$@"; return; }
  SB_CALLER_CWD=$here "./$E" install --update-url "$B" --channel "$channel" "$@" </dev/null
}

# (a line as it is: some shells' echo reads backslashes in it)
say() { printf '%s\n' "$1"; }
# (a word for a shell, quoted)
quoted() { printf "'%s'" "$(printf %s "$1" | sed "s/'/'\\\\''/g")"; }
# (a path as given here, from the folder this was run in)
whole() { case $1 in "~") say "$HOME" ;; "~/"*) say "$HOME/${1#??}" ;; /*) say "$1" ;; *) say "$here/$1" ;; esac; }
# (the one real path of a whole one, there already or not: however it's written, the same folder gives the same word)
real() {
  if [ -d "$1" ]; then (cd "$1" && pwd -P); return; fi
  up=$(real "$(dirname "$1")"); up=${up%/}
  case $(basename "$1") in .) say "${up:-/}" ;; ..) say "$(dirname "${up:-/}")" ;; *) say "$up/$(basename "$1")" ;; esac
}

# (does the host in $dir answer, within half a minute or so?)
up() { n=0; until "$dir/bin/current" upgrade --status --dir "$dir" >/dev/null 2>&1; do n=$((n + 1)); [ "$n" -lt 60 ] || return 1; sleep 0.5; done; }
# --start-from FILE: the host in place, started, and started again with FILE. Nothing before the checks changes anything.
kept() {
  [ "$os" = Linux ] || die "--start-from is for Linux: on a Mac, leave it out"
  for t in flock setsid; do command -v "$t" >/dev/null 2>&1 || die "--start-from needs $t (util-linux), which isn't here"; done
  # (its own word from here on: in the environment it would go to every host started below, and win over the file)
  given=${SB_RELAY_TOKEN:-}; unset SB_RELAY_TOKEN
  FROM='' now='' dir=$HOME/.sagebrush-host words="--update-url $(quoted "$B") --channel $channel"
  while [ $# -gt 0 ]; do
    case $1 in
      --now) now=1; shift; continue ;;
      --*=*) k=${1%%=*} v=${1#*=}; shift ;;
      --*) k=$1; [ $# -gt 1 ] || die "$k needs a value"; v=$2; shift 2 ;;
      *) die "not an option: $1" ;;
    esac
    [ -z "$(printf %s "$v" | tr -d '[:print:]\200-\377')" ] || die "$k has a control character in it"
    case $k in
      --start-from) [ -n "$v" ] || die "--start-from needs a file"; FROM=$(whole "$v") ;;
      --dir) dir=$(whole "$v") ;;
      --work) words="$words --work=$(quoted "$(whole "$v")")" ;;
      --name-host) words="$words --name=$(quoted "$v")" ;;
      --relay|--site|--origin|--port|--direct) words="$words $k=$(quoted "$v")" ;;
      *) die "$k doesn't go with --start-from" ;;
    esac
  done
  # (the host's folder: a host's already, or new or empty; its real path, by which its processes and keep are known)
  dir=$(real "$dir") || die "can't open $dir"
  if [ -d "$dir" ]; then
    [ -L "$dir/bin/current" ] || [ -z "$(ls -A "$dir")" ] || die "$dir has other things in it: give Sagebrush a folder of its own (--dir)"
  fi
  case "$(cd "$HOME" && pwd -P)/" in "${dir%/}"/*) die "$dir can't be Sagebrush's folder" ;; esac
  ! grep -q '"service" *:' "$dir/config.json" 2>/dev/null || die "Sagebrush in $dir is installed as a service: leave out --start-from, or uninstall it first ($dir/bin/current uninstall)"
  if [ -e "$FROM" ]; then
    [ -f "$FROM" ] && [ -r "$FROM" ] && [ -w "$FROM" ] || die "$FROM isn't a file that can be changed"
    case $(head -n 1 "$FROM" | tr -d '\000') in "#!"*sh|"#!"*sh\ *) ;; "#!"*) die "$FROM isn't a shell script: start $dir-start/keep start from it yourself" ;; esac
  fi
  umask 077
  S=$dir-start
  # (a folder of that name that isn't keep's: never used, nor anything in it touched)
  if [ -L "$S" ] || { [ -e "$S" ] && [ ! -d "$S" ]; }; then die "$S isn't a folder of Sagebrush's: move it away first"; fi
  if [ -d "$S" ] && ! sed -n 2p "$S/keep" 2>/dev/null | grep -q '^# sagebrush-host keep:' &&
    [ -n "$(ls -A "$S" | grep -vxE 'install\.lock|lock|pid|keep\.tmp|host\.log(\.1)?')" ]; then die "$S has other things in it: move it away first"; fi
  mkdir -p "$S" || die "can't make $S"
  exec 8>>"$S/install.lock"
  flock -w 120 8 || die "another install is at work on $dir"
  # (the PATH stays the first install's, as a service's does: it's where claude and codex are looked for)
  path=$(sed -n 's/^PATH=//p' "$S/keep" 2>/dev/null | head -n 1)
  { say "#!/bin/sh"; say "# sagebrush-host keep: written by install.sh, which writes it again."
    say "dir=$(quoted "$dir")"; say "from=$(quoted "$FROM")"; say "PATH=${path:-$(quoted "$PATH")}"; say "HOME=$(quoted "$HOME")"
    for k in LANG SB_CLAUDE SB_CODEX; do eval "v=\${$k-}"; [ -z "$v" ] || say "$k=$(quoted "$v"); export $k"; done
    say "host() { exec \"\$1\" run --dir \"\$dir\" $words; }"; keep_text; } >keep.new
  sh -n keep.new || die "couldn't write the start script"
  token=$dir/state/relay-token
  # (FILE's line is only taken out by keep: another FILE would leave the first with one, for good)
  old=$(sed -n 's/^from=//p' "$S/keep" 2>/dev/null | head -n 1)
  [ -z "$old" ] || [ "$old" = "$(quoted "$FROM")" ] || die "Sagebrush is started from another file ($old). Nothing was changed. To change that, first run $(quoted "$S/keep") remove"
  same=1; cmp -s keep.new "$S/keep" || same=
  [ -z "$given" ] || [ "$given" = "$(cat "$token" 2>/dev/null)" ] || same=
  runs=; "./$E" upgrade --status --dir "$dir" >/dev/null 2>&1 && runs=1
  if [ -n "$runs" ] && [ -z "$same" ] && [ -z "$now" ]; then die "Sagebrush runs on $dir, with other options or another relay token. Nothing was changed. To change it, stopping its running turns, run the same line with --now at its end"; fi
  if [ -z "$runs" ] || [ -z "$same" ]; then
    [ ! -f "$S/keep" ] || { cp "$S/keep" keep.old; "$S/keep" stop; }
    [ ! -f "$token" ] || cp "$token" token.old
    # (back to what was there, and what wasn't there gone; said only once it's so)
    undo() {
      if [ -f keep.old ]; then cp keep.old "$S/keep.tmp" && chmod 700 "$S/keep.tmp" && mv -f "$S/keep.tmp" "$S/keep"; else rm -f "$S/keep"; fi &&
        if [ -f token.old ]; then cp token.old "$token.tmp" && mv -f "$token.tmp" "$token"; else rm -f "$token"; fi ||
        { say "What was there before couldn't all be put back." >&2; return 0; }
      [ -n "$runs" ] || return 0
      "$S/keep" start
      if up; then say "Sagebrush runs again as it was." >&2; else say "Sagebrush as it was before didn't come up again either: $S/host.log" >&2; fi
    }
    # (one that's there keeps its version: a newer one comes by its own update, which can go back from it)
    { { [ -x "$dir/bin/current" ] || "./$E" adopt --dir "$dir"; } && cp keep.new "$S/keep.tmp" && chmod 700 "$S/keep.tmp" && mv -f "$S/keep.tmp" "$S/keep" &&
      { [ -z "$given" ] || { mkdir -p "$dir/state" && printf '%s\n' "$given" >"$token.tmp" && mv -f "$token.tmp" "$token"; }; }
    } || { rm -f "$S/keep.tmp" "$token.tmp"; undo; die "couldn't put Sagebrush in place (is the disk full?)"; }
    "$S/keep" start
    if ! up; then
      "$S/keep" stop || die "NOT STARTED: Sagebrush didn't come up, and couldn't be stopped"
      if [ -f "$S/host.log" ]; then say "The end of its log ($S/host.log):"; tail -n 15 "$S/host.log"; fi >&2 || :
      undo
      die "NOT STARTED: Sagebrush didn't come up with these options"
    fi
    say "Started: sagebrush-host, in $dir"
  else say "Already running, with these options: sagebrush-host, in $dir"; fi
  "$S/keep" add || die "Sagebrush runs, but nothing starts it again: put this line in $FROM yourself:
$("$S/keep" line)"
  say "It starts with $FROM. Its log: $S/host.log"
  say "To take it out again: $(quoted "$S/keep") remove"
  exec 8>&-
  # (with nobody at a terminal, an agent runs this: the link isn't for its transcript, so none is made)
  if [ -t 1 ]; then "$S/keep" pair
  else say "To pair a browser, the person runs this in a terminal of their own:"; say "  $(quoted "$S/keep") pair"; fi
}
keep_text() { cat <<'KEEP'
export PATH HOME
S=$dir-start log=$S/host.log
umask 077
say() { printf '%s\n' "$1"; }
quoted() { printf "'%s'" "$(printf %s "$1" | sed "s/'/'\\\\''/g")"; }
line() { k=$(quoted "$S/keep"); say "[ ! -x $k ] || $k start # sagebrush-host"; }
# (this host's own processes: those that run a program of its folder, the agents' it installed there too)
mine() { for p in /proc/[0-9]*; do case $(readlink "$p/exe" 2>/dev/null) in "$dir/versions/"*|"$dir/agents/"*) say "${p#/proc/}" ;; esac; done; }
free() { ( flock -n 9 ) 9>>"$S/lock"; }
# (FILE written whole under another name, then renamed: on a full disk what was there stays. $1: awk's program)
change() {
  f=$(readlink -f "$from") || return 1
  t=$f.sagebrush-$$
  if [ -e "$f" ]; then cp -p "$f" "$t" && L=$(line) awk "$1" "$f" >"$t"; else L=$(line) awk "$1" /dev/null >"$t" && chmod 700 "$t"; fi && mv -f "$t" "$f" && return
  rm -f "$t"; return 1
}
case ${1-} in
  # (what FILE runs: back at once. Of several, one keeps the host and the others end)
  # (without the installer's lock, if it's what runs this)
  start) setsid "$0" run </dev/null >/dev/null 2>&1 8>&- & ;;
  run)
    exec 9>>"$S/lock"
    flock -n 9 || exit 0
    # (not where this was started: the installer's folder goes when it ends, and nothing could be started in it again)
    cd "$HOME" 2>/dev/null || cd /
    echo $$ >"$S/pid"
    export SB_HOST_SERVICE=1
    child= over= pause=1
    trap 'over=1; [ -z "$child" ] || kill "$child" 2>/dev/null' TERM INT HUP
    while [ -z "$over" ]; do
      [ "$(wc -c <"$log" 2>/dev/null || echo 0)" -lt 5000000 ] || mv -f "$log" "$log.1"
      out=$log; ( : >>"$log" ) 2>/dev/null || out=/dev/null
      # (a bin/start that isn't the host's is left alone)
      go=$dir/bin/start
      head -n 2 "$go" 2>/dev/null | grep -q '^# sagebrush-host start: ' || go=$dir/bin/current
      began=$(date +%s)
      host "$go" >>"$out" 2>&1 9>&- &
      child=$!
      [ -z "$over" ] || kill "$child" 2>/dev/null
      while :; do wait "$child"; code=$?; kill -0 "$child" 2>/dev/null || break; done
      child=
      # (75: an update asks for a restart. After any other end a pause, longer each time it didn't last a minute)
      [ -z "$over" ] && [ "$code" != 75 ] || continue
      [ $(($(date +%s) - began)) -lt 60 ] || pause=1
      say "[keep] Sagebrush ended ($code): again in $pause s" >>"$out"
      sleep "$pause" 9>&- & child=$!
      wait "$child"; child=
      pause=$((pause * 2)); [ "$pause" -le 60 ] || pause=60
    done ;;
  stop)
    # (its keeper first, known by its lock and its command, or it would start the host again)
    n=$(cat "$S/pid" 2>/dev/null)
    if ! free && [ -n "$n" ] && { tr '\0' ' ' <"/proc/$n/cmdline"; } 2>/dev/null | grep -qF "$S/keep run"; then kill "$n"; fi
    i=0
    while ! free || [ -n "$(mine)" ]; do
      i=$((i + 1))
      [ "$i" -ne 10 ] || kill $(mine) 2>/dev/null
      [ "$i" -ne 60 ] || kill -9 $(mine) 2>/dev/null
      [ "$i" -lt 80 ] || { say "Sagebrush in $dir didn't stop." >&2; exit 1; }
      sleep 0.25
    done ;;
  line) line ;;
  # (at the top, after the first line that says which shell: what comes after may never end)
  add)
    [ -z "$from" ] || grep -qxF "$(line)" "$from" 2>/dev/null ||
      change 'BEGIN { l = ENVIRON["L"] } NR == 1 && !/^#!/ { print l } { print } NR == 1 && /^#!/ { print l } END { if (!NR) { print "#!/bin/bash"; print l } }' ;;
  # (the link is shown on a screen of its own, cleared on Enter, and then a new one, shown to nobody, ends it: so what a
  #  terminal keeps of it opens nothing. Without a terminal to ask at, it's printed)
  pair)
    said=$("$dir/bin/current" pair --dir "$dir" 2>&1) || { printf '%s\n' "$said" >&2; exit 1; }
    if [ -t 1 ] && ( : </dev/tty ) 2>/dev/null; then
      back() { printf '\033[2J\033[H\033[?1049l'; }
      trap 'back; exit 130' INT TERM HUP
      printf '\033[?1049h\033[2J\033[H%s\n\nOnce the browser is paired, press Enter: the link ends, and this screen is cleared.' "$said"
      read -r said </dev/tty
      back
      "$dir/bin/current" pair --dir "$dir" >/dev/null 2>&1 || { say "Couldn't end the link: if nobody used it, it works for 5 minutes from when it was shown." >&2; bad=1; }
      # (whoever sees this terminal could have used the link first: so which browsers are in is said)
      "$dir/bin/current" browsers --dir "$dir" || bad=1
      say "If one of these isn't yours, remove it."
      say "For another link: $(quoted "$S/keep") pair"
      [ -z "${bad-}" ] || exit 1
    else printf '%s\n' "$said"; fi ;;
  remove)
    "$0" stop || exit 1
    if [ -f "$from" ] && grep -qxF "$(line)" "$from"; then
      change '$0 != ENVIRON["L"]' || { say "Couldn't change $from: take this line out of it yourself, then run this again:" >&2; line >&2; exit 1; }
    fi
    # (only keep's own: anything else in there is the person's)
    rm -f "$S/keep" "$S/keep.tmp" "$S/lock" "$S/pid" "$S/install.lock" "$S/host.log" "$S/host.log.1"
    rmdir "$S" 2>/dev/null || say "Left as it is, with what else is in it: $S"
    say "Sagebrush is stopped, and nothing starts it any more. Your chats and its keys are still in $dir. To delete them for good:"
    say "  rm -r $(quoted "$dir")" ;;
  *) say "usage: keep start | stop | pair | remove" >&2; exit 2 ;;
esac
KEEP
}

# (Docker's mark, Podman's, or the word Podman, LXC and systemd-nspawn give what runs in theirs. On a Mac that word is
#  somebody's own variable, and launchd keeps what's installed running)
contained() { [ "$(uname -s)" = Linux ] && { [ -e /.dockerenv ] || [ -e /run/.containerenv ] || [ -n "${container:-}" ]; }; }
# (running, not only installed: systemd makes this folder as it starts, and sd_booted(3) goes by it)
systemd_runs() { [ -d /run/systemd/system ]; }
# In a container like that: all there is to say, once. $@: the options, for the site whose page shows the way.
not_in_here() {
  site=https://sagebrush.space
  while [ $# -gt 0 ]; do case $1 in --site=?*) site=${1#*=} ;; --site) site=${2:-$site} ;; esac; shift; done
  say "install.sh: this is a container, and Sagebrush can't be installed in it this way. Nothing was downloaded or changed."
  say "Nothing in here would keep Sagebrush running, and installing more in here doesn't change that."
  [ "$(id -u)" != 0 ] || say "You're also root in here, and Claude Code doesn't work for root."
  say "Leave the container, and add the computer itself. This page shows how, under \"Add a computer\":"
  say "  ${site%/}/agents/"
  say "(Only if this container is kept, and runs a script of yours whenever it starts: --start-from and that script's name, at the end of the same line, has the script start Sagebrush.)"
}

main() {
  B=${1:-}; [ -n "$B" ] || die "usage: curl -fsSL \$B/install.sh | sh -s \$B [options]"
  shift
  while [ "$B" != "${B%/}" ]; do B=${B%/}; done
  case $B in
    https://*) PROTO='=https' ;;
    http://127.0.0.1[:/]*|http://localhost[:/]*) PROTO='=http,https' ;;
    *) die "the release URL must be https: $B" ;;
  esac
  # (one way to write a folder, so that its last name is the folder's: no empty or dot parts, no query, no letter encoded)
  case ${B#*://}/ in *//*|*/./*|*/../*|*[?\#]*|*%[4-7]*|*%2[EeFf]*) die "write the release URL plainly, without //, /./, /../, ?, # or encoded letters: $B" ;; esac
  here=$(pwd) FROM='' start=1
  for a in "$@"; do case $a in --start-from|--start-from=*) FROM=1 ;; --no-start) start= ;; esac; done
  if [ -n "$start" ] && [ -z "$FROM" ] && contained && ! systemd_runs; then not_in_here "$@" >&2; exit 1; fi
  command -v curl >/dev/null 2>&1 || die "curl isn't installed here"
  # (the download goes when this ends, however it ends: some shells run the EXIT trap only on a plain exit)
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT; trap 'exit 129' HUP; trap 'exit 130' INT; trap 'exit 143' TERM
  cd "$tmp"
  host "$@"
}
main "$@"
