#!/bin/sh
# The release's signer: the only thing that runs next to a private key (the release workflow's signing job checks out
# this file alone; no Bun or npm code runs there). It needs OpenSSL 3, jq and sha256sum (or shasum).
#   SB_SIGN_KEY_FILE=key.pem sh sign.sh manifest DIR [--renew DAYS]
#       DIR/manifest.json checked against the files beside it (each entry's sha256 and size recomputed, names plain),
#       optionally renewed (created now, valid_until DAYS from now: re-signing a release before it expires), then
#       signed: DIR/manifest.sig, an Ed25519 signature (base64) over the manifest's exact bytes; and DIR/install.sh,
#       if there, signed too (install.sh.sig) with its sha256 beside it (install.sh.sha256), for checking by hand.
#   (either form: with SB_EXPECT_PUB=<base64 public key>, refuses unless the key file's public half is that key)
#   SB_SIGN_KEY_FILE=recovery.pem sh sign.sh keys FILE
#       a key statement (FILE: keys.json) checked for its shape, then signed by the recovery key: FILE's .sig beside it
#       (keys.sig).
# The key file must be a PKCS#8 PEM, readable by its owner only; it's never printed.
set -eu
die() { echo "sign.sh: $*" >&2; exit 1; }
key=${SB_SIGN_KEY_FILE:-}; [ -n "$key" ] && [ -f "$key" ] || die "SB_SIGN_KEY_FILE names no key file"
case $(ls -l "$key" | cut -c5-10) in ------) ;; *) die "the key file is readable by others: chmod 600 it" ;; esac
command -v jq >/dev/null 2>&1 || die "jq is needed"
# (SB_EXPECT_PUB, the public key this signing must be made with (base64, 32 bytes): the release workflow passes the
#  key.ts PRODUCTION key, so a mis-set secret fails here instead of producing a release every host refuses)
if [ -n "${SB_EXPECT_PUB:-}" ]; then
  pub=$(openssl pkey -in "$key" -pubout -outform DER 2>/dev/null | tail -c 32 | base64 | tr -d '\n') || die "the key file isn't an Ed25519 private key"
  [ "$pub" = "$SB_EXPECT_PUB" ] || die "the key file's public half isn't the expected key (SB_EXPECT_PUB): wrong secret?"
fi
sum() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
sign() { openssl pkeyutl -sign -inkey "$key" -rawin -in "$1" -out "$1.sigbin" || die "openssl couldn't sign $1"; base64 <"$1.sigbin" | tr -d '\n' >"$2"; echo >>"$2"; rm -f "$1.sigbin"; }
mode=${1:-}; shift || true
case $mode in
manifest)
  dir=${1:-}; [ -d "$dir" ] || die "usage: sign.sh manifest DIR [--renew DAYS]"
  m=$dir/manifest.json; [ -f "$m" ] || die "no $m"
  if [ "${2:-}" = --renew ]; then
    days=${3:-}; case $days in ''|*[!0-9]*) die "--renew DAYS" ;; esac
    [ "$days" -ge 1 ] && [ "$days" -le 400 ] || die "--renew: 1 to 400 days"
    jq --argjson d "$days" '.created = (now | floor | todate) | .valid_until = ((now | floor) + $d * 86400 | todate)' "$m" >"$m.new" && mv "$m.new" "$m"
  fi
  jq -e '.format == "sagebrush-host-release" and (.channel == "dev" or .channel == "stable") and (.version | test("^[0-9]{1,6}\\.[0-9]{1,6}\\.[0-9]{1,15}$")) and (.files | type == "object" and length > 0)' "$m" >/dev/null || die "manifest.json isn't a release manifest"
  jq -r '.files | to_entries[] | "\(.value.name) \(.value.sha256) \(.value.size)"' "$m" | while read -r name sha size; do
    case $name in ''|.*|*/*|*[!A-Za-z0-9._-]*) die "not a plain file name: $name" ;; esac
    [ -f "$dir/$name" ] || die "no $dir/$name"
    [ "$(sum "$dir/$name")" = "$sha" ] || die "$name's sha256 isn't the manifest's"
    [ "$(wc -c <"$dir/$name" | tr -d ' ')" = "$size" ] || die "$name's size isn't the manifest's"
  done
  sign "$m" "$dir/manifest.sig"
  # (the release's install.sh too, for people who check it by hand before running it)
  if [ -f "$dir/install.sh" ]; then sign "$dir/install.sh" "$dir/install.sh.sig"; echo "$(sum "$dir/install.sh")  install.sh" >"$dir/install.sh.sha256"; fi
  echo "signed $m ($(jq -r '.channel + " " + .version + ", valid until " + .valid_until' "$m"))" ;;
keys)
  f=${1:-}; [ -f "$f" ] || die "usage: sign.sh keys FILE"
  jq -e '.format == "sagebrush-host-keys" and (.seq | type == "number" and . >= 1 and . == floor) and (.active | type == "array" and length >= 1) and ((.revoked // []) | type == "array")' "$f" >/dev/null || die "$f isn't a key statement"
  sign "$f" "${f%.json}.sig"
  echo "signed $f (seq $(jq .seq "$f"))" ;;
*) die "usage: sign.sh manifest DIR [--renew DAYS] | sign.sh keys FILE" ;;
esac
