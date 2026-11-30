// The release artifact (plan-auto-dev-deploy r2 §2-3): made by the unprivileged build job, checked by the deploy
// job (and by v3r4 for PROD) before anything in it is used.  Data only: no file in it is ever executed.
//   makeManifest(root, { cloud, core, engine, runId }) -> MANIFEST object (written by the build job)
//   verifyArtifact(root, { cloud, core, runId }) -> MANIFEST (throws on any mismatch)
// Layout under root: dev/ and prod/ (cf build's Build Output for each mode, .cloudflare/output), files-prod/ (the
// files Worker's, PROD only), engine/<id>/ (the engine web/build.ts made), RELEASE.json (the served release, the compat
// gate's input), and MANIFEST.json, which lists every
// other file with its size and sha256.  Every path is relative, under one of those roots, a regular file, with no
// symlink, no "." or ".." part, no control character, and no executable bit.
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

export const ROOTS = ["dev", "prod", "files-prod", "engine"];
/** The artifact's own metadata files, at its top level (data only, listed in the MANIFEST like every other file):
 * RELEASE.json, the served release {n, core} build-release.sh writes, which the deploy's compat gate reads; STAMP.json,
 * the stamp {core, n, built} that release's Worker answers at /api/version, which the deploy's checks compare;
 * FLOOR.json, the compat floor {compat} its bundled release registry was pruned at, which a PROD promotion compares */
export const METADATA = ["RELEASE.json", "STAMP.json", "FLOOR.json"];
const SHA = /^[0-9a-f]{40}$/;
const PART = /^[^\u0000-\u001f\u007f/\\]+$/;

function walk(root, dir, out) {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    const st = lstatSync(p);
    const rel = relative(root, p);
    if (st.isSymbolicLink()) throw new Error(`${rel} is a symlink`);
    if (st.isDirectory()) walk(root, p, out);
    else if (st.isFile()) out.push([rel, st]);
    else throw new Error(`${rel} isn't a regular file`);
  }
  return out;
}

export function safePath(rel) {
  const parts = rel.split("/");
  if (!(parts.length === 1 && METADATA.includes(rel)) && (!ROOTS.includes(parts[0]) || parts.length < 2)) throw new Error(`${rel} isn't under ${ROOTS.join(", ")} (or one of ${METADATA.join(", ")})`);
  for (const p of parts) if (p === "" || p === "." || p === ".." || !PART.test(p)) throw new Error(`unsafe path ${JSON.stringify(rel)}`);
}

// transforms: the build's named changes to cf build's output, each { name, file, before, after } (sha256s), so a
// reviewer can see exactly what differs from cf build (r3: stripDomains on dev/'s worker.config.json only)
export function makeManifest(root, { cloud, core, engine, runId, transforms = [] }) {
  const files = {};
  for (const [rel, st] of walk(root, root, [])) {
    if (rel === "MANIFEST.json") continue;
    safePath(rel);
    if (st.mode & 0o111) throw new Error(`${rel} is executable`);
    const b = readFileSync(join(root, rel));
    files[rel] = { size: b.length, sha256: createHash("sha256").update(b).digest("hex") };
  }
  for (const t of transforms) {
    if (!files[t.file] || files[t.file].sha256 !== t.after || !/^[0-9a-f]{64}$/.test(t.before ?? "")) throw new Error(`transform ${t.name} on ${t.file} doesn't match the artifact`);
  }
  return { v: 1, cloud, core, engine, runId: String(runId), transforms, files };
}

export function verifyArtifact(root, { cloud, core, runId }) {
  const m = JSON.parse(readFileSync(join(root, "MANIFEST.json"), "utf8"));
  if (m.v !== 1) throw new Error(`MANIFEST version ${m.v}`);
  if (!SHA.test(m.cloud) || m.cloud !== cloud) throw new Error(`MANIFEST names cloud ${m.cloud}, not ${cloud}`);
  if (!SHA.test(m.core) || m.core !== core) throw new Error(`MANIFEST names core ${m.core}, not ${core}`);
  if (m.runId !== String(runId)) throw new Error(`MANIFEST is from run ${m.runId}, not ${runId}`);
  if (!/^[0-9a-f]{20}$/.test(m.engine)) throw new Error(`MANIFEST's engine id ${m.engine}`);
  const listed = Object.keys(m.files ?? {});
  for (const rel of listed) safePath(rel);
  const disk = walk(root, root, []).filter(([rel]) => rel !== "MANIFEST.json");
  const onDisk = new Set(disk.map(([rel]) => rel));
  for (const rel of listed) if (!onDisk.has(rel)) throw new Error(`${rel} is listed but missing`);
  for (const [rel, st] of disk) {
    const e = m.files[rel];
    if (!e) throw new Error(`${rel} isn't listed`);
    if (st.mode & 0o111) throw new Error(`${rel} is executable`);
    const b = readFileSync(join(root, rel));
    if (b.length !== e.size || createHash("sha256").update(b).digest("hex") !== e.sha256) throw new Error(`${rel} doesn't match MANIFEST`);
  }
  if (!onDisk.has(`engine/${m.engine}/manifest.json`)) throw new Error(`no engine/${m.engine}/manifest.json`);
  // (exactly the reviewed transform: stripDomains on the DEV Worker's config, recorded with both hashes)
  const DEVCFG = "dev/output/v0/workers/default/worker.config.json";
  const t = m.transforms ?? [];
  if (t.length !== 1 || t[0].name !== "stripDomains" || t[0].file !== DEVCFG || t[0].after !== m.files[DEVCFG]?.sha256 || !/^[0-9a-f]{64}$/.test(t[0].before ?? "")) throw new Error(`MANIFEST's transforms aren't exactly stripDomains on ${DEVCFG}: ${JSON.stringify(t)}`);
  return m;
}
