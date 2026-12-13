// ci: web-runner order=607 runner=bun
// The browser core's stand-in (cloud-core-mock.ts) against its interface (cloud-core.ts): round trips through a fake
// bucket, diffs, dedup, and the errors the sync adapter and the fault rows rely on.
//   bun web/workspace/test-cloud-core-mock.mjs
import { mockCore, sha256 } from "./cloud-core-mock.ts";
import { CoreError, MIN_KDF } from "./cloud-core.ts";

let failures = 0;
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };
const enc = new TextEncoder();
const dec = new TextDecoder();
const kindOf = async (p) => { try { await p; return null; } catch (e) { return e instanceof CoreError ? e.kind : `other: ${e}`; } };

// A fake bucket: a Map from key to bytes, with the Fetch contract (404 rejects with status 404; ranges inclusive).
function bucket() {
  const m = new Map();
  const fetch = async (key, range) => {
    if (!m.has(key)) throw Object.assign(new Error(`404 ${key}`), { status: 404 });
    const b = m.get(key);
    return range ? b.slice(range.start, range.end + 1) : b;
  };
  const put = (staged) => { for (const o of staged.objects) m.set(o.key, o.bytes); };
  return { m, fetch, put };
}

const config = await mockCore.createConfig();
const keyFile = await mockCore.createKey("correct horse battery staple");

// Keys
ok((await kindOf(mockCore.open(config, keyFile, "wrong"))) === "BadKey", "the wrong passphrase is BadKey");
ok((await kindOf(mockCore.createKey("x", { N: 2 ** 14, r: 8, p: 1 }))) === "WeakKey", "a key file below the KDF floor is refused (WeakKey)");
ok(JSON.parse(dec.decode(keyFile)).N >= MIN_KDF.N, "a written key file is at least the floor");

const repo = await mockCore.open(config, keyFile, "correct horse battery staple");
const { m, fetch, put } = bucket();

// A first snapshot from nothing
const big = new Uint8Array(2.5 * 1024 * 1024).map((_, i) => i % 251);
const s1 = await repo.edit(null, [
  { path: "a.txt", bytes: enc.encode("alpha"), mtime_ms: 1000 },
  { path: "d/b.bin", bytes: big, mtime_ms: 2000 },
], fetch, { device: "dev-a", time_ms: 10 });
ok(s1.objects.every((o) => o.key.endsWith(o.sha256)), "every staged object is named by its SHA-256");
ok(s1.objects.filter((o) => o.role === "data").every((o) => o.key === `data/${o.sha256.slice(0, 2)}/${o.sha256}`), "packs use restic's layout, data/<2 hex>/<id>");
for (const o of s1.objects) ok((await sha256(o.bytes)) === o.sha256, `${o.role} object hashes to its name`);
ok(s1.packs.length === 4 && s1.index.length === 1, "4 data chunks (1 + 3 for 2.5 MiB) and one index file");
ok(new Set([s1.snapshot, ...s1.index, ...s1.packs]).size === 1 + s1.index.length + s1.packs.length, "snapshot, index and packs name different objects");
ok(s1.declared_bytes === 5 + big.length, "declared_bytes is the tree's logical size");
put(s1);
await repo.loadIndex(s1.index, fetch);
const h1 = await repo.snapshot(s1.snapshot, fetch);
ok(dec.decode(await repo.read(h1, "a.txt", fetch)) === "alpha", "read back a small file");
const back = await repo.read(h1, "d/b.bin", fetch);
ok(back.length === big.length && back.every((x, i) => x === big[i]), "read back a 2.5 MiB file across chunks");
ok(JSON.stringify((await repo.list(h1, "", fetch)).map((n) => [n.name, n.type])) === JSON.stringify([["a.txt", "file"], ["d", "dir"]]), "list the root: a file and an implied directory");
ok((await repo.diff(null, h1, fetch)).map((d) => d.kind).join() === "added,added", "diff from nothing: everything added");

// A second snapshot: change one file, delete none, add one; unchanged chunks aren't uploaded again
const s2 = await repo.edit(h1, [
  { path: "a.txt", bytes: enc.encode("alpha2"), mtime_ms: 3000 },
  { path: "c.txt", bytes: enc.encode("gamma"), mtime_ms: 3000 },
], fetch, { device: "dev-b", time_ms: 20 });
ok(s2.packs.length === 2, "only the two new chunks are uploaded (dedup against the loaded index)");
ok(s2.index.length === 2 && s2.index[0] === s1.index[0], "HEAD's index list keeps the old index file and adds one");
put(s2);
await repo.loadIndex(s2.index, fetch);
const h2 = await repo.snapshot(s2.snapshot, fetch);
ok(h2.parent === h1.id, "the new snapshot names its parent");
ok(JSON.stringify(await repo.diff(h1, h2, fetch).then((d) => d.map((x) => [x.path, x.kind]))) === JSON.stringify([["a.txt", "changed"], ["c.txt", "added"]]), "diff: one changed, one added");
const s3 = await repo.edit(h2, [{ path: "c.txt", bytes: null, mtime_ms: 0 }], fetch, { device: "dev-a", time_ms: 30 });
ok(s3.packs.length === 0 && s3.objects.length === 1, "a delete uploads only the new snapshot");
put(s3);
const h3 = await repo.snapshot(s3.snapshot, fetch);
ok(JSON.stringify(await repo.diff(h2, h3, fetch).then((d) => d.map((x) => [x.path, x.kind]))) === JSON.stringify([["c.txt", "removed"]]), "diff: removed");

// Errors are never empty answers
const fresh = await mockCore.open(config, keyFile, "correct horse battery staple");
ok((await kindOf(fresh.snapshot("0".repeat(64), fetch))) === "MissingBlob", "a missing snapshot is MissingBlob");
const dataKey = s1.objects.find((o) => o.role === "data").key;
const good = m.get(dataKey);
m.set(dataKey, new Uint8Array(good.length));
await fresh.loadIndex(s1.index, fetch);
const f1 = await fresh.snapshot(s1.snapshot, fetch);
ok((await kindOf(fresh.read(f1, "d/b.bin", fetch).then(() => fresh.read(f1, "a.txt", fetch)))) === "CorruptBlob", "a corrupted chunk is CorruptBlob, not wrong bytes");
m.set(dataKey, good);
m.delete(dataKey);
ok((await kindOf(fresh.read(f1, "a.txt", fetch).then(() => fresh.read(f1, "d/b.bin", fetch)))) === "MissingBlob", "a missing chunk is MissingBlob");
m.set(dataKey, good);
m.set(`snapshots/${s1.snapshot}`, enc.encode("{}"));
const other = await mockCore.open(config, keyFile, "correct horse battery staple");
ok((await kindOf(other.snapshot(s1.snapshot, fetch))) === "CorruptBlob", "a swapped snapshot object is CorruptBlob");

// Edits that can't be expressed are refused, not half-applied
ok((await kindOf(repo.edit(h2, [{ path: "/abs", bytes: enc.encode("x"), mtime_ms: 0 }], fetch, { device: "d", time_ms: 1 }))) === "Unsupported", "an absolute path is refused");
ok((await kindOf(repo.edit(h2, [{ path: "a/../b", bytes: enc.encode("x"), mtime_ms: 0 }], fetch, { device: "d", time_ms: 1 }))) === "Unsupported", "a .. segment is refused");
ok((await kindOf(repo.edit(h2, [{ path: "d", bytes: enc.encode("x"), mtime_ms: 0 }], fetch, { device: "d", time_ms: 1 }))) === "Unsupported", "a file over a directory is refused");
ok((await kindOf(repo.edit(h2, [{ path: "a.txt/x", bytes: enc.encode("x"), mtime_ms: 0 }], fetch, { device: "d", time_ms: 1 }))) === "Unsupported", "a file under a file is refused");

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
