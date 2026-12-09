#!/bin/bash
# The compare job's controls (web/cloud/portable/build/compare.sh): two identical builds pass (exit 0, "identical"); two that
# differ fail (exit 1) and the report names the differing file, printing a small one read out of both tarballs;
# a missing input fails (exit 2).
#   web/cloud/portable/test/compare-controls.sh
set -uo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
fails=0 n=0
check() { n=$((n+1)); if eval "$1"; then :; else fails=$((fails+1)); echo "FAIL $2"; fi; }
mk() {
  mkdir -p "$t/$1"
  printf '%s' "$2" > "$t/$1/sagebrush-server-n1-linux-x64.tar.zst"
  printf '{"files":{"bin/sagebrush-server":{"sha256":"%s","size":1},"share/site/a.txt":{"sha256":"aa","size":1}}}' "$3" > "$t/$1/MANIFEST.json"
}
mk a "same bytes" s1; mk b "same bytes" s1
"$here/build/compare.sh" "$t/a" "$t/b" "$t/r1" > /dev/null; c=$?
check '[ $c = 0 ] && grep -q "^identical downloads" "$t/r1"' "identical builds pass with \"identical\" ($c)"
mk c "other bytes" s2
"$here/build/compare.sh" "$t/a" "$t/c" "$t/r2" > /dev/null; c=$?
check '[ $c = 1 ] && grep -q "DIFFER" "$t/r2" && grep -q "^bin/sagebrush-server " "$t/r2" && ! grep -q "share/site/a.txt" "$t/r2"' "different builds fail, naming exactly the differing file ($c)"
# (a small differing file is printed, read out of both tarballs; one over 4 KiB isn't.  CI-shaped: each directory holds
# only the tarball and MANIFEST.json, as the compare job gets them)
mkd() {
  local src="$t/src-$1/sagebrush-server-n1-linux-x64/share"
  mkdir -p "$src" "$t/$1"
  printf '{"built": "%s"}' "$2" > "$src/v.json"
  head -c 5000 /dev/zero > "$src/big"
  printf '%s' "$2" >> "$src/big"
  tar --format=posix -C "$t/src-$1" -cf "$t/$1.tar" sagebrush-server-n1-linux-x64
  if command -v zstd > /dev/null; then zstd -q -f "$t/$1.tar" -o "$t/$1/sagebrush-server-n1-linux-x64.tar.zst"
  else bun -e 'await Bun.write(process.argv[2], Bun.zstdCompressSync(await Bun.file(process.argv[1]).bytes()))' "$t/$1.tar" "$t/$1/sagebrush-server-n1-linux-x64.tar.zst"; fi
  printf '{"files":{"share/v.json":{"sha256":"%s","size":16},"share/big":{"sha256":"%s","size":5002}}}' "$2" "$2" > "$t/$1/MANIFEST.json"
}
mkd d T1; mkd e T2
check '[ ! -e "$t/d/sagebrush-server-n1-linux-x64" ] && [ "$(ls "$t/d" | wc -l)" = 2 ]' "the control's inputs are CI-shaped: a tarball and MANIFEST.json, no extracted tree"
"$here/build/compare.sh" "$t/d" "$t/e" "$t/r4" > /dev/null; c=$?
check '[ $c = 1 ] && grep -q "^--- a: share/v.json$" "$t/r4" && grep -q "^{\"built\": \"T1\"}$" "$t/r4" && grep -q "^--- b: share/v.json$" "$t/r4" && grep -q "^{\"built\": \"T2\"}$" "$t/r4" && ! grep -q "^--- a: share/big" "$t/r4"' "a small differing file is printed, read out of both tarballs; a big one isn't ($c)"
mkdir -p "$t/empty"
"$here/build/compare.sh" "$t/a" "$t/empty" "$t/r3" > /dev/null; c=$?
check '[ $c = 2 ]' "a missing input fails ($c)"
echo "$((n-fails))/$n checks passed"
exit $fails
