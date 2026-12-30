#!/bin/sh
# Builds the native addon.
#   sh engine/node/build.sh               for this machine, into this directory: require("./engine/node")
#   sh engine/node/build.sh TARGET OUT    for a release, into the file OUT.  TARGET is one of
#     linux-x64-gnu, linux-arm64-gnu      against glibc 2.17, with cargo-zigbuild (scripts/native-build-requirements.txt)
#     darwin-arm64, darwin-x64            for macOS 13.0 and later, on a Mac
#     win32-x64                           for Windows 10 and later, on Windows (its shell: Git's bash)
# scripts/native-addon-check.mjs reads those floors, and what Windows itself must have, out of the built file.
set -e
case "$#" in 0 | 2) ;; *) echo "build.sh takes nothing, or TARGET OUT" >&2; exit 2 ;; esac
if [ "$#" = 2 ]; then
  case "$1" in
    linux-x64-gnu) triple=x86_64-unknown-linux-gnu ;;
    linux-arm64-gnu) triple=aarch64-unknown-linux-gnu ;;
    darwin-arm64) triple=aarch64-apple-darwin ;;
    darwin-x64) triple=x86_64-apple-darwin ;;
    win32-x64) triple=x86_64-pc-windows-msvc ;;
    *) echo "build.sh: unknown target $1 (linux-x64-gnu, linux-arm64-gnu, darwin-arm64, darwin-x64 or win32-x64)" >&2; exit 2 ;;
  esac
  # (OUT is the caller's path: from where they stand, not from here)
  case "$2" in /*) out=$2 ;; *) out=$(pwd)/$2 ;; esac
fi
cd "$(dirname "$0")"
target=${CARGO_TARGET_DIR:-../target}
if [ "$#" = 0 ]; then
  cargo build --release --locked -p sagebrush-node
  # (the library is .dylib on macOS, .so on Linux)
  lib=$target/release/libsagebrush_node.dylib
  [ -f "$lib" ] || lib=$target/release/libsagebrush_node.so
  out=$(pwd)/sagebrush.node
else
  case "$1" in
    linux-*)
      cargo zigbuild --release --locked -p sagebrush-node --target "$triple.2.17"
      lib=$target/$triple/release/libsagebrush_node.so ;;
    darwin-*)
      MACOSX_DEPLOYMENT_TARGET=13.0 cargo build --release --locked -p sagebrush-node --target "$triple"
      lib=$target/$triple/release/libsagebrush_node.dylib ;;
    win32-*)
      # (Microsoft's C runtime inside: a computer may not have it)
      CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS="-C target-feature=+crt-static" cargo build --release --locked -p sagebrush-node --target "$triple"
      lib=$target/$triple/release/sagebrush_node.dll ;;
  esac
  mkdir -p "$(dirname "$out")"
fi
cp "$lib" "$out"
# (Apple's linker signs by itself only for arm64: here both are signed ad hoc, before anybody takes the file's sha256)
case "$#:${1-}" in 2:darwin-*) codesign --sign - --force "$out" ;; esac
echo "built $out"
