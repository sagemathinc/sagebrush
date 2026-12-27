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
# With --outside first (curl -fsSL $B/install.sh | sh -s $B --outside [connect NAME --site URL]): no host and no service, only
#   the program with which an agent that runs here writes to the person's agents on their hosts. It's checked just the same,
#   goes into ~/.sagebrush-outside, with the command sagebrush-outside in ~/.local/bin, and then runs what follows, if anything.
# Run again on a computer that has the host: it restarts into the new version, keeping the options it had, once its
# running turns end (--now stops them). An older version than the one there is refused, unless --allow-downgrade is given.
# Signatures are checked with OpenSSL 3. Where no OpenSSL here can check Ed25519, it says so and relies on HTTPS for
# this first download, unless SB_REQUIRE_SIGNATURE=1, which refuses instead. Downloads are HTTPS only, redirects too
# (plain HTTP only for a release folder on this computer). Everything runs from main, at the end, so a download cut
# short runs nothing. The keys below are filled in by the release (host/release/install-sh.ts); this copy has none.
set -eu
ACTIVE_KEY=""
RECOVERY_KEY=""
die() { echo "install.sh: $*" >&2; exit 1; }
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
  echo "install.sh: no OpenSSL here that checks Ed25519 signatures: relying on HTTPS for $1 (the host checks every later version itself)" >&2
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
  if [ "${1:-}" = --outside ]; then shift; "./$E" outside install --update-url "$B" --channel "$channel" "$@" </dev/null; return; fi
  SB_CALLER_CWD=$here "./$E" install --update-url "$B" --channel "$channel" "$@" </dev/null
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
  command -v curl >/dev/null 2>&1 || die "curl isn't installed here"
  here=$(pwd)
  # (the download goes when this ends, however it ends: some shells run the EXIT trap only on a plain exit)
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT; trap 'exit 129' HUP; trap 'exit 130' INT; trap 'exit 143' TERM
  cd "$tmp"
  host "$@"
}
main "$@"
