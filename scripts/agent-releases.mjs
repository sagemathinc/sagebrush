#!/usr/bin/env node
// The reviewed sagebrush-agent releases (web/agents/release-sha256.json), kept for good in R2's sagebrush-releases at
// agent/sagebrush-agent-<version>.tgz (served at https://get.sagebrush.space/agent/...): a bucket with no expiry, where
// the preview bucket the agents host serves from expires every object after 14 days (Dec 7 2026: the desktop app's
// pinned 0.8.16 expired and the app's build failed). Run by .github/workflows/agent-releases-publish.yml only.
//   pack <out-dir>: (the build job, no secret) for each reviewed release that isn't retired, `npm pack --ignore-scripts`
//     of its tag in sagebrush-agent with the running (CI's pinned) Node's npm; each tarball's SHA-256 must be its
//     reviewed one, or the job fails (they rebuild byte-identical: checked Dec 7 2026).
//   publish <dir>: (the publish job, the wasm-publish environment) every tarball checked against its reviewed SHA-256
//     BEFORE any request; then every object read: one there with the reviewed bytes is kept, one there with other bytes
//     refuses the whole run before any write (never overwritten); then the missing ones put only where still absent
//     (If-None-Match: *: one another publisher put there meanwhile is kept, never replaced, and must be the reviewed
//     bytes), each read back and checked.
// Prints versions, keys and counts, never a credential.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { makeS3 } from "./engine-s3.mjs";
import { agentsReleases } from "./preview/releases.mjs";

export const BUCKET = "sagebrush-releases";
export const KEYS = /^agent\/sagebrush-agent-\d+\.\d+\.\d+\.tgz$/;
export const TYPE = "application/octet-stream";
const REPO = "https://github.com/sagemathinc/sagebrush-agent.git";
const LIST = fileURLToPath(new URL("../web/agents/release-sha256.json", import.meta.url));
const sha = (b) => createHash("sha256").update(b).digest("hex");
export const file = (v) => `sagebrush-agent-${v}.tgz`;
export const key = (v) => `agent/${file(v)}`;

/** The releases to keep: version -> reviewed SHA-256, retired ones left out, in the list's order. */
export function wanted(list = LIST) {
  const { sha256, retired } = agentsReleases(list);
  return new Map([...sha256].filter(([v]) => !retired.has(v)));
}

/** The reviewed tarballs in `dir`, read and checked: exactly the wanted files, each regular, each its reviewed bytes. */
export function readChecked(dir, releases) {
  const names = readdirSync(dir).sort(), want = [...releases.keys()].map(file).sort();
  if (JSON.stringify(names) !== JSON.stringify(want)) throw new Error(`the tarballs aren't exactly the reviewed releases: ${names.filter((n) => !want.includes(n)).join(", ") || "-"} extra, ${want.filter((n) => !names.includes(n)).join(", ") || "-"} missing`);
  const bytes = new Map();
  for (const [v, h] of releases) {
    const p = join(dir, file(v));
    if (!lstatSync(p).isFile()) throw new Error(`${file(v)} isn't a regular file`);
    const b = readFileSync(p);
    if (sha(b) !== h) throw new Error(`${file(v)} isn't the reviewed sagebrush-agent ${v} (sha256 ${sha(b).slice(0, 16)}...)`);
    bytes.set(v, b);
  }
  return bytes;
}

export function pack(out, releases = wanted()) {
  // (into an empty directory of its own only, checked before anything else: npm pack writes through an entry already
  //  there, so a hard or symbolic link left in OUT would have another file overwritten. OUT is taken only as an
  //  absolute, normalized path, so no trailing separator, "." or ".." can make the path checked differ from the path
  //  written; its parent is resolved once, and that one resolved path is guarded and used for every write)
  if (!isAbsolute(out) || resolve(out) !== out) throw new Error(`pack's output directory must be an absolute, normalized path (no trailing /, . or ..): ${out}`);
  const dest = join(realpathSync(dirname(out)), basename(out));
  let st = null;
  try { st = lstatSync(dest); } catch (e) { if (e.code !== "ENOENT") throw e; }
  if (st && (!st.isDirectory() || readdirSync(dest).length)) throw new Error(`pack's output directory must be absent or an empty directory (not a link): ${out}`);
  if (!st) mkdirSync(dest);
  const work = mkdtempSync(join(tmpdir(), "agent-releases-"));
  try {
    execFileSync("git", ["clone", "--quiet", "--no-checkout", REPO, join(work, "repo")], { stdio: "inherit" });
    for (const v of releases.keys()) {
      const tree = join(work, `v${v}`);
      execFileSync("git", ["-C", join(work, "repo"), "worktree", "add", "--quiet", "--detach", tree, `refs/tags/v${v}`], { stdio: "inherit" });
      // (packed straight into OUT: no rename, which fails across filesystems)
      execFileSync("npm", ["pack", "--ignore-scripts", "--silent", "--pack-destination", dest], { cwd: tree, stdio: ["ignore", "ignore", "inherit"] });
    }
  } finally { rmSync(work, { recursive: true, force: true }); }
  readChecked(dest, releases);
  console.log(`packed ${releases.size} reviewed releases, each its reviewed SHA-256`);
}

export async function publish({ dir, s3, releases = wanted(), log = console.log }) {
  const bytes = readChecked(dir, releases);
  const missing = [];
  for (const [v, h] of releases) {
    const g = await s3.get(key(v));
    if (g.status === 404) missing.push(v);
    else if (g.status !== 200) throw new Error(`couldn't tell whether ${key(v)} is there (GET ${g.status})`);
    else if (sha(g.body) !== h) throw new Error(`${key(v)} is in the bucket with OTHER bytes (sha256 ${sha(g.body).slice(0, 16)}...): refusing to write anything`);
  }
  const put = [];
  for (const v of missing) {
    const r = await s3.put(key(v), bytes.get(v), TYPE, { onlyIfAbsent: true });
    // (412: another publisher put it there since the read; kept, not counted as written, and the read back below decides
    //  whether it is the release)
    if (r.status !== 200 && r.status !== 412) throw new Error(`PUT ${key(v)}: ${r.status}`);
    const back = await s3.get(key(v));
    if (back.status !== 200 || sha(back.body) !== releases.get(v)) throw new Error(`${key(v)} didn't read back as its reviewed bytes (GET ${back.status})`);
    if (r.status === 200) put.push(v);
  }
  log(`agent releases: ${put.length} put and read back (${put.join(", ") || "none"}), ${releases.size - put.length} already there with their reviewed bytes`);
  return { put, kept: releases.size - put.length };
}

export function s3FromEnv(env = process.env, fetchImpl = globalThis.fetch) {
  for (const k of ["R2_ACCOUNT_ID", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) if (!env[k]) throw new Error(`${k} isn't set`);
  if (!/^[0-9a-f]{32}$/.test(env.R2_ACCOUNT_ID)) throw new Error("R2_ACCOUNT_ID isn't an account id");
  return makeS3({ endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/`, bucket: BUCKET, accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY, fetch: fetchImpl, keys: KEYS });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, dir] = process.argv.slice(2);
  try {
    if (mode === "pack" && dir) pack(dir);
    else if (mode === "publish" && dir) await publish({ dir, s3: s3FromEnv() });
    else throw new Error("usage: node scripts/agent-releases.mjs pack <out-dir> | publish <dir>");
  } catch (err) {
    console.error(`FAILED: ${err.message}`);
    process.exit(1);
  }
}
