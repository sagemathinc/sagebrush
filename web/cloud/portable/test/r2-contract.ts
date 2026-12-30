// The R2 contract, the same cases against both portable backends: the S3
// adapter (an ephemeral SeaweedFS) and the disk backend.  Each case states the
// R2 behaviour the server code relies on; a backend that can't provide one
// fails, except where noted as an explicit, recorded difference.
//   bun web/cloud/portable/test/r2-contract.ts <empty dir> [s3,disk]

import { PortableS3Bucket } from "../r2-s3";
import { PortableDiskBucket } from "../r2-disk";
import { PortableR2ObjectBody, R2ChecksumError, sha256HexOf, type PortableR2Bucket } from "../r2";
import { startTestS3 } from "./s3-server";
import { Database } from "bun:sqlite";
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

type Row = Record<string, any>;
function check(cond: unknown, what: string, evidence: unknown): void {
  if (!cond) throw new Error(`FAILED: ${what}: ${JSON.stringify(evidence)}`);
}
const text = async (o: unknown) => (o instanceof PortableR2ObjectBody ? o.text() : null);

async function contract(b: PortableR2Bucket, name: string): Promise<Row> {
  const out: Row = {};
  const P = `c-${Date.now().toString(36)}/`;

  // bytes, size, content type, the body's readers
  const put = await b.put(P + "a.txt", "hello world", { httpMetadata: { contentType: "text/plain; charset=utf-8" }, customMetadata: { origin: "contract" } });
  check(put && put.size === 11 && /^[0-9a-f]{32}$/.test(put.etag), "put answers size and etag", put);
  const got = await b.get(P + "a.txt");
  check(got instanceof PortableR2ObjectBody && got.size === 11 && got.httpMetadata.contentType === "text/plain; charset=utf-8" && got.etag === put!.etag, "get answers the object", got);
  check((await (got as PortableR2ObjectBody).text()) === "hello world", "get's body is the bytes", null);
  check(got!.customMetadata.origin === "contract", "custom metadata round-trips (keys lowercased on S3)", got!.customMetadata);
  const bin = new Uint8Array(256).map((_, i) => i);
  await b.put(P + "bin", bin.buffer);
  const gb = (await b.get(P + "bin")) as PortableR2ObjectBody;
  check(new Uint8Array(await gb.arrayBuffer()).every((v, i) => v === i), "binary bytes round-trip", null);
  await b.put(P + "stream", new Response("streamed body").body!);
  check((await text(await b.get(P + "stream"))) === "streamed body", "a ReadableStream body", null);
  await b.put(P + "empty", "");
  const ge = await b.get(P + "empty");
  check(ge?.size === 0 && (await text(ge)) === "", "an empty object", ge);
  out.bytes = "ok";

  // sha256: a matching hash stores, a wrong one is refused and stores nothing
  const sha = await sha256HexOf(new TextEncoder().encode("checked"));
  check((await b.put(P + "sha-ok", "checked", { sha256: sha }))?.size === 7, "a matching sha256 stores", null);
  let refused = false;
  try {
    await b.put(P + "sha-bad", "checked", { sha256: "0".repeat(64) });
  } catch (e) {
    refused = e instanceof R2ChecksumError;
  }
  check(refused && (await b.head(P + "sha-bad")) === null, "a wrong sha256 is refused and nothing is stored", { refused });
  // …and is given back as `checksums.sha256` by the put, a head and a get (whole, of a range), and is no custom metadata;
  // an object put without one has none, nor one put again without it
  const says = (o: { checksums: { sha256?: ArrayBuffer } } | null) => (o?.checksums.sha256 ? Buffer.from(o.checksums.sha256).toString("hex") : null);
  const mine = await b.put(P + "sha-meta", "checked", { sha256: sha.toUpperCase(), customMetadata: { origin: "contract" } }), meta = await b.head(P + "sha-meta");
  const said = [says(mine), says(meta), says(await b.get(P + "sha-ok")), says(await b.get(P + "sha-ok", { range: { offset: 1, length: 2 } })), says(await b.get(P + "sha-ok", { range: { offset: 1, length: 0 } }))];
  check(said.every((x) => x === sha), "the sha256 a put was given is the object's checksum", said);
  check(JSON.stringify(meta!.customMetadata) === JSON.stringify({ origin: "contract" }), "the checksum isn't among the custom metadata", meta!.customMetadata);
  await b.put(P + "sha-meta", "other bytes");
  const none = [says(put), says(await b.head(P + "a.txt")), says(await b.head(P + "sha-meta"))];
  check(none.every((x) => x === null), "no checksum where the put was given none", none);
  // (custom metadata under names like the checksum's own: the person's, with a checksum or without)
  const names = { "sagebrush-checked-sha256": "sha256:" + "0".repeat(64), "sagebrush-checked-sha256-own": "mine", "sagebrush-sha256": "0".repeat(64), "sagebrush-sha256-own": "0".repeat(64) };
  await b.put(P + "sha-named", "checked", { customMetadata: names });
  const bare = await b.head(P + "sha-named");
  await b.put(P + "sha-named", "checked", { sha256: sha, customMetadata: names });
  const both = await b.head(P + "sha-named"), sorted = (o: Record<string, string>) => JSON.stringify(Object.entries(o).sort());
  check(says(bare) === null && says(both) === sha && [bare, both].every((o) => sorted(o!.customMetadata) === sorted(names)), "custom metadata named like the checksum's own stays apart from it", [bare, both]);
  if (name === "s3") {
    const own = { "Sagebrush-sha256-941aa9e57cccaa112633951ccea94f85": "0".repeat(64) };
    const err = await b.put(P + "sha-own", "checked", { customMetadata: own }).then(() => "", (e: Error) => e.message);
    check(/is the store's own/.test(err) && (await b.head(P + "sha-own")) === null, "the store's own metadata key is refused and nothing is stored", err);
  }
  out.sha256 = "ok";

  // ranges: offset+length, offset only, suffix; size stays the object's
  for (const [r, want] of [[{ offset: 6, length: 5 }, "world"], [{ offset: 6 }, "world"], [{ suffix: 3 }, "rld"], [{ offset: 0, length: 1 }, "h"]] as const) {
    const o = (await b.get(P + "a.txt", { range: r })) as PortableR2ObjectBody;
    check(o.size === 11 && (await o.text()) === want, "a range read", { r, size: o.size, range: o.range });
  }
  out.ranges = "ok";

  // head
  const h = await b.head(P + "a.txt");
  check(h && h.size === 11 && h.etag === put!.etag && !(h instanceof PortableR2ObjectBody), "head answers metadata only", h);
  check((await b.head(P + "missing")) === null && (await b.get(P + "missing")) === null, "missing objects are null", null);
  out.head = "ok";

  // conditional reads: R2 answers the object WITHOUT a body when a precondition fails
  const yes = await b.get(P + "a.txt", { onlyIf: { etagMatches: put!.etag } });
  const no = await b.get(P + "a.txt", { onlyIf: { etagMatches: "0".repeat(32) } });
  const notNone = await b.get(P + "a.txt", { onlyIf: { etagDoesNotMatch: put!.etag } });
  check(yes instanceof PortableR2ObjectBody, "etagMatches met: the body", yes);
  check(no !== null && !(no instanceof PortableR2ObjectBody) && no.size === 11, "etagMatches not met: the object without a body", no);
  check(notNone !== null && !(notNone instanceof PortableR2ObjectBody), "etagDoesNotMatch not met: no body", notNone);
  out.conditionalGet = "ok";

  // conditional writes (no server path uses them today: recorded, not required, for the S3 service)
  try {
    const first = await b.put(P + "once", "1", { onlyIf: { etagDoesNotMatch: "*" } });
    const second = await b.put(P + "once", "2", { onlyIf: { etagDoesNotMatch: "*" } });
    const cur = await b.head(P + "once");
    const wrong = await b.put(P + "once", "3", { onlyIf: { etagMatches: "0".repeat(32) } });
    const right = await b.put(P + "once", "4", { onlyIf: { etagMatches: cur!.etag } });
    const final = await text(await b.get(P + "once"));
    const ok = first !== null && second === null && wrong === null && right !== null && final === "4";
    out.conditionalPut = ok ? "ok" : { unsupported: { first: first !== null, second: second !== null, wrong: wrong !== null, right: right !== null, final } };
    if (name === "disk") check(ok, "conditional writes on the disk backend", out.conditionalPut);
  } catch (e) {
    out.conditionalPut = { unsupported: (e as Error).message.slice(0, 120) };
    if (name === "disk") throw e;
  }

  // listing: byte order, pagination by cursor, startAfter, delimiter, uploaded
  const L = P + "list/";
  const keys = ["b", "a", "z", "ä", "a/1", "a/2", "sp ace", "pl+us", "pct%25", "日本"].map((k) => L + k);
  for (const k of keys) await b.put(k, k);
  const want = [...keys].sort((x, y) => Buffer.compare(Buffer.from(x), Buffer.from(y)));
  const seen: string[] = [];
  let cursor: string | undefined, pages = 0;
  do {
    const page = await b.list({ prefix: L, limit: 3, cursor });
    seen.push(...page.objects.map((o) => o.key));
    check(page.objects.every((o) => o.uploaded instanceof Date && !isNaN(o.uploaded.getTime()) && o.size > 0), "listed objects carry uploaded and size", page.objects[0]);
    cursor = page.truncated ? page.cursor : undefined;
    check(!page.truncated || cursor, "a truncated page has a cursor", page);
    pages++;
  } while (cursor && pages < 20);
  check(JSON.stringify(seen) === JSON.stringify(want), "pages list every key once, in byte order", { seen, want });
  const after = await b.list({ prefix: L, startAfter: L + "b" });
  check(JSON.stringify(after.objects.map((o) => o.key)) === JSON.stringify(want.filter((k) => Buffer.compare(Buffer.from(k), Buffer.from(L + "b")) > 0)), "startAfter", after.objects.map((o) => o.key));
  const delim = await b.list({ prefix: L, delimiter: "/" });
  check(delim.delimitedPrefixes.includes(L + "a/") && !delim.objects.some((o) => o.key.startsWith(L + "a/")), "a delimiter folds a/ into a prefix", delim);
  // (a/1 and a/2 count once: the page goes on to b, and says that there is more)
  const part = await b.list({ prefix: L, delimiter: "/", limit: 3 });
  check(part.truncated && part.objects.map((o) => o.key).join() === [L + "a", L + "b"].join() && part.delimitedPrefixes.join() === L + "a/", "a page counts a folded prefix once", part);
  out.list = { pages, keys: seen.length };

  // deletion: one key, many keys (more than one batch), missing keys
  await b.delete(L + "b");
  check((await b.head(L + "b")) === null, "a deleted key is gone", null);
  await b.delete(P + "never-existed");
  const many = Array.from({ length: 1005 }, (_, i) => `${P}many/${String(i).padStart(4, "0")}`);
  await Promise.all(Array.from({ length: 8 }, async (_, w) => {
    for (let i = w; i < many.length; i += 8) await b.put(many[i], "x");
  }));
  await b.delete([...many, P + "also-never"]);
  const rest = await b.list({ prefix: P + "many/" });
  check(rest.objects.length === 0, "a delete of 1005 keys removes them all", rest.objects.length);
  out.delete = { batch: many.length };

  // a key overwritten: the new bytes and etag
  const v2 = await b.put(P + "a.txt", "second");
  check((await text(await b.get(P + "a.txt"))) === "second" && v2!.etag !== put!.etag, "an overwrite replaces the bytes", null);
  out.overwrite = "ok";
  return out;
}

// (the disk backend across SIGKILL: a writer killed mid-loop; every indexed key then names its complete bytes, and the
// sweep removes only data files no row names)
async function diskCrash(root: string): Promise<Row> {
  const dir = join(root, "disk-crash");
  const p = spawn(process.execPath, [import.meta.path, "--disk-writer", dir], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise<void>((r) => p.stdout!.once("data", () => r()));
  await Bun.sleep(400);
  const gone = new Promise((r) => p.once("exit", r));
  p.kill("SIGKILL");
  await gone;
  const b = new PortableDiskBucket(dir);
  const all: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await b.list({ cursor });
    all.push(...page.objects.map((o) => o.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  for (const k of all) {
    const o = (await b.get(k)) as PortableR2ObjectBody;
    const bytes = new Uint8Array(await o.arrayBuffer());
    check(bytes.length === 4096 && (await sha256HexOf(bytes)) === k.split("/")[1], "an indexed key names its complete bytes", { k, n: bytes.length });
  }
  const swept = b.sweep();
  b.close();
  check(all.length > 0, "the writer got some objects in before it was killed", all.length);
  return { objectsIndexed: all.length, sweptOrphans: swept };
}

// (a disk bucket made before the index had checksums: opened, its objects are as they were, and new ones have theirs; an
// object that such a release replaced since doesn't keep the checksum of the bytes it had)
async function diskOlder(root: string): Promise<string> {
  const dir = join(root, "disk-older"), index = join(dir, "index.sqlite"), sha = await sha256HexOf(new TextEncoder().encode("new"));
  let b = new PortableDiskBucket(dir);
  await b.put("old", "old bytes");
  b.close();
  let d = new Database(index);
  d.run("ALTER TABLE objects DROP COLUMN sha256");
  d.close();
  b = new PortableDiskBucket(dir);
  const old = (await b.get("old")) as PortableR2ObjectBody, fresh = await b.put("new", "new", { sha256: sha });
  check((await old.text()) === "old bytes" && !old.checksums.sha256 && fresh!.sha256 === sha && (await b.head("new"))!.sha256 === sha, "an index without checksums is brought up to date", old);
  await b.put("theirs", "theirs");
  b.close();
  d = new Database(index);
  d.run("UPDATE objects SET (id, size, etag) = (SELECT id, size, etag FROM objects WHERE key = CAST('theirs' AS BLOB)) WHERE key = CAST('new' AS BLOB)");
  d.close();
  b = new PortableDiskBucket(dir);
  const after = await b.head("new");
  b.close();
  check(after!.size === 6 && after!.sha256 === undefined, "replaced by a release that keeps no checksums: none", after);
  return "ok";
}

if (process.argv[2] === "--disk-writer") {
  const b = new PortableDiskBucket(process.argv[3]);
  process.stdout.write("writing\n");
  for (let i = 0; ; i++) {
    const bytes = new Uint8Array(randomFill(4096, i));
    await b.put(`w/${await sha256HexOf(bytes)}`, bytes);
  }
}
function randomFill(n: number, seed: number): Uint8Array {
  const out = new Uint8Array(n);
  let x = seed * 2654435761 + 1;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    out[i] = x >>> 24;
  }
  return out;
}

// (two processes that open such a bucket at the same moment: both find the column missing, and wait here for the same
// lock to add it.  One does, and the other goes on with it)
async function diskOlderTogether(root: string): Promise<string> {
  const dir = join(root, "older-together");
  new PortableDiskBucket(dir).close();
  const db = new Database(join(dir, "index.sqlite"));
  db.run("PRAGMA journal_mode=WAL");
  db.run("ALTER TABLE objects DROP COLUMN sha256");
  db.run("BEGIN IMMEDIATE");
  const both = [1, 2].map(() => {
    const p = spawn(process.execPath, [import.meta.path, "--open", dir], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", began = () => {};
    const begun = new Promise<void>((r) => (began = r));
    for (const s of [p.stdout!, p.stderr!]) s.on("data", (d) => { out += d; if (out.includes("opening")) began(); });
    return { begun, ended: new Promise<{ code: number | null; out: string }>((r) => p.once("close", (code) => (began(), r({ code, out })))) };
  });
  await Promise.all(both.map((p) => p.begun));
  await Bun.sleep(500);
  db.run("COMMIT");
  db.close();
  const ended = await Promise.all(both.map((p) => p.ended));
  check(ended.every((e) => e.code === 0 && e.out.includes("opened")), "two processes open an older bucket at once", ended.map((e) => [e.code, e.out.slice(-400)]));
  return "ok";
}

if (process.argv[2] === "--open") {
  console.log("opening");
  new PortableDiskBucket(process.argv[3]).close();
  console.log("opened");
  process.exit(0);
}
const root = process.argv[2] ?? "/tmp/sagebrush-portable-r2";
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
const only = process.argv[3]?.split(",");
const want = (k: string) => !only || only.includes(k);
const result: Row = { bun: Bun.version };
if (want("s3")) {
  const s3 = await startTestS3(root);
  try {
    result.s3 = await contract(new PortableS3Bucket(s3.config), "s3");
  } finally {
    await s3.stop();
  }
}
if (want("disk")) {
  const disk = new PortableDiskBucket(join(root, "disk"));
  result.disk = await contract(disk, "disk");
  result.disk.sweptOrphans = disk.sweep();
  disk.close();
  result.diskOlder = await diskOlder(root);
  result.diskOlderTogether = await diskOlderTogether(root);
  result.diskCrash = await diskCrash(root);
}
result.ok = true;
console.log(JSON.stringify(result, null, 2));
