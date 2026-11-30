#!/bin/bash
# The release artifact, built once, in a job that holds no secret (plan-auto-dev-deploy r2 §2-3; r3: prebuilt).
# Ported from cloud-deploy-v3r3.sh's build (its overlay check, extras checks and site build, line for line where
# they apply), for a fresh CI checkout instead of a worktree:
#   build-release.sh <cloud-dir> <core-dir> <extras-dir> <out-dir> <run-id>
# cloud-dir: this repository at the commit to deploy (main's head M); core-dir: a FULL clone of public sagebrush,
# checked out at M's core.lock (build-cli's source links need its history); extras-dir: the extras snapshot
# (LIST, SHA256SUMS, files/), checked here against its pinned sums; out-dir: new, the artifact's root.
# The artifact (web/cloud/deploy/artifact.mjs): dev/output and prod/output (cf build's Build Output for each mode),
# files-prod/output (the files Worker's, for PROD), engine/<id>/ (the engine), MANIFEST.json.  Its one change to cf build's output:
# `domains` removed from dev/'s worker.config.json (stripDomains), recorded with both hashes.
set -euo pipefail
CLOUD=${1:?cloud-dir}; CORE=${2:?core-dir}; EXTRAS=${3:?extras-dir}; OUT=${4:?out-dir}; RUN_ID=${5:?run-id}
EXTRAS_SUMS_SHA=e3659ce0e603fcb12fd063b1d314ff38d841e1080013b4ba988ece31bf0536fc
DIRS=(site files sync lti fund)
die() { echo "FAILED: $*" >&2; exit 1; }
CLOUD=$(cd "$CLOUD" && pwd); CORE=$(cd "$CORE" && pwd); EXTRAS=$(cd "$EXTRAS" && pwd)
[ ! -e "$OUT" ] || die "$OUT exists"
CLOUD_SHA=$(git -C "$CLOUD" rev-parse HEAD)
CORE_SHA=$(git -C "$CLOUD" show "$CLOUD_SHA:core.lock" | tr -d '[:space:]')
[[ "$CORE_SHA" =~ ^[0-9a-f]{40}$ ]] || die "bad core.lock in $CLOUD_SHA: $CORE_SHA"
[ "$(git -C "$CORE" rev-parse HEAD)" = "$CORE_SHA" ] || die "core isn't checked out at core.lock $CORE_SHA"
[ "$(git -C "$CORE" rev-parse --is-shallow-repository)" = false ] || die "the core clone is shallow"
[ -z "$(git -C "$CORE" status --porcelain)" ] || die "the core checkout isn't clean"
[ ! -e "$CORE/node_modules" ] || die "node_modules exists in a fresh core checkout"
echo "cloud $CLOUD_SHA, core $CORE_SHA"

# --- the release (force-reload r7.2 §1; cloud PR A census r3 §5): core.lock's n in the registry, the cloud commit's
# web/cloud/sync/releases.json, which must be well formed and list that core EXACTLY once, with n >= 1
REG_FILE=$(mktemp)
git -C "$CLOUD" show "$CLOUD_SHA:web/cloud/sync/releases.json" > "$REG_FILE" || die "the cloud commit has no web/cloud/sync/releases.json"
SB_RELEASE=$(node "$CLOUD/scripts/deploy/release-id.mjs" select "$REG_FILE" "$CORE_SHA") || die "no release for core.lock $CORE_SHA (web/cloud/sync/releases.json)"
rm -f "$REG_FILE"
[[ "$SB_RELEASE" =~ ^[1-9][0-9]{0,9}$ ]] || die "bad release n: $SB_RELEASE"
SB_CORE=$CORE_SHA
export SB_RELEASE SB_CORE
echo "release n $SB_RELEASE, core $SB_CORE"
# (version.json's `built`: the cloud commit's committer time, not the clock, so two builds of one commit write the same
# bytes; core's web/build.ts takes it from SOURCE_DATE_EPOCH, and uses the clock before it does)
SOURCE_DATE_EPOCH=$(git -C "$CLOUD" log -1 --format=%ct "$CLOUD_SHA")
[[ "$SOURCE_DATE_EPOCH" =~ ^[0-9]{1,12}$ ]] || die "bad committer time for $CLOUD_SHA: $SOURCE_DATE_EPOCH"
export SOURCE_DATE_EPOCH

# --- the extras snapshot, against its pinned sums (v3r3, DEPLOY-CLOUD-4)
[ "$(sha256sum "$EXTRAS/SHA256SUMS" | cut -d' ' -f1)" = "$EXTRAS_SUMS_SHA" ] || die "$EXTRAS/SHA256SUMS isn't the pinned one"
sums_paths=$(sed -E 's/^[0-9a-f]{64}  //' "$EXTRAS/SHA256SUMS")
[ "$(grep -cvE '^[0-9a-f]{64}  ' "$EXTRAS/SHA256SUMS" || true)" = 0 ] || die "SHA256SUMS has a line that isn't <sha256>  <path>"
[ "$sums_paths" = "$(cat "$EXTRAS/LIST")" ] || die "extras LIST isn't exactly the paths in the pinned SHA256SUMS"
[ -n "$sums_paths" ] || die "the extras list is empty"
unsafe=$(printf '%s\n' "$sums_paths" | grep -nE '^$|^/|(^|/)\.\.?(/|$)|//|\\|[[:cntrl:]]' || true)
[ -z "$unsafe" ] || die "unsafe extras paths: $(echo "$unsafe" | head -3)"
[ -z "$(printf '%s\n' "$sums_paths" | sort | uniq -d)" ] || die "duplicate extras paths"
(cd "$EXTRAS/files" && sha256sum -c --quiet --strict ../SHA256SUMS) || die "the extras snapshot doesn't match its sums"
[ "$(cd "$EXTRAS/files" && find . -type f | sed 's|^\./||' | sort)" = "$(printf '%s\n' "$sums_paths" | sort)" ] || die "the extras snapshot has files its sums don't list"
[ -z "$(cd "$EXTRAS/files" && find . ! -type f ! -type d)" ] || die "the extras snapshot has something that isn't a file or a directory"

# --- core's WebAssembly modules, by its own wasm/pins.json (a core that pins them doesn't commit them): each must be
# exactly its pin, by length and sha256, and the pins this core's own build (--release), or nothing is built
# (scripts/core-wasm.mjs)
node "$CLOUD/scripts/core-wasm.mjs" "$CORE" --release || die "core's wasm modules aren't this core's own build"

# --- the core's own build, on the clean tree
cd "$CORE"
pnpm install --frozen-lockfile
[ ! -L node_modules ] || die "node_modules is a symlink"
pnpm run build
[ -z "$(git status --porcelain --untracked-files=no)" ] || die "the tree isn't clean before build-cli"
node scripts/build-cli.mjs
grep -q "__SAGEBRUSH_COMMIT__ = \"$CORE_SHA\"" build/cli/catalog.gen.js || die "build-cli didn't embed core $CORE_SHA (source links)"

# --- the overlay: each cloud directory replaces core's, then every file is checked against the cloud commit
present=()
for d in "${DIRS[@]}"; do
  [ "$(git -C "$CLOUD" ls-tree -d --name-only "$CLOUD_SHA" "web/$d")" = "web/$d" ] || die "the cloud commit has no web/$d tree"
  present+=("web/$d")
done
for d in "${DIRS[@]}"; do rm -rf "web/$d"; done
git -C "$CLOUD" archive "$CLOUD_SHA" "${present[@]}" | tar -x -C "$CORE" || die "overlay"
check_overlay() {
  local want got
  want=$(git -C "$CLOUD" ls-tree -r "$CLOUD_SHA" -- "${present[@]}" | awk '$1 != "100644" && $1 != "100755" {print "mode " $1 " " $4}')
  [ -z "$want" ] || { echo "$want"; return 1; }
  want=$(git -C "$CLOUD" ls-tree -r "$CLOUD_SHA" -- "${present[@]}" | awk '{print $3 " " $4}' | sort -k2)
  got=$(git -C "$CLOUD" ls-tree -r --name-only "$CLOUD_SHA" -- "${present[@]}" | git hash-object --stdin-paths | paste -d' ' - <(git -C "$CLOUD" ls-tree -r --name-only "$CLOUD_SHA" -- "${present[@]}") | sort -k2)
  [ "$want" = "$got" ] || { diff <(echo "$want") <(echo "$got") | head -10; return 1; }
}
check_overlay || die "overlaid files don't match cloud $CLOUD_SHA"
n_tree=$(git -C "$CLOUD" ls-tree -r --name-only "$CLOUD_SHA" -- "${present[@]}" | wc -l)
n_disk=$(find "${present[@]}" -type f | wc -l)
[ "$n_tree" = "$n_disk" ] || die "overlay: $n_disk files on disk, $n_tree in the cloud commit"
status_before=$(git status --porcelain --untracked-files=no)
echo "overlay: ${present[*]}, $n_tree files, as in cloud ${CLOUD_SHA:0:12}"

# --- the site build
[ ! -e web/dist/atlas/data ] || die "web/dist/atlas/data exists before the extras"
mkdir -p web/dist/atlas && cp -R --no-preserve=mode "$EXTRAS/files/atlas/data" web/dist/atlas/data
LOG=$(mktemp)
bun web/build.ts 2>&1 | tee "$LOG"
! grep -q 'atlas/data is missing' "$LOG" || die "web/build.ts didn't see the atlas data"
grep -v '^atlas/data/' "$EXTRAS/LIST" | while IFS= read -r f; do
  if [ -e "web/cloud/site/public/$f" ]; then cmp -s "$EXTRAS/files/$f" "web/cloud/site/public/$f" || die "the build now makes $f, differently from the snapshot"
  else mkdir -p "web/cloud/site/public/$(dirname "$f")" && cp --no-preserve=mode "$EXTRAS/files/$f" "web/cloud/site/public/$f"; fi
done
bun web/csp.ts
# --- the Worker's served release, appended to the generated build-id.ts (web/build.ts writes it on every build, and
# cf build consumes it): exactly one BUILD and no RELEASE before; the fixed serialization appended; read back, exactly
# one RELEASE, equal to the pair (a reviewer's construction, census r3 §5)
BID=web/cloud/site/src/build-id.ts
[ -f "$BID" ] || die "web/build.ts wrote no $BID"
node "$CLOUD/scripts/deploy/release-id.mjs" append "$BID" "$SB_RELEASE" "$SB_CORE" || die "the served release can't be appended to $BID"
node "$CLOUD/scripts/deploy/release-id.mjs" verify "$BID" "$SB_RELEASE" "$SB_CORE" || die "$BID's served release, read back, isn't the one appended"
(cd web/cloud/site/public && sha256sum -c --quiet --strict "$EXTRAS/SHA256SUMS") || die "the site's extras don't match the snapshot"
(cd web/cloud/site && npm ci --silent)
(cd web/cloud/files && npm ci --silent)
[ "$(git status --porcelain --untracked-files=no)" = "$status_before" ] || die "the build changed tracked files: $(git status --porcelain --untracked-files=no | head -5)"
check_overlay || die "the build changed overlaid files"
E=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("web/dist/engine/latest.json","utf8")).id)')
[[ "$E" =~ ^[0-9a-f]{20}$ ]] && [ -f "web/dist/engine/$E/manifest.json" ] || die "no manifest for engine $E"
echo "built: engine $E"

# --- cf build, once per mode (no credential in this job: if cf build needs one, this fails, and that's the answer)
mkdir -p "$OUT"
# (the served release, as a file of the artifact: the MANIFEST covers it, and the deploy's compat gate reads n from it,
# never from another checkout)
printf '{"n":%s,"core":"%s"}\n' "$SB_RELEASE" "$SB_CORE" > "$OUT/RELEASE.json"
# (the stamp this Worker answers at /api/version, core's web/version.ts: its core and n, and BUILD from the same
# build-id.ts as its time; the deploy's checks compare the served stamp with it exactly, dev-state.mjs)
node -e 'const t=require("fs").readFileSync(process.argv[1],"utf8");const m=[...t.matchAll(/^export const BUILD = "([0-9a-z]{1,12})";$/gm)];if(m.length!==1)process.exit(1);const ms=parseInt(m[0][1],36);if(!Number.isSafeInteger(ms)||ms<=0)process.exit(1);process.stdout.write(JSON.stringify({core:process.argv[2],n:Number(process.argv[3]),built:new Date(ms).toISOString()})+"\n")' "$BID" "$SB_CORE" "$SB_RELEASE" > "$OUT/STAMP.json" || die "$BID has no single BUILD for the stamp"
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
mkdir -p "$OUT/engine" && cp -a "web/dist/engine/$E" "$OUT/engine/$E"
chmod -R a-x+X "$OUT"

# --- the one transform, then the MANIFEST
node "$CLOUD/scripts/deploy/make-artifact.mjs" "$OUT" "$CLOUD_SHA" "$CORE_SHA" "$E" "$RUN_ID"
echo "artifact: $(du -sh "$OUT" | cut -f1), engine $E"
