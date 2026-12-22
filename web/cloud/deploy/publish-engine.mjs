// Publish a built engine (<dir>: manifest.json and its files) to R2's sagebrush-releases, the trusted release
// publisher of plan-auto-dev-deploy r2 §2, ported from core's scripts/publish-engine.mjs with its order changed:
//   1. every manifest entry is validated before any request: a safe relative key, a regular file of exactly the
//      manifest's size and sha256, a content type;
//   2. the published engine/<id>/manifest.json is read FIRST: another manifest there refuses before any write;
//      this one there means the engine is published (only missing lib objects are checked);
//   3. lib/ objects (content-named, shared by every engine): one there with this size is kept; one there with
//      ANOTHER size refuses, never overwritten (a HEAD answered without a length: the object's sha256 decides);
//   4. the engine's own files, then its manifest LAST, so an engine is served only once all of it is in.
// Serialized by the workflow's concurrency group.  Prints keys and counts, never credentials.
//   publishEngine({ dir, s3, log }) -> { id, uploaded, kept }
//   node web/cloud/deploy/publish-engine.mjs <engine-dir>   (env R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY)
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { makeS3 } from "./s3.mjs";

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
    if (!FILE.test(f) || f.split("/").some((p) => p === "." || p === "..") || f === "manifest.json") throw new Error(`unsafe manifest entry ${JSON.stringify(f)}`);
    if (!Number.isSafeInteger(m?.size) || !/^[0-9a-f]{64}$/.test(m?.sha256 ?? "") || typeof m?.headers?.["Content-Type"] !== "string") throw new Error(`manifest entry ${f} lacks size, sha256 or Content-Type`);
    const st = lstatSync(join(dir, f));
    if (!st.isFile()) throw new Error(`${f} isn't a regular file`);
    const b = readFileSync(join(dir, f));
    if (b.length !== m.size || sha(b) !== m.sha256) throw new Error(`${f} doesn't match its manifest entry`);
    bytes.set(f, b);
  }
  return { id: man.id, man, manBytes, bytes };
}

export async function publishEngine({ dir, s3, log = console.log }) {
  const { id, man, manBytes, bytes } = validate(dir);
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
  for (const f of want) await put(f, bytes.get(f), man.files[f].headers["Content-Type"]);
  if (published) {
    log(`engine ${id} is already published with this manifest (${want.length} missing lib objects put)`);
    return { id, uploaded, kept: lib.length - want.length };
  }
  for (const f of Object.keys(man.files).filter((f) => !SHARED.test(f))) await put(`engine/${id}/${f}`, bytes.get(f), man.files[f].headers["Content-Type"]);
  await put(`engine/${id}/manifest.json`, manBytes, "application/json");
  log(`engine ${id} published: ${uploaded} objects put, ${lib.length - want.length} lib objects already there`);
  return { id, uploaded, kept: lib.length - want.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir] = process.argv.slice(2);
  const e = process.env;
  try {
    if (!dir) throw new Error("usage: node web/cloud/deploy/publish-engine.mjs <engine-dir>");
    for (const k of ["R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"]) if (!e[k]) throw new Error(`${k} isn't set`);
    if (e.R2_BUCKET !== "sagebrush-releases") throw new Error("the engine bucket is sagebrush-releases only");
    const s3 = makeS3({ endpoint: e.R2_ENDPOINT, bucket: e.R2_BUCKET, accessKeyId: e.R2_ACCESS_KEY_ID, secretAccessKey: e.R2_SECRET_ACCESS_KEY });
    await publishEngine({ dir, s3 });
  } catch (err) {
    console.error(`FAILED: ${err.message}`);
    process.exit(1);
  }
}
