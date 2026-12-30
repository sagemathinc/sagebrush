#!/usr/bin/env node
// Publish one built engine (web/dist/engine/<id>/: manifest.json and its files) to R2's sagebrush-releases, where the
// site's Worker serves it at /engine/<id>/ (web/engines.ts, design/engines.md).  Run by .github/workflows/
// engine-publish.yml's publish job only, on the build job's artifact, in the wasm-publish environment.
//   1. every manifest entry is validated before any request: a safe relative key, a regular file of exactly the
//      manifest's size and sha256, a content type;
//   2. the published engine/<id>/manifest.json is read FIRST: another manifest there refuses before any write; this
//      one there means the engine is published (only missing lib/ objects are put);
//   3. lib/ objects (content-named, shared by every engine): one there with this size is kept; one there with
//      ANOTHER size refuses, never overwritten (a HEAD answered without a length: the object's sha256 decides).
//      Another engine's publish may put the same one meanwhile: each is written only where none is, and one that got
//      there first is kept if its sha256 is the manifest's, else refused;
//   4. the engine's own files, then its manifest LAST, so an engine is served only once all of it is in;
//   5. the manifest is read back and must be this one, byte for byte.
// Before the manifest goes engine/<id>/built.json, what it takes to build this engine again: its commit, and the Node,
// Bun and pnpm it was built with.  Written only where none is: the first commit that gave these bytes stays.  The Worker
// serves only what the manifest lists, so not this.
// Prints keys and counts, never a credential.
//   publishEngine({ dir, s3, log, sleep }) -> { id, uploaded, kept }
//   node scripts/engine-publish.mjs <engine-dir>   (env R2_ACCOUNT_ID, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY: the
//                                                   wasm-publish environment's, as scripts/wasm-publish.mjs reads them)
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { makeS3 } from "./engine-s3.mjs";

export const BUCKET = "sagebrush-releases";
// (as web/engines.ts's SHARED: the zone data's files are kept only at lib/tzdata/, never under engine/<id>/)
export const SHARED = /^lib\/tzdata\/(?:index-)?[0-9a-f]{64}\.(?:tzif|json)$/;
const FILE = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;
const ID = /^[0-9a-f]{20}$/;
const sha = (b) => createHash("sha256").update(b).digest("hex");

export function validate(dir) {
  const manBytes = readFileSync(join(dir, "manifest.json"));
  const man = JSON.parse(manBytes.toString("utf8"));
  if (!ID.test(man?.id ?? "")) throw new Error(`the manifest's id isn't 20 hex digits: ${JSON.stringify(man?.id)}`);
  const files = man.files;
  if (!files || typeof files !== "object" || Array.isArray(files) || !Object.keys(files).length) throw new Error("the manifest lists no files");
  const bytes = new Map();
  for (const [f, m] of Object.entries(files)) {
    if (!FILE.test(f) || f.split("/").some((p) => p === "." || p === "..") || f === "manifest.json" || f === "built.json") throw new Error(`unsafe manifest entry ${JSON.stringify(f)}`);
    if (!Number.isSafeInteger(m?.size) || !/^[0-9a-f]{64}$/.test(m?.sha256 ?? "") || typeof m?.headers?.["Content-Type"] !== "string") throw new Error(`manifest entry ${f} lacks size, sha256 or Content-Type`);
    const st = lstatSync(join(dir, f));
    if (!st.isFile()) throw new Error(`${f} isn't a regular file`);
    const b = readFileSync(join(dir, f));
    if (b.length !== m.size || sha(b) !== m.sha256) throw new Error(`${f} doesn't match its manifest entry`);
    bytes.set(f, b);
  }
  return { id: man.id, man, manBytes, bytes };
}

/** built.json's bytes, written again from what was checked: the engine's id, a commit, and three versions */
export function builtFrom(dir, id) {
  const path = join(dir, "built.json"), st = lstatSync(path, { throwIfNoEntry: false });
  if (!st?.isFile()) throw new Error("built.json isn't there: the commit and the tools' versions this engine was built with");
  let b;
  try { b = JSON.parse(readFileSync(path, "utf8")); } catch { throw new Error("built.json isn't JSON"); }
  if (b?.id !== id || typeof b.commit !== "string" || !/^[0-9a-f]{40}$/.test(b.commit) || !["node", "bun", "pnpm"].every((t) => typeof b[t] === "string" && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(b[t]))) throw new Error("built.json isn't this engine's id, a commit, and the versions of node, bun and pnpm");
  return Buffer.from(JSON.stringify({ id, commit: b.commit, node: b.node, bun: b.bun, pnpm: b.pnpm }) + "\n");
}

export async function publishEngine({ dir, s3, log = console.log, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const { id, man, manBytes, bytes } = validate(dir), built = builtFrom(dir, id);
  const got = await s3.get(`engine/${id}/manifest.json`);
  let published = false;
  if (got.status === 200) {
    let same = false;
    try { same = isDeepStrictEqual(JSON.parse(got.body.toString("utf8")), man); } catch {}
    if (!same) throw new Error(`engine ${id} is published with ANOTHER manifest: refusing to write anything`);
    published = true;
  } else if (got.status !== 404) throw new Error(`couldn't tell whether engine ${id} is published (GET ${got.status})`);
  const lib = Object.keys(man.files).filter((f) => f.startsWith("lib/"));
  const want = [];
  for (const f of lib) {
    const h = await s3.head(f);
    if (h.status === 200 && h.size === null) {
      // (a 200 without its length: the object itself, by its sha256, which the manifest names)
      const g = await s3.get(f);
      if (g.status !== 200) throw new Error(`GET ${f}: ${g.status}, after HEAD 200 without a length`);
      if (sha(g.body) !== man.files[f].sha256) throw new Error(`${f} is in the bucket with ANOTHER content (sha256 ${sha(g.body).slice(0, 16)}..., ${g.body.length} bytes): refusing to overwrite it`);
    } else if (h.status === 200) {
      if (h.size !== man.files[f].size) throw new Error(`${f} is in the bucket with ANOTHER size (${h.size}, not ${man.files[f].size}): refusing to overwrite it`);
    } else if (h.status === 404) want.push(f);
    else throw new Error(`HEAD ${f}: ${h.status}`);
  }
  let uploaded = 0;
  const put = async (key, b, type) => {
    const r = await s3.put(key, b, type);
    if (r.status !== 200) throw new Error(`PUT ${key}: ${r.status}`);
    uploaded++;
  };
  // (a lib object, written only where none is.  412: another engine's publish put it since the HEAD; 429: R2 takes one
  //  write a second to a key, and another is writing this one now.  Either way what is there decides, by its sha256; nothing
  //  there yet: again, a little later)
  let late = 0;
  const putLib = async (f) => {
    for (let tries = 1; ; tries++) {
      const r = await s3.put(f, bytes.get(f), man.files[f].headers["Content-Type"], { onlyIfAbsent: true });
      if (r.status === 200) { uploaded++; return; }
      if (r.status !== 412 && r.status !== 429) throw new Error(`PUT ${f}: ${r.status}`);
      const g = await s3.get(f);
      if (g.status === 200) {
        if (sha(g.body) !== man.files[f].sha256) throw new Error(`${f} was put meanwhile with ANOTHER content (sha256 ${sha(g.body).slice(0, 16)}..., ${g.body.length} bytes): refusing to overwrite it`);
        late++;
        return;
      }
      if (g.status !== 404) throw new Error(`GET ${f}: ${g.status}, after PUT ${r.status}`);
      if (tries === 5) throw new Error(`PUT ${f}: ${r.status}, ${tries} times, and nothing is there`);
      await sleep(1000 * tries);
    }
  };
  for (const f of want) await putLib(f);
  const kept = lib.length - want.length + late;
  const putBuilt = async () => {
    const r = await s3.put(`engine/${id}/built.json`, built, "application/json", { onlyIfAbsent: true });
    if (r.status === 200) uploaded++;
    else if (r.status !== 412) throw new Error(`PUT engine/${id}/built.json: ${r.status}`);
  };
  if (published) {
    const libs = uploaded;
    await putBuilt();
    log(`engine ${id} is already published with this manifest (${libs} missing lib objects put${uploaded > libs ? ", and what it was built with" : ""})`);
    return { id, uploaded, kept };
  }
  for (const f of Object.keys(man.files).filter((f) => !SHARED.test(f))) await put(`engine/${id}/${f}`, bytes.get(f), man.files[f].headers["Content-Type"]);
  await putBuilt();
  await put(`engine/${id}/manifest.json`, manBytes, "application/json");
  // (read back: what is served now is this manifest, byte for byte)
  const back = await s3.get(`engine/${id}/manifest.json`);
  if (back.status !== 200 || !Buffer.from(back.body ?? []).equals(manBytes)) throw new Error(`engine ${id}'s manifest didn't read back as written (GET ${back.status})`);
  log(`engine ${id} published: ${uploaded} objects put, ${kept} lib objects already there; its manifest read back`);
  return { id, uploaded, kept };
}

export function s3FromEnv(env = process.env, fetchImpl = globalThis.fetch) {
  for (const k of ["R2_ACCOUNT_ID", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) if (!env[k]) throw new Error(`${k} isn't set`);
  if (!/^[0-9a-f]{32}$/.test(env.R2_ACCOUNT_ID)) throw new Error("R2_ACCOUNT_ID isn't an account id");
  return makeS3({ endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/`, bucket: BUCKET, accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY, fetch: fetchImpl });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir] = process.argv.slice(2);
  try {
    if (!dir) throw new Error("usage: node scripts/engine-publish.mjs <engine-dir>");
    await publishEngine({ dir, s3: s3FromEnv() });
  } catch (err) {
    console.error(`FAILED: ${err.message}`);
    process.exit(1);
  }
}
