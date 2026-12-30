#!/bin/bash
# The release artifact, built once, in a job that holds no secret (plan-auto-dev-deploy r2 §2-3; r3: prebuilt).  Since the
# hosted service moved into sagebrush: one checkout, the commit to deploy, built as it is (no overlay, no extras).
#   build-release.sh <checkout> <out-dir> <run-id>
# checkout: a FULL clone of sagebrush (build-cli's source links and the release n need its history), checked out clean
# at the commit to deploy, M; out-dir: new, the artifact's root.  (A pull request's selfhost build gets its own commit's
# n the same way, from its first-parent line through master; it is never deployed.)
# The artifact (web/cloud/deploy/artifact.mjs): dev/output and prod/output (cf build's Build Output for each mode),
# files-prod/output (the files Worker's, for PROD), pay-prod/output (the payments Worker's, for PROD, when the commit has it), engine/<id>/ (the engine), RELEASE.json, STAMP.json, MANIFEST.json.
# Its one change to cf build's output: `domains` removed from dev/'s worker.config.json (stripDomains), recorded with
# both hashes.  When the commit has web/cloud/keys, also keys-dev/output (the keys Worker's DEV Build Output,
# build-keys.sh), with its own domains removed the same way (stripKeysDomains); its build failing never fails this one
# (the keys Worker is fail-safe).  The site serves what the build makes: KaTeX from node_modules and the icons from web/icons (web/build.ts),
# and nothing under /atlas or /demo.
set -euo pipefail
REPO=${1:?checkout}; OUT=${2:?out-dir}; RUN_ID=${3:?run-id}
die() { echo "FAILED: $*" >&2; exit 1; }
REPO=$(cd "$REPO" && pwd)
[ ! -e "$OUT" ] || die "$OUT exists"
cd "$REPO"
SHA=$(git rev-parse HEAD)
[ "$(git rev-parse --is-shallow-repository)" = false ] || die "the clone is shallow"
[ -z "$(git status --porcelain)" ] || die "the checkout isn't clean"
[ ! -e node_modules ] || die "node_modules exists in a fresh checkout"
echo "commit $SHA"

# --- the release (force-reload r7.2 §1): M's n, from master's first-parent line (release-id.mjs derive: fails closed on
# a shallow clone or a commit that isn't on master after the move)
SB_RELEASE=$(node web/cloud/deploy/release-id.mjs derive . "$SHA") || die "no release n for $SHA"
[[ "$SB_RELEASE" =~ ^[1-9][0-9]{0,9}$ ]] || die "bad release n: $SB_RELEASE"
export SB_RELEASE SB_CORE=$SHA
echo "release n $SB_RELEASE"
# (version.json's `built`: the commit's committer time, not the clock, so two builds of one commit write the same
# bytes; web/build.ts takes it from SOURCE_DATE_EPOCH, and uses the clock before it does)
SOURCE_DATE_EPOCH=$(git log -1 --format=%ct "$SHA")
[[ "$SOURCE_DATE_EPOCH" =~ ^[0-9]{1,12}$ ]] || die "bad committer time for $SHA: $SOURCE_DATE_EPOCH"
export SOURCE_DATE_EPOCH

# --- the WebAssembly modules, by wasm/pins.json: each exactly its pin, by length and sha256, and the pins this
# commit's own build (--release), or nothing is built (web/cloud/deploy/core-wasm.mjs)
node web/cloud/deploy/core-wasm.mjs . --release || die "the wasm modules aren't this commit's own build"

# --- the build, on the clean tree
pnpm install --frozen-lockfile
[ ! -L node_modules ] || die "node_modules is a symlink"
pnpm run build
[ -z "$(git status --porcelain --untracked-files=no)" ] || die "the tree isn't clean before build-cli"
node scripts/build-cli.mjs
grep -q "__SAGEBRUSH_COMMIT__ = \"$SHA\"" build/cli/catalog.gen.js || die "build-cli didn't embed $SHA (source links)"
status_before=$(git status --porcelain --untracked-files=no)

# --- where each site's Agents page has a computer get the host program (web/workspace/hostlink/install-line.ts): a
# channel of the published releases, only for a site named here, since this one build serves DEV and is then promoted.
# DEV has the dev channel, production the stable one, never the other way round. No entry, no line to copy. A build isn't
# deployed to a site before that site's channel answers at <folder>/manifest.json: the line would fail
export SAGEBRUSH_HOST_RELEASE="dev.sagebrush.space=https://get.sagebrush.space/host/dev,sagebrush.space=https://get.sagebrush.space/host/stable"

# --- the site build: core's (web/build.ts, its CSP), then the hosted site's copy of what it generated
bun web/build.ts
bun web/csp.ts
node web/cloud/prepare-site.mjs
# (never a test build, with the browser tests' seams in it: version.json's testHooks, refuse-test-build.mjs; the
#  built site and the hosted site's copy of it, which is what the Build Outputs serve)
node web/cloud/deploy/refuse-test-build.mjs web/dist web/cloud/site/public || die "the site is refused (a test build, or no version.json): never released"
# (every file the service worker precaches is in the site's public files: else its install fails and the math has no
#  stylesheet, as DEV's katex/ and icons/ 404s on Dec 5 showed only after the deploy)
node web/site-shell.mjs web/cloud/site/public/sw.js web/cloud/site/public || die "the site lacks files the service worker precaches"
for p in atlas demo; do [ ! -e "web/cloud/site/public/$p" ] || die "the site would serve /$p/ (it serves neither the atlas nor the demos)"; done
# (and the page has each entry of that setting, as it was given)
for e in ${SAGEBRUSH_HOST_RELEASE//,/ }; do grep -rqF --include='*.js' "\"$e\"" web/cloud/site/public/agents || die "the built Agents page lacks the host program's address, $e"; done
# --- the Worker's served release, appended to the generated build-id.ts (web/build.ts writes it on every build, and
# cf build consumes it): exactly one BUILD and no RELEASE before; the fixed serialization appended; read back, exactly
# one RELEASE, equal to the pair (a reviewer's construction, census r3 §5)
BID=web/cloud/site/src/build-id.ts
[ -f "$BID" ] || die "web/build.ts wrote no $BID"
node web/cloud/deploy/release-id.mjs append "$BID" "$SB_RELEASE" "$SHA" || die "the served release can't be appended to $BID"
node web/cloud/deploy/release-id.mjs verify "$BID" "$SB_RELEASE" "$SHA" || die "$BID's served release, read back, isn't the one appended"
(cd web/cloud/site && npm ci --silent)
(cd web/cloud/files && npm ci --silent)
# (and the Workers that only the site can reach, prod-settings.mjs WORKERS, `inner`: each when this commit has its folder)
INNER=$(node -e 'import("./web/cloud/deploy/prod-settings.mjs").then((m) => console.log(m.WORKERS.filter((w) => w.inner && require("fs").existsSync(w.dir)).map((w) => `${w.dir}:${w.out}`).join(" ")))') || die "the list of Workers can't be read"
[ "$(git status --porcelain --untracked-files=no)" = "$status_before" ] || die "the build changed tracked files: $(git status --porcelain --untracked-files=no | head -5)"
# --- the registry the Worker bundles (force-reload: the sync server refuses a release it doesn't list): the frozen
# n1..n63 then every master commit from the anchor to M, so each release a deploy ever served stays registered.  The one
# tracked file the build rewrites, after the clean-tree check, from the commit's own history; read back for M's own pair.
# (pruned below the compat floor C that DEV serves now, read with no credential and failing closed; the same artifact
#  promoted to PROD keeps everything from DEV's C, which is never below PROD's)
C=$(node -e 'import("./web/cloud/deploy/gates.mjs").then(async (g) => { const f = await g.readFloors("https://dev.sagebrush.space"); if (!f.ok) { console.error(f.reason); process.exit(1); } console.log(f.floors.compat); })') || die "DEV's compat floor can't be read"
[[ "$C" =~ ^[0-9]+$ ]] || die "bad compat floor: $C"
node web/cloud/deploy/release-id.mjs registry . "$SHA" web/cloud/sync/releases.json "$C" || die "the release registry can't be written"
# (the registry is the Worker's: no file a browser downloads carries it)
# (an entry in the registry's own spelling, which nothing else writes: the client's RELEASE is compact)
! grep -rqF "{\"n\": $SB_RELEASE, \"core\": \"$SHA\"}" web/cloud/site/public || die "a public file carries the release registry"
grep -qxF "  {\"n\": $SB_RELEASE, \"core\": \"$SHA\"}" web/cloud/sync/releases.json || die "the registry doesn't list n$SB_RELEASE as $SHA"
E=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("web/dist/engine/latest.json","utf8")).id)')
[[ "$E" =~ ^[0-9a-f]{20}$ ]] && [ -f "web/dist/engine/$E/manifest.json" ] || die "no manifest for engine $E"
echo "built: engine $E"

# --- cf build, once per mode (no credential in this job: if cf build needs one, this fails, and that's the answer)
mkdir -p "$OUT"
# (the served release, as a file of the artifact: the MANIFEST covers it, and the deploy's compat gate reads n from it,
# never from another checkout)
printf '{"n":%s,"core":"%s"}\n' "$SB_RELEASE" "$SB_CORE" > "$OUT/RELEASE.json"
# (the compat floor the bundled registry was pruned at: a PROD promotion refuses it above PROD's own C, prod.mjs)
printf '{"compat":%s}\n' "$C" > "$OUT/FLOOR.json"
# (the stamp this Worker answers at /api/version, core's web/version.ts: its core and n, and BUILD from the same
# build-id.ts as its time; the deploy's checks compare the served stamp with it exactly, dev-state.mjs)
node -e 'const t=require("fs").readFileSync(process.argv[1],"utf8");const m=[...t.matchAll(/^export const BUILD = "([0-9a-z]{1,12})";$/gm)];if(m.length!==1)process.exit(1);const ms=parseInt(m[0][1],36);if(!Number.isSafeInteger(ms)||ms<=0)process.exit(1);process.stdout.write(JSON.stringify({core:process.argv[2],n:Number(process.argv[3]),built:new Date(ms).toISOString()})+"\n")' "$BID" "$SHA" "$SB_RELEASE" > "$OUT/STAMP.json" || die "$BID has no single BUILD for the stamp"
cfbuild() { # <web-dir> <mode-args...> -> its .cloudflare/output
  local dir=$1; shift
  rm -rf "$dir/.cloudflare"
  (cd "$dir" && npx cf build "$@")
  [ -f "$dir/.cloudflare/output/v0/config.json" ] || die "cf build in $dir made no Build Output"
}
cfbuild web/cloud/site --mode dev
mkdir -p "$OUT/dev" && cp -a web/cloud/site/.cloudflare/output "$OUT/dev/output"
cfbuild web/cloud/site
mkdir -p "$OUT/prod" && cp -a web/cloud/site/.cloudflare/output "$OUT/prod/output"
cfbuild web/cloud/files
mkdir -p "$OUT/files-prod" && cp -a web/cloud/files/.cloudflare/output "$OUT/files-prod/output"
# (each in a process of its own and bounded, as the keys Worker below: a failure is recorded, MANIFEST's inner, and the
# site's artifact goes on; DEV's site is deployed without it, and PROD refuses the release)
INNER_STATES=""
for w in $INNER; do
  d=${w%%:*}; n=${d##*/}
  if timeout 900 bash web/cloud/deploy/build-inner.sh "$d" "$OUT/$n-dev" "$OUT/${w#*:}"; then s=built
  else rm -rf "${OUT:?}/$n-dev" "${OUT:?}/${w#*:}"; s=failed; echo "$d: its build failed; the site's artifact goes on without it" >&2; fi
  INNER_STATES="$INNER_STATES${INNER_STATES:+,}$n=$s"
done
mkdir -p "$OUT/engine" && cp -a "web/dist/engine/$E" "$OUT/engine/$E"

# --- the keys Worker (DEV only), when the commit has web/cloud/keys: after the site's builds, in a process of its own
# and bounded, so its failure is recorded (MANIFEST's keys: "build failed", no keys-dev/) and the site's artifact goes on
# exactly as without it; the deploy's keys job reports it, after the site's deploy
if [ "$(git ls-tree -d --name-only "$SHA" web/cloud/keys)" = web/cloud/keys ]; then
  if timeout 900 bash web/cloud/deploy/build-keys.sh . "$SHA" web/cloud/site "$OUT/keys-dev"; then KEYS=built
  else rm -rf "$OUT/keys-dev"; KEYS="build failed"; echo "keys Worker: its build failed; the artifact has no keys-dev/, and the site's goes on without it" >&2; fi
else
  KEYS=absent; echo "keys Worker: not in this commit"
fi
chmod -R a-x+X "$OUT"

# --- the transforms (the site's, and the keys Worker's when it was built), then the MANIFEST
node web/cloud/deploy/make-artifact.mjs "$OUT" "$SHA" "$SHA" "$E" "$RUN_ID" "$KEYS" "$INNER_STATES"
echo "artifact: $(du -sh "$OUT" | cut -f1), engine $E"
