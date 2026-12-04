#!/bin/bash
# The keys Worker's DEV Build Output (web/cloud/keys, the signer origin: sagebrush-keys-dev), for the artifact's
# keys-dev/output.  Run by build-release.sh, after the site's builds, only when the commit has web/cloud/keys, as a
# process of its own: its failure leaves no keys-dev/ and never stops the site's build (the keys Worker is fail-safe:
# README.md).
#   build-keys.sh <checkout> <sha> <site-dir> <out-dir>
# checkout: the clone at sha; site-dir: web/cloud/site there (its package.json and lockfile); out-dir: new, the
# artifact's keys-dev/.
# Built from the committed tree (git archive, never the working tree the site's build wrote into), in a directory of
# its own outside the checkout.  The keys Worker commits no lockfile: its dependencies must be exactly the site's, and
# it is installed from web/cloud/site's lockfile, without install scripts, so nothing unpinned is fetched.
set -euo pipefail
REPO=${1:?checkout}; SHA=${2:?sha}; SITE=${3:?site-dir}; OUT=${4:?out-dir}
die() { echo "FAILED (keys Worker): $*" >&2; exit 1; }
[ ! -e "$OUT" ] || die "$OUT exists"
SITE=$(cd "$SITE" && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
git -C "$REPO" archive "$SHA" web/cloud/keys | tar -x -C "$T" || die "$SHA's web/cloud/keys can't be read"
K=$T/web/cloud/keys
[ -f "$K/package.json" ] || die "web/cloud/keys has no package.json"
[ ! -e "$K/package-lock.json" ] && [ ! -e "$K/node_modules" ] || die "web/cloud/keys has a lockfile or node_modules of its own: review how it's installed"
node -e 'const r=(f)=>JSON.parse(require("fs").readFileSync(f,"utf8"));const k=r(process.argv[1]),s=r(process.argv[2]);const same=(a,b)=>JSON.stringify(a??{})===JSON.stringify(b??{});if(!same(k.dependencies,s.dependencies)||!same(k.devDependencies,s.devDependencies)||!same(k.optionalDependencies,s.optionalDependencies))process.exit(1)' "$K/package.json" "$SITE/package.json" || die "web/cloud/keys's dependencies aren't exactly web/cloud/site's (its lockfile is the site's)"
cp "$SITE/package-lock.json" "$K/package-lock.json"
(cd "$K" && npm ci --silent --ignore-scripts)
(cd "$K" && npx cf build --mode dev)
[ -f "$K/.cloudflare/output/v0/config.json" ] || die "cf build in web/cloud/keys made no Build Output"
mkdir -p "$OUT" && cp -a "$K/.cloudflare/output" "$OUT/output"
echo "keys Worker: built (sagebrush-keys-dev, ${SHA:0:12})"
