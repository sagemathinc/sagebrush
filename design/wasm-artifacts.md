# The WebAssembly modules as hash-pinned artifacts

Status: implemented (sections 1 to 11), and since Nov 28 2026 section 13: **a pull request never carries a pin**;
master's CI commits it after the merge. Where an earlier section says a pull request commits its pin, or a stale pin
fails a run, section 13 replaces it.

**Since the clustering and minimization kernels (Dec 2026) there are seven modules:** `sagebrush-algos.wasm`, built by
`scripts/build-algos.mjs`, holds the packs' kernels (clustering, optimization and further areas). It is one pinned file, but
nobody downloads it: inside is a module for each area (the crates engine/algos-<area>, named in
`engine/algo-host/areas.json`), each in a custom section of its own (`scripts/algos-archive.mjs`). The web build writes each
to `lib/algos/<sha256>.wasm`, which a page fetches at the first call of one of its kernels, so a module stays under about
300 KB compressed; the command line has them, compressed with Brotli, in `sagebrush-algos.bin` beside its bundle, those with big integers in one stream. A further kernel or
area changes nothing in the pins' module set, CI or the build scripts.

**Since the browser cloud core (Dec 2026) there were six** (`sagebrush-cloud-core.wasm`, built by
`scripts/build-cloud-core.mjs` from `cloud-core/`, its own crate with the same pinned toolchain; see section 13,
"Adding a module"). **Since the decision-tree kernel (Nov 2026) there were five:** `sagebrush-skltree.wasm`, built by
`scripts/build-skltree.mjs` (engine/skltree), joined the four below under the same rule. Where this design says
"four", "five" or "six", read "seven": current pins name all seven (pending ones may omit a module just added: section 13,
"Adding a module"), and every check covers all seven.

The four WebAssembly modules in `wasm/` are build outputs of Rust code in `engine/`:

| module | built by | bytes at master |
|---|---|---:|
| `sagebrush-engine.wasm` | `scripts/build-engine.mjs` | 7,308,075 |
| `sagebrush-raster.wasm` | `scripts/build-raster.mjs` | 825,587 |
| `sagebrush-mp.wasm` | `scripts/build-mp.mjs` | 207,943 |
| `sagebrush-nd.wasm` | `scripts/build-nd.mjs` | 72,841 |
| `sagebrush-skltree.wasm` | `scripts/build-skltree.mjs` | (added later) |
| `sagebrush-algos.wasm` | `scripts/build-algos.mjs` | (added later) |

**Today:**
- All four are committed, so that building Sagebrush doesn't need Rust.
- `scripts/build-engine.mjs` builds all four, and CI's `engine-wasm` job runs it. `scripts/check-fresh-wasm.mjs`
  then compares all four with the committed files.
- The job uploads only `sagebrush-engine.wasm` as the run's artifact (`fresh-wasm-<sha>`). The downstream engine
  jobs overlay only that one module.
- Every engine change adds a new version of `sagebrush-engine.wasm` to the history: over master, 204 versions in
  80 MB of the packs.
- A history rewrite (section 12) removes the old versions, but only if new ones stop arriving.

**This design** keeps "building Sagebrush doesn't need Rust" and stops committing the bytes:
- git keeps a **pin** for each module: its sha256 and its exact length;
- the bytes live in our release bucket, addressed by that sha256;
- every build and test checks the bytes against the pin, or against a named, explicit alternative (section 3),
  immediately before using them.

All four modules move, under one rule.

## 1. Where the bytes live

- **The bucket:** `sagebrush-releases` (Cloudflare R2), served at `https://get.sagebrush.space`, the same
  bucket and domain the executables use (`scripts/cloudflare-setup.sh`, `release.yml`). No new service, and no
  new dependency on GitHub.
- **The key:** `wasm/sha256/<64 hex>.wasm`, content-addressed. An object is written once and never replaced:
  the same key always means the same bytes.
- **Lifetime:** kept forever. The bucket's lifecycle rule deletes `dev/` after 30 days; `wasm/` is outside it, and
  the rule must stay limited to `dev/` (a scheduled check reads it, section 8).
- **The cost:** about 7 MB per engine change that merges. These are whole files in the bucket, where git's packs
  hold each version in about 0.4 MB by delta, but in every clone.
- **Headers:** `Content-Type: application/wasm` and `Cache-Control: public, max-age=31536000, immutable`.
  CORS is already GET/HEAD from any origin.

## 2. The pin file

`wasm/pins.json`, committed, reviewed like code:

```json
{
  "v": 1,
  "modules": {
    "sagebrush-engine.wasm": { "sha256": "<64 hex>", "bytes": 7308075 },
    "sagebrush-raster.wasm": { "sha256": "<64 hex>", "bytes": 825587 },
    "sagebrush-mp.wasm":     { "sha256": "<64 hex>", "bytes": 207943 },
    "sagebrush-nd.wasm":     { "sha256": "<64 hex>", "bytes": 72841 }
  }
}
```

- **The pin is the reference.** Bytes match a pin when their length equals `bytes` exactly and their sha256
  equals `sha256`. The same rule holds everywhere: `wasm/`, the cache, an artifact, a download. The bucket, a
  cache, a mirror or a CDN in between can withhold bytes, but can't substitute them.
- Exactly these five names (four when this was written); an extra or missing entry is an error.
- `wasm/*.wasm` goes into `.gitignore`.
- **Size governance is unchanged:** the four modules stay direct governed rows of the size gate. Head and base
  records, ceilings and `.growth` markers stay authoritative; `bytes` in the pin is not a size budget.

## 3. Modes: which bytes a run uses

One module, `scripts/wasm-modules.mjs`, decides and checks this. Every reader calls it immediately before reading
`wasm/`:
- `web/build.ts`;
- `scripts/build-cli.mjs`;
- `cdn/build.mjs`;
- `scripts/build-all.sh`, `scripts/test-all.sh` and `scripts/ci-local.py`;
- every CI step that reads `wasm/`.

The check covers all four modules every time.

| mode | the bytes | where it is allowed |
|---|---|---|
| **pinned** | all four match `pins.json` | everywhere; the only mode for releases, packaging, publishing, the size gate, `--no-engine` builds and performance measurements |
| **fresh** | all four match the manifest of this run's own `engine-wasm` artifact: same run id and head commit, checked on download (section 4) | CI only, in the jobs named in section 4 |
| **local** | a module built on this machine, with its sidecar `wasm/<module>.local.json` (its sha256 and length, the source commit, `git status --porcelain engine/`), and the bytes match the sidecar | development only: it needs `SAGEBRUSH_WASM_LOCAL=1`, and is refused when `CI=true` |

- **Labels.** Every tool that runs in fresh or local mode prints, per module, "fresh build (pin mismatch)" or
  "local build (sha256 ..., not the pinned ...)". Unpinned bytes are never reported or recorded as pinned, and
  never as a candidate's pin.
- **State.** `build-all.sh`, `test-all.sh` and `ci-local.py` print each module's state at the start, so evidence
  names its bytes: pinned, fresh, local, or missing.
- **A missing module** is an error naming the fix: "wasm/sagebrush-engine.wasm is missing: run node
  scripts/wasm-fetch.mjs (or build it: node scripts/build-engine.mjs)". It's never a bare ENOENT.
- **Unidentified bytes** (no match with the pin, a sidecar or the install stamp of section 6) are an error.
  `wasm-fetch.mjs --force` replaces them with the pinned bytes.

## 4. CI: building, handing over and checking the modules

**The producer job, `engine-wasm`:**
- It runs before anything that reads the PR's modules.
- It installs with no fetch at all. Nothing fetches modules implicitly: there is no `postinstall` hook, and the
  fetch is an explicit step elsewhere. So a new, unpublished pin can't block the job that builds it.
- It builds all four (`build-engine.mjs`, as today), then runs today's checks.
- It writes `wasm-manifest.json`: the four names with their sha256 and length, the run id and the head commit.
- It uploads exactly those five files as one artifact, `wasm-modules-<sha>`.
- It prints, per module, the sha256 and length, and the exact `pins.json` lines to commit.

**Every job that installs the artifact:**
- checks that it holds exactly the five files;
- checks that the manifest's run id and head commit are its own run's;
- checks that every module matches the manifest;
- installs all four. Today's overlay of only the engine module goes away.

**Routing:** `ci-paths.mjs` sends everything that can change a module or its handling to `engine-wasm`:
- `engine/**`, `Cargo.*` and `engine/rust-toolchain.toml`;
- all four builders (today `build-raster.mjs` and `build-mp.mjs` are missing from `enginePaths`);
- `wasm/pins.json`;
- the pin, fetch and install tools;
- the workflow that builds the artifact.

**A static job graph.** The `changes` job decides, before anything runs, whether the PR touches those inputs.
Whether a job waits for `engine-wasm` follows from that decision, never from discovering a 404 at run time.
- **Engine inputs unchanged:** every job runs pinned, fetching the published modules (cached by `actions/cache`,
  keyed by `pins.json`'s hash). No job waits.
- **Engine inputs changed:** every job that reads `wasm/` has `needs: engine-wasm` and installs the artifact. That
  covers the engine jobs, `checks` (the size records), node-tests, web-browser and modes, all of which can exercise
  the engine. Then:
  - **the artifact matches the PR's pin:** the jobs run pinned (the artifact is the pinned bytes);
  - **it doesn't, on a pull request:** only the named engine test jobs (`node-tests` and `language-node` on the engine pass, which
    replaced `engine-node` and `engine-language`, and `engine-modes`) run, in fresh mode, labelled, to show the author what the change does. `checks` (the size
    gate), and every other reader, fail with "the pin is stale: commit the pins.json lines this run printed".
  - **it doesn't, on a dispatch (the landing gate), a master push or the schedule:** an error, as today's
    `check-fresh-wasm.mjs`.

So master never carries a pin that isn't its own source's build.

**The author's pin.** A local build with the pinned toolchain and the path mapping is byte-identical to CI's:
`build-mp.mjs`, `build-raster.mjs` and `build-all.sh` already map the cargo home to `/home/runner/.cargo`, and
`build-engine.mjs` and `build-nd.mjs` will do the same. So an author with Rust can commit the pin with the code
change (`node scripts/wasm-pins.mjs --from-local`), and the first CI run is already pinned. Without Rust,
`--from-ci <run id>` takes the pin from the run's artifact (with `gh`), and the second run is pinned.

**The cost.** On a PR that changes engine inputs, the readers wait for `engine-wasm`, 2.5 to 3.8 min in recent master runs. Today only
the engine jobs wait. The implementation reports the effect on the whole run (section 10).

**Other workflows.** An artifact belongs to one workflow run, and a job can't `needs:` a job in another
workflow. So the producer is a reusable workflow, `.github/workflows/wasm-modules.yml` (`on: workflow_call`), and
every workflow that reads `wasm/` calls it first. Each run has its own artifact; nothing is handed across runs, and
there's no race with `wasm-publish`.

- **Inputs:** whether this run must build (`ci.yml` passes its `changes` decision; the others pass nothing).
- **What it does:**
  - **must build, or a pin isn't published yet** (a `HEAD` per pin, made by the producer itself, never by a
    consumer): it builds all four, as `engine-wasm` does;
  - **otherwise:** it fetches the four published modules and checks them.

  Either way it writes the manifest and uploads `wasm-modules-<sha>` for its own run.
- **Outputs:** the mode (`pinned`, or `fresh` with the mismatch), for the callers' labels.
- **Strictness:** outside `ci.yml`'s named engine test jobs on a pull request, a build whose bytes don't match the
  pins fails the producer (section 3).

| workflow | reads `wasm/` | change |
|---|---|---|
| `ci.yml` | most jobs | `engine-wasm` becomes a call of the producer |
| `app.yml` (desktop page, on PRs and master or track pushes for `wasm/**` and more) | `pnpm run build`, `build-cli.mjs`, `web/build.ts` | calls the producer; its path filter's `wasm/**` becomes `wasm/pins.json` |
| `app-mobile.yml`, `app-mobile-selftest.yml`, `app-ios-selftest.yml` | `build-cli.mjs`, `web/build.ts` | call the producer; their path filters (app files, and web/index.html for the self-tests, today) are unchanged |
| `optional.yml` | `build-cli.mjs` | calls the producer |
| `nightly.yml` (schedule; since removed: its jobs are `ci.yml`'s long tier, `export-controls` and `lookalike-controls`) | `build-cli.mjs`, `web/build.ts` | calls the producer |
| `release.yml` (`v*` tags) | `build-cli.mjs`, `web/build.ts`, `cdn/build.mjs` | calls the producer; a tag's commit is on master, so its pins are published and fetched, and anything else fails |
| `pypi.yml`, `pypi-mcp.yml`, `install-timing.yml`, `app-ios-generate.yml` | no | none |

**The cost:** a workflow other than `ci.yml` that runs on an engine PR builds the modules itself (taking as long as `engine-wasm`:
2.5 to 3.8 min in recent master runs). On a PR without engine changes it fetches, with no wait. Section 10 measures both.

**No pull request run uploads anything to the bucket.** Pull request runs, forks included, have no bucket
credentials.

## 5. Publishing, on a push to master

A new job, `wasm-publish`:
- **Where it runs:** only for `push` to `master` in `sagemathinc/sagebrush`, plus a repair dispatch on master. It runs
  in a GitHub environment, `wasm-publish`, whose deployment branch is `master` and which holds the bucket credentials.
  Its concurrency group is global and is never cancelled. Track branches never reach this job or its credential.
- **Its bytes:** `needs: engine-wasm` of the same run. It takes that run's artifact, checks the manifest (this run,
  this commit), and checks that all four modules match `pins.json`. Otherwise it stops.
- **For each of the four pins:** a bounded GET of the key (section 6's limits).
  - **Present:** its length and sha256 must match the pin. A key that doesn't match fails the job loudly, and is
    never overwritten.
  - **Absent:** upload it with a conditional write (only if the key doesn't exist), then GET it back from
    `get.sagebrush.space` and check its length and sha256.
- **It succeeds** only when all four keys have been read back and match.
- **Afterwards**, in the same run, `wasm-pins.mjs --verify-published` checks that commit's pins again from a cold
  client.

**The first publication.** The four current modules are published once, before any pin depends on the bucket:
- by a `workflow_dispatch` of the same workflow on master (the environment's branch rule enforces
  that);
- its `engine-wasm` builds the modules in that run and checks them against the committed files and `pins.json`;
- `wasm-publish` then runs as above.

This is the only non-push publication path, and the dispatch stays as the repair path for a failed or newly enabled
master publication, without requiring a new commit.

**The credentials.** Today the bucket credentials (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`) are
repository-level secrets, and `release.yml`'s job has no environment. As part of step 2 of the rollout:
- they move into two environments, `wasm-publish` and `releases`, limited to their trusted refs (`master` and `v*`
  tags, respectively);
- the repository-level copies are deleted;
- `gh secret list` at repository level then shows none of them.

A maintainer makes these changes.

## 6. Getting the modules: `scripts/wasm-fetch.mjs`

An explicit step, never a hook: run by a developer (`pnpm wasm`), by `build-all.sh` and `test-all.sh`, and by the CI
fetch step. One process handles all four modules: each at most once, at most two downloads at a time. No reader
fetches on its own.

The size gate has one additional base-only path. A track can contain a pin that has not yet reached master and is
therefore deliberately unpublished. When `size-base` receives only genuine HTTP 404 responses for a base pin, it
builds that base commit's engine from its own source and pinned toolchain, then requires all four output lengths and
sha256 values to equal that base's `wasm/pins.json`. Any other fetch error, or any build/pin mismatch, fails closed.
This gives track pull requests a valid measured base without exposing the publishing credential to a track.

**For each module:**
1. **`wasm/<module>` already matches the pin:** done. It's still hashed (a local read of up to 7.3 MB), with no
   network.
2. **It's bytes the script installed for an earlier pin** (an ordinary branch switch): replace it from the cache,
   or the network.
   - The script records what it installs in `wasm/.installed.json` (module, sha256, length). Bytes matching that
     record are known to be ours and are replaceable.
   - Bytes that match neither the pin, nor that record, nor a local sidecar are unidentified: an error
     (section 3).
3. **The user cache has the pinned bytes** (`$XDG_CACHE_HOME/sagebrush/wasm/<sha256>.wasm`, default
   `~/.cache/...`; length and sha256 checked): copy them in. No network.
4. **Otherwise download** from `https://get.sagebrush.space/wasm/sha256/<sha256>.wasm`. `SAGEBRUSH_WASM_BASE`
   overrides the URL, for a mirror or a local directory, under the same checks.

**Limits:**
- 10 s to connect, 60 s per download in total;
- the download is cut off past the pinned length;
- up to 3 attempts for a network error or a 5xx, with backoff of 1 s, then 4 s;
- a 404 isn't retried. It says: "this pin isn't published yet: it was merged in the last few minutes, or it
  comes from an unmerged pull request: build it (node scripts/build-engine.mjs), or use that run's artifact";
- nothing about a 404 is remembered, so the next run succeeds once the pin is published;
- **the whole script has a 240 s deadline.** After it, it fails, naming each unfinished module, its URL and its last
  error;
- `--offline` makes no network request at all: a miss fails at once.

**Concurrent runs** (worktrees and jobs sharing one cache):
- each download goes to a unique temp file in the cache directory (`<sha256>.<pid>.<random>.part`);
- it's checked (length, then sha256) before anything else sees it;
- it's committed with an atomic rename onto `<sha256>.wasm`. Two runs fetching the same hash both end with the same
  checked bytes;
- `wasm/<module>` is written the same way, temp then rename, mode 0644 (as `install-engine-wasm.mjs` does today);
- no reader ever sees a partial file;
- a `.part` older than an hour is removed.

**Developing without Rust:** `pnpm wasm` once. A new engine version costs one download, about 7.3 MB. Switching
to a branch whose pins are cached needs no network, only a local hash and copy. Switching to one with uncached pins
downloads them.

**Developing with Rust:**
- the builders write the module and its sidecar;
- tools accept it only with `SAGEBRUSH_WASM_LOCAL=1`, and say so;
- `wasm-fetch.mjs --force` restores the pinned bytes;
- `node scripts/wasm-pins.mjs --check` prints each module's state.

**Offline:** works for pins already in the cache. A pin that isn't cached fails at once with `--offline`, or within
the limits without it.

## 7. Who reads `wasm/`, and what changes

| reader | today | after |
|---|---|---|
| `web/build.ts` (the page; it records each module's sha256 for the page's own check) | the committed files | a mode check first (section 3); the recorded sha256 is unchanged |
| `scripts/build-cli.mjs` (`build/cli/pyjs.cjs` embeds the modules as base64; the npm package `sagebrush`) | the committed files | the same; pinned only, for a release |
| `cdn/build.mjs` (the npm package `sagebrush-web`, whose modules are build outputs) | the committed engine | the same; `--check` runs pinned |
| `src/runtime/*.ts` Node fallback (`wasm/` beside the source) | the committed files | the fetched files |
| `app.yml` and the mobile and optional workflows (pages and the CLI bundle) | the committed files | the producer's artifact, pinned (section 4) |
| `release.yml` (executables, npm) | the committed files | the producer, pinned: a tag's build uses exactly its published pins |
| PyPI (`pypi.yml`, `pypi-mcp.yml`) | doesn't read `wasm/` (native extension) | unchanged |
| CI jobs | the committed files; the engine jobs overlay the fresh engine module | section 4 |
| `scripts/ci-local.py`, `scripts/test-all.sh`, `scripts/build-all.sh` | the committed files; `ci-local.py` restores the committed engine after its own build, and `build-all.sh` reports whether its fresh engine matches the committed one | fetch first and print each module's state; both compare with the pin instead |
| the size gate (`size-base`, `size-totals`) | `web/dist`, built from the committed files | `size-base`: the base commit's published pins; `size-totals`: the head's pinned modules (section 4). Same bytes, same governed rows. |
| tests that read `wasm/` (`test/engine-retire.test.ts`, `test/png.test.ts`, `test/nd-wasm.test.ts`, `engine/web/tests/wasm_designated.mjs`, `engine/bench/run_wasm.cjs`) | the committed files | the files of the run's mode |

## 8. Checks, and their planted controls

| today | after |
|---|---|
| `check-fresh-wasm.mjs`: the fresh build equals the committed bytes (an error on master, a dispatch or the schedule; a warning on a PR) | the fresh manifest equals the pins, with section 4's event policy |
| `build-all.sh`: "byte-identical to the committed wasm" | "matches the pin" |
| `cdn/build.mjs --check`: builds from the committed wasm | builds from the pinned wasm |
| none | `wasm-pins.mjs --verify-published` after master pushes, and on the schedule: every selected commit's pin is in the bucket, with matching length and sha256 |
| none | the scheduled check also reads the bucket's lifecycle rule: it covers only `dev/` |
| `ci-paths.mjs`: `wasm/**` and two of the four builders | section 4's routing |

**Planted controls** (`wasm-pins.mjs --self-test`, which runs in CI), each a fixture that must fail with its own
message:
- **the fetch:**
  - wrong bytes with the right length;
  - the right sha256 with an extra byte;
  - an oversized download;
  - a 404;
  - an unreachable origin (fails within the limits);
  - `--offline` with a miss;
  - unidentified bytes in `wasm/`;
  - a sidecar that doesn't match its module;
- **the artifact:**
  - one member removed, for each of the four;
  - an extra file;
  - a corrupted member;
  - a manifest from another run or commit;
- **the event policy:**
  - a stale pin is a warning on a PR fixture;
  - and an error on push, dispatch and schedule fixtures;
- **publishing:**
  - `--verify-published` against a missing key;
  - and against a key with wrong bytes;
  - the publish read-back against a stubbed bucket that returns different bytes;
- **the lifecycle check:** a rule covering `wasm/` must fail;
- **a verification-only dispatch** (`verify_only`) starts no publishing job and exposes no write credentials, and a
  repair dispatch without it still has section 5's checks;
- **a branch switch:**
  - bytes installed for an earlier pin are replaced from the cache with no network;
  - unidentified bytes are refused.

## 9. Security

- **The pin, in git, is the reference.** A pin changes only through a reviewed pull request, and the landing gate
  requires it to be that PR's own build. Content addressing means the bucket can't swap bytes: a substituted
  object fails the length and sha256 check everywhere it's read. A compromised bucket can only withhold modules,
  and the scheduled check notices.
- **Unpinned bytes** (fresh or local mode) never reach a release, a package, the bucket, the size records or a
  performance measurement (section 3).
- **Write access:** only `wasm-publish`, in its environment, on `master` (including a dispatch there),
  can write. It never overwrites a key, and it checks every key by reading it back.
- **No new execution path.** The page already loads modules by URL only with their sha256
  (`src/runtime/wasm-asset.ts`; design/security.md, SEC-522-1). The same rule now applies at build time, and the
  page's runtime check is unchanged.

## 10. Measurements the implementation reports

Each with network bytes, request count, wall time, and hash and copy time:
1. a cold cache with published pins;
2. a warm hit;
3. a branch switch with existing modules, hit and miss;
4. offline, hit and miss (`--offline` and without);
5. two concurrent fetches of the same pins into one cache;
6. a PR with engine changes: the artifact's handoff in `ci.yml`, and the producer's own build in `app.yml`;
7. an unreachable origin: the time to fail, per module and for the whole script (deadline 240 s).

Also whole-CI wall time and the critical path, before and after, on a PR with engine changes and one without.

None of this changes the app at runtime: its loading and checks are unchanged, so this design makes no claim about
the app's speed.

## 11. Rollout (each step a pull request with the usual lanes)

1. **This design.**
2. **Scripts and CI, with the bytes still committed:**
   - `wasm/pins.json`;
   - `wasm-modules.mjs`, `wasm-fetch.mjs` and `wasm-pins.mjs`;
   - the producer's artifact and manifest;
   - the routing and job graph;
   - `wasm-publish` and its environment;
   - the credentials' move into environments;
   - the checks and their controls.

   The fetch steps are no-ops while the committed files match the pins. The first publication (section 5) runs
   after it lands, and `--verify-published` goes green.
3. **Stop committing:** `git rm --cached wasm/*.wasm`, `.gitignore`, and the docs (`DEVELOPMENT.md`, `README.md`).
   From here an engine pull request commits its pin. Pull requests in flight that carry a module change drop the
   bytes and commit the pin instead (a modify/delete conflict, resolved by deletion).
4. **The history rewrite** (section 12), once step 3 has landed and the queue is empty.

Steps 2 and 3 change workflow files, so a maintainer pushes them.

## 12. Runbook: the one-time history rewrite

Strip, in one pass:
- every version of `cdn/sagebrush-engine.mjs` (no longer tracked);
- every version of `wasm/*.wasm` (no longer tracked after step 3).

**Measured** in a dry run on a scratch mirror clone of GitHub (`git filter-repo` 2.47.0, packs after a full
repack; the log is kept with the review):

| what a clone holds | today | `.mjs` removed | `.mjs` and every `wasm/*.wasm` removed |
|---|---:|---:|---:|
| master only (at a119fa40) | 374.75 MiB | 119.83 MiB | 45.33 MiB |
| all branches and tags (what `git clone` fetches; 1,046 branches, 36 tags) | 430.57 MiB | 139.01 MiB | 55.27 MiB |

Removing the `.mjs` changes 1,071 refs: every tag, and every branch whose history contains the file.

**Before:**
1. **Announce a freeze** to every contributor: the date, the time and the expected length. From its start: no
   pushes, no merges, and no publishing (below).
2. **Drain the queue:** every open PR is merged or explicitly parked. A parked PR is re-created after the rewrite
   from its diff (`git diff <old base>..<head>`, applied to the new master).
3. **Freeze publishing:**
   - Disable every workflow a ref update can start (`release.yml`, `pypi.yml`, `pypi-mcp.yml`, the app workflows and
     `ci.yml`) with `gh workflow disable`, and hold `wasm-publish`: its environment requires a reviewer's approval
     until the end.
   - Wait until no run is queued or in progress.
   - Rewritten tags are pushed as tag updates. Nothing may rely on GitHub skipping events when many tags are pushed
     at once.
4. **Back up:**
   - a `git clone --mirror` of GitHub;
   - `git bundle create sagebrush-pre-rewrite.bundle --all`, with its sha256 recorded.

   It's stored in two places:
   - a private bucket with no public domain and no public URL, separate from `sagebrush-releases`, after checking
     that an anonymous GET of the bundle's key is refused;
   - one more copy outside Cloudflare.

   Check that the bundle clones and that its master equals GitHub's.
5. **Delete merged branches:** branches whose tip is an ancestor of master, plus abandoned agent branches, by an
   explicit list that a maintainer approves. Fewer refs to rewrite.
6. **Inventory the commit SHAs that files use.** Search tests, scripts and fixtures for SHAs passed to git
   (`git show`, `rev-parse`, `cat-file`, and fields like `"commit"` and `"rev"`). Known so far:
   - `07b50cf5` in `web/share/test-share.mjs` and `web/cloud/share/test-share.mjs`, which print SKIP without it;
   - `test/limit-sweep/manifest.json`'s `rev` (`8a0cc5d6...`).

   Each one is mapped through the commit map in the first commit after the rewrite (below).
7. **Write the ref inventory:** every branch and tag to update, with its old OID (from the mirror) and its new OID
   (from the rewrite). A maintainer approves it.

**The rewrite**, on a fresh mirror clone (filter-repo refuses a non-fresh one):
```
git filter-repo --path cdn/sagebrush-engine.mjs --path-glob 'wasm/*.wasm' --invert-paths
```
`wasm/pins.json` doesn't match that glob and survives.

**Check before pushing:**
- **every ref in the inventory, not only master:** in a scratch repository holding both the old objects (the
  bundle) and the new ones, `git diff --name-only <old> <new>` lists only the stripped paths, and every commit's
  tree is otherwise identical;
- `git fsck --full`;
- a pinned build from the rewritten master passes (`wasm-fetch.mjs`, then `build-all.sh --no-engine`);
- the commit map (`filter-repo/commit-map`) is kept with the backup.

**Push, by a maintainer:**
- Each ref is pushed from the inventory with its lease: `git push --force-with-lease=<ref>:<old OID> origin
  <new OID>:<ref>`. One ref per lease; a lease that fails stops the run.
- After the push, every remote ref is compared with the inventory's new OID.
- **Rollback:** the same inventory pushes the old OIDs back, from the bundle, with leases on the new OIDs.
- GitHub's `refs/pull/*` can't be rewritten. GitHub keeps the old objects for them, but `git clone` doesn't fetch
  them, so clones are small. Shrinking GitHub's own storage needs a request to GitHub support, which is optional.

**After, in three stages.**

**Stage 1: still frozen.** Publishers stay disabled, and `wasm-publish`'s approval hold stays in place.
1. **The first commit on the new master** maps the inventoried SHAs (before, item 6) through the commit map. A
   maintainer pushes it with a lease.
2. **A verification-only run.** `ci.yml` has a `workflow_dispatch` input, `verify_only`. When it's set:
   - `wasm-publish` doesn't run at all: its job condition is false, so the job never starts, never waits for the
     approval, and the environment's credentials are never exposed;
   - every required test job runs;
   - a read-only job runs `wasm-pins.mjs --verify-published` against master's pins (the bytes were published before
     the rewrite, and the pins didn't change). It doesn't depend on `wasm-publish`.

   Re-enable `ci.yml` only and dispatch it on the new master with `verify_only`. It must be green, and the
   inventoried tests must have run, not SKIP.
   - CI can show this for the census row, which fetches its base commit.
   - `test-share.mjs`'s S11 always skips in CI's shallow clone, by design. Its evidence comes from a full-history run
     on the rewritten master: `ci-local` on a full clone, with S11's line in the log.
   - The approval hold stays as a second defence.
   - A planted control (section 8) shows that a `verify_only` run starts no publishing job and gets no write
     credentials. It also shows that a repair dispatch without `verify_only` still has every check of section 5:
     master only, the environment, the same-run source, and the pins.
3. **The remote refs** are compared with the ref inventory.

**Stage 2: restore publishing**, in this order:
1. **While publishers are still disabled and `wasm-publish` still held:** list every run that is queued, waiting
   or in progress, including runs waiting on an environment approval. Cancel any that the rewritten tags or branches
   started; a rewritten `v*` tag must not publish a release again. Wait until none is left.
2. Confirm again that the remote refs equal the inventory, and that the read-only check passed.
3. **Only then** remove `wasm-publish`'s approval hold and re-enable the release, PyPI and app workflows, so that
   only ordinary new events start runs from here on.
4. The next ordinary master push runs `wasm-publish`, which finds every key already present and matching.

**Stage 3: lift the freeze**, and then:
- **Every clone re-clones**, every agent's and every human's. The shared `.git` in the project is replaced, not
  fetched into: old objects mixed into new history would bring the size back. Worktrees are recreated.
- **Tags:** all of them are rewritten and keep their names. Published packages (npm `gitHead`, PyPI) keep pointing
  at old SHAs; the commit map and the backup bundle answer "which new commit is that".
- **SHAs cited elsewhere** (PR bodies, reviews, `.growth` markers' reasons, memory notes, the dashu fork's
  references, the jsdelivr diagnostic's `f8b80537`) stay valid in the backup bundle. A note in `DEVELOPMENT.md`
  gives the rewrite date and where the commit map is.

## 13. Pins on master only (Nov 28 2026)

Until now an engine pull request had to commit its pin: a first CI run printed it, a second commit carried it, and
every master merge since made it stale again. Every engine pull request in flight then needed a merge and a new pin,
and two of them conflicted in `wasm/pins.json`. From here a pull request never carries a pin, and nothing it does
depends on one.

**The pins record their source.** `wasm/pins.json` gains `"source"`: the sha256 of the git object ids of the paths
the modules are built from (`SOURCE_PATHS` in `scripts/wasm-modules.mjs`: `engine/`, its toolchain file included,
the five builders with the installer they import, and what cargo reads above `engine/`: the root `.cargo/` (its
`config.toml` or legacy `config`; cargo merges every parent's) and a root `Cargo.toml` and `Cargo.lock`, absent today
and counted as absent. `scripts/engine-cache.mjs` keys its builds by the same paths).
Less what no module is built from (`SOURCE_EXCLUDED`, Dec 12 2026): `engine/py`, the native Python module and
the pure-Python package beside it, but not its `Cargo.toml`, so a `_sagelib` edit no longer makes the pins pending.
`scripts/test-wasm-source-excluded.mjs`, in the checks job of every ci run, fails, naming the crate and file, if a
module's crate ever depends on, includes or reads an excluded path. Each engine crate's integration tests are left out
too (section 14).
`wasm/pins.json` isn't one of them, so committing it keeps the source. Any checkout can tell, with no network and no
build, which state its pins are in (`pinsState`, `node scripts/wasm-pins.mjs --state`):
- **current:** they record this commit's own source, so they are its build;
- **pending:** they record another source, or none (an engine change, on a branch or on master before its pin
  commit).

**The policy** (`wasm-artifact.mjs`, `check-fresh-wasm.mjs`, `wasm-publish.mjs`), on every event:

| the run's build against the pins | current pins | pending pins |
|---|---|---|
| equal | pinned | pinned |
| different | an error: the build isn't reproducible, or the pins were edited by hand | fresh, labelled; every reader uses this run's build and nothing records it as pinned |
| different, on a tag (a release) | an error | an error: tag the commit after its pin commit |

So a pull request and a merge queue group that change the engine run on their own build with no stale-pin failure,
and their merge conflicts never involve the pins. Tracks follow the same rule (their pins are pending while their
engine moves).

**Where the modules come from:**
- `ci.yml`: the `changes` job builds them (`wasm_build`) for every push, queue group and dispatch, as before, and also
  for a pull request whose pins are pending, even one that changes no engine file. The published modules of pending
  pins aren't its engine.
- The other workflows (`.github/actions/wasm-modules`): with current pins they fetch, as before; with pending pins
  they build the commit's own modules, labelled fresh. `release.yml`, the TestFlight build, and `app.yml`'s page on
  a run that may sign (an `app-v` tag, a dispatch with `sign`) pass `release: true` and only fetch: a commit whose pin
  is pending is refused (`wasm-fetch.mjs --release`). `check-fresh-wasm.mjs` also refuses a pending pin's build on
  a tag.
- `size-base`: a base whose pins are pending is built from its own source and measured as built, as a track's base
  already was. It is never measured with another commit's modules.
- `engine-cache.mjs` (precheck): the pins are this tree's engine exactly when they are current and the tree has no
  uncommitted change to its source.

**A pull request doesn't change `wasm/pins.json`** (`wasm-pins.mjs --pr-check`, in the `changes` job). The one
exception is pins that are current for the merge commit, which CI then checks against its own build: a pins-only pull
request: the pin's own pull request from `pins/auto` (below), or the manual path while no pins App is configured.

**Adding a module** (Dec 15 2026; the browser cloud core, `sagebrush-cloud-core.wasm`, is the first since this
section). A new name in `MODULES` has no pin until master's pin commit after its merge, and the rule above stands: the
pull request that adds it doesn't write `wasm/pins.json`. So, until that pin commit:
- **Pins that omit a module of `MODULES` are pending, always.** `readPins` (`scripts/wasm-modules.mjs`) reports the
  pins, their state and the omitted (`unpinned`) modules. Pins are current only when they record this very source
  *and* pin every module, so the exact set returns at master's pin commit, which writes every module's pin
  (`formatPins` covers all of `MODULES`). A release (`wasm-fetch.mjs --release`) therefore refuses pins that omit one.
- **The strict readers keep the exact set:** `parsePins` and `loadPins` by default. Only `readPins` accepts an omission,
  and even it refuses a name outside `MODULES` or pins without the engine's.
- **Every reader of pending pins uses this run's own build of an omitted module, or fails naming it.** None falls back
  to nothing:
  - the artifact policy labels the module's build fresh, with no pin yet, and still refuses it on a tag;
  - the module check never calls it pinned (local mode uses a labelled local build; otherwise it errors with the
    builder to run);
  - `wasm-fetch.mjs` refuses before any request (nothing is published for it);
  - the fresh-build check reports it as having no pin yet;
  - `--verify-published` checks the pins that exist and names the unpinned module;
  - size-base already reads the base's own set (`baseModules`).
- `scripts/test-wasm-new-module.mjs` holds these rules, row by row. `scripts/test-wasm-pin-commit.mjs` starts from
  master's pins without the new module, and checks that the first pin commit pins it.

**Master's pin commit** (the `wasm-pins` job, `scripts/wasm-pin-commit.mjs`). After a push to master whose pins aren't
this commit's build:
1. `wasm-modules` builds the modules, and `wasm-publish` publishes them: keys are content-addressed, so publishing a
   build that is never pinned names nothing. A build that differs from current pins is still refused.
2. `wasm-pins` checks four things, and refuses otherwise:
   - this is a push to master, and the checkout is that commit;
   - the artifact is this run's;
   - the pins don't already record this source with this build (then there is nothing to do);
   - they don't record this source with other bytes (then a person must look).
3. It writes `wasm/pins.json` for the build, with the source, and commits exactly that file on the run's commit.
4. **It sends the commit through the merge queue, never pushing master** (Nov 29 2026: a direct pin push reset every
   queued group, and threw away 76 minutes of the head group's CI). It uses one branch, `pins/auto`, written only by
   the App, and at most one open pull request from it:
   - **The open pull request already has these pins.** If it is queued or has auto-merge on, nothing is done.
     Otherwise it is queued now, as its head, so a run whose queueing failed is completed by the next run.
   - **No pull request yet, or one with an older pin.** In this order:
     - the older pin's entry is dequeued (one already in a merge group can't be, and the force-update drops it);
     - its auto-merge is turned off;
     - `pins/auto` is force-updated to the new pin commit and read back;
     - the pull request is opened, or its text updated;
     - auto-merge is turned on with `expectedHeadOid` set to the pin commit. The queue then takes exactly the commit
       checked here, once its checks pass.
   - **Any failure** fails the job, with nothing queued unchecked: two open pin pull requests, a branch that doesn't
     read back, or a refused queueing.

   Its concurrency group keeps one job at a time, and the newest pending run always runs.
5. **The pin's pull request and its queue group.**
   - On the pull request, `--pr-check` accepts the pins only while they are current for the merge commit. A pin
     whose source master has since moved past is refused there, and waits for the next push's job to replace it.
   - In the queue, `ci-paths.mjs` sees a group whose whole diff from its target branch (the group head's diff from
     its merge-base with `origin/master`, renames as a deletion and an addition) is exactly `wasm/pins.json`
     (`pin_group`). So no test runs again. Its modules are still built and checked against the pins: pins of this
     source with other bytes fail.
   - Its diff from the group's own `base_sha` is not enough. When queue entries are stacked, `base_sha` is the
     previous entry's head, and the queue merges every entry under a green head. A pin group stacked on entries whose
     own groups failed would then skip every suite, pass, and merge them all (a census failure reached master that
     way on Dec 2 2026). Stacked on unmerged entries, the pin group runs the full tier like any other group.
   - A push to master that changes only `wasm/pins.json` (`pin_commit`), as the merged pin's squash commit does, also
     runs no test again.

**The pins App.** The job acts as a GitHub App, on this repository only: Contents read and write (for `pins/auto`)
and Pull requests read and write (the pin's pull request, and its queueing). The job's token requests exactly these two
permissions. Master moves only through the merge queue, so once the first pin has landed through the queue, the App is
removed from the ruleset's bypass list. That is a maintainer's change, made with the ruleset JSON before and after.
Its client id is the repository variable `SB_PINS_APP_CLIENT_ID`. Its private key is the secret `SB_PINS_APP_KEY` of the environment
`wasm-pins`, whose deployment branches are master only, as with `wasm-publish`. Pull request and queue runs never reach
the job or the key. A maintainer creates the App and the environment.

**Without the App** (the variable unset) the job doesn't run, and everything else works: master's pins stay pending
after an engine change, every run builds the modules it reads, and a release is refused until a pins-only pull request
records the source.

**What this keeps from section 9:**
- the pin in git is the reference: every pin on master records the source it is the build of, which any checkout can
  check, and the pin commit's own run rebuilds and checks it;
- unpinned bytes never reach a release;
- only master's push publishes, and only the App, from master's push, writes a pin.

## 14. A crate's integration tests aren't part of the source (Dec 22 2026)

Every change to an engine crate's integration tests (`engine/<crate>/tests/`) used to change the source, so a pull
request that only added tests made master's pins pending. Cargo compiles those files only for `cargo test`, never into
a module.

**The rule, "wasm-source v3"** (`scripts/wasm-modules.mjs`: `SOURCE_EXCLUDED_TESTS`, beside `SOURCE_EXCLUDED`). Each
source path has an id, whose form depends on the rules and on what git has at the path:
- nothing there: `-`;
- a file, or a directory the rules exclude nothing under (`.cargo`, `cloud-core`): its git object id. An empty tree has
  one too, so it is neither absent nor a listing's hash;
- a directory the rules exclude something under (`engine`): `less-excluded:` and the sha256 of its recursive listing
  without the excluded files, even when none is excluded or none is left. So a crate's first test added, or its last
  one removed, leaves the id as it was.

Excluded means a crate's own `tests/` directory and nothing deeper: `src/tests/` is compiled with its crate and still
counts. So do `cloud-core/tests/`, examples and benches.

**One implementation.** The DEV deploy's planner (`web/cloud/auto-dev/pins.mjs`) runs this file's own `sourceOf` for a
commit with the same rule, and calls a commit with any other rule past v1 pending. Its tests compare the two readers on
explicitly empty trees.

**What keeps it true.** `scripts/test-wasm-source-excluded.mjs`, on every ci run, fails if a file that can be built into
a module reads anything in a crate's `tests/`: an include, `#[path]`, a `build.rs`, a manifest's path, a symlink or a
build script. Examples and benches may (five of `engine/group`'s do), and no other file may read those. What the test
can't resolve fails: a build script in a module's crate, unless its content is listed as reviewed (none has one), and
any string naming a `tests/`, `examples/` or `benches/` directory, however the path is put together, unless it is listed
or is the plain argument of an include that stays under the file's own directory.

The switch changes the source once: master's pins are pending from the merge to the next pin commit.
