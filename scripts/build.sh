#!/usr/bin/env bash
# `make` (`make build`): build what the CLI needs and a launcher for it, build/bin/sagebrush, which runs the CLI on
# the native engine (the Node addon built here), or on WebAssembly with a one-line notice where there is no addon.
# No app, wheel or notebook page: `make all` (scripts/build-all.sh) builds everything. Run by make after
# `scripts/bootstrap.sh --build`, with its env.sh's tools first on PATH.
#
# Each step prints one line; its output goes to build/logs/<step>.log, shown only when the step fails. A failed step
# ends the build, but for the native engine's: without it the launcher runs on WebAssembly.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$PWD
mkdir -p build/logs build/bin

step() {
  local name=$1 log=build/logs/$2.log
  shift 2
  local t0=$SECONDS
  printf 'build: %s ... ' "$name"
  if "$@" > "$log" 2>&1; then
    echo "$((SECONDS - t0)) s"
    return 0
  fi
  echo "failed"
  echo "---- the last 40 lines of $log:" >&2
  tail -n 40 "$log" >&2
  return 1
}

step "dependencies (pnpm install)" pnpm pnpm install --frozen-lockfile || exit 1
step "the engine as WebAssembly (wasm/)" engine node scripts/build-engine.mjs || exit 1
step "TypeScript (dist/)" tsc pnpm run build || exit 1
step "the CLI (build/cli/pyjs.cjs)" cli node scripts/build-cli.mjs || exit 1
# (the native engine: a platform where the addon doesn't build, the CLI runs on WebAssembly)
addon=
if step "the native engine (engine/node/sagebrush.node)" addon engine/node/build.sh; then
  addon=$ROOT/engine/node/sagebrush.node
  # (the loader takes only an addon no one else can write: a umask of 002, Ubuntu's, leaves the copy group-writable)
  chmod go-w "$addon"
else
  echo "build: going on without the native engine: the CLI will run on WebAssembly"
fi

# The launcher: the npm package's own (Ctrl-C reaches a program run in a worker; limits), beside the bundle it loads,
# with the native engine's path and sha256 (src/runtime/native-load.ts loads only bytes that match it).
cp packages/sagebrush/bin/sagebrush.cjs packages/sagebrush/bin/native-choice.cjs build/cli/
node=$(command -v node)
{
  # (bash: %q quotes a path with non-ASCII bytes as $'...', which only bash reads)
  echo '#!/usr/bin/env bash'
  echo "# written by scripts/build.sh (make): the CLI built from $ROOT"
  if [ -n "$addon" ]; then
    sha=$(node -e 'process.stdout.write(require("crypto").createHash("sha256").update(require("fs").readFileSync(process.argv[1])).digest("hex"))' "$addon")
    printf 'export SAGEBRUSH_ADDON=%q SAGEBRUSH_ADDON_SHA256=%s\n' "$addon" "$sha"
  else
    echo 'echo "sagebrush: no native engine for this platform: running on WebAssembly" >&2'
    echo 'export SAGEBRUSH_NATIVE_WHY="the native engine did not build here (make)"'
  fi
  printf 'exec %q %q "$@"\n' "$node" "$ROOT/build/cli/sagebrush.cjs"
} > build/bin/sagebrush.tmp
chmod 0755 build/bin/sagebrush.tmp
mv build/bin/sagebrush.tmp build/bin/sagebrush

# (a run, so a broken build says so here, not at the user's first command; its stderr, where the WebAssembly notice
#  goes, kept apart in a log)
got=$(build/bin/sagebrush -c "print(2**100)" 2> build/logs/check.log) || { echo "build: build/bin/sagebrush failed to run: $got $(cat build/logs/check.log)" >&2; exit 1; }
[ "$got" = 1267650600228229401496703205376 ] || { echo "build: build/bin/sagebrush printed: $got $(cat build/logs/check.log)" >&2; exit 1; }
engine=$(build/bin/sagebrush -c "import sagebrush; i = sagebrush.engine_info(); print(i['backend'] if i['backend'] == 'native' else 'WebAssembly: ' + i['why'])" 2>/dev/null || echo "WebAssembly")

echo
echo "Built the Sagebrush CLI (engine: $engine): build/bin/sagebrush"
echo "Run it: build/bin/sagebrush   (a prompt)   build/bin/sagebrush --sage   build/bin/sagebrush -c \"print(2**100)\""
echo "make test runs the tests; make all builds everything (app, wheel, notebook page); make help lists the targets."
