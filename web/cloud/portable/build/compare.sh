#!/bin/bash
# Two builds of one download, byte for byte (the selfhost-artifact workflow's compare job): each directory holds a
# build's .tar.zst and its MANIFEST.json.  Writes the report to <report>; exit 0 when the two downloads are
# identical, 1 when they differ (the report lists every file whose MANIFEST entry differs, and prints each such file of
# at most 4 KiB, read out of both tarballs), 2 when an input is missing.
# A green compare means measured-identical, never "reproducible" by inference.
#   web/cloud/portable/build/compare.sh <dir a> <dir b> <report>
set -uo pipefail
a=${1:?dir a}; b=${2:?dir b}; report=${3:?report}
za=$(ls "$a"/*.tar.zst 2>/dev/null | head -1); zb=$(ls "$b"/*.tar.zst 2>/dev/null | head -1)
if [ -z "$za" ] || [ -z "$zb" ] || [ ! -f "$a/MANIFEST.json" ] || [ ! -f "$b/MANIFEST.json" ]; then
  echo "missing input: each directory needs one .tar.zst and its MANIFEST.json" | tee "$report"
  exit 2
fi
sa=$(sha256sum "$za" | cut -d' ' -f1); sb=$(sha256sum "$zb" | cut -d' ' -f1)
{ echo "a $sa $(basename "$za")"; echo "b $sb $(basename "$zb")"; } > "$report"
if [ "$sa" = "$sb" ]; then
  echo "identical downloads (measured: the two builds' tarballs have the same sha256)" >> "$report"
  cat "$report"
  exit 0
fi
echo "the downloads DIFFER; the files whose MANIFEST.json entries differ (path, a, b):" >> "$report"
python3 - "$a" "$b" "$(basename "$za" .tar.zst)" "$(basename "$zb" .tar.zst)" "$za" "$zb" >> "$report" <<'EOF'
import json, os, sys
a = json.load(open(os.path.join(sys.argv[1], "MANIFEST.json")))["files"]; b = json.load(open(os.path.join(sys.argv[2], "MANIFEST.json")))["files"]
diff = [p for p in sorted(set(a) | set(b)) if a.get(p) != b.get(p)]
for p in diff:
    print(p, json.dumps(a.get(p)), json.dumps(b.get(p)))
if not diff:
    print("(no file differs: the difference is in the packing itself, or in MANIFEST.json's own fields)")
# (a diagnostic: each differing file of at most 4 KiB in both, read out of each tarball (its members are NAME/path),
# printed; what differs inside it, read, never inferred)
import shutil, subprocess
def member(tarball, name, p):
    unz = ["zstd", "-dc", "--", tarball] if shutil.which("zstd") else ["bun", "-e", "process.stdout.write(Bun.zstdDecompressSync(await Bun.file(process.argv[1]).bytes()))", tarball]
    z = subprocess.Popen(unz, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    t = subprocess.run(["tar", "-xOf", "-", "--", f"{name}/{p}"], stdin=z.stdout, capture_output=True)
    z.stdout.close(); z.wait()
    return t.stdout if t.returncode == 0 and z.returncode == 0 else None
for p in diff:
    if not (a.get(p) and b.get(p)) or max(a[p]["size"], b[p]["size"]) > 4096:
        continue
    for side, tarball, name in (("a", sys.argv[5], sys.argv[3]), ("b", sys.argv[6], sys.argv[4])):
        print(f"--- {side}: {p}")
        got = member(tarball, name, p)
        print(got.decode("utf-8", "backslashreplace").rstrip("\n") if got is not None else f"(couldn't read {name}/{p} out of {os.path.basename(tarball)})")
EOF
cat "$report"
exit 1
