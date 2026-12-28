#!/bin/sh
# The keepers' program (host/keeper) for the platforms this computer builds for, each as DIR/sb-keeper-<platform>, for
# host/build.ts --keepers:
#   sh host/release/keepers.sh DIR [linux-x64 linux-arm64 | darwin-arm64 darwin-x64]
# Linux: static, with musl, both on either; nothing but Rust is needed (its own linker). macOS: on a Mac, both on either,
# for the oldest macOS a host runs on (host/README.md); one that came out for a newer one is refused.
# This computer's own is run: it must say the version its source does, whichever that is (so no workflow names one, and a
# commit from before a newer version is still built).
# Rust's version and its targets are the caller's to have (rustup target add).
set -eu
MACOSX_DEPLOYMENT_TARGET=13.0; export MACOSX_DEPLOYMENT_TARGET
out=$1; shift
here=$(cd "$(dirname "$0")/../keeper" && pwd)
[ $# -gt 0 ] || case $(uname -s) in Darwin) set -- darwin-arm64 darwin-x64 ;; *) set -- linux-x64 linux-arm64 ;; esac
mkdir -p "$out"; out=$(cd "$out" && pwd)
case $(uname -sm) in "Linux x86_64") own=linux-x64 ;; "Linux aarch64") own=linux-arm64 ;; "Darwin arm64") own=darwin-arm64 ;; "Darwin x86_64") own=darwin-x64 ;; *) own= ;; esac
version=$(sed -n 's/^pub const VERSION: u32 = \([0-9][0-9]*\);$/\1/p' "$here/src/step.rs")
[ -n "$version" ] || { echo "keepers.sh: no VERSION in host/keeper/src/step.rs" >&2; exit 1; }
for p in "$@"; do
  case $p in
    linux-x64) t=x86_64-unknown-linux-musl ;;
    linux-arm64) t=aarch64-unknown-linux-musl ;;
    darwin-arm64) t=aarch64-apple-darwin ;;
    darwin-x64) t=x86_64-apple-darwin ;;
    *) echo "keepers.sh: not a platform: $p" >&2; exit 1 ;;
  esac
  # (--remap-path-prefix: this computer's folders aren't in it)
  flags="--remap-path-prefix=$here=keeper --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=cargo"
  case $p in linux-*) flags="$flags -C linker=rust-lld -C link-self-contained=yes -C target-feature=+crt-static -C relocation-model=pie" ;; esac
  (cd "$here" && RUSTFLAGS="$flags" cargo build --release --locked --bin sb-keeper --target "$t")
  made="$here/target/$t/release/sb-keeper"
  case $p in darwin-*)
    # (what the file itself says it needs)
    needs=$(otool -l "$made" | awk '$1 == "minos" { print $2; exit }')
    # (never an apostrophe inside ${...}: macOS's sh, bash 3.2, takes it for a quote that begins)
    unsaid="(it doesn't say)"
    [ "$needs" = "$MACOSX_DEPLOYMENT_TARGET" ] || { echo "keepers.sh: the program for $p needs macOS ${needs:-$unsaid}, not $MACOSX_DEPLOYMENT_TARGET" >&2; exit 1; }
    echo "$p: macOS $needs or newer" ;;
  esac
  if [ "$p" = "$own" ]; then
    says=$("$made" version) || says="nothing"
    [ "$says" = "$version" ] || { echo "keepers.sh: the program for $p says version $says, its source $version" >&2; exit 1; }
  fi
  cp "$made" "$out/sb-keeper-$p.tmp" && mv "$out/sb-keeper-$p.tmp" "$out/sb-keeper-$p"
done
