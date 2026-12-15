#!/usr/bin/env bash
set -euo pipefail

here=$(cd -- "$(dirname -- "$0")" && pwd)
export LC_ALL=C.UTF-8 TZ=UTC PYTHONHASHSEED=0

run() {
    export NPY_DISABLE_CPU_FEATURES="X86_V4 AVX512_ICL AVX512_SPR"
    export OPENBLAS_CORETYPE=Haswell OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1

    # Keep engine commands as single arguments throughout. Only C7 interprets them.
    python3 - "${NPFUZZ_BIN_DIR:-$here}" "$@" <<'PY'
import argparse
from decimal import Decimal, ROUND_HALF_UP
import json
import os
from pathlib import Path
import subprocess
import sys
import time

start = time.time()
bin_dir = Path(sys.argv[1])
p = argparse.ArgumentParser(prog="nightly.sh run", allow_abbrev=False)
p.add_argument("--out", required=True)
p.add_argument("--seed", type=int, required=True)
p.add_argument("--count", type=int, required=True)
p.add_argument("--numpy-python", required=True)
p.add_argument("--sagebrush", action="append", required=True)
p.add_argument("--sagebrush-commit", action="append", default=[])
p.add_argument("-j", type=int, default=14)
p.add_argument("--minutes", type=Decimal, default=Decimal(60))
p.add_argument("--dollars-per-hour", type=Decimal, default=Decimal(0))
a = p.parse_args(sys.argv[2:])
if not a.minutes.is_finite() or a.minutes <= 0:
    p.error("expected positive minutes")
if not a.dollars_per_hour.is_finite() or a.dollars_per_hour < 0:
    p.error("expected a nonnegative hourly price")

# On a VM, setup already consumed part of the hard budget.
billed_from = float(os.environ.get("NPFUZZ_VM_START", start))
remaining = billed_from + float(a.minutes) * 60 - start
if remaining <= 0:
    sys.exit("VM budget exhausted during setup")
out = Path(a.out)
out.mkdir(parents=True, exist_ok=True)
common = ["--out", a.out, "--numpy-python", a.numpy_python, "-j", str(a.j)]
for engine in a.sagebrush:
    common.extend(["--sagebrush", engine])
commits = [arg for pair in a.sagebrush_commit for arg in ("--sagebrush-commit", pair)]

def phase(name, *args):
    code = subprocess.call(["python3", str(bin_dir / (name + ".py")), *args])
    if code:
        if name == "run" and code == 2:
            print("ABORT provenance")
        sys.exit(code if code > 0 else 128 - code)
    return time.time()

ran = phase("run", "--seed", str(a.seed), "--count", str(a.count), *common, *commits,
            "--deadline", str(int(start + remaining * 0.70)))
shrunk = phase("shrink", *common, "--deadline", str(int(start + remaining * 0.95)))
cost = (Decimal(str(shrunk - billed_from)) * a.dollars_per_hour / 3600).quantize(
    Decimal("0.01"), rounding=ROUND_HALF_UP)
end = phase("triage", "--out", a.out, "--cost", str(cost))
record = {
    "start": start, "end": end, "billed_from": billed_from,
    "args": sys.argv[2:], "cost": float(cost),
    "seconds": {"run": ran - start, "shrink": shrunk - ran, "triage": end - shrunk},
}
(out / "nightly.json").write_text(json.dumps(record, indent=2) + "\n")
print((out / "summary.txt").read_text().rstrip("\n"))
PY
}

cleanup() {
    local status=$?
    if python3 -I "$gcp/sbvm.py" delete "$name" >&2; then
        # Stop the detached session (including sleep) only on confirmed deletion.
        if [[ -n $watcher ]]; then
            kill -- "-$watcher" 2>/dev/null || true
            wait "$watcher" 2>/dev/null || true
        fi
    else
        echo "VM delete failed; leaving teardown watcher armed" >&2
        if (( status == 0 )); then status=1; fi
    fi
    exit "$status"
}

build_cli() {
    local tree=$1 sha=$2
    git -C "$here/.." archive --prefix="$tree/" "$sha" | ssh "${connection[@]}" "$target" 'tar -xf -'
    ssh "${connection[@]}" "$target" "cd $tree && pnpm install --frozen-lockfile --ignore-scripts && node scripts/wasm-fetch.mjs && pnpm run build:cli"
}

vm() {
    name='' gcp='' track='' max=0.20 minutes=60 seed=$(date -u +%Y%m%d) count=20000
    image=()
    while (( $# )); do
        case $1 in
            --name) name=$2 ;;
            --gcp-dir) gcp=$2 ;;
            --image) image=(--image "$2") ;;
            --max) max=$2 ;;
            --minutes) minutes=$2 ;;
            --seed) seed=$2 ;;
            --count) count=$2 ;;
            --track) track=$2 ;;
            *) echo "unknown vm option: $1" >&2; exit 1 ;;
        esac
        shift 2
    done
    [[ -n $name && -n $gcp && -f $gcp/cheapest.py && -f $gcp/sbvm.py ]] || {
        echo "vm requires --name VM --gcp-dir DIR" >&2; exit 1
    }
    [[ $minutes =~ ^[0-9]*[.]?[0-9]+$ && $max =~ ^[0-9]*[.]?[0-9]+$ &&
       $seed =~ ^-?[0-9]+$ && $count =~ ^[0-9]+$ ]] || {
        echo "invalid numeric vm option" >&2; exit 1
    }
    hours=$(awk -v m="$minutes" 'BEGIN { if (m <= 0) exit 1; printf "%.12g", m / 60 }')
    master=$(git -C "$here" rev-parse --verify 'origin/master^{commit}')
    head=''
    if [[ -n $track ]]; then
        head=$(git -C "$here" rev-parse --verify --end-of-options "$track^{commit}")
    fi
    out=${NPFUZZ_OUT:-numpy-fuzz-$name}
    mkdir -p -- "$(dirname -- "$out")"
    mkdir -- "$out"
    log="$out/teardown.log"
    : >"$log"
    for tool in setsid nohup ssh scp; do command -v "$tool" >/dev/null; done
    [[ -r $here/teardown-watch.sh ]]
    watcher=''
    created=$(python3 -I "$gcp/cheapest.py" "$name" "${image[@]}" --hours "$hours" \
        --max "$max" --purpose numpy-fuzz-nightly)
    trap cleanup EXIT
    started=$EPOCHREALTIME
    setsid nohup bash "$here/teardown-watch.sh" "$name" "$gcp" "$minutes" <&- >"$log" 2>&1 &
    watcher=$!
    # Wait for the detached process to announce that it has armed its timer.
    until grep -q '^armed ' "$log"; do
        kill -0 "$watcher" || exit 1
        sleep 0.05
    done

    # cheapest.py prints "OK NAME ZONE STATUS ADDRESS type=... $PRICE/h".
    read -r ok _ _ _ target _ price <<<"$created"
    [[ $ok == OK && $target =~ ^[[:alnum:]][[:alnum:].-]*$ && $price =~ ^\$([0-9.]+)/h$ ]] || {
        echo "unexpected VM creation result" >&2; exit 1
    }
    rate=${BASH_REMATCH[1]}
    connection=(-o BatchMode=yes -o ConnectTimeout=5 -o StrictHostKeyChecking=accept-new
                -o "UserKnownHostsFile=$out/known_hosts")
    # The instance may be RUNNING before sshd is ready.
    until ssh "${connection[@]}" "$target" true; do
        kill -0 "$watcher" || exit 1
        sleep 2
    done
    build_cli master "$master"
    if [[ -n $head ]]; then build_cli head "$head"; fi

    ssh "${connection[@]}" "$target" bash -s -- "$seed" "$count" "$minutes" "$started" "$rate" "$master" "$head" <<'REMOTE'
set -euo pipefail
cd master
export NPFUZZ_VM_START=$4
engines=(--sagebrush "master=node dist/src/cli.js" --sagebrush-commit "master=$6")
if [[ -n ${7:-} ]]; then
    engines+=(--sagebrush "head=node ../head/dist/src/cli.js" --sagebrush-commit "head=$7")
fi
bash numpy-fuzz/nightly.sh run --out out --seed "$1" --count "$2" --minutes "$3" \
    --numpy-python "${NPFUZZ_NUMPY_PYTHON:-$HOME/venv-ci/bin/python}" \
    --dollars-per-hour "$5" "${engines[@]}"
REMOTE
    scp "${connection[@]}" -r "$target:master/out/." "$out/"
    # TODO(upload): publish the results alongside the R nightly reports (§6a).
}

case ${1:-} in
    run) shift; run "$@" ;;
    vm) shift; vm "$@" ;;
    *) echo "usage: nightly.sh {run|vm} [options]" >&2; exit 1 ;;
esac
