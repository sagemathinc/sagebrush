#!/bin/sh
# Sagebrush's installer: the self-contained `sagebrush` executable (no Node, no Python), for Linux and macOS.
#
#   curl -fsSL https://get.sagebrush.space/install.sh | sh
#   curl -fsSL https://get.sagebrush.space/install.sh | SAGEBRUSH_VERSION=v0.10.9 sh
#
# It downloads the release's executable for this computer (Linux or macOS, x86_64 or arm64) and the release's
# SHA256SUMS from get.sagebrush.space, checks the executable's SHA-256 against it (and refuses on a mismatch, or with
# no tool to check it), and installs it as ~/.local/bin/sagebrush (or $SAGEBRUSH_INSTALL_DIR/sagebrush).  No sudo;
# nothing else is written.  Nothing it downloads is run as shell code: the version is checked against a pattern, the
# checksum file is only read, and the executable is run once, as `sagebrush --version`, after its checksum matched.
#   SAGEBRUSH_VERSION       a release tag (v0.10.9, or 0.10.9); default: the latest release
#   SAGEBRUSH_INSTALL_DIR   where to put `sagebrush`; default: ~/.local/bin
# Windows: the .zip on https://github.com/sagemathinc/sagebrush/releases.  With Python instead: pip install sagebrush.
set -eu

# The whole script is one function, called on the last line with a word it checks, so a download cut off anywhere
# (inside that last line too) runs nothing.
main() {
  [ "${1-}" = sagebrush-install ] || exit 1

  base=${SAGEBRUSH_BASE_URL:-https://get.sagebrush.space}
  say() { printf '%s\n' "sagebrush install: $*" >&2; }
  die() { say "$*"; exit 1; }

  case "$(uname -s 2>/dev/null || echo unknown)" in
    Linux) os=unknown-linux-gnu ;;
    Darwin) os=apple-darwin ;;
    MINGW* | MSYS* | CYGWIN* | Windows_NT)
      die "on Windows, download sagebrush-x86_64-pc-windows-msvc.zip from https://github.com/sagemathinc/sagebrush/releases/tag/v0.10.12 (or run this in WSL)" ;;
    *) die "no executable for $(uname -s 2>/dev/null || echo this system); with Python 3.10 or later: pip install sagebrush" ;;
  esac
  case "$(uname -m 2>/dev/null || echo unknown)" in
    x86_64 | amd64) arch=x86_64 ;;
    aarch64 | arm64) arch=aarch64 ;;
    *) die "no executable for $(uname -m 2>/dev/null || echo this processor); with Python 3.10 or later: pip install sagebrush" ;;
  esac
  # (the executable stops with "Illegal instruction" on a processor without SSE4.2, made before about 2009)
  if [ "$arch-$os" = x86_64-unknown-linux-gnu ] && grep -q '^flags' /proc/cpuinfo 2>/dev/null && ! grep -q '^flags.* sse4_2' /proc/cpuinfo; then
    die "this computer's processor has no SSE4.2, which the executable needs; with Node 22 or newer: npx sagebrush"
  fi
  target=$arch-$os
  file=sagebrush-$target.xz

  if command -v curl >/dev/null 2>&1; then
    fetch() { curl -fsSL --proto '=https,file' --proto-redir '=https' -o "$2" "$1"; }
  elif command -v wget >/dev/null 2>&1 && wget --version 2>/dev/null | head -n 1 | grep -q '^GNU Wget'; then
    # (no redirects at all: wget's --https-only governs only recursive downloads, and the release host doesn't redirect)
    case "$base" in https://*) ;; *) die "with wget, $base must be an https:// address" ;; esac
    fetch() { wget -q --max-redirect=0 -O "$2" "$1"; }
  else
    die "this needs curl (or GNU wget)"
  fi

  tmp=$(mktemp -d 2>/dev/null || mktemp -d -t sagebrush) || die "couldn't make a temporary folder"
  staged=
  trap 'rm -rf "$tmp"; [ -z "$staged" ] || rm -f "$staged"' EXIT
  trap 'exit 1' INT TERM HUP

  # the version: as given, or the latest release's tag, read as data and checked against a release tag's pattern
  version=${SAGEBRUSH_VERSION:-}
  if [ -z "$version" ]; then
    fetch "$base/latest" "$tmp/latest" || die "couldn't read the latest version from $base/latest"
    # (only tag characters, a line end and one carriage return before it; then the value is checked whole below)
    [ "$(LC_ALL=C tr -d '0-9A-Za-z.\r\n-' < "$tmp/latest" | wc -c)" -eq 0 ] || die "$base/latest isn't a release version"
    version=$(cat "$tmp/latest")
    version=${version%"$(printf '\r')"}
  fi
  case "$version" in v*) ;; *) version=v$version ;; esac
  case "$version" in *[!0-9A-Za-z.-]*) die "not a release version: $version" ;; esac
  printf '%s\n' "$version" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+([-.][0-9A-Za-z.]+)?$' || die "not a release version: $version"

  say "downloading Sagebrush $version for $target"
  fetch "$base/releases/$version/SHA256SUMS" "$tmp/SHA256SUMS" || die "couldn't download $base/releases/$version/SHA256SUMS"
  fetch "$base/releases/$version/$file" "$tmp/$file" || die "couldn't download $base/releases/$version/$file"

  # the checksum: SHA256SUMS's line for this file, 64 hex digits, against the download's
  want=$(awk -v f="$file" '$2 == f || $2 == "*" f { print tolower($1); exit }' "$tmp/SHA256SUMS")
  printf '%s\n' "$want" | grep -Eq '^[0-9a-f]{64}$' || die "SHA256SUMS has no checksum for $file"
  if command -v sha256sum >/dev/null 2>&1; then
    got=$(sha256sum < "$tmp/$file" | awk '{ print $1 }')
  elif command -v shasum >/dev/null 2>&1; then
    got=$(shasum -a 256 < "$tmp/$file" | awk '{ print $1 }')
  elif command -v openssl >/dev/null 2>&1; then
    got=$(openssl dgst -sha256 < "$tmp/$file" | awk '{ print $NF }')
  else
    die "no sha256sum, shasum or openssl to check the download with: not installed"
  fi
  [ "$got" = "$want" ] || die "the download's SHA-256 is $got, not $want as SHA256SUMS says: not installed"

  # unpacked with xz, or Python's lzma where there's no xz (macOS has none by default)
  if command -v xz >/dev/null 2>&1; then
    xz -dc "$tmp/$file" > "$tmp/sagebrush" || die "couldn't unpack $file"
  elif command -v python3 >/dev/null 2>&1 && python3 -c 'import lzma' 2>/dev/null; then
    python3 -c 'import lzma, shutil, sys
with lzma.open(sys.argv[1]) as i, open(sys.argv[2], "wb") as o:
    shutil.copyfileobj(i, o)' "$tmp/$file" "$tmp/sagebrush" || die "couldn't unpack $file"
  else
    die "unpacking needs xz (Debian and Ubuntu: apt install xz-utils; macOS: brew install xz) or python3"
  fi
  chmod 755 "$tmp/sagebrush"

  dir=${SAGEBRUSH_INSTALL_DIR:-$HOME/.local/bin}
  case "$dir" in /*) ;; *) dir=./$dir ;; esac   # (so a name starting with - is never read as an option)
  mkdir -p "$dir" || die "couldn't make $dir"
  if [ -e "$dir/sagebrush" ] && [ ! -f "$dir/sagebrush" ]; then
    die "$dir/sagebrush is there and isn't a file: not installed"
  fi
  # (copied beside its place and run there, then renamed over the old one: a failed run leaves the old one, and a
  # running sagebrush keeps its old file)
  staged=$dir/.sagebrush.$$
  cp "$tmp/sagebrush" "$staged" || die "couldn't write $staged"
  installed=$("$staged" --version 2>&1) || die "the new sagebrush doesn't run here: $installed (not installed)"
  mv -f "$staged" "$dir/sagebrush" || die "couldn't write $dir/sagebrush"
  # (a directory made there since the check above receives the file instead: take it back out and refuse)
  if [ -d "$dir/sagebrush" ]; then
    staged=$dir/sagebrush/.sagebrush.$$
    die "$dir/sagebrush is there and isn't a file: not installed"
  fi
  staged=
  say "installed $dir/sagebrush ($installed)"
  case ":$PATH:" in
    *":$dir:"*) ;;
    *) say "$dir isn't on your PATH: add it (for bash, in ~/.bashrc: export PATH=\"$dir:\$PATH\"), or run $dir/sagebrush" ;;
  esac
}

main sagebrush-install
