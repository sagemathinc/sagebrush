#!/bin/sh
# The native engine's CI (design N1 r3, "Native CI"): the addon's ABI and panic rows, then the Sage, calculus, Magma
# and MATLAB corpora, conformance and the doctests, run on the native engine (engine/node), on linux-x64, against the same oracle-derived goldens the
# wasm runs use.  The goldens are never regenerated from native output: the job fails if any file under the
# corpora changed.  Native is forced (SAGEBRUSH_ENGINE=native), so a worker whose addon is missing or refused fails
# every engine call in words instead of running wasm, and one run checks the backend in force before the corpora.
# Run from a checkout after `pnpm run build && node scripts/build-cli.mjs` (bun builds the page if it isn't built):
#   sh scripts/native-ci.sh [sage-1|sage-2|corpora|node|all]
# A part (ci.yml's matrix) runs only its rows: sage-1 and sage-2 (half of the .sage files each, the second with
# calculus), corpora (Magma, MATLAB, conformance), node
# (the addon's ABI, panic, host and gateway rows, the doctests); all, the default, runs every row.  Each part builds
# the addon and checks the backend and the goldens.
set -eu
cd "$(dirname "$0")/.."
# (all only when no part is given: an empty one, like any unknown part, is refused)
PART=${1-all}
case "$PART" in sage-1|sage-2|corpora|node|all) ;; *) echo "native-ci.sh: unknown part $PART (sage-1, sage-2, corpora, node or all)" >&2; exit 2;; esac
in_part() { [ "$PART" = all ] || [ "$PART" = "$1" ]; }

# (the machine, for a crash that comes on one kind of processor only)
if [ -r /proc/cpuinfo ]; then
  echo "machine: $(sed -n '/^$/q; s/^\(model name\|cpu family\|model\|stepping\|microcode\)[[:space:]]*: /\1 /p' /proc/cpuinfo | paste -sd, -), $(sed -n 's/^MemTotal: *//p' /proc/meminfo) of memory"
fi

# (the addon, built from this checkout, put where only this run can write, and pinned by its own hash)
sh engine/node/build.sh
dir=$(mktemp -d)
chmod 700 "$dir"
install -m 755 engine/node/sagebrush.node "$dir/sagebrush.node"
SAGEBRUSH_ADDON="$dir/sagebrush.node"
# (sha256sum is GNU coreutils; macOS has shasum)
SAGEBRUSH_ADDON_SHA256=$( (command -v sha256sum > /dev/null && sha256sum "$SAGEBRUSH_ADDON" || shasum -a 256 "$SAGEBRUSH_ADDON") | cut -d' ' -f1)
SAGEBRUSH_ENGINE=native
export SAGEBRUSH_ADDON SAGEBRUSH_ADDON_SHA256 SAGEBRUSH_ENGINE
# (a process that dies by a signal below leaves its native stacks in the log, after its command's own output)
. scripts/native-stacks.sh
stacks_on "$dir/cores" "$SAGEBRUSH_ADDON"

# (a second addon, with the test hooks, for the panic rows only: never the one the corpora run on)
if in_part node; then
  (cd engine/node && cargo build --release -p sagebrush-node --features test-hooks)
  # (the library is .dylib on macOS, .so on Linux)
  release=${CARGO_TARGET_DIR:-engine/target}/release
  lib=$release/libsagebrush_node.dylib
  [ -f "$lib" ] || lib=$release/libsagebrush_node.so
  install -m 755 "$lib" "$dir/hooks.node"
  SAGEBRUSH_TEST_HOOKS_ADDON="$dir/hooks.node"
  export SAGEBRUSH_TEST_HOOKS_ADDON
fi

# (once: the backend in force is native, for the reason a verified addon gives)
printf 'import sagebrush\ni = sagebrush.engine_info()\nprint(i["backend"], i["why"])\n' > "$dir/backend.py"
got=$(node dist/src/cli.js "$dir/backend.py")
echo "engine: $got"
[ "$got" = "native a verified native engine" ] || { echo "::error::the native engine isn't in force: $got"; exit 1; }

failed=""
run() {
  echo "::group::$*"
  "$@" || failed="$failed [$*]"
  echo "::endgroup::"
  stacks_print || true
}
if in_part node; then
  run node --test engine/node/test/abi.test.mjs dist/test/native-select.test.js
  run node --test engine/node/test/panic.test.mjs engine/node/test/stop.test.mjs
  # (the host path: the engine's per-session processes, which serve the built page)
  [ -f web/dist/sagebrush-worker.js ] || bun web/build.ts
  run node --test engine/node/test/host.test.mjs
  # (the local gateway: each Worker in a process of its own, native again after the fallback and a restart)
  run node --test --test-name-pattern "native sessions" dist/test/local-gateway.test.js
  # (notebooks open at once, one restarted, the Jupyter kernel's restart: each native)
  run node --test dist/test/native-sessions.test.js
  # (each documented way of starting Sagebrush on a computer, from an install as npm makes it: which engine ran)
  # (and the one-file program for a computer without Node)
  run node scripts/build-cli.mjs --bun --addon="$SAGEBRUSH_ADDON"
  run env SAGEBRUSH_PROGRAM=build/cli/pyjs-bun node --test dist/test/ways-in.test.js
fi
if in_part sage-1; then
  run python3 sage-tests/run.py -v --shard 1/2
fi
if in_part sage-2; then
  run python3 sage-tests/run.py -v --shard 2/2
  run python3 sage-tests/run_calculus.py
fi
if in_part corpora; then
  run python3 magma-tests/run.py -v
  run python3 matlab-tests/run.py -v
  run python3 conformance/run.py --runtime node --show 20
fi
if in_part node; then
  run node --test --test-timeout=600000 --test-concurrency="${SAGEBRUSH_CPUS:-4}" dist/test/doctest.test.js
fi

# (the goldens are the oracle's: nothing under the corpora may have changed)
run git diff --exit-code -- sage-tests magma-tests matlab-tests conformance test/doctest-coverage.json

[ -z "$failed" ] || { echo "::error::failed on the native engine:$failed"; exit 1; }
echo "native CI ($PART): every corpus identical on the native engine"
