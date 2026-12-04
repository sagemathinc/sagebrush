#!/usr/bin/env bash
# The agent layer for "Claude in this browser" (design agent-in-tab-blaec d2): a read-only ext4 image, mounted in the
# guest at /opt/sb, holding sagebrush-agent (a pinned release, as published) with its dependencies for linux-arm64,
# except Anthropic's (see below), and Node.js for linux-arm64 (the guest's own `node` is a shim that downloads Node on
# first use). Reproducible: every input pinned by SHA-256, file times and owners fixed, the
# file system's UUID, hash seed and time fixed, so the same inputs give the same bytes.
#
#   web/cloud/site/agent-layer/build-agent-layer.sh OUT_DIR
# writes, in OUT_DIR: agent-layer-<sha256 prefix>.ext4 and its .sha256; its .blocks.json (S2's block manifest and
# root); THIRD-PARTY-NOTICES.txt; and agent-lock.json (a copy of the committed lockfile beside this script: the
# Anthropic packages' versions and sha512, which the agent frame pins). Needs curl, npm, tar, python3 and e2fsprogs 1.47.1 or later (mkfs.ext4 -d from
# a tarball). expected.json beside this script holds what a build must give.
set -euo pipefail
OUT=${1:?usage: build-agent-layer.sh OUT_DIR}
AGENT_VERSION=0.8.18
AGENT_URL="https://agents.sagebrush.cloud/agents/sagebrush-agent-${AGENT_VERSION}.tgz"
AGENT_SHA256_FULL=4a4b055092df1c3cafb1907473872595dc7d1c324923b0494a19c9afeace3237
NODE_VERSION=26.13.1
NODE_TAR="node-v${NODE_VERSION}-linux-arm64.tar.xz"
NODE_URL="https://nodejs.org/dist/v${NODE_VERSION}/${NODE_TAR}"
NODE_SHA256=89e1853138db51e8b82d3e98ba9c0d3f2956a28e5e55ea1b7e12d25aae92d5dd  # (nodejs.org SHASUMS256.txt for v${NODE_VERSION})
SIZE=256M
UUID=5ba9e7a0-0000-4000-8000-000000000001

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$OUT"

# the agent, exactly the published release
curl -sSfo "$work/agent.tgz" "$AGENT_URL"
got=$(sha256sum "$work/agent.tgz" | cut -d' ' -f1)
[ "$got" = "$AGENT_SHA256_FULL" ] || { echo "sagebrush-agent ${AGENT_VERSION}: sha256 $got, not the pinned one" >&2; exit 1; }

# Node.js, checked against nodejs.org's SHASUMS256.txt for that release
curl -sSfo "$work/$NODE_TAR" "$NODE_URL"
[ "$(sha256sum "$work/$NODE_TAR" | cut -d' ' -f1)" = "$NODE_SHA256" ] || { echo "$NODE_TAR: not the pinned sha256" >&2; exit 1; }

here=$(cd "$(dirname "$0")" && pwd)
root="$work/root"
mkdir -p "$root/node"
tar -xJf "$work/$NODE_TAR" -C "$root/node" --strip-components=1 "node-v${NODE_VERSION}-linux-arm64/bin/node" "node-v${NODE_VERSION}-linux-arm64/LICENSE"
# the agent's dependencies for the guest (linux, arm64, glibc): `npm ci` from the committed lockfile (agent-lock.json,
# every package pinned by its sha512, the agent's tgz included), never resolved from the registry's ranges at build time
cp "$here/package.json" "$root/package.json"
cp "$here/agent-lock.json" "$root/package-lock.json"
cp "$work/agent.tgz" "$root/agent.tgz"
( cd "$root" && npm ci --no-fund --no-audit --loglevel=error --os=linux --cpu=arm64 --libc=glibc --omit=dev --ignore-scripts )
rm -f "$root/agent.tgz"
# No Anthropic package is in this layer: the agent frame installs them in place from npm, checked against
# agent-lock.json's sha512, as root into /var/lib/sb-anthropic (which the agent's user can't write), and checks every
# installed file at each start. Here they are symlinks to where they will be; the agent runs with --preserve-symlinks,
# so their own imports (zod, the MCP SDK, ...) resolve here in /opt/sb/node_modules.
cp "$here/agent-lock.json" "$OUT/agent-lock.json"
for pkg in claude-agent-sdk claude-agent-sdk-linux-arm64 sdk; do
  rm -rf "$root/node_modules/@anthropic-ai/$pkg"
  ln -s "/var/lib/sb-anthropic/$pkg" "$root/node_modules/@anthropic-ai/$pkg"
done
rm -f "$root/package.json" "$root/package-lock.json"

# THIRD-PARTY-NOTICES.txt (in the image at /opt/sb, and beside it): Node.js's license, then every package in
# node_modules (name, version, its license field, and its license file(s) verbatim), in name order. A package that
# ships no license file takes its supplement from license-supplements/ (the upstream text, pinned by sha256 below);
# one with neither fails the build.
python3 - "$root" "$here/license-supplements" > "$work/notices.txt" <<'PY'
import hashlib, json, os, sys
root, supp = sys.argv[1], sys.argv[2]
SUPPLEMENTS = {
    # standardwebhooks 1.3.0: its package says MIT and ships no license file; the text is its repository's LICENSE at
    # the release's commit (daee8284cfe9d4e435ec16e3e68a8f30084d6aaf), which is Apache-2.0
    "standardwebhooks-1.3.0": "c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4",
}
missing = []
out = ["Third-party notices for the Sagebrush agent layer.", "", "=== Node.js (node, linux-arm64) ===", open(os.path.join(root, "node", "LICENSE"), encoding="utf-8").read()]
pkgs = []
for dp, dns, fns in os.walk(os.path.join(root, "node_modules"), followlinks=False):
    dns.sort()
    if "package.json" in fns and os.path.basename(os.path.dirname(dp)) in ("node_modules",) or ("package.json" in fns and os.path.basename(os.path.dirname(os.path.dirname(dp))) == "node_modules" and os.path.basename(os.path.dirname(dp)).startswith("@")):
        try: j = json.load(open(os.path.join(dp, "package.json"), encoding="utf-8"))
        except Exception: continue
        if "name" not in j or "version" not in j: continue
        pkgs.append((j["name"], j["version"], j.get("license") if isinstance(j.get("license"), str) else json.dumps(j.get("license") or j.get("licenses")), dp))
for name, ver, lic, dp in sorted(set(pkgs)):
    out.append(f"=== {name} {ver} (license: {lic}) ===")
    files = sorted(f for f in os.listdir(dp) if f.upper().startswith(("LICENSE", "LICENCE", "COPYING", "NOTICE")))
    for f in files:
        try: out.append(open(os.path.join(dp, f), encoding="utf-8", errors="replace").read())
        except IsADirectoryError: pass
    if not files:
        key = f"{name.replace('/', '__')}-{ver}"
        path = os.path.join(supp, key + ".LICENSE")
        if key not in SUPPLEMENTS or not os.path.exists(path): missing.append(f"{name} {ver}"); continue
        data = open(path, "rb").read()
        if hashlib.sha256(data).hexdigest() != SUPPLEMENTS[key]: missing.append(f"{name} {ver} (supplement's sha256)"); continue
        out.append(f"(no license file in the package; this is the upstream text, license-supplements/{key}.LICENSE)")
        out.append(data.decode("utf-8"))
    out.append("")
if missing:
    print("no license text for: " + ", ".join(missing), file=sys.stderr)
    sys.exit(1)
print("\n".join(out))
PY
cp "$work/notices.txt" "$root/THIRD-PARTY-NOTICES.txt"
rm -rf "$root/node_modules/.package-lock.json"
( cd "$root" && find . -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum | sed 's/-$/(the tree)/' )

# a tarball in name order with fixed times and owners (mkfs.ext4 -d reads a directory in the host's own readdir order,
# which differs from one build directory to the next), then the image from it, with a fixed UUID, hash seed and time (E2FSPROGS_FAKE_TIME=1: 0 reads as unset)
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --format=gnu -C "$root" -cf "$work/root.tar" .
img="$work/agent-layer.ext4"
E2FSPROGS_FAKE_TIME=1 mkfs.ext4 -q -d "$work/root.tar" -L sbagent -U "$UUID" -E "hash_seed=$UUID,root_owner=0:0" -O ^has_journal -m 0 -T default "$img" "$SIZE"
sum=$(sha256sum "$img" | cut -d' ' -f1)
mv "$img" "$OUT/agent-layer-${sum:0:16}.ext4"
echo "$sum  agent-layer-${sum:0:16}.ext4" > "$OUT/agent-layer-${sum:0:16}.ext4.sha256"
cp "$work/notices.txt" "$OUT/THIRD-PARTY-NOTICES.txt"
cat "$OUT/agent-layer-${sum:0:16}.ext4.sha256"

# S2: the image's block manifest (sha256 of each 256 KiB block, in order) and its root (sha256 of the list's text),
# which the agent frame's bundle pins; every block is checked when fetched and when read back from IndexedDB
python3 - "$OUT/agent-layer-${sum:0:16}.ext4" "$OUT/agent-layer-${sum:0:16}.blocks.json" <<'PY'
import hashlib, json, sys
img, out = sys.argv[1], sys.argv[2]
B = 256 * 1024
blocks = []
with open(img, "rb") as f:
    while True:
        b = f.read(B)
        if not b: break
        blocks.append(hashlib.sha256(b).hexdigest())
text = "\n".join(blocks) + "\n"
json.dump({"blockSize": B, "size": len(blocks) * B, "root": hashlib.sha256(text.encode()).hexdigest(), "blocks": blocks}, open(out, "w"))
print("blocks:", len(blocks), "root:", hashlib.sha256(text.encode()).hexdigest())
PY
