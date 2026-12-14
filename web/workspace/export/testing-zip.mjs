// The export archive's checks outside any browser, shared by the Chromium suite (test-export.mjs) and the unit rows
// (test-export-unit.mjs; not shipped): Python's zipfile reads every member and its CRC, every manifest entry's member
// is checked against its size and SHA-256, the data files' members against the workspace's own bytes (`want`: path ->
// base64), the last local member and the last central record are named, and unzip -t is asked too.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

export const SYNC = { timeout: 300_000, killSignal: "SIGKILL" };

export function inspect(file, want = {}) {
  const py = String.raw`
import base64, json, sys, zipfile, hashlib, struct
f = sys.argv[1]
want = json.load(open(sys.argv[2]))
z = zipfile.ZipFile(f)
bad = z.testzip()
infos = z.infolist()
names = [i.filename for i in infos]
m = json.loads(z.read("manifest.json"))
data = open(f, "rb").read()
locs = []
at = 0
while True:
    at = data.find(b"PK\x03\x04", at)
    if at < 0: break
    nl, xl = struct.unpack("<HH", data[at+26:at+30])
    locs.append(data[at+30:at+30+nl].decode("utf-8", "replace"))
    at += 30
mismatch = []
folders_hashless = True
for e in m["entries"]:
    n = "files/" + e["path"][1:] + ("/" if e["kind"] == "folder" else "")
    if n not in names: mismatch.append("missing member " + n); continue
    if e["kind"] == "folder":
        if "sha256" in e or "size" in e: folders_hashless = False
        continue
    b = z.read(n)
    if hashlib.sha256(b).hexdigest() != e["sha256"] or len(b) != e["size"]: mismatch.append("hash/size " + n)
workspace = {p: ("files/" + p[1:]) in names and z.read("files/" + p[1:]) == base64.b64decode(b) for p, b in want.items()}
print(json.dumps({"bad": bad, "names": names, "last_local": locs[-1] if locs else None, "last_central": names[-1], "count": len(names),
  "manifest": {k: m[k] for k in m if k != "entries"}, "entries": m["entries"], "mismatch": mismatch, "folders_hashless": folders_hashless,
  "workspace": workspace, "methods": {i.filename: i.compress_type for i in infos}}))
`;
  // (the workspace's bytes through a file: one argument is at most 128 KiB)
  const wantFile = file + ".want.json";
  writeFileSync(wantFile, JSON.stringify(want));
  const r = spawnSync("python3", ["-I", "-c", py, file, wantFile], { encoding: "utf8", maxBuffer: 1 << 28, ...SYNC });
  if (r.status !== 0) return { error: String(r.stderr ?? r.error).slice(0, 600) };
  const u = spawnSync("unzip", ["-tq", file], { encoding: "utf8", ...SYNC });
  return { ...JSON.parse(r.stdout), unzip: u.status, unzipOut: (u.stdout + u.stderr).slice(0, 300) };
}

/** A member's bytes, from the archive. */
export const member = (file, name) => spawnSync("python3", ["-I", "-c", "import sys, zipfile; sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]))", file, name], { maxBuffer: 1 << 28, ...SYNC }).stdout;
