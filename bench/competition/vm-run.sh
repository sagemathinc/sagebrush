#!/usr/bin/env bash
# The head-to-head benchmark on one fresh Ubuntu 24.04 VM (8 vCPU, x86-64).
# Run it from a copy of bench/competition/ on the VM (README.md, "Running it"):
#
#   SAGEBRUSH_REV=<commit> bash vm-run.sh            setup, then run every system
#   SAGEBRUSH_REV=<commit> bash vm-run.sh setup      install and build only
#   bash vm-run.sh run [SYSTEM ...]                  run (default: all that were built)
#
# SYSTEM is sagebrush, hex, symplex, alkahest or fplll; also sage, when SAGE=
# names a Sage executable (the oracle normally runs elsewhere, see README.md).
# Each step's output goes to results/<date>/logs/, the outcome of every build
# step to results/<date>/build-status.txt and the versions to env.txt. A failed
# step is recorded and the script goes on. Every timing runs on one core
# (taskset -c $CORE) with thread pools set to one thread.
#
# Settings (environment): DATE (default today, UTC), CORE (2), LIMIT (seconds
# per problem process, 360; the drivers stop repeating at 300 s), SYSTEM_LIMIT
# (seconds per system, 7200), WORK (where tools and clones go, ~/bench-work),
# SAGEBRUSH_REPO, SAGEBRUSH_REV, SAGEBRUSH_DIR (an existing checkout with
# build/cli/pyjs.cjs: skips cloning and building).
set -uo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
DATE=${DATE:-$(date -u +%F)}
RES=${RES:-$HERE/results/$DATE}
WORK=${WORK:-$HOME/bench-work}
CORE=${CORE:-2}
LIMIT=${LIMIT:-360}
SYSTEM_LIMIT=${SYSTEM_LIMIT:-7200}
SAGEBRUSH_REPO=${SAGEBRUSH_REPO:-https://github.com/sagemathinc/sagebrush.git}
SAGEBRUSH_REV=${SAGEBRUSH_REV:-}
SAGEBRUSH_DIR=${SAGEBRUSH_DIR:-$WORK/sagebrush}
SAGE=${SAGE:-}
VENV=$WORK/venv
PY=$VENV/bin/python
HEX_DIR=$HERE/drivers/hex
SYMPLEX_DIR=$HERE/drivers/symplex
HEX_TOOLCHAIN=$(cat "$HEX_DIR/lean-toolchain")
PNPM_VERSION=11
BUN_VERSION=1.4.4
RUST_MIN=1.93

# Which problem families each compiled driver has (one binary per family).
HEX_FAMILIES="zmul zgcd zfactor fpfactor fpmul det rank lll isprime"
SYMPLEX_FAMILIES="zmul zgcd zfactor fpfactor fpmul det rank snf lll mgcd mfactor cyclic integrate factorint isprime"

export PATH="$WORK/node/bin:$HOME/.elan/bin:$HOME/.cargo/bin:$PATH"
mkdir -p "$RES/logs" "$WORK"
STATUS=$RES/build-status.txt
ENVTXT=$RES/env.txt

log() { echo "[$(date -u +%FT%TZ)] $*" | tee -a "$RES/logs/vm-run.log"; }

# step NAME COMMAND...: run it with its output in logs/NAME.log, record the
# outcome and the seconds it took, and never stop the script.
step() {
  local name=$1 t0 dt st
  shift
  t0=$(date +%s)
  log "start $name"
  if ("$@") >"$RES/logs/$name.log" 2>&1; then st=ok; else st="FAILED (exit $?, see logs/$name.log)"; fi
  dt=$(($(date +%s) - t0))
  echo "$name: $st, ${dt} s" >>"$STATUS"
  log "$name: $st, ${dt} s"
}

# ---------------------------------------------------------------- setup

setup_apt() {
  sudo apt-get update
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y git curl ca-certificates xz-utils build-essential \
    pkg-config python3-venv python3-pip fplll-tools util-linux
}

setup_node() {
  # The newest Node 24 release, checked against nodejs.org's SHA256SUMS.
  local base=https://nodejs.org/dist/latest-v24.x tarball sum
  tarball=$(curl -fsSL "$base/SHASUMS256.txt" | awk '/linux-x64.tar.xz$/ {print $2}')
  sum=$(curl -fsSL "$base/SHASUMS256.txt" | awk '/linux-x64.tar.xz$/ {print $1}')
  curl -fsSL "$base/$tarball" -o "$WORK/$tarball"
  echo "$sum  $WORK/$tarball" | sha256sum -c -
  mkdir -p "$WORK/node"
  tar -xJf "$WORK/$tarball" -C "$WORK/node" --strip-components=1
  npm install -g "pnpm@$PNPM_VERSION" "bun@$BUN_VERSION"
  node --version && pnpm --version && bun --version
}

setup_sagebrush() {
  if [ -f "$SAGEBRUSH_DIR/build/cli/pyjs.cjs" ] && [ -z "$SAGEBRUSH_REV" ]; then
    echo "using the existing build in $SAGEBRUSH_DIR"
    return 0
  fi
  [ -n "$SAGEBRUSH_REV" ] || { echo "SAGEBRUSH_REV is not set"; return 1; }
  [ -d "$SAGEBRUSH_DIR/.git" ] || git clone "$SAGEBRUSH_REPO" "$SAGEBRUSH_DIR"
  cd "$SAGEBRUSH_DIR" || return 1
  git fetch origin "$SAGEBRUSH_REV" || true
  git checkout --detach "$SAGEBRUSH_REV"
  pnpm install --frozen-lockfile
  node scripts/wasm-fetch.mjs --force
  npx tsc -p .
  node scripts/build-cli.mjs
}

setup_lean() {
  curl -sSfL https://elan.lean-lang.org/elan-init.sh | sh -s -- -y --default-toolchain none
  elan toolchain install "$HEX_TOOLCHAIN"
  cd "$HEX_DIR" && lean --version && lake --version
}

hex_resolve() {
  cd "$HEX_DIR" || return 1
  lake update
  # Every package must be at the commit the lakefile pins (the same commits
  # as Hex's own lake-manifest.json at 7750a15d0c07), and no Mathlib.
  python3 - <<'EOF'
import json, re, sys
pins = dict(re.findall(r'name = "(\w+)"\s*\ngit = "[^"]*"\s*\nrev = "([0-9a-f]{40})"', open("lakefile.toml").read()))
bad = []
for p in json.load(open("lake-manifest.json"))["packages"]:
    if p["name"].lower() == "mathlib":
        bad.append("Mathlib is in the manifest")
    if p["name"] in pins and p.get("rev") != pins[p["name"]]:
        bad.append("%s at %s, pinned %s" % (p["name"], p.get("rev"), pins[p["name"]]))
    if p["name"] not in pins:
        print("unpinned (transitive) package: %s %s" % (p["name"], p.get("rev")))
print("\n".join(bad) or "manifest matches the pins")
sys.exit(1 if bad else 0)
EOF
  cp lake-manifest.json "$RES/hex-lake-manifest.json"
}

hex_build() { cd "$HEX_DIR" && lake build "$1"; }

setup_rust() {
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain stable --profile minimal
  rustc --version
  local v
  v=$(rustc --version | awk '{print $2}')
  python3 -c "import sys; v=tuple(map(int,'$v'.split('.')[:2])); m=tuple(map(int,'$RUST_MIN'.split('.'))); sys.exit(0 if v>=m else 1)" ||
    { echo "rustc $v is older than $RUST_MIN"; return 1; }
  cd "$SYMPLEX_DIR" && cargo fetch && cp Cargo.lock "$RES/symplex-Cargo.lock"
}

symplex_build() { cd "$SYMPLEX_DIR" && cargo build --release --bin "$1"; }

setup_python() {
  python3 -m venv "$VENV"
  "$PY" -m pip install --upgrade pip
  "$PY" -m pip install "alkahest==3.15.1" "sympy==1.14.0"
}

record_env() {
  {
    echo "date: $(date -u +%FT%TZ)"
    echo "host: $(uname -srmo)"
    echo "cpu: $(lscpu | sed -n 's/^Model name: *//p')"
    echo "cpus: $(nproc); timing core: $CORE (taskset)"
    lscpu | grep -E '^(Thread|Core|Socket|NUMA node\(s\)|L[123]|CPU max MHz)' || true
    echo "memory: $(free -g | awk '/Mem:/ {print $2}') GB"
    echo "--- sagebrush"
    (cd "$SAGEBRUSH_DIR" 2>/dev/null && echo "commit $(git rev-parse HEAD)") || echo "no checkout"
    echo "node $(node --version 2>&1)"
    echo "--- hex"
    # (the toolchain's own binaries: running lean in drivers/hex would make elan install it)
    local tc
    tc=$HOME/.elan/toolchains/$(echo "$HEX_TOOLCHAIN" | sed 's|/|--|; s|:|---|')
    if [ -x "$tc/bin/lean" ]; then "$tc/bin/lean" --version; "$tc/bin/lake" --version; else echo "no $HEX_TOOLCHAIN"; fi
    echo "--- symplex"
    rustc --version 2>&1 || echo "no rustc"
    cargo --version 2>&1 || true
    echo "--- alkahest"
    if [ -x "$PY" ]; then
      "$PY" -m pip show alkahest 2>&1 | sed -n '1,3p'
      "$PY" -c "import sympy; print('sympy', sympy.__version__)" 2>&1
      "$PY" --version 2>&1
    else
      echo "no venv"
    fi
    echo "--- fplll"
    if command -v fplll >/dev/null; then fplll --version 2>&1 | head -1; else echo "no fplll"; fi
    dpkg -s fplll-tools 2>/dev/null | sed -n 's/^Version: /fplll-tools /p'
    echo "--- build steps"
    cat "$STATUS" 2>/dev/null
  } >"$ENVTXT"
}

do_setup() {
  step apt setup_apt
  step node setup_node
  step sagebrush-build setup_sagebrush
  step python setup_python
  step lean setup_lean
  step hex-resolve hex_resolve
  for f in $HEX_FAMILIES; do step "hex-build-$f" hex_build "$f"; done
  step rust setup_rust
  for f in $SYMPLEX_FAMILIES; do step "symplex-build-$f" symplex_build "$f"; done
  record_env
}

# ---------------------------------------------------------------- run

family() {
  case $1 in
    zfactor.*) echo zfactor ;;
    lll*) echo lll ;;
    cyclic*) echo cyclic ;;
    *) echo "$1" ;;
  esac
}

# part SYSTEM ID STATUS MESSAGE: an answer written here, not by a driver.
part() {
  python3 -c 'import json,sys; s,i,st,m,o=sys.argv[1:]; json.dump({"system":s,"results":{i:{"status":st,"error":m}}},open(o,"w"))' \
    "$1" "$2" "$3" "$4" "$RES/parts/$1/$2.json"
}

# The command that runs SYSTEM's driver on one problem, or nothing (with a
# part already written) when it has none.
command_for() {
  local sys=$1 id=$2 fam bin
  fam=$(family "$id")
  case $sys in
    sagebrush) echo "node $SAGEBRUSH_DIR/build/cli/pyjs.cjs $HERE/drivers/sagebrush.sage" ;;
    sage) echo "$SAGE $HERE/drivers/sage.sage" ;;
    alkahest) echo "$PY $HERE/drivers/run_alkahest.py" ;;
    fplll)
      if [ "$fam" = lll ]; then echo "python3 $HERE/drivers/fplll.py"; else part fplll "$id" "not run" "fplll is only an LLL reference"; fi ;;
    hex | symplex)
      local fams
      if [ "$sys" = hex ]; then fams=$HEX_FAMILIES; bin=$HEX_DIR/.lake/build/bin/$fam; else fams=$SYMPLEX_FAMILIES; bin=$SYMPLEX_DIR/target/release/$fam; fi
      if ! echo " $fams " | grep -q " $fam "; then
        part "$sys" "$id" "not supported" "no such function in $sys (see the capability notes in README.md)"
      elif [ ! -x "$bin" ]; then
        part "$sys" "$id" "error" "the $fam driver did not build (build-status.txt)"
      else
        echo "$bin"
      fi ;;
  esac
}

run_system() {
  local sys=$1 id cmd t0 t1 code
  mkdir -p "$RES/parts/$sys"
  t0=$(date +%s)
  log "run $sys"
  for id in $(python3 -c "import json; print(' '.join(json.load(open('$HERE/inputs/problems.json'))))"); do
    if [ $(($(date +%s) - t0)) -gt "$SYSTEM_LIMIT" ]; then
      part "$sys" "$id" timeout "not run: $sys used its $SYSTEM_LIMIT s"
      continue
    fi
    cmd=$(command_for "$sys" "$id")
    [ -n "$cmd" ] || continue
    rm -f "$RES/parts/$sys/$id.deadline"; t1=$(date +%s)
    # shellcheck disable=SC2086
    env OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 RAYON_NUM_THREADS=1 FLINT_NUM_THREADS=1 \
      timeout -k 10 "$LIMIT" taskset -c "$CORE" $cmd "$HERE/inputs" "$RES/parts/$sys/$id.json" "$id" \
      >"$RES/parts/$sys/$id.log" 2>&1
    code=$?
    echo "$code" >"$RES/parts/$sys/$id.exit"
    # the limit passed: an exit 137 is timeout's -k KILL, not an early one (check.py --merge)
    [ $(($(date +%s) - t1)) -ge "$LIMIT" ] && date -u +%FT%TZ >"$RES/parts/$sys/$id.deadline"
    log "  $sys $id: exit $code"
  done
  python3 "$HERE/check.py" --merge "$RES" "$sys"
}

do_run() {
  local systems=("$@") py=python3
  [ -x "$PY" ] && py=$PY
  if [ ${#systems[@]} -eq 0 ]; then
    systems=(sagebrush hex symplex alkahest fplll)
    [ -n "$SAGE" ] && systems+=(sage)
  fi
  step gen "$py" "$HERE/gen.py"
  (cd "$HERE" && sha256sum inputs/*.json) >"$RES/inputs.sha256"
  SAGEBRUSH_REV=$(cd "$SAGEBRUSH_DIR" 2>/dev/null && git rev-parse --short=12 HEAD || echo unknown)
  export SAGEBRUSH_REV
  for s in "${systems[@]}"; do
    case $s in
      sagebrush) [ -f "$SAGEBRUSH_DIR/build/cli/pyjs.cjs" ] || { log "skip sagebrush: no build"; echo "run sagebrush: skipped, no build" >>"$STATUS"; continue; } ;;
      alkahest) "$PY" -c "import alkahest" 2>/dev/null || { log "skip alkahest: not installed"; echo "run alkahest: skipped, not installed" >>"$STATUS"; continue; } ;;
      fplll) command -v fplll >/dev/null || { log "skip fplll: not installed"; continue; } ;;
      sage) [ -n "$SAGE" ] || { log "skip sage: SAGE is not set"; continue; } ;;
    esac
    step "run-$s" run_system "$s"
  done
  record_env
  log "done: $RES"
  log "copy it back with: scp -r <vm>:$RES bench/competition/results/"
  log "then, where Sage is: DATE=$DATE SAGE=... bash vm-run.sh run sage, and python3 check.py results/$DATE"
}

case ${1:-all} in
  setup) do_setup ;;
  run) shift; do_run "$@" ;;
  all) do_setup; do_run ;;
  *) echo "usage: $0 [setup|run [SYSTEM ...]|all]"; exit 2 ;;
esac
