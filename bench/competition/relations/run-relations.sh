#!/usr/bin/env bash
# The integer-relation / LLL corpus on the benchmark VM (README.md, "Running it").
# Run it from bench/competition/relations/ on a VM where `bash ../vm-run.sh setup`
# has already run (the Sagebrush CLI, fplll, Hex, the Python venv); Sage must be
# installed too, named by SAGE=.
#
#   SAGE=<sage> bash run-relations.sh               setup, then run every engine
#   bash run-relations.sh setup                     build flatter only
#   SAGE=<sage> bash run-relations.sh run [ENGINE ...]
#
# ENGINE is sagebrush, sage-fplll, pari-qflll, pari-lindep, fplll, flatter, hex
# or alkahest. The engines run at the same time, each pinned to its own core
# (taskset; CORES, default "1 2 3 4 5 6 7 8", one per engine in order), each
# walking the cases in increasing size (inputs/problems.json). The cap per case
# is BENCH_CAP=900 s (1800 s for P16, P17 and N06); each case runs in its own
# process, killed CAP + 120 s after it starts. Once an engine times out on a
# case, it skips every later case at least as large in both columns and digits.
#
# Settings (environment): DATE (default today, UTC), WORK (~/bench-work, as in
# ../vm-run.sh), SAGEBRUSH_DIR ($WORK/sagebrush), SAGE, CORES, CAP (900),
# BIG_CAP (1800), FLATTER_ARGS (extra flatter options; default none).
# Everything goes to results/<date>/: parts/<engine>/<id>.{json,log,exit[,deadline]},
# logs/, env.txt, inputs.sha256, the merged <engine>.json, table.md, checks.json.
set -uo pipefail

REL=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
COMP=$(dirname "$REL")
DATE=${DATE:-$(date -u +%F)}
RES=${RES:-$REL/results/$DATE}
WORK=${WORK:-$HOME/bench-work}
SAGEBRUSH_DIR=${SAGEBRUSH_DIR:-$WORK/sagebrush}
SAGE=${SAGE:-}
PY=$WORK/venv/bin/python
CORES=${CORES:-1 2 3 4 5 6 7 8}
CAP=${CAP:-900}
BIG_CAP=${BIG_CAP:-1800}
BIG_CASES="lllP16 lllP17 lllN06"
ALL_ENGINES="sagebrush sage-fplll pari-qflll pari-lindep fplll flatter hex alkahest"

# flatter: built from source at a pinned commit (LGPL-3; built and run only).
FLATTER_REPO=https://github.com/keeganryan/flatter.git
FLATTER_COMMIT=d2b8026f29b4a69e987b15d4b240f8a5053275d3   # main, 2025-08-25
FLATTER_SRC=$WORK/flatter
FLATTER=${FLATTER:-/usr/local/bin/flatter}
export FLATTER FLATTER_COMMIT

mkdir -p "$RES/logs" "$WORK"
STATUS=$RES/build-status.txt
log() { echo "[$(date -u +%FT%TZ)] $*" | tee -a "$RES/logs/run-relations.log"; }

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

setup_flatter() {
  # The build steps of flatter's README.
  sudo apt-get update
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y cmake build-essential libgmp-dev libmpfr-dev \
    fplll-tools libfplll-dev libeigen3-dev libopenblas-dev
  [ -d "$FLATTER_SRC/.git" ] || git clone "$FLATTER_REPO" "$FLATTER_SRC"
  cd "$FLATTER_SRC" || return 1
  git fetch origin "$FLATTER_COMMIT" || true
  git checkout --detach "$FLATTER_COMMIT"
  [ "$(git rev-parse HEAD)" = "$FLATTER_COMMIT" ] || { echo "flatter is not at $FLATTER_COMMIT"; return 1; }
  mkdir -p build
  cd build || return 1
  cmake -DCMAKE_BUILD_TYPE=Release ..
  make -j"$(nproc)"
  sudo make install
  sudo ldconfig
  printf '[[1 0 3]\n[0 1 5]]\n' | "$FLATTER"
}

# ---------------------------------------------------------------- run

# The command that runs ENGINE on one case (the case's arguments follow), or
# nothing when the engine is not installed.
command_for() {
  case $1 in
    sagebrush) [ -f "$SAGEBRUSH_DIR/build/cli/pyjs.cjs" ] && echo "node $SAGEBRUSH_DIR/build/cli/pyjs.cjs $COMP/drivers/sagebrush.sage" ;;
    sage-fplll) [ -n "$SAGE" ] && echo "$SAGE $COMP/drivers/sage.sage.py" ;;
    pari-qflll) [ -n "$SAGE" ] && echo "env LLL_ALGORITHM=pari $SAGE $COMP/drivers/sage.sage.py" ;;
    pari-lindep) [ -n "$SAGE" ] && echo "$SAGE $REL/drivers/pari_lindep.sage.py" ;;
    fplll) command -v fplll >/dev/null && echo "python3 $COMP/drivers/fplll.py" ;;
    flatter) [ -f "$FLATTER" ] && [ -x "$FLATTER" ] && echo "python3 $REL/drivers/flatter.py" ;;
    hex) [ -x "$COMP/drivers/hex/.lake/build/bin/lll" ] && echo "$COMP/drivers/hex/.lake/build/bin/lll" ;;
    alkahest) [ -x "$PY" ] && "$PY" -c "import alkahest" 2>/dev/null && echo "$PY $COMP/drivers/run_alkahest.py" ;;
  esac
}

# part ENGINE ID STATUS MESSAGE: an answer written here, not by a driver.
part() {
  python3 -c 'import json,sys; s,i,st,m,o=sys.argv[1:]; json.dump({"system":s,"results":{i:{"status":st,"error":m}}},open(o,"w"))' \
    "$1" "$2" "$3" "$4" "$RES/parts/$1/$2.json"
}

# status_of ENGINE ID: the status in the case's answer ("timeout" after a kill
# at the limit: timeout's TERM, 124, or its -k KILL, 137 with ID.deadline).
status_of() {
  local code
  code=$(cat "$RES/parts/$1/$2.exit" 2>/dev/null)
  if [ "$code" = 124 ] || { [ "$code" = 137 ] && [ -e "$RES/parts/$1/$2.deadline" ]; }; then
    echo timeout; return
  fi
  python3 -c 'import json,sys
try: print(json.load(open(sys.argv[1]))["results"][sys.argv[2]]["status"])
except Exception: print("error")' "$RES/parts/$1/$2.json" "$2"
}

# run_engine ENGINE CORE: walk every case in size order on that core.
run_engine() {
  local eng=$1 core=$2 cmd id cols digits cap code st t tc td skip t1
  local timeouts=()
  mkdir -p "$RES/parts/$eng"
  cmd=$(command_for "$eng")
  if [ -z "$cmd" ]; then
    log "skip $eng: not installed"
    echo "run $eng: skipped, not installed" >>"$STATUS"
    return 0
  fi
  log "run $eng on core $core"
  while read -r id cols digits; do
    skip=
    for t in "${timeouts[@]}"; do
      tc=${t%:*} td=${t#*:}
      if [ "$cols" -ge "$tc" ] && [ "$digits" -ge "$td" ]; then skip=$t; break; fi
    done
    if [ -n "$skip" ]; then
      part "$eng" "$id" skip "not run: timed out on a case with ${skip%:*} columns and ${skip#*:} digits"
      log "  $eng $id: skip"
      continue
    fi
    cap=$CAP
    case " $BIG_CASES " in *" $id "*) cap=$BIG_CAP ;; esac
    rm -f "$RES/parts/$eng/$id.deadline"; t1=$(date +%s)
    # shellcheck disable=SC2086
    env BENCH_CAP="$cap" OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 RAYON_NUM_THREADS=1 FLINT_NUM_THREADS=1 \
      timeout -k 30 $((cap + 120)) taskset -c "$core" $cmd "$REL/inputs" "$RES/parts/$eng/$id.json" "$id" \
      >"$RES/parts/$eng/$id.log" 2>&1
    code=$?
    echo "$code" >"$RES/parts/$eng/$id.exit"
    # the limit passed: an exit 137 is timeout's -k KILL, not an early one (status_of)
    [ $(($(date +%s) - t1)) -ge $((cap + 120)) ] && date -u +%FT%TZ >"$RES/parts/$eng/$id.deadline"
    st=$(status_of "$eng" "$id")
    [ "$st" = timeout ] && timeouts+=("$cols:$digits")
    log "  $eng $id: $st (exit $code)"
  done < <(python3 -c 'import json,os,sys
d=sys.argv[1]
for i in json.load(open(os.path.join(d,"problems.json"))):
    j=json.load(open(os.path.join(d,i+".json"))); print(i, j["cols"], j["digits"])' "$REL/inputs")
  python3 "$COMP/check.py" --merge "$RES" "$eng"
}

record_env() {
  {
    echo "date: $(date -u +%FT%TZ)"
    echo "host: $(uname -srmo)"
    echo "cpu: $(lscpu | sed -n 's/^Model name: *//p')"
    echo "cpus: $(nproc); engine cores: $CORES (taskset, one engine per core, all at once)"
    lscpu | grep -E '^(Thread|Core|Socket|NUMA node\(s\)|L[123]|CPU max MHz)' || true
    echo "memory: $(free -g | awk '/Mem:/ {print $2}') GB"
    echo "caps: $CAP s per case, $BIG_CAP s for $BIG_CASES"
    echo "--- sagebrush"
    (cd "$SAGEBRUSH_DIR" 2>/dev/null && echo "commit $(git rev-parse HEAD)") || echo "no checkout"
    echo "node $(node --version 2>&1)"
    echo "--- sage and pari"
    if [ -n "$SAGE" ]; then
      "$SAGE" -c 'from sage.version import version; print("SageMath", version); print("PARI", ".".join(map(str, pari.version())))' 2>&1
    else
      echo "SAGE is not set"
    fi
    echo "--- fplll"
    if command -v fplll >/dev/null; then fplll --version 2>&1 | head -1; else echo "no fplll"; fi
    dpkg -s fplll-tools 2>/dev/null | sed -n 's/^Version: /fplll-tools /p'
    echo "--- flatter"
    echo "commit $FLATTER_COMMIT ($FLATTER_REPO); options: ${FLATTER_ARGS:-(default)}"
    (cd "$FLATTER_SRC" 2>/dev/null && echo "checked out $(git rev-parse HEAD)") || echo "no checkout"
    [ -x "$FLATTER" ] && echo "binary $FLATTER" || echo "no binary"
    echo "--- hex"
    [ -x "$COMP/drivers/hex/.lake/build/bin/lll" ] && echo "lll built ($(cat "$COMP/drivers/hex/lean-toolchain"))" || echo "no lll binary"
    echo "--- alkahest"
    [ -x "$PY" ] && "$PY" -m pip show alkahest 2>&1 | sed -n '1,2p'
    echo "--- build steps"
    cat "$STATUS" 2>/dev/null
  } >"$RES/env.txt"
}

do_run() {
  local engines=("$@") cores i e py=python3
  [ -x "$PY" ] && py=$PY
  [ ${#engines[@]} -gt 0 ] || read -r -a engines <<<"$ALL_ENGINES"
  read -r -a cores <<<"$CORES"
  [ ${#cores[@]} -ge ${#engines[@]} ] || { log "need one core per engine: CORES has ${#cores[@]}"; return 1; }
  step gen "$py" "$REL/gen_relations.py"
  (cd "$REL" && sha256sum inputs/*.json) >"$RES/inputs.sha256"
  SAGEBRUSH_REV=$(cd "$SAGEBRUSH_DIR" 2>/dev/null && git rev-parse --short=12 HEAD || echo unknown)
  export SAGEBRUSH_REV
  if [ -n "$SAGE" ]; then
    # Preparse once: parallel `sage x.sage` runs would each rewrite x.sage.py.
    # (with Sage's own Python: Sage 10.9's command line has no --preparse)
    local f
    for f in "$COMP/drivers/sage.sage" "$REL/drivers/pari_lindep.sage"; do
      "$(dirname "$SAGE")/python" -c 'import sys; from sage.repl.preparse import preparse_file
open(sys.argv[1] + ".py", "w").write(preparse_file(open(sys.argv[1]).read()))' "$f" ||
        { log "could not preparse $f"; return 1; }
    done
  fi
  i=0
  for e in "${engines[@]}"; do
    run_engine "$e" "${cores[$i]}" >"$RES/logs/run-$e.log" 2>&1 &
    i=$((i + 1))
  done
  wait
  record_env
  "$py" "$REL/check_relations.py" "$RES"
  log "done: $RES"
  log "copy it back with: scp -r <vm>:$RES bench/competition/relations/results/"
}

case ${1:-all} in
  setup) step flatter-build setup_flatter; record_env ;;
  run) shift; do_run "$@" ;;
  all) step flatter-build setup_flatter; do_run ;;
  *) echo "usage: $0 [setup|run [ENGINE ...]|all]"; exit 2 ;;
esac
