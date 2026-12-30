#!/usr/bin/env bash
# `make bootstrap`: every toolchain the tests need, at ci/toolchain.env's pins, installed as YOU into one directory
# (default ~/.cache/sagebrush/tools, or $SAGEBRUSH_TOOLS), never system-wide and never with sudo. Each download is
# checked against its publisher's sha256. Run again, it installs only what's missing or at another version.
#
#   scripts/bootstrap.sh            # install what's missing, then check the system's own prerequisites
#   scripts/bootstrap.sh --check    # only say what's missing
#   scripts/bootstrap.sh --build    # only what `make` (a build of the CLI) needs (with --check: only say what): Node, pnpm, bun and Rust, and of
#                                   # the system's own prerequisites git, curl, xz, make and a C compiler
#
# What it can't install without root (a C compiler, git, the browser's system libraries) it names, with the exact
# command to install it, and exits 1. Linux (x86-64, arm64) and macOS (Apple silicon, Intel).
# It writes $SAGEBRUSH_TOOLS/env.sh: `. "$(scripts/bootstrap.sh --env)"` puts the tools first on PATH in your shell.
# (it runs under macOS's /bin/bash 3.2 too: no empty "${a[@]}" under set -u, no bash-4 features)
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$PWD
# shellcheck source=../ci/toolchain.env
. ci/toolchain.env
T=${SAGEBRUSH_TOOLS:-$HOME/.cache/sagebrush/tools}
# (which Ubuntu's build of CI's CPython this glibc runs: the newest whose glibc it has, or none)
ci_python_ubuntu() {
  local v=$1 major minor
  major=${v%%.*}; minor=${v#*.}; minor=${minor%%.*}
  [[ "$major" =~ ^[0-9]+$ && "$minor" =~ ^[0-9]+$ ]] || return 0
  if ((major > 2 || (major == 2 && minor >= 39))); then echo 24.04
  elif ((major == 2 && minor >= 35)); then echo 22.04; fi
}
host_glibc() { getconf GNU_LIBC_VERSION 2> /dev/null | awk '{print $2}'; }
CHECK=0 BUILD=0
case "${1:-}" in
  --python-build) ci_python_ubuntu "${2:-}"; exit 0 ;;
  --env) echo "$T/env.sh"; exit 0 ;;
esac
for a in "$@"; do
  case "$a" in
    --check) CHECK=1 ;;
    --build) BUILD=1 ;;
    *) echo "usage: scripts/bootstrap.sh [--build] [--check] | --env" >&2; exit 2 ;;
  esac
done

os=$(uname -s) arch=$(uname -m)
case "$os/$arch" in
  Linux/x86_64)  NODE_OS=linux-x64;    BUN_OS=linux-x64;      TRIPLE=x86_64-unknown-linux-gnu ;;
  Linux/aarch64) NODE_OS=linux-arm64;  BUN_OS=linux-aarch64;  TRIPLE=aarch64-unknown-linux-gnu ;;
  Darwin/arm64)  NODE_OS=darwin-arm64; BUN_OS=darwin-aarch64; TRIPLE=aarch64-apple-darwin ;;
  Darwin/x86_64) NODE_OS=darwin-x64;   BUN_OS=darwin-x64;     TRIPLE=x86_64-apple-darwin ;;
  *) echo "bootstrap: $os/$arch isn't supported (Linux x86-64/arm64, macOS)" >&2; exit 1 ;;
esac

# ---- the system's own prerequisites: named, never installed ----------------------------------------------------------
# (every missing one at once, with ONE line that installs them all when pasted)
missing=() pkgs=()
if [ "$os" = Darwin ]; then
  # (macOS's own tar unpacks .tar.xz itself; the command line tools give git, make and cc; Chromium needs nothing more)
  for c in git curl tar unzip make cc; do command -v "$c" > /dev/null || missing+=("$c"); done
  if [ -n "${missing[0]+x}" ]; then
    echo "bootstrap: missing from this system: ${missing[*]}" >&2
    echo "  install: xcode-select --install" >&2
    exit 1
  fi
else
  # (the commands, then the shared libraries Playwright's Chromium links, by soname, so any distribution's names work,
  #  then the fonts and X server the browser tests use)
  need_cmd() { command -v "$1" > /dev/null || { missing+=("$1"); pkgs+=("$2"); }; }
  need_cmd git git; need_cmd curl "curl ca-certificates"; need_cmd unzip unzip; need_cmd xz xz-utils
  need_cmd make build-essential; need_cmd cc build-essential
  # (a build needs only those; the tests' browser and CI's Python need the rest)
  if ((BUILD == 0)); then
  need_cmd pkg-config pkg-config; need_cmd Xvfb xvfb; need_cmd patchelf patchelf
  libs=$( (ldconfig -p 2> /dev/null || /sbin/ldconfig -p 2> /dev/null) | awk '{print $1}')
  for x in libglib-2.0.so.0:libglib2.0-0 libnspr4.so:libnspr4 libnss3.so:libnss3 libdbus-1.so.3:libdbus-1-3 \
    libatk-1.0.so.0:libatk1.0-0 libatk-bridge-2.0.so.0:libatk-bridge2.0-0 libcups.so.2:libcups2 libexpat.so.1:libexpat1 \
    libxcb.so.1:libxcb1 libxkbcommon.so.0:libxkbcommon0 libatspi.so.0:libatspi2.0-0 libX11.so.6:libx11-6 \
    libXcomposite.so.1:libxcomposite1 libXdamage.so.1:libxdamage1 libXext.so.6:libxext6 libXfixes.so.3:libxfixes3 \
    libXrandr.so.2:libxrandr2 libgbm.so.1:libgbm1 libcairo.so.2:libcairo2 libpango-1.0.so.0:libpango-1.0-0 \
    libudev.so.1:libudev1 libasound.so.2:libasound2 libssl.so.3:libssl3; do
    grep -qxF "${x%%:*}" <<< "$libs" || { missing+=("${x%%:*}"); pkgs+=("${x#*:}"); }
  done
  if command -v fc-list > /dev/null; then
    # (read whole, then matched: `fc-list | grep -q` under pipefail fails when grep stops early and fc-list gets SIGPIPE)
    fonts=$(fc-list : family 2> /dev/null || true)
    grep -qi 'liberation' <<< "$fonts" || { missing+=("Liberation fonts"); pkgs+=(fonts-liberation); }
    grep -qi 'dejavu' <<< "$fonts" || { missing+=("DejaVu fonts"); pkgs+=(fonts-dejavu); }
  else
    missing+=("fonts"); pkgs+=(fontconfig fonts-liberation fonts-dejavu)
  fi
  fi
  if [ -n "${missing[0]+x}" ]; then
    echo "bootstrap: missing from this system: ${missing[*]}" >&2
    if command -v apt-get > /dev/null; then
      # (Ubuntu 24.04 and later renamed some libraries with a t64 suffix: the name this system's apt knows)
      names=()
      for p in $(printf '%s\n' "${pkgs[@]}" | tr ' ' '\n' | awk '!seen[$0]++'); do
        if apt-cache show "${p}t64" > /dev/null 2>&1; then names+=("${p}t64"); else names+=("$p"); fi
      done
      echo "  install: sudo apt-get update && sudo apt-get install -y --no-install-recommends ${names[*]}" >&2
    else
      echo "  install with your distribution's package manager (Debian/Ubuntu names): $(printf '%s\n' "${pkgs[@]}" | tr ' ' '\n' | awk '!seen[$0]++' | tr '\n' ' ')" >&2
    fi
    # (SAGEBRUSH_SYSTEM_CHECK=warn goes on without them: the jobs that need them will fail, and say so)
    [ "${SAGEBRUSH_SYSTEM_CHECK:-}" = warn ] || exit 1
  fi
fi
sha256() { if command -v sha256sum > /dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | awk '{print $1}'; }

# ---- each tool: a stamp per tool holds the version it's at ----------------------------------------------------------
have() { [ "$(cat "$T/.stamp-$1" 2> /dev/null)" = "$2" ]; }
stamp() { echo "$2" > "$T/.stamp-$1"; }
todo=()
have node "$NODE_VERSION" || todo+=(node)
have bun "$BUN_VERSION" || todo+=(bun)
if ((BUILD)); then
  have rust "$RUST_TOOLCHAIN" || todo+=(rust)
  have pnpm "$PNPM_VERSION" || todo+=(pnpm)
else
have deno "$DENO_VERSION" || todo+=(deno)
have uv "$UV_VERSION" || todo+=(uv)
have python "$PYTHON_VERSION+rpath" || todo+=(python)
have rust "$RUST_TOOLCHAIN" || todo+=(rust)
have pnpm "$PNPM_VERSION" || todo+=(pnpm)
{ have pydeps "$(sha256 .github/requirements-ci.txt)+maturin-$MATURIN_VERSION" && have python "$PYTHON_VERSION+rpath"; } || todo+=(pydeps)
# (Linux x86-64: Google Chrome stable, as CI's runner image installs it; elsewhere Chrome for Testing at CHROME_VERSION)
[ "$os/$arch" = Linux/x86_64 ] && CHROME_KIND=google-chrome-stable || CHROME_KIND="cft-$CHROME_VERSION"
have chrome "$CHROME_KIND" || todo+=(chrome)
fi
# (a whole build is tens of GB: cargo's target, the browsers, the pnpm store; said now, not halfway)
free_gb() { df -Pk "$1" | awk 'NR == 2 {print int($4 / 1048576)}'; }
mkdir -p "$T"
# (a build alone: the engine's cargo target and the pnpm store)
if ((BUILD)); then NEED_GB=${SAGEBRUSH_NEED_GB:-10}; else NEED_GB=${SAGEBRUSH_NEED_GB:-40}; fi
for d in "$T" "$ROOT"; do
  g=$(free_gb "$d")
  if [ "$g" -lt "$NEED_GB" ]; then
    echo "bootstrap: $d has $g GB free; a build and test run needs about $NEED_GB GB (SAGEBRUSH_NEED_GB overrides)" >&2
    ((CHECK)) || exit 1
  fi
done
if ((CHECK)); then
  if [ -n "${todo[0]+x}" ]; then echo "bootstrap: to install into $T: ${todo[*]}"; exit 1; fi
  echo "bootstrap: every tool is at its pin in $T"; exit 0
fi

mkdir -p "$T/bin" "$T/dl"
# (CI's CPython links a shared libpython: every run of it, the venv's python included, finds it by the library path, as
#  actions/setup-python sets LD_LIBRARY_PATH for a job's later steps; set here as soon as it's unpacked, and from the
#  start when it already is)
ci_python_lib() { [ "$os" = Darwin ] || export LD_LIBRARY_PATH="$T/python-ci/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"; }
[ ! -d "$T/python-ci/lib" ] || ci_python_lib
# (every cache under $T too: uv's, npm's, the pnpm store; so an existing ~/.cargo or ~/.cache is neither used nor changed)
export UV_CACHE_DIR="$T/cache/uv" NPM_CONFIG_CACHE="$T/cache/npm"
# (url, the publisher's sha256 file's url, dest): the sum is the line for this file's name, or the file's only line
# fetch URL SUMS-URL FILE PIN-VARIABLE: the download must match its pin in ci/toolchain.env (a release replaced on its
# origin can't pass), and the origin's own sums file as well
fetch() {
  local pin=${!4:-}
  [[ "$pin" =~ ^[0-9a-f]{64}$ ]] || { echo "bootstrap: no sha256 pin $4 in ci/toolchain.env for $1" >&2; return 1; }
  curl -fsSL --retry 3 -o "$3" "$1"
  [ "$(sha256 "$3")" = "$pin" ] || { echo "bootstrap: sha256 mismatch for $1 (its pin $4)" >&2; rm -f "$3"; return 1; }
  local want
  # (awk reads to the end: one that exits early can SIGPIPE curl, which pipefail would make a failure)
  want=$(curl -fsSL --retry 3 "$2" | awk -v f="$(basename "$1")" '{n = $2; sub(/^\*/, "", n); sub(/^\.\//, "", n)} !done && (n == f || NF == 1) {print $1; done = 1}')
  [[ "$want" =~ ^[0-9a-f]{64}$ ]] || { echo "bootstrap: no sha256 for $1" >&2; return 1; }
  [ "$(sha256 "$3")" = "$want" ] || { echo "bootstrap: sha256 mismatch for $1" >&2; rm -f "$3"; return 1; }
}
cd "$T/dl"
for t in ${todo[@]+"${todo[@]}"}; do
  echo "bootstrap: $t"
  case $t in
    node)
      f=node-v$NODE_VERSION-$NODE_OS.tar.xz
      fetch "https://nodejs.org/dist/v$NODE_VERSION/$f" "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt" "$f" "NODE_SHA256_$(echo "$NODE_OS" | tr - _)"
      rm -rf "$T/node" && mkdir -p "$T/node" && tar -xJf "$f" -C "$T/node" --strip-components=1 && rm -f "$f"
      stamp node "$NODE_VERSION" ;;
    bun)
      f=bun-$BUN_OS.zip
      fetch "https://github.com/oven-sh/bun/releases/download/bun-v$BUN_VERSION/$f" "https://github.com/oven-sh/bun/releases/download/bun-v$BUN_VERSION/SHASUMS256.txt" "$f" "BUN_SHA256_$(echo "$BUN_OS" | tr - _)"
      rm -rf "bun-$BUN_OS" && unzip -q -o "$f" && install -m 0755 "bun-$BUN_OS/bun" "$T/bin/bun" && rm -rf "$f" "bun-$BUN_OS"
      stamp bun "$BUN_VERSION" ;;
    deno)
      f=deno-$TRIPLE.zip
      fetch "https://github.com/denoland/deno/releases/download/v$DENO_VERSION/$f" "https://github.com/denoland/deno/releases/download/v$DENO_VERSION/$f.sha256sum" "$f" "DENO_SHA256_$(echo "$TRIPLE" | tr - _)"
      unzip -q -o "$f" deno && install -m 0755 deno "$T/bin/deno" && rm -f "$f" deno
      stamp deno "$DENO_VERSION" ;;
    uv)
      f=uv-$TRIPLE.tar.gz
      fetch "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/$f" "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/$f.sha256" "$f" "UV_SHA256_$(echo "$TRIPLE" | tr - _)"
      tar -xzf "$f" && install -m 0755 "uv-$TRIPLE/uv" "$T/bin/uv" && rm -rf "$f" "uv-$TRIPLE"
      stamp uv "$UV_VERSION" ;;
    python)
      # (CI's own CPython build where actions/python-versions has one for this machine, so its bundled libraries are
      #  CI's (expat 2.9.0, not uv's 2.10.0); unpacked, never its setup.sh. Elsewhere uv's, which checks each
      #  CPython download against its own built-in sha256)
      # (Linux only: the macOS asset is an installer, a .pkg with its setup.sh, with no bin/ to unpack)
      want=
      if [ "$os" = Linux ]; then
        ub=$(ci_python_ubuntu "$(host_glibc)")
        f=python-$PYTHON_VERSION-linux-$ub-${NODE_OS#linux-}.tar.gz; var="CI_PYTHON_SHA256_linux_$(echo "$ub" | tr . _)_${NODE_OS#linux-}"
        want=${!var:-}
      fi
      rm -rf "$T/py" "$T/python-ci"
      if [ -n "$want" ]; then
        curl -fsSL --retry 3 -o "$f" "https://github.com/actions/python-versions/releases/download/$CI_PYTHON_RELEASE/$f"
        [ "$(sha256 "$f")" = "$want" ] || { echo "bootstrap: sha256 mismatch for $f" >&2; rm -f "$f"; exit 1; }
        mkdir -p "$T/python-ci" && tar -xzf "$f" -C "$T/python-ci" && rm -f "$f"
        # (its RUNPATH is the toolcache's /opt/hostedtoolcache/...: made relative, so the interpreter finds its
        #  libpython wherever it's unpacked, even in a child whose environment was scrubbed of LD_LIBRARY_PATH)
        [ "$os" = Darwin ] || for b in "$T"/python-ci/bin/python3*; do
          [ -f "$b" ] && ! [ -L "$b" ] && file -b "$b" | grep ELF > /dev/null || continue
          # (patchelf is a system prerequisite on Linux; only SAGEBRUSH_SYSTEM_CHECK=warn gets here without it)
          if command -v patchelf > /dev/null; then patchelf --set-rpath '$ORIGIN/../lib' "$b"
          else echo "bootstrap: no patchelf: $b keeps the toolcache's RUNPATH; a child with a scrubbed environment won't find libpython" >&2; fi
        done
        ci_python_lib
        "$T/bin/uv" venv -q --seed --python "$T/python-ci/bin/python3" "$T/py"
      else
        UV_PYTHON_INSTALL_DIR="$T/python" "$T/bin/uv" python install "$PYTHON_VERSION"
        UV_PYTHON_INSTALL_DIR="$T/python" "$T/bin/uv" venv -q --seed --python "$PYTHON_VERSION" "$T/py"
      fi
      stamp python "$PYTHON_VERSION+rpath"; rm -f "$T/.stamp-pydeps" ;;
    rust)
      # (rustup-init of a pinned rustup release: the archive, never dist/, which moves with each release)
      fetch "https://static.rust-lang.org/rustup/archive/$RUSTUP_VERSION/$TRIPLE/rustup-init" "https://static.rust-lang.org/rustup/archive/$RUSTUP_VERSION/$TRIPLE/rustup-init.sha256" rustup-init "RUSTUP_SHA256_$(echo "$TRIPLE" | tr - _)"
      chmod 0755 rustup-init
      # (a system Rust, /usr/bin/cargo say, is no concern of ours: this toolchain is used by PATH from env.sh, so
      #  rustup's warning about another installation is skipped. rustup-init 1.29 writes to stdout, even with -q, its
      #  "Rust is installed now" advice about a shell's PATH (env.sh does that here) and some 25 lines of a cc-rs
      #  build script's "cargo:rerun-if-env-changed": kept in a log, shown only when the install fails)
      if ! RUSTUP_INIT_SKIP_PATH_CHECK=yes RUSTUP_HOME="$T/rustup" CARGO_HOME="$T/cargo" ./rustup-init -y -q --no-modify-path --profile minimal \
        --default-toolchain "$RUST_TOOLCHAIN" -t wasm32-unknown-unknown -c clippy -c rustfmt > rustup-init.log 2>&1; then
        cat rustup-init.log >&2; echo "bootstrap: rustup-init failed (above)" >&2; exit 1
      fi
      rm -f rustup-init.log
      rm -f rustup-init
      stamp rust "$RUST_TOOLCHAIN" ;;
    pnpm)
      PATH="$T/node/bin:$PATH" NPM_CONFIG_PREFIX="$T/npm" "$T/node/bin/npm" i -g -s --no-audit --no-fund "pnpm@$PNPM_VERSION"
      stamp pnpm "$PNPM_VERSION" ;;
    pydeps)
      # (ci.yml's own pip pins, so its `pip install` steps find them there; each lane of make test makes its own venv from the same pins)
      "$T/bin/uv" pip install -q --python "$T/py/bin/python" -r "$ROOT/.github/requirements-ci.txt" \
        pyyaml==6.0.3 "maturin==$MATURIN_VERSION" nbclient==0.11.0
      stamp pydeps "$(sha256 "$ROOT/.github/requirements-ci.txt")+maturin-$MATURIN_VERSION" ;;
    chrome)
      # (the browser tests drive google-chrome. On Linux x86-64, Google Chrome stable itself, as CI's runner image
      #  installs it from Google's apt repository: its current package, checked against that repository's own
      #  SHA256 line, unpacked under $T (no install, no root). That line comes over https from the same origin, and the
      #  repository's signed InRelease isn't verified here: it catches corruption, not a replaced package; CI's runner
      #  takes the same current package. Chrome for Testing of the same version is a different
      #  browser: IndexedDB-heavy tests hang there and pass under Google Chrome. Elsewhere (Linux arm64, macOS: no
      #  Google Chrome .deb) Chrome for Testing at CHROME_VERSION, sha256-pinned)
      rm -rf "$T/chrome" && mkdir -p "$T/chrome"
      if [ "$os/$arch" = Linux/x86_64 ]; then
        repo=https://dl.google.com/linux/chrome/deb
        entry=$(curl -fsSL --retry 3 "$repo/dists/stable/main/binary-amd64/Packages" \
          | awk '/^Package: google-chrome-stable$/ {p = 1} p && /^(Version|Filename|SHA256):/ {print} p && /^$/ {exit}')
        fn=$(awk '/^Filename:/ {print $2}' <<< "$entry"); want=$(awk '/^SHA256:/ {print $2}' <<< "$entry")
        [[ -n "$fn" && "$want" =~ ^[0-9a-f]{64}$ ]] || { echo "bootstrap: no google-chrome-stable in Google's apt index" >&2; exit 1; }
        curl -fsSL --retry 3 -o chrome.deb "$repo/$fn"
        [ "$(sha256 chrome.deb)" = "$want" ] || { echo "bootstrap: sha256 mismatch for $fn" >&2; rm -f chrome.deb; exit 1; }
        (cd "$T/chrome" && ar x "$T/dl/chrome.deb" data.tar.xz && tar -xJf data.tar.xz ./opt/google/chrome && rm -f data.tar.xz)
        rm -f chrome.deb
        echo "bootstrap: Google Chrome $(awk '/^Version:/ {print $2}' <<< "$entry")"
      else
        case "$os/$arch" in Linux/aarch64) cp=linux-arm64 ;; Darwin/arm64) cp=mac-arm64 ;; *) cp=mac-x64 ;; esac
        var="CHROME_SHA256_$(echo "$cp" | tr - _)"; want=${!var}
        f=chrome-$cp.zip
        curl -fsSL --retry 3 -o "$f" "https://storage.googleapis.com/chrome-for-testing-public/$CHROME_VERSION/$cp/$f"
        [ "$(sha256 "$f")" = "$want" ] || { echo "bootstrap: sha256 mismatch for $f" >&2; rm -f "$f"; exit 1; }
        unzip -q "$f" -d "$T/chrome" && rm -f "$f"
      fi
      stamp chrome "$CHROME_KIND" ;;
  esac
done
cd "$ROOT"

# ---- env.sh: what `make test` and your shell source ----------------------------------------------------------------
# (no browser under $T: `make`'s bootstrap installs none)
chrome=$( { find "$T/chrome" -maxdepth 5 \( -path '*/opt/google/chrome/chrome' -o -path '*/chrome-linux*/chrome' -o -path '*/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' \) -type f 2> /dev/null || true; } | sort | tail -1)
# (every value shell-quoted with %q: a tools directory or a browser path may hold spaces, as macOS's does)
{
  echo "# written by scripts/bootstrap.sh: the pinned toolchains first on PATH"
  ex() { printf 'export %s=%q\n' "$1" "$2"; }
  ex SAGEBRUSH_TOOLS "$T"; ex RUSTUP_HOME "$T/rustup"; ex CARGO_HOME "$T/cargo"; ex PNPM_HOME "$T/pnpm"
  ex NPM_CONFIG_PREFIX "$T/npm"; ex PLAYWRIGHT_BROWSERS_PATH "$T/ms-playwright"; ex SAGEBRUSH_WASM_CACHE "$T/wasm-cache"
  ex UV_PYTHON_INSTALL_DIR "$T/python"; ex VIRTUAL_ENV "$T/py"
  # (with CI's CPython, every venv, the lanes' too, is made from it; its libpython is shared, found by the library path)
  # (SAGEBRUSH_TOOLS_PYTHON, never SAGEBRUSH_PYTHON: the tree reads that one as "a Python with sagebrush", run_calculus.py)
  if [ -x "$T/python-ci/bin/python3" ]; then
    ex SAGEBRUSH_TOOLS_PYTHON "$T/python-ci/bin/python3"
    [ "$os" = Darwin ] || printf 'export LD_LIBRARY_PATH=%q"${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"\n' "$T/python-ci/lib"
  else
    ex SAGEBRUSH_TOOLS_PYTHON "$PYTHON_VERSION"
  fi
  ex UV_CACHE_DIR "$T/cache/uv"; ex NPM_CONFIG_CACHE "$T/cache/npm"; ex npm_config_store_dir "$T/cache/pnpm-store"
  [ -z "$chrome" ] || ex CHROME "$chrome"
  printf 'export PATH=%q:"$PATH"\n' "$T/py/bin:$T/cargo/bin:$T/npm/bin:$T/node/bin:$T/bin"
} > "$T/env.sh.tmp.$$"
# (a temporary file of this run's own: two bootstraps at once, make -j's, each rename a whole file)
mv "$T/env.sh.tmp.$$" "$T/env.sh"
# (ci.yml's browser jobs run CHROME=google-chrome: on PATH here, that name is this Chromium)
if [ -n "$chrome" ]; then
  printf '#!/bin/sh\nexec %q "$@"\n' "$chrome" > "$T/bin/google-chrome.tmp.$$" && chmod 0755 "$T/bin/google-chrome.tmp.$$" && mv "$T/bin/google-chrome.tmp.$$" "$T/bin/google-chrome"
fi
mkdir -p "$T/wasm-cache"

# ---- the browser's system libraries (Linux): Chromium's own check -----------------------------------------------------
# (not for a build: a browser left from an earlier `make test` is no build's concern)
if [ "$os" = Linux ] && [ -n "$chrome" ] && ((BUILD == 0)); then
  lack=$( (ldd "$chrome" 2> /dev/null || true) | awk '/not found/ {print $1}' | sort -u | tr '\n' ' ')
  if [ -n "$lack" ]; then
    # (the check above should have named these: a library it doesn't list yet)
    echo "bootstrap: Chrome still lacks system libraries: $lack (please report: scripts/bootstrap.sh's list misses them)" >&2
    echo "  install: sudo env PATH=\"$T/node/bin:\$PATH\" npx --yes playwright@$PLAYWRIGHT_VERSION install-deps chromium" >&2
    exit 1
  fi
fi
((BUILD)) || [ -n "$chrome" ] || { echo "bootstrap: Chrome for Testing isn't under $T/chrome" >&2; exit 1; }
echo "bootstrap: ready ($T). In your shell: . \"$T/env.sh\""
