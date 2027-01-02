# Developing Sagebrush: build everything, run every test

On a fresh machine, one command: `make test` (README's "Build and test"). It installs the pinned toolchains below
as you (`scripts/bootstrap.sh`, at `ci/toolchain.env`'s versions), then runs CI's Linux jobs in parallel lanes
(`scripts/test.mjs`), and CI runs the same command. `make test-full` runs every job, and `ci/test-ledger.md`
records each test that was deleted or moved out of the fast tier.

With the prerequisites below already installed, from a clean checkout, two commands:

```sh
scripts/build-all.sh    # everything: the engine, the CLI, the notebook, the Node addon, the Python wheel, the desktop app
scripts/test-all.sh     # every Linux job of CI, read from .github/workflows/ci.yml itself
```

Both are short scripts you can read. `test-all.sh` doesn't keep its own list of tests: it runs ci.yml's jobs
(scripts/ci-local.py), so it follows CI, and it refuses a workflow construct it doesn't model rather than guess. The timings below were measured on a 16-core x86_64 Ubuntu 24.04 VM from a fresh
clone (October 28, 2026).

## Adding a test

A TypeScript test (`test/*.test.ts`) needs nothing: CI runs every compiled `dist/test/*.test.js`. A suite
script (`web/**/test-*.mjs`, `scripts/test-*.mjs`) says where CI runs it in a header near its top, one line per
run, and no workflow lists it:

Magma-mode rows go in a file of their area under `test/magma/` (for example `test/magma/session.ts`, importing
`test`, `assert`, `WALL` and `CLI` from `./_shared`), never appended to `test/magma.test.ts`: that file loads every
row file there, in sorted order, into its own run, so two PRs adding rows don't edit the same lines.
`scripts/test-name-shard.mjs` shards the row files' tests with the file's, and every Magma test name must be unique
(a test in `test/magma.test.ts` checks both). It packs the shards by `test/magma.weights.json` (and
`test/matlab.weights.json`), the seconds each test took in CI; a new test it doesn't list yet takes its turn by
position. When a shard runs much longer than the others, record the times again from a run's two-or-more
`language-node` job logs: `node scripts/test-name-shard.mjs test/magma.test.ts --weigh LOG... > test/magma.weights.json`.

`sage-tests/test_*.sage` runs in parts too (`python3 sage-tests/run.py --shard K/N`), dealt by the seconds in
`sage-tests/run.weights.json`. A new file needs no entry: it counts as the median one. When one part runs much longer
than the others, write the seconds again from the logs of the `modes` job's `sage-` parts, all parts of each run:
`python3 sage-tests/run.py --weigh LOG... > /tmp/w.json && mv /tmp/w.json sage-tests/run.weights.json`.

```js
// ci: web-runner order=125 runner=bun chrome
// ci: web-browser/board-a order=30 env=NO_EDIT=1 -- examples/primes.board.json
// ci: none (needs a signed-in DEV account)
```

The target is an existing `node scripts/web-tests.mjs run TARGET` line in a workflow. `node scripts/web-tests.mjs
plan TARGET` shows a target's commands in order, and `node scripts/web-tests.mjs check` (run by CI's `changes`
job) fails on a suite without a header; the script's own comment lists every option.

## Prerequisites (Linux; Ubuntu 24.04 shown)

`make bootstrap` installs all of these except the Tauri CLI and WebKitGTK. It installs them as you, at
`ci/toolchain.env`'s versions, with a `google-chrome` on PATH. On Linux x86-64 that is Google Chrome stable's current
package from Google's apt repository, as CI's runner image has; it is not pinned, and is checked only against that
repository's own SHA256 line. Elsewhere (Linux arm64, macOS) it is Chrome for Testing at `CHROME_VERSION`,
sha256-pinned. It names any missing system package in one `apt-get` line. `. "$(scripts/bootstrap.sh --env)"` puts them first on PATH. By hand, CI's versions, which some
checks need exactly:

| tool | version | why this one | install |
|---|---|---|---|
| Rust | via rustup | `engine/rust-toolchain.toml` pins the engine's toolchain (1.99.1, with `wasm32-unknown-unknown`); rustup installs it on first use | `curl https://sh.rustup.rs -sSf \| sh` |
| Node.js | **24.22.3** | `heap-budget.json` records V8's load heap, which differs between Node versions | [nodejs.org](https://nodejs.org/dist/v24.22.3/), or `fnm install 24.22.3` |
| pnpm | 11 | the lock file is pnpm's (`npm ci` doesn't apply) | `npm install -g pnpm@11` |
| bun | **1.4.4** | `size-budget.json` records exact bytes, and bun's output differs between releases; an older bun's `Bun.build` gives `web/build.ts` no metafile (1.2.21's doesn't), so `build-all.sh` refuses one | `curl -fsSL https://bun.sh/install \| bash -s bun-v1.4.4` |
| Deno | 2.x | a few tests and the conformance suite run under Deno too | `curl -fsSL https://deno.land/install.sh \| sh` |
| uv | any recent | makes the Python 3.14 venv (`engine/.venv`) both scripts use | `curl -LsSf https://astral.sh/uv/install.sh \| sh` |
| Python | 3.14 (CI's); the package itself needs 3.10+ | installed by uv: `uv python install 3.14` | |
| Google Chrome | stable, as `google-chrome` | the browser tests drive it headless | [google.com/chrome](https://www.google.com/chrome/) |
| the Tauri 2 CLI | `^2` | the desktop app (`tauri build`) | `npm install -g @tauri-apps/cli@^2` |
| WebKitGTK and friends | Ubuntu's | the desktop app on Linux, as `.github/workflows/app.yml` installs | `sudo apt-get install libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf` |

maturin (the Python wheel's builder) and PyYAML (for `ci-local.py`) are installed into `engine/.venv` by the
scripts; nothing is installed into your system Python.

## Build everything

```sh
scripts/build-all.sh             # about 6.5 min here (pnpm's store and cargo's registry already downloaded)
scripts/build-all.sh --no-app    # without the desktop app (no Tauri CLI or WebKitGTK needed)
scripts/build-all.sh --no-engine # fetch the five WebAssembly modules by their pins (no Rust needed)
```

It runs these steps, in this order, and prints each one's time:

| step | command | output | time (warm) |
|---|---|---|---|
| dependencies | `pnpm install --frozen-lockfile` | `node_modules/` | 1 s |
| the engine | `node scripts/build-engine.mjs` (paths mapped, below) | `wasm/sagebrush-engine.wasm` | 35 s |
| TypeScript | `pnpm run build` | `dist/` | 2 s |
| the CLI | `node scripts/build-cli.mjs` | `build/cli/pyjs.cjs` | 1 s |
| the notebook page | `bun web/build.ts` | `web/dist/` | 17 s |
| the CLI again | `node scripts/build-cli.mjs` (it embeds the page's assets) | `build/cli/` | 1 s |
| the board package | `bun build.mjs` in `packages/sagebrush-board` | `packages/sagebrush-board/` | 0 s |
| the Node addon | `engine/node/build.sh` | `engine/node/sagebrush.node` | 21 s |
| Python 3.14 and maturin | `uv venv` and `uv pip install maturin` | `engine/.venv/` | 0 s |
| the Python package's documentation indexes | `scripts/sync-python-package.sh` (from the CLI; not in git) | `engine/py/python/sagebrush/_sagelib/docs-index*.json` | 10 s |
| the Python wheel | `maturin build --release` in `engine/py` | `engine/py/dist/*.whl` | 120 s |
| the MCP package | `uv build engine/py-mcp` | `engine/py-mcp/dist/` | 1 s |
| the app's page | `node app/build-frontend.mjs` | `app/dist/` | 0 s |
| the desktop app | `tauri build` in `app/src-tauri` | `.deb`, `.rpm` and AppImage in `app/src-tauri/target/release/bundle/` | 191 s |

Notes:

- **The WebAssembly modules and `wasm/pins.json`.** The five modules in `wasm/` aren't in git: `wasm/pins.json`
  names each one's sha256 and length, and `node scripts/wasm-fetch.mjs` (or `pnpm wasm`) puts them there from
  `https://get.sagebrush.space/wasm/sha256/`, through a cache in `~/.cache/sagebrush/wasm`, checking every byte
  (design/wasm-artifacts.md). Run it after a clone, and after switching to a branch with other pins.
  Building the engine writes over them, and with the pinned toolchain the build matches its pins. The modules
  embed their crates' source paths (`$CARGO_HOME/registry/...`), so `build-all.sh` maps yours to CI's
  (`--remap-path-prefix=...=/home/runner/.cargo`, as the README shows). Without that, a plain
  `node scripts/build-engine.mjs` differs by a few bytes: the same engine, but not its pin.
  `node scripts/wasm-fetch.mjs --force` puts the pinned ones back, and `node scripts/wasm-pins.mjs --check` says
  which you have. A pull request never changes `wasm/pins.json`, not even one that changes the engine: its CI builds
  the modules and every job uses that build, and master's CI commits the new pins after the merge
  (design/wasm-artifacts.md section 13). The pins record the source they are the build of (`"source"`); `node
  scripts/wasm-pins.mjs --state` says whether they are this commit's (`current`) or still another source's
  (`pending`). CI's `engine-wasm` job checks that a fresh build matches pins that record its own source (an error on
  every event); pending pins only report the difference.
  `test-all.sh` runs that job as CI does, without the mapping, so locally it only warns.
- **The atlas data** (`web/dist/atlas/data`, about 50 MB of JSON) isn't built by default: `bun web/build.ts` says
  it's missing. It's rebuilt from the engine as [web/atlas/README.md](web/atlas/README.md) describes, and needs the
  LMFDB slice it compares against.
- **The cloud site** (sagebrush.space's Worker) is built and deployed from the cloud repository, not here.
- **Other platforms.** On macOS and Windows the app and the wheels build the same way (Tauri's and maturin's own
  prerequisites); CI builds them in `app.yml` and `pypi.yml`.

## Run every test

```sh
scripts/test-all.sh                  # every Linux job; about 3.5 hours here, one job at a time
scripts/test-all.sh --list           # the jobs and their matrices, and what only CI can run
scripts/test-all.sh --only checks    # one job, or a comma-separated list
scripts/test-all.sh --keep-going     # report every failing job, not just the first
```

Each job starts from a fresh checkout's generated state, as on CI: `build/cli`, `web/dist` and `engine/py/dist` are
removed before it, and it runs its own build lines. That costs a few minutes over the whole run, and it's needed: a
CLI built while `web/dist` exists carries the page, and a bundle that carries its page runs `sagebrush board open`
as an installed CLI does, with its engine from sagebrush.space rather than your checkout. `web/test-board-open.mjs`
would then wait for an engine that was never deployed. Each job keeps CI's time limits: the job's `timeout-minutes`
is one budget for all its steps, even past a step marked continue-on-error. What a step leaves running carries on
into the job's later steps, as on CI, and is ended (found by ancestry) before the next job. If something won't end,
the whole run stops there, even with `--keep-going`, and leaves everything as it is for inspection. At the end, the
pinned engine is put back (`wasm-fetch.mjs --force`) only over this run's own engine-wasm build; any other change to it
is left and reported.
One known difference from CI: when a step runs past its own `timeout-minutes`, everything still running under the
run is ended, including what earlier steps of the same job left in the background; on CI only that step's
processes go. A later `continue-on-error` step that relied on such a background process won't have it here.

`build-all.sh` first isn't needed: each job builds what it needs, as in CI. The jobs, in the order they run, with
their times here, measured before CI's jobs were regrouped on Nov 22 2026 (`ci.yml` now also has the Linux jobs
`sprig`, `web-export`, `web-lookalike`, `web-sync-ops`, `web-runner-sync`, `web-hosts`, `web-artifacts`, `web-artifacts-files`, `web-artifacts-hosts`, `mpmath-suite`,
`engine-clippy`, `examples` and `examples-census`, which this table doesn't list yet):

| job | what it runs | time |
|---|---|---|
| `changes` | the tier a change needs; core imports no server code | 0.0 min |
| `census` | the limits census and the limits sweep's manifest | 0.3 min |
| `node-tests` (2 shards) | the Node tests (`dist/test`, `target`) | 24.0 min |
| `language-node` (3 shards since Dec 5 2026) | the Magma and MATLAB case tests under Node | 23.2 min |
| `checks` (5 parts since Dec 26 2026) | security, bundles, generated files and web assets; Mermaid | 3.9 min |
| `size-totals` | the size record, the offline catalog's totals and the npm package metrics, on a build of its own | |
| `web-sync` | sharing, sync, the engines and the PWA, in Chrome | 22.2 min |
| `web-runner` | the runner, the workspace and the board frame, in Chrome (two shards; the time is both together) | 11.8 min (8 cores; below) |
| `interrupt-matrix` | Stop and Ctrl-C across hosts and modes (CI's set) | 6.5 min |
| `web-browser` (board, notebook, latex) | the notebook's and the boards' browser suites | 40.6 min |
| `conformance` (Node, Deno, Bun) | the catalog's examples and coverage | 1.5 min |
| `modes` (Sage in two halves; the other groups) | the Sage, Magma and MATLAB, numeric and other modes | 7.3 min |
| `engine-rust` | `cargo test` over the engine's workspace | 5.6 min |
| `engine-unsafe-sweep` | the unsafe boundary's compiler sweep | 0.4 min |
| `engine-wasm` | a fresh WebAssembly engine, built and smoke-tested | 1.3 min |
| `engine-modes` (Sage in three parts; Magma, MATLAB) | Sage, calculus, Magma and MATLAB on it | 4.2 min |
| `engine-cpython` | the CPython extension, audit regressions, MCP and Sage | 4.3 min (warm; below) |

The engine jobs run last: `engine-wasm` builds a fresh engine, and `node-tests`, `language-node` and the `engine-*`
jobs after it test that engine, as in CI (they were also the engine's full pass, `engine-node` and `engine-language`,
until those folded into them). The pinned engine is restored at the end.

The times were measured on the 16-core VM, except `web-runner`'s, which was measured alone on an 8-core VM. In the
full run its step stopped at a failure (since fixed: the first paragraph of this section), so the time there
didn't cover the whole step.

Each job keeps CI's `timeout-minutes`. The first `engine-cpython` builds the CPython extension with
`maturin build --release` from cold (CI restores a Rust cache), after the CLI build that writes the package's
documentation indexes, and that can take it past its 30 min limit.
Run `scripts/test-all.sh --only engine-cpython` again: with the build warm it takes about 4 minutes here. Running
`scripts/build-all.sh` first does the same: its wheel build uses the same cargo target and profile, so it leaves
engine-cpython's warm. `--only node-tests` (or `language-node`, or any `engine-*` job, without `engine-wasm`) tests the
engine already in `wasm/`, not a fresh one.

**What only CI runs:**

- `size-base` and `size-gate`: the growth gate, which needs the base's size record from GitHub;
- `ci`: the aggregate of the others;
- `wasm-modules` and `wasm-publish`: the modules handed to the other jobs as the run's artifact, and publishing them to
  the release bucket (here every job reads `wasm/` as it is);
- `export-controls` and `lookalike-controls`, the long tier's jobs: run them with `scripts/test-all.sh --long`;
- `webkit`: it installs Playwright's WebKit with `sudo apt`. Run it with `scripts/test-all.sh --webkit` where that's fine;
- `engine-nd-neon` (macOS on Apple silicon: the NEON kernel of `engine/nd`) and `windows-smoke` (Windows): they
  need those machines;
- the other workflows:
  - `app.yml`: the desktop app on macOS, Windows and Linux, with its self-test;
  - `pypi.yml`: the wheels on five platforms, and Python 3.10 and 3.11;
  - `release.yml`;
  - and those for the npm packages.

## Faster loops

A full run is for before a pull request. While working:

```sh
pnpm install --frozen-lockfile && pnpm run build   # the TypeScript
node --test dist/test/<name>.test.js               # one Node test file
node scripts/build-cli.mjs && bun web/build.ts     # the CLI and the notebook page
python3 web/serve.py 8765                          # serve web/dist on http://127.0.0.1:8765/
(cd engine && cargo test -p sagebrush-<crate>)     # one engine crate
scripts/test-all.sh --only checks                  # the bundle, size and generated-file checks
```

## Before sending a head: the precheck

```sh
node scripts/precheck.mjs            # CI's quick gates and the tests the branch touches: a few minutes
node scripts/precheck.mjs --quick    # only the gates that need no build: about a minute
node scripts/precheck.mjs --full     # also the long census suites (limits, catalog)
```

It runs, with ci.yml's own commands, the checks a change most often fails on CI: the limits census, the unsafe
inventory, test discovery, the generated files and docs index (`sync-python-package.sh --check`), the Core API
surface, the interrupt census and the rest of the `checks` job's quick gates, and every test file the branch
touches. (A touched `engine/py/test_*.py` runs with python3, as CI's engine-cpython job runs it. Where python3 has no
sagebrush package of this tree, the precheck says "not run here" and doesn't count it as a failure.) It runs them all
and reports every failure at once. An author runs it before sending a head, and a
reviewer runs it first. A track gets it with its pull of master, which brings the workflow lines it checks
against; before that, a copy of `scripts/precheck.mjs` and `scripts/engine-cache.mjs` runs there and skips the gates
the track's own CI doesn't have yet. When CI fails on a gate this could have run, add the gate to `STEPS` in
`scripts/precheck.mjs` with ci.yml's command: `scripts/test-precheck.mjs` holds each such step to a line of a
workflow.

Its engine is the tree's own: `node scripts/engine-cache.mjs` fetches the pinned modules when the engine's source
is master's, and otherwise copies the build of that exact source (engine/ and its build scripts, committed or
not) from a cache shared by every checkout on the machine, building it only the first time.
`node scripts/engine-cache.mjs --check` fails when `wasm/` is not this tree's engine, so a test never runs a stale
or borrowed module.

A meter review breaks every charge site in turn, with `scripts/meter-mutants.py`: the standard mutants (charge
before the work, a dropped count, a dropped poll, a dropped preflight) are in its header.
