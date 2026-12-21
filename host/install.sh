#!/bin/sh
# install.sh: the Sagebrush agent host on this computer, as a service of yours (no root):
#   curl -fsSL $B/install.sh | sh -s $B [sagebrush-host install options: --dir D, --name N, --no-start, --relay URL, ...]
# B is the release folder's URL (where manifest.json and the executables are published). It:
#   1. downloads B/manifest.json and B/manifest.sig, and checks the signature against the release key below (with
#      OpenSSL 3; where there's no OpenSSL that can check Ed25519, it says so and relies on HTTPS, unless
#      SB_REQUIRE_SIGNATURE=1, which refuses instead);
#   2. downloads this platform's executable and refuses it unless its sha256 is the one the manifest names for it;
#   3. runs `sagebrush-host install --update-url B` (it copies itself into ~/.sagebrush-host, writes the systemd --user
#      unit or the LaunchAgent and starts it; later versions download by themselves, each signature checked by the host);
#   4. prints the host's pairing link, for the browser you want to pair (the pairing is in the link's #fragment).
# Everything runs from main, at the end, so a download cut short runs nothing.
set -eu
RELEASE_KEY=9GTex2OUVtEBADw0Kcq+A4evYVh3YQ+TYNVBQray53Q=
die() { echo "install.sh: $*" >&2; exit 1; }
sum() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
b64d() { if base64 -d </dev/null >/dev/null 2>&1; then base64 -d; else base64 -D; fi; }
get() { curl -fsSL --proto '=https,http' -o "$2" "$B/$1" || die "couldn't download $B/$1"; }

# (the manifest's Ed25519 signature checked against RELEASE_KEY: 0 checked and good, 1 bad, 2 can't check here)
check_sig() {
  command -v openssl >/dev/null 2>&1 || return 2
  # (an Ed25519 SubjectPublicKeyInfo: its fixed 12-byte prefix, then the raw key)
  printf '\060\052\060\005\006\003\053\145\160\003\041\000' >spki.der
  printf '%s' "$RELEASE_KEY" | b64d >>spki.der || return 2
  b64d <manifest.sig >sig.bin 2>/dev/null || return 1
  openssl pkey -pubin -inform DER -in spki.der -out pub.pem >/dev/null 2>&1 || return 2
  out=$(openssl pkeyutl -verify -pubin -inkey pub.pem -rawin -in manifest.json -sigfile sig.bin 2>&1) && return 0
  case $out in *"Signature Verification Failure"*|*"verification failure"*) return 1 ;; esac
  return 2
}

link() {
  i=0
  while [ $i -lt 60 ]; do
    l=$("$@" 2>/dev/null | grep -o 'https\{0,1\}://[^ ]*/agents/#[^ ]*' | tail -n 1) || true
    [ -n "$l" ] && { printf '\nOpen this link in the browser you want to pair (it works once, for 5 minutes; never send it to anyone):\n  %s\n' "$l"; return 0; }
    sleep 1; i=$((i + 1))
  done
  echo "No link yet: it's in the host's log (above)."
}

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
  get manifest.json manifest.json
  get manifest.sig manifest.sig
  if check_sig; then echo "manifest.json: signature OK"
  else
    r=$?
    [ $r = 1 ] && die "manifest.json's signature doesn't match the release key: refusing it"
    [ "${SB_REQUIRE_SIGNATURE:-}" = 1 ] && die "can't check the manifest's signature here (OpenSSL 3 is needed), and SB_REQUIRE_SIGNATURE=1"
    echo "install.sh: no OpenSSL here that checks Ed25519 signatures: relying on HTTPS for this first download (the host checks every later version's signature itself)" >&2
  fi
  get "$E" "$E"
  got=$(sum "$E")
  grep -q "\"name\": \"$E\"" manifest.json || die "the manifest names no $E"
  grep -q "\"sha256\": \"$got\"" manifest.json || die "$E's sha256 isn't the manifest's: refusing it"
  echo "$E: sha256 OK"
  chmod +x "$E"
  dir=${SB_HOST_DIR:-$HOME/.sagebrush-host} name=sagebrush-host start=1 prev=
  for a in "$@"; do
    case $prev in --dir) dir=$a ;; --name) name=$a ;; esac
    case $a in --dir=*) dir=${a#--dir=} ;; --name=*) name=${a#--name=} ;; --no-start) start= ;; esac
    prev=$a
  done
  log=$dir/logs/host.log; skip=$(($(cat "$log" 2>/dev/null | wc -l) + 1)); t0=$(date +%s)
  "./$E" install --update-url "$B" "$@" </dev/null
  [ -n "$start" ] || return 0
  if [ "$os" = Darwin ]; then link tail -n "+$skip" "$log"; else link journalctl --user -u "$name" --since "@$t0" -o cat; fi
}

main() {
  B=${1:-}; [ -n "$B" ] || die "usage: curl -fsSL \$B/install.sh | sh -s \$B [options]"
  shift; B=${B%/}
  case $B in https://*|http://127.0.0.1[:/]*|http://localhost[:/]*) ;; *) die "the release URL must be https: $B" ;; esac
  command -v curl >/dev/null 2>&1 || die "curl isn't installed here"
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT; cd "$tmp"
  host "$@"
}
main "$@"
