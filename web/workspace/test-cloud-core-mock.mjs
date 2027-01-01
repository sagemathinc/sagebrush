// ci: web-runner order=607 runner=bun
// ci: inline (ci.yml's cloud-core job runs it on both cores with the .wasm it builds)
// The stand-in and optional Wasm core against their interface (cloud-core.ts): round trips through a fake
// bucket, diffs, dedup, and the errors the sync adapter and the fault rows rely on.
//   bun web/workspace/test-cloud-core-mock.mjs [--both | --mock]  (build-cloud-core.mjs first for --both)
// With neither flag, both cores run when wasm/sagebrush-cloud-core.wasm is built (ci.yml's cloud-core job builds it),
// else the stand-in alone; the first line says which ran.
import { existsSync } from "node:fs";
import { wasmCore } from "./cloud-core-wasm.ts";
import { mockCore, sha256 } from "./cloud-core-mock.ts";
import { CoreError, MIN_KDF, MAX_FILE_BYTES, MAX_STAGED_PACKS, MAX_INDEX_FILES } from "./cloud-core.ts";

const BOTH = process.argv.includes("--both") ||
  (!process.argv.includes("--mock") && existsSync(new URL("../../wasm/sagebrush-cloud-core.wasm", import.meta.url)));
console.log(`cores: ${BOTH ? "mockCore and wasmCore" : process.argv.includes("--mock") ? "mockCore only (--mock)" : "mockCore only (no wasm/sagebrush-cloud-core.wasm)"}`);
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

// Uncompressed entries are 37 bytes and the header has 32 bytes of AEAD overhead.
// The Wasm writer emits the data pack first, followed by a tree pack.
function entries(staged, i) {
  const b = staged.objects.find((o) => o.sha256 === staged.packs[i]).bytes;
  return (new DataView(b.buffer, b.byteOffset).getUint32(b.length - 4, true) - 32) / 37;
}

for (const core of BOTH ? [mockCore, wasmCore] : [mockCore]) {
  const wasm = core === wasmCore;
  console.log(wasm ? "wasmCore" : "mockCore");
  const config = await core.createConfig();
  if (wasm) {
    ok(await kindOf(core.createConfig()) === "Unsupported", "a pending config cannot be overwritten");
    ok(await kindOf(core.createKey("", { ...MIN_KDF, p: 0 })) === "WeakKey", "a refused key leaves the config pending");
  }
  const passphrase = crypto.randomUUID();
  const keyFile = await core.createKey(passphrase);

  // Keys
  ok((await kindOf(core.open(config, keyFile, "wrong"))) === "BadKey", "the wrong passphrase is BadKey");
  ok((await kindOf(core.createKey("x", { N: 2 ** 14, r: 8, p: 1 }))) === "WeakKey", "a key file below the KDF floor is refused (WeakKey)");
  ok(JSON.parse(dec.decode(keyFile)).N >= MIN_KDF.N, "a written key file is at least the floor");

  if (wasm) {
    const { N, r, p } = JSON.parse(dec.decode(keyFile));
    ok(N === 2 ** 17 && r === 8 && p === 1, "default KDF matches rustic");
  }

  // The volume's key itself: a volume made with no key file, and the key of one that has a passphrase
  {
    const made = await core.newVolume(), other = await core.newVolume();
    ok(made.key.length === 64 && other.key.length === 64 && made.key.some((x, i) => x !== other.key[i]), "a new volume's key: 64 bytes, its own");
    const b = bucket(), first = await core.openWithKey(made.config, made.key);
    const s = await first.edit(null, [{ path: "a.txt", bytes: enc.encode("by key"), mtime_ms: 1 }], b.fetch, { device: "dev-a", time_ms: 1 });
    b.put(s);
    const again = await core.openWithKey(made.config, made.key);
    await again.loadIndex(s.index, b.fetch);
    ok(dec.decode(await again.read(await again.snapshot(s.snapshot, b.fetch), "a.txt", b.fetch)) === "by key", "opened again by its key, it reads what was written");
    ok(await kindOf(core.openWithKey(other.config, made.key)) === "BadKey", "another volume's key is BadKey");
    // (a file under another name, by `from`: nothing of its data is fetched or sent, and its time and mode go with it)
    {
      const b = bucket(), repo = await core.openWithKey(made.config, made.key), asked = [], fetch = (key, range) => { asked.push(key); return b.fetch(key, range); };
      const f = (path, text, mode) => ({ path, bytes: enc.encode(text), mtime_ms: 5, mode }), to = (path, from) => ({ path, from, bytes: null, mtime_ms: 9 }), del = (path) => ({ path, bytes: null, mtime_ms: 9 });
      const one = await repo.edit(null, [f("a", "A", 0o600), f("b", "BB"), f("old/x", "xxx"), f("old/in/y", "y")], fetch, { device: "d", time_ms: 1 });
      b.put(one);
      const edit = (changes, base = { id: one.snapshot }) => repo.edit(base, changes, fetch, { device: "d", time_ms: 2 });
      asked.length = 0;
      const two = await edit([to("a", "b"), to("b", "a"), to("new/x", "old/x"), to("new/in/y", "old/in/y"), del("old/x"), del("old/in/y"), to("old", "a"), f("c", "ccc")]);
      ok(!asked.some((k) => k.startsWith("data/") && one.objects[0].key === k), "moved files' contents aren't fetched");
      b.put(two);
      await repo.loadIndex(two.index, b.fetch);
      const snap = await repo.snapshot(two.snapshot, b.fetch), text = async (p) => dec.decode(await repo.read(snap, p, b.fetch));
      ok(await text("a") === "BB" && await text("b") === "A" && await text("new/x") === "xxx" && await text("new/in/y") === "y" && await text("old") === "A" && await text("c") === "ccc", "two swapped, a folder moved, a copy where the folder was, a new file: each has its contents");
      const row = (await repo.list(snap, "", b.fetch)).find((n) => n.name === "b");
      ok(row.mode === 0o600 && row.mtime_ms === 5 && two.declared_bytes === 11, "with its own mode and time, and the size counted");
      ok((await repo.list(snap, "", b.fetch)).map((n) => n.name).join() === "a,b,c,new,old", "nothing else is there");
      // (the last change of a path wins, a delete before it or after)
      const last = await edit([to("n", "a"), del("n"), f("m", "m"), to("m", "b")]);
      b.put(last);
      await repo.loadIndex(last.index, b.fetch);
      const at = await repo.snapshot(last.snapshot, b.fetch);
      ok(dec.decode(await repo.read(at, "m", b.fetch)) === "BB" && !(await repo.list(at, "", b.fetch)).some((n) => n.name === "n"), "the last change of a path wins");
      const back = await edit([{ ...to("back", "old/x"), of: one.snapshot }], { id: two.snapshot });
      b.put(back);
      await repo.loadIndex(back.index, b.fetch);
      ok(dec.decode(await repo.read(await repo.snapshot(back.snapshot, b.fetch), "back", b.fetch)) === "xxx", "a file of an earlier snapshot, gone since");
      ok((await kindOf(edit([{ ...to("z", "a"), of: "0".repeat(64) }]))) === "MissingBlob" && (await kindOf(edit([{ ...to("z", "a"), of: "missing" }]))) === "MissingBlob", "of a snapshot that isn't there: MissingBlob");
      // (one whose packs only its own index names, which isn't loaded: the file would be one nobody can read)
      await repo.loadIndex(back.index.filter((i) => !one.index.includes(i)), b.fetch);
      const old = [{ ...to("again", "old/x"), of: one.snapshot }];
      ok((await kindOf(edit(old, { id: back.snapshot }))) === "MissingBlob", "a file of an earlier snapshot whose index isn't loaded: refused");
      await repo.loadIndex(back.index, b.fetch);
      const again = await edit(old, { id: back.snapshot });
      b.put(again);
      const fresh = await core.openWithKey(made.config, made.key);
      await fresh.loadIndex(again.index, b.fetch);
      ok(dec.decode(await fresh.read(await fresh.snapshot(again.snapshot, b.fetch), "again", b.fetch)) === "xxx", "…with it loaded: taken, and a fresh reader reads it");
      // (what else an object of the caller's has isn't sent)
      const more = await edit([{ ...to("moved", "a"), write: false }, del("a")], { id: one.snapshot });
      b.put(more);
      await repo.loadIndex(more.index, b.fetch);
      ok(dec.decode(await repo.read(await repo.snapshot(more.snapshot, b.fetch), "moved", b.fetch)) === "A", "a change with a field of another's: only the known ones count");
      const bad = [];
      for (const c of [[to("z", "none")], [to("z", "old")], [to("z", "a/b")], [to("z", "../a")], [{ ...to("z", "a/"), of: "0".repeat(64) }], [{ ...to("z", "a"), of: "0".repeat(64), bytes: enc.encode("z") }], [{ ...to("z", "a"), bytes: enc.encode("z") }]]) bad.push(await kindOf(edit(c)));
      bad.push(await kindOf(edit([to("z", "a")], null)));
      ok(bad.every((k) => k === "Unsupported"), `what isn't a file of the base is refused: ${bad}`);
    }
    // (what a snapshot has, asked with the bytes: none of its data is fetched)
    {
      const big = new Uint8Array(3 * 1024 * 1024 + 17).map((_, i) => (i * 2654435761) >>> 24), empty = new Uint8Array(0);
      const w = await again.edit({ id: s.snapshot }, [{ path: "d/big.bin", bytes: big, mtime_ms: 2 }, { path: "empty", bytes: empty, mtime_ms: 2 }], b.fetch, { device: "dev-a", time_ms: 2 });
      b.put(w);
      const reader = await core.openWithKey(made.config, made.key), asked = [], fetch = (key, range) => { asked.push(key); return b.fetch(key, range); };
      await reader.loadIndex(w.index, fetch);
      const snap = await reader.snapshot(w.snapshot, fetch), has = (path, bytes) => reader.holds(snap, path, bytes, fetch);
      const off = big.slice(); off[off.length - 1] ^= 1;
      ok(await has("d/big.bin", big) && await has("a.txt", enc.encode("by key")) && await has("empty", empty), "a snapshot holds a file's exact bytes: of many chunks, one, none");
      ok(!(await has("d/big.bin", off)) && !(await has("d/big.bin", big.subarray(1))) && !(await has("d/big.bin", big.subarray(0, big.length - 1))) && !(await has("a.txt", empty)) && !(await has("empty", enc.encode("x"))), "and not one byte else, fewer or more");
      ok(!(await has("b.txt", empty)) && !(await has("d/none", empty)) && !(await has("no/such/folder", empty)) && !(await has("d", empty)), "nor what isn't a file there");
      ok(!(await has("a.txt/c", empty)) && !(await has("d/big.bin/x/y", empty)), "nor a path below a file");
      const packs = new Set(w.objects.filter((o) => o.role === "data").map((o) => o.key));
      const sizes = [...packs].filter((k) => asked.includes(k)).map((k) => b.m.get(k)?.length ?? 0);
      ok(sizes.every((n) => n < 1024 * 1024), "without fetching its contents", sizes);
    }
    // (several index files made one: read by it alone as by them all)
    {
      const w = await core.openWithKey(made.config, made.key), snaps = [];
      let at = null, index = [];
      for (let i = 0; i < 5; i++) {
        const st = await w.edit(at, [{ path: `m${i}`, bytes: enc.encode(`text ${i}`), mtime_ms: i }], b.fetch, { device: "dev-a", time_ms: i + 1 });
        b.put(st); index = st.index; at = await w.snapshot(st.snapshot, b.fetch); snaps.push(at);
      }
      const bytes = await w.mergeIndex(index.slice(0, 4), b.fetch), id = await sha256(bytes);
      const loaded = await w.edit(at, [{ path: "m0", bytes: enc.encode("text 4"), mtime_ms: 9 }], b.fetch, { device: "dev-a", time_ms: 9 });
      ok(index.length === 5 && index.every((x, i) => loaded.index[i] === x), "index files made one: what is loaded stays as it is");
      const reader = await core.openWithKey(made.config, made.key);
      const fetch = async (key, range) => (key === `index/${id}` ? bytes : index.slice(0, 4).some((x) => key.endsWith(x)) ? Promise.reject(Object.assign(new Error("gone"), { status: 404 })) : b.fetch(key, range));
      await reader.loadIndex([index[4], id], fetch);
      let good = true;
      for (const [n, sn] of snaps.entries()) for (let i = 0; i <= n; i++) good &&= dec.decode(await reader.read(sn, `m${i}`, fetch)) === `text ${i}`;
      ok(good, "…and every version is read by the one, the others gone");
      ok(await kindOf(reader.mergeIndex([index[4], index[0]], fetch)) === "MissingBlob", "…one that isn't there is MissingBlob");
    }
    ok(await kindOf(core.openWithKey(made.config, made.key.slice(0, 63))) === "BadKey", "a key of another length is BadKey");
    const flipped = made.key.slice(); flipped[0] ^= 1;
    ok(await kindOf(core.openWithKey(made.config, flipped)) === "BadKey", "a key one bit off is BadKey");
  }

  const repo = await core.open(config, keyFile, passphrase);
  const { m, fetch, put } = bucket();
  if (wasm) {
    const url = new URL("../../wasm/sagebrush-cloud-core.wasm", import.meta.url);
    const { instance } = await WebAssembly.instantiate(await (await globalThis.fetch(url)).arrayBuffer(), { env: { random_fill: () => 0 } });
    const api = instance.exports;
    ok(api.input(-1) === 0 && api.output(-1) === 0 && api.length(0) === 0, "invalid Wasm buffer lengths and indices are rejected");
    const cmd = enc.encode(JSON.stringify({ op: "config" }));
    const ptr = api.input(cmd.length);
    new Uint8Array(api.memory.buffer, ptr, cmd.length).set(cmd);
    ok(api.step() === -1, "creation fails closed without randomness");
    const tooBig = [{ path: "big", bytes: new Uint8Array(MAX_FILE_BYTES + 1), mtime_ms: 0 }];
    ok(await kindOf(repo.edit(null, tooBig, fetch, { device: "", time_ms: 0 })) === "TooLarge", "file limit before transfer");
  }

  // A first snapshot from nothing
  const big = new Uint8Array(2.5 * 1024 * 1024).map((_, i) => i % 251);
  const s1 = await repo.edit(null, [
    { path: "a.txt", bytes: enc.encode("alpha"), mtime_ms: 1000 },
    { path: "d/b.bin", bytes: big, mtime_ms: 2000 },
  ], fetch, { device: "dev-a", time_ms: 10 });
  ok(s1.objects.every((o) => o.key.endsWith(o.sha256)), "every staged object is named by its SHA-256");
  ok(s1.objects.filter((o) => o.role === "data").every((o) => o.key === `data/${o.sha256.slice(0, 2)}/${o.sha256}`), "packs use restic's layout, data/<2 hex>/<id>");
  for (const o of s1.objects) ok((await sha256(o.bytes)) === o.sha256, `${o.role} object hashes to its name`);
  ok((wasm ? s1.packs.length === 2 && entries(s1, 0) === 4 && entries(s1, 1) === 3 : s1.packs.length === 4) && s1.index.length === 1, "4 data chunks (1 + 3 for 2.5 MiB) and one index file");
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
  ok(s2.packs.length === 2 && (!wasm || (entries(s2, 0) === 2 && entries(s2, 1) === 2)), "only the two new chunks are uploaded (dedup against the loaded index)");
  ok(s2.index.length === 2 && s2.index[0] === s1.index[0], "HEAD's index list keeps the old index file and adds one");
  put(s2);
  await repo.loadIndex(s2.index, fetch);
  const h2 = await repo.snapshot(s2.snapshot, fetch);
  ok(h2.parent === h1.id, "the new snapshot names its parent");
  ok(JSON.stringify(await repo.diff(h1, h2, fetch).then((d) => d.map((x) => [x.path, x.kind]))) === JSON.stringify([["a.txt", "changed"], ["c.txt", "added"]]), "diff: one changed, one added");
  const s3 = await repo.edit(h2, [{ path: "c.txt", bytes: null, mtime_ms: 0 }], fetch, { device: "dev-a", time_ms: 30 });
  ok(wasm ? s3.packs.length === 1 && entries(s3, 0) === 2 && s3.objects.length === 3
    : s3.packs.length === 0 && s3.objects.length === 1, "a delete uploads no file data, only changed metadata");
  put(s3);
  await repo.loadIndex(s3.index, fetch);
  const h3 = await repo.snapshot(s3.snapshot, fetch);
  ok(JSON.stringify(await repo.diff(h2, h3, fetch).then((d) => d.map((x) => [x.path, x.kind]))) === JSON.stringify([["c.txt", "removed"]]), "diff: removed");

  const duplicate = await repo.edit(h3, [{ path: "copy", bytes: big, mtime_ms: 1 }], fetch, { device: "", time_ms: 40 });
  ok(duplicate.packs.length === (wasm ? 1 : 0) && duplicate.declared_bytes === 6 + big.length * 2,
    "copy of a loaded file reuses all chunks and counts both files");
  await repo.loadIndex(s3.index, fetch); // (that push is never uploaded: back to HEAD's index list)

  if (wasm) {
    const changedTag = m.get(`snapshots/${s1.snapshot}`).slice();
    changedTag[changedTag.length - 1] ^= 1;
    const renamed = await sha256(changedTag);
    m.set(`snapshots/${renamed}`, changedTag);
    ok(await kindOf(repo.snapshot(renamed, fetch)) === "CorruptBlob", "bad MAC despite a matching stored hash");
    const ivs = [config, ...[s1, s2, s3].flatMap((s) => s.objects.map((o) => o.bytes))].map((b) => b.slice(0, 16).join());
    ok(new Set(ivs).size === ivs.length, "fresh IVs across config, packs, indexes and snapshots");
    const failed = await kindOf(repo.loadIndex(["0".repeat(64)], fetch));
    ok(failed === "MissingBlob" && (await repo.read(h1, "a.txt", fetch)).length === 5, "failed index load is atomic");
    const [a, b] = await Promise.all([repo.read(h1, "a.txt", fetch), repo.read(h2, "a.txt", fetch)]);
    ok(dec.decode(a) === "alpha" && dec.decode(b) === "alpha2", "concurrent calls retain independent results");
    const changes = [
      { path: "d/b.bin", bytes: null, mtime_ms: 0 },
      { path: "d", bytes: new Uint8Array(), mtime_ms: -1000, mode: 0o600 },
    ];
    const replace = await repo.edit(h3, changes, fetch, { device: "", time_ms: 50 });
    put(replace);
    await repo.loadIndex(replace.index, fetch);
    const h4 = await repo.snapshot(replace.snapshot, fetch);
    const d = (await repo.list(h4, "", fetch)).find((n) => n.name === "d");
    ok(d.type === "file" && d.mode === 0o600 && d.mtime_ms === -1000 && (await repo.read(h4, "d", fetch)).length === 0,
      "delete the last child and replace the directory with an empty file");
  }

  // Errors are never empty answers
  const fresh = await core.open(config, keyFile, passphrase);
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
  m.set(`snapshots/${s1.snapshot}`, m.get(`snapshots/${s2.snapshot}`));
  const other = await core.open(config, keyFile, passphrase);
  ok((await kindOf(other.snapshot(s1.snapshot, fetch))) === "CorruptBlob", "a swapped snapshot object is CorruptBlob");

  // Edits that can't be expressed are refused, not half-applied
  ok((await kindOf(repo.edit(h2, [{ path: "/abs", bytes: enc.encode("x"), mtime_ms: 0 }], fetch, { device: "d", time_ms: 1 }))) === "Unsupported", "an absolute path is refused");
  ok((await kindOf(repo.edit(h2, [{ path: "a/../b", bytes: enc.encode("x"), mtime_ms: 0 }], fetch, { device: "d", time_ms: 1 }))) === "Unsupported", "a .. segment is refused");
  ok((await kindOf(repo.edit(h2, [{ path: "d", bytes: enc.encode("x"), mtime_ms: 0 }], fetch, { device: "d", time_ms: 1 }))) === "Unsupported", "a file over a directory is refused");
  ok((await kindOf(repo.edit(h2, [{ path: "d", bytes: null, mtime_ms: 0 }], fetch, { device: "d", time_ms: 1 }))) === "Unsupported", "deleting a directory's path is refused (delete its files)");
  ok((await kindOf(repo.edit(h2, [{ path: "a.txt/x", bytes: enc.encode("x"), mtime_ms: 0 }], fetch, { device: "d", time_ms: 1 }))) === "Unsupported", "a file under a file is refused");
}

// (Codex rounds on #13525 at 4f2e8e4 and #13552 at ccbdaf4) The same rows on each core.
for (const core of BOTH ? [mockCore, wasmCore] : [mockCore]) {
  const name = core === wasmCore ? "wasmCore" : "mockCore";
  const config = await core.createConfig();
  // KDF parameters that aren't valid scrypt costs are WeakKey on both; a valid one over the memory budget is TooLarge
  for (const k of [{ N: MIN_KDF.N + 1, r: 8, p: 1 }, { N: MIN_KDF.N + 0.5, r: 8, p: 1 }, { N: NaN, r: 8, p: 1 }, { N: MIN_KDF.N, r: 8.5, p: 1 }, { N: MIN_KDF.N, r: 8, p: 1.5 }, { N: 4294967297, r: 8, p: 1 }])
    ok((await kindOf(core.createKey("pw", k))) === "WeakKey", `${name}: createKey refuses N=${k.N} r=${k.r} p=${k.p} (WeakKey)`);
  ok((await kindOf(core.createKey("pw", { N: 2 ** 20, r: 8, p: 1 }))) === "TooLarge", `${name}: a valid KDF over the memory budget is TooLarge`);
  const keyFile = await core.createKey("pw");
  const open = () => core.open(config, keyFile, "pw");
  const o = { device: "d", time_ms: 1 };
  const bk = bucket();
  const r = await open();
  await r.loadIndex([], bk.fetch);
  const commit = async (st) => { bk.put(st); return r.snapshot(st.snapshot, bk.fetch); };
  // times: a fraction is refused before staging; negative times round trip
  ok((await kindOf(r.edit(null, [{ path: "n", bytes: enc.encode("hello"), mtime_ms: 1770000000000.25 }], bk.fetch, o))) === "Unsupported", `${name}: a fractional mtime_ms is Unsupported`);
  ok((await kindOf(r.edit(null, [{ path: "n", bytes: enc.encode("hello"), mtime_ms: 1 }], bk.fetch, { device: "d", time_ms: 1.5 }))) === "Unsupported", `${name}: a fractional time_ms is Unsupported`);
  // a folder of 5,000 files, each asked about in turn as before a sign-out: in step with their number, not with its square
  if (core === wasmCore) {
    const many = Array.from({ length: 5000 }, (_, i) => ({ path: `many/f${i}.txt`, bytes: enc.encode(`file ${i}`), mtime_ms: 1 })), mb = bucket(), st = await (await open()).edit(null, many, mb.fetch, o);
    mb.put(st);
    const asker = await open(), t0 = performance.now(), took = () => (performance.now() - t0) / 1000;
    await asker.loadIndex(st.index, mb.fetch);
    const snap = await asker.snapshot(st.snapshot, mb.fetch);
    let n = 0;
    while (n < many.length && took() < 15 && (await asker.packs(snap, many[n].path, mb.fetch))?.length && (await asker.holds(snap, many[n].path, many[n].bytes, mb.fetch))) n++;
    ok(n === many.length, `${name}: which packs hold each of 5,000 files of one folder, and that they do: ${n} files in ${took().toFixed(1)} s (at most 15)`);
  }
  // two pushes in a row on one repo, no loadIndex between them
  const p1 = await r.edit(null, [{ path: "a", bytes: enc.encode("one"), mtime_ms: -1000 }], bk.fetch, { device: "d", time_ms: -5 });
  const z1 = await commit(p1);
  ok(z1.time_ms === -5 && (await r.list(z1, "", bk.fetch))[0].mtime_ms === -1000, `${name}: negative times round trip`);
  const p2 = await r.edit(z1, [{ path: "b", bytes: enc.encode("two"), mtime_ms: 1 }, { path: "a-copy", bytes: enc.encode("one"), mtime_ms: 1 }], bk.fetch, o);
  const z2 = await commit(p2);
  ok(p1.index.every((id) => p2.index.includes(id)), `${name}: the second push's index list keeps the first push's index`);
  const reader = await open();
  await reader.loadIndex(p2.index, bk.fetch);
  ok(dec.decode(await reader.read(z2, "a", bk.fetch)) === "one" && dec.decode(await reader.read(z2, "b", bk.fetch)) === "two", `${name}: a fresh reader of HEAD's index reads both pushes' files`);
  // modes: setuid, setgid and sticky round trip and count in diff; file-type bits are refused
  const z3 = await commit(await r.edit(z2, [{ path: "s", bytes: enc.encode("x"), mtime_ms: 1, mode: 0o1755 }], bk.fetch, o));
  ok((await r.list(z3, "", bk.fetch)).find((n) => n.name === "s").mode === 0o1755, `${name}: a sticky mode (01755) round trips`);
  const z4 = await commit(await r.edit(z3, [{ path: "s", bytes: enc.encode("x"), mtime_ms: 1, mode: 0o755 }], bk.fetch, o));
  ok(JSON.stringify((await r.diff(z3, z4, bk.fetch)).map((d) => [d.path, d.kind])) === JSON.stringify([["s", "changed"]]), `${name}: dropping the sticky bit is a change in diff`);
  ok((await kindOf(r.edit(z4, [{ path: "s", bytes: enc.encode("x"), mtime_ms: 1, mode: 0o100644 }], bk.fetch, o))) === "Unsupported", `${name}: a mode with file-type bits is Unsupported`);
  // last change per path wins before anything is checked, and deletes apply before writes
  const z5 = await commit(await r.edit(z4, [{ path: "d/a", bytes: enc.encode("1"), mtime_ms: 1 }], bk.fetch, o));
  const flip = await kindOf(r.edit(z5, [{ path: "d", bytes: enc.encode("f"), mtime_ms: 1 }, { path: "d/a", bytes: null, mtime_ms: 1 }, { path: "d", bytes: enc.encode("g"), mtime_ms: 1 }], bk.fetch, o));
  ok(flip === null, `${name}: write d, delete d/a, write d: the directory becomes a file (got ${flip})`);
  const order = await kindOf(r.edit(z5, [{ path: "d", bytes: enc.encode("f"), mtime_ms: 1 }, { path: "d/a", bytes: null, mtime_ms: 1 }], bk.fetch, o));
  ok(order === null, `${name}: write d before deleting d/a (distinct paths, either order) is accepted (got ${order})`);
  const over = await kindOf(r.edit(z5, [{ path: "f", bytes: new Uint8Array(MAX_FILE_BYTES + 1), mtime_ms: 1 }, { path: "f", bytes: enc.encode("1"), mtime_ms: 1 }], bk.fetch, o));
  ok(over === null, `${name}: an oversized write superseded by a small one is accepted (got ${over})`);
  // (#13581) a directory into a file and back in one batch: delete d/a, write d, delete d, write d/a. Coalesced, that is
  // "delete d" and "write d/a"; the delete only undoes the batch's own file d, so the directory stays, with the new d/a
  const back = await r.edit(z5, [{ path: "d/a", bytes: null, mtime_ms: 1 }, { path: "d", bytes: enc.encode("x"), mtime_ms: 1 }, { path: "d", bytes: null, mtime_ms: 1 }, { path: "d/a", bytes: enc.encode("new"), mtime_ms: 2 }], bk.fetch, o).catch((e) => e);
  const zb = back instanceof Error ? null : await commit(back);
  ok(zb !== null && dec.decode(await r.read(zb, "d/a", bk.fetch)) === "new", `${name}: d/a -> file d -> d/a in one batch is accepted, d/a has its new bytes (#13581; got ${back instanceof Error ? back.kind ?? back : "ok"})`);
  // ...and a file into a directory and back: delete e, write e/f, delete e/f, write e
  const ze = await commit(await r.edit(z5, [{ path: "e", bytes: enc.encode("1"), mtime_ms: 1 }], bk.fetch, o));
  const fileBack = await r.edit(ze, [{ path: "e", bytes: null, mtime_ms: 1 }, { path: "e/f", bytes: enc.encode("x"), mtime_ms: 1 }, { path: "e/f", bytes: null, mtime_ms: 1 }, { path: "e", bytes: enc.encode("2"), mtime_ms: 2 }], bk.fetch, o).catch((e) => e);
  const zf = fileBack instanceof Error ? null : await commit(fileBack);
  ok(zf !== null && dec.decode(await r.read(zf, "e", bk.fetch)) === "2", `${name}: e -> e/f -> e in one batch is accepted, e has its new bytes (got ${fileBack instanceof Error ? fileBack.kind ?? fileBack : "ok"})`);
  // ...and a batch that writes d then deletes it, d a directory: the directory and its file stay as they were
  const undo = await r.edit(z5, [{ path: "d", bytes: enc.encode("x"), mtime_ms: 1 }, { path: "d", bytes: null, mtime_ms: 1 }], bk.fetch, o).catch((e) => e);
  const zu = undo instanceof Error ? null : await commit(undo);
  ok(zu !== null && dec.decode(await r.read(zu, "d/a", bk.fetch)) === "1", `${name}: write d then delete d over a directory leaves the directory and d/a (got ${undo instanceof Error ? undo.kind ?? undo : "ok"})`);
  // (deleting a directory's path the batch didn't write first is still refused)
  ok((await kindOf(r.edit(z5, [{ path: "d", bytes: null, mtime_ms: 1 }], bk.fetch, o))) === "Unsupported", `${name}: deleting a directory's path, not written in the batch, is still Unsupported`);
  // the index-file limit, reached by pushes on one repo (each adds one index file)
  const rl = await open();
  await rl.loadIndex([], bk.fetch);
  let i = 0, limit = null;
  for (; i <= MAX_INDEX_FILES && !limit; i++) limit = await kindOf(rl.edit(null, [{ path: `f${i}`, bytes: enc.encode(`v${i}`), mtime_ms: 1 }], bk.fetch, o));
  ok(limit === "TooLarge" && i === MAX_INDEX_FILES + 1, `${name}: push ${MAX_INDEX_FILES + 1} on one repo, one index file past the limit, is TooLarge (stopped at ${i}: ${limit})`);
}

// A failed load of the Wasm module isn't kept: the next call loads it again.
if (BOTH) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("offline"); };
  const { wasmCore: again } = await import("./cloud-core-wasm.ts?retry");
  const first = await kindOf(again.createConfig());
  globalThis.fetch = realFetch;
  const second = await kindOf(again.createConfig());
  ok(first !== null && second === null, `wasmCore: createConfig works after a failed module load (first ${first}, then ${second})`);
}

// (#13530) Each check below fails on one mutant of the stand-in that every check above let through. Stand-in only:
// checks 7 and 8 hand-build stand-in objects. Self-contained: its own volume, base snapshot and files.
{
  const config = await mockCore.createConfig();
  const keyFile = await mockCore.createKey("correct horse battery staple");
  const big = new Uint8Array(2.5 * 1024 * 1024).map((_, i) => i % 251);
  const repo = await mockCore.open(config, keyFile, "correct horse battery staple");
  const { fetch, put } = bucket();
  const s0 = await repo.edit(null, [{ path: "a.txt", bytes: enc.encode("alpha"), mtime_ms: 1 }, { path: "d/b.bin", bytes: enc.encode("b"), mtime_ms: 1 }], fetch, { device: "d", time_ms: 1 });
  put(s0); await repo.loadIndex(s0.index, fetch);
  const h2 = await repo.snapshot(s0.snapshot, fetch);
  {
    const repo2 = await mockCore.open(config, keyFile, "correct horse battery staple");
    const b2 = bucket();
    const opts = { device: "d", time_ms: 1 };
    // 1. Dedup against the loaded index: copying a 2.5 MiB file stages no data at all
    const t1 = await repo2.edit(null, [{ path: "big", bytes: big, mtime_ms: 1 }], b2.fetch, opts);
    b2.put(t1); await repo2.loadIndex(t1.index, b2.fetch);
    const g1 = await repo2.snapshot(t1.snapshot, b2.fetch);
    const t2 = await repo2.edit(g1, [{ path: "copy-of-big", bytes: big, mtime_ms: 2 }], b2.fetch, opts);
    ok(t2.packs.length === 0 && t2.objects.every((o) => o.role !== "data"), "a copy of a file already in the volume stages no data (dedup against the index)");
    // 2. In-batch dedup: two identical files in one edit share their chunk
    const t3 = await repo2.edit(null, [{ path: "x", bytes: enc.encode("same"), mtime_ms: 1 }, { path: "y", bytes: enc.encode("same"), mtime_ms: 1 }], bucket().fetch, opts);
    ok(t3.packs.length === 1 && t3.objects.filter((o) => o.role === "data").length === 1, "two identical files in one edit stage one chunk");
    // 3. TooLarge at the limit's edge
    const fresh2 = await mockCore.open(config, keyFile, "correct horse battery staple");
    ok((await kindOf(fresh2.edit(null, [{ path: "at", bytes: new Uint8Array(MAX_FILE_BYTES), mtime_ms: 1 }], bucket().fetch, opts))) === null, "a file of exactly MAX_FILE_BYTES is accepted");
    ok((await kindOf(fresh2.edit(null, [{ path: "over", bytes: new Uint8Array(MAX_FILE_BYTES + 1), mtime_ms: 1 }], bucket().fetch, opts))) === "TooLarge", "a file one byte over MAX_FILE_BYTES is TooLarge");
  }
  // 4. WeakKey on every parameter
  ok((await kindOf(mockCore.createKey("x", { N: MIN_KDF.N, r: MIN_KDF.r - 1, p: MIN_KDF.p }))) === "WeakKey", "r below the floor is WeakKey");
  ok((await kindOf(mockCore.createKey("x", { N: MIN_KDF.N, r: MIN_KDF.r, p: MIN_KDF.p - 1 }))) === "WeakKey", "p below the floor is WeakKey");
  // 5. Every malformed path form
  for (const bad of ["a/./b", "a//b", "a/", ".", ""]) {
    ok((await kindOf(repo.edit(h2, [{ path: bad, bytes: enc.encode("x"), mtime_ms: 0 }], fetch, { device: "d", time_ms: 1 }))) === "Unsupported", `the path ${JSON.stringify(bad)} is refused`);
  }
  // 6. diff sees mode-only, mtime-only and same-size content changes
  {
    const r = await mockCore.open(config, keyFile, "correct horse battery staple");
    const bk = bucket();
    const o = { device: "d", time_ms: 1 };
    const step = async (base, changes) => { const st = await r.edit(base, changes, bk.fetch, o); bk.put(st); await r.loadIndex(st.index, bk.fetch); return r.snapshot(st.snapshot, bk.fetch); };
    const z0 = await step(null, [{ path: "f", bytes: enc.encode("alpha"), mtime_ms: 1, mode: 0o644 }]);
    const kinds = async (z) => (await r.diff(z0, z, bk.fetch)).map((d) => `${d.path}:${d.kind}`).join();
    ok((await kinds(await step(z0, [{ path: "f", bytes: enc.encode("alpha"), mtime_ms: 1, mode: 0o600 }]))) === "f:changed", "diff: a mode-only change is a change");
    ok((await kinds(await step(z0, [{ path: "f", bytes: enc.encode("alpha"), mtime_ms: 2, mode: 0o644 }]))) === "f:changed", "diff: an mtime-only change is a change");
    ok((await kinds(await step(z0, [{ path: "f", bytes: enc.encode("alphb"), mtime_ms: 1, mode: 0o644 }]))) === "f:changed", "diff: a same-size content change is a change");
    ok((await kinds(await step(z0, [{ path: "f", bytes: enc.encode("alpha"), mtime_ms: 1, mode: 0o644 }]))) === "", "diff: an identical rewrite is no change");
  }
  // 7. read refuses a node whose size disagrees with its chunks; 8. a well-hashed object that isn't a snapshot
  {
    const r = await mockCore.open(config, keyFile, "correct horse battery staple");
    const bk = bucket();
    const chunk = enc.encode("abc");
    const cid = await sha256(chunk);
    const tagged = new Uint8Array(chunk.length + 1); tagged[0] = 0x44; tagged.set(chunk, 1);
    const pid = await sha256(tagged);
    bk.m.set(`data/${pid.slice(0, 2)}/${pid}`, tagged);
    const iid = await sha256(enc.encode(JSON.stringify({ blobs: { [cid]: pid } })));
    bk.m.set(`index/${iid}`, enc.encode(JSON.stringify({ blobs: { [cid]: pid } })));
    await r.loadIndex([iid], bk.fetch);
    const snapBytes = enc.encode(JSON.stringify({ v: 1, mock: true, time_ms: 1, device: "d", tree: { x: { size: 10, mtime_ms: 1, mode: 0o644, blobs: [cid] } } }));
    const sid = await sha256(snapBytes);
    bk.m.set(`snapshots/${sid}`, snapBytes);
    const z = await r.snapshot(sid, bk.fetch);
    ok((await kindOf(r.read(z, "x", bk.fetch))) === "CorruptBlob", "a node whose size disagrees with its chunks is CorruptBlob");
    const notSnap = enc.encode(JSON.stringify({ hello: "world" }));
    const nid = await sha256(notSnap);
    bk.m.set(`snapshots/${nid}`, notSnap);
    ok((await kindOf(r.snapshot(nid, bk.fetch))) === "CorruptBlob", "a well-hashed object that isn't a snapshot is CorruptBlob");
  }
}

// (Codex review of #13525: one check per finding, numbered as in the review at 0dcfac9)
{
  const config = await mockCore.createConfig();
  const keyFile = await mockCore.createKey("pw");
  const r = await mockCore.open(config, keyFile, "pw");
  const bk = bucket();
  const o = { device: "d", time_ms: 1 };
  const step = async (base, changes) => { const st = await r.edit(base, changes, bk.fetch, o); bk.put(st); await r.loadIndex(st.index, bk.fetch); return [st, await r.snapshot(st.snapshot, bk.fetch)]; };
  const putHashed = async (prefix, bytes) => { const id = await sha256(bytes); bk.m.set(`${prefix}/${id}`, bytes); return id; };
  // 1. names that are Object.prototype properties are ordinary files
  const names = ["__proto__", "constructor", "toString", "hasOwnProperty"];
  const [st1, z1] = await step(null, names.map((n) => ({ path: n, bytes: enc.encode("x"), mtime_ms: 1 })));
  ok(st1.declared_bytes === names.length, "codex 1: __proto__, constructor and friends are all stored (declared_bytes)");
  ok((await Promise.all(names.map((n) => r.read(z1, n, bk.fetch).then((b) => dec.decode(b))))).every((t) => t === "x"), "codex 1: each reads back");
  ok((await r.diff(null, z1, bk.fetch)).map((d) => d.kind).join() === "added,added,added,added", "codex 1: each is added in the diff");
  const [, z1b] = await step(z1, names.map((n) => ({ path: n, bytes: null, mtime_ms: 2 })));
  ok((await r.diff(z1, z1b, bk.fetch)).every((d) => d.kind === "removed") && (await r.diff(z1, z1b, bk.fetch)).length === 4, "codex 1: each is removed when deleted");
  const [, z1c] = await step(null, [{ path: "constructor/a", bytes: enc.encode("y"), mtime_ms: 1 }]);
  ok(dec.decode(await r.read(z1c, "constructor/a", bk.fetch)) === "y", "codex 1: constructor/a is an ordinary path");
  // 2. an index mapping one blob to another blob's pack is caught on read
  const [st2, z2] = await step(null, [{ path: "a", bytes: enc.encode("alpha"), mtime_ms: 1 }, { path: "b", bytes: enc.encode("bravo"), mtime_ms: 1 }]);
  const blobA = await sha256(enc.encode("alpha")), blobB = await sha256(enc.encode("bravo"));
  const packOf = Object.fromEntries(JSON.parse(dec.decode(st2.objects.find((x) => x.role === "index").bytes)).blobs ? Object.entries(JSON.parse(dec.decode(st2.objects.find((x) => x.role === "index").bytes)).blobs) : []);
  const lying = await putHashed("index", enc.encode(JSON.stringify({ blobs: { [blobA]: packOf[blobB], [blobB]: packOf[blobB] } })));
  const r2 = await mockCore.open(config, keyFile, "pw");
  await r2.loadIndex([lying], bk.fetch);
  ok((await kindOf(r2.read(await r2.snapshot(z2.id, bk.fetch), "a", bk.fetch))) === "CorruptBlob", "codex 2: an index pointing a blob at another blob's pack is CorruptBlob, not the other file's bytes");
  // 3. a file whose bytes equal a loaded index file never collides with it
  const idxBytes = st2.objects.find((x) => x.role === "index").bytes;
  const [st3] = await step(z2, [{ path: "copy-of-index", bytes: idxBytes, mtime_ms: 1 }]);
  ok(new Set([st3.snapshot, ...st3.index, ...st3.packs]).size === 1 + st3.index.length + st3.packs.length, "codex 3: snapshot, index files and packs stay distinct when a file holds an index's bytes");
  // 4. the read limit
  const bigSnap = await putHashed("snapshots", enc.encode(JSON.stringify({ v: 1, time_ms: 1, tree: { huge: { size: MAX_FILE_BYTES + 1, mtime_ms: 1, mode: 420, blobs: [] } } })));
  const r4 = await mockCore.open(config, keyFile, "pw");
  ok((await kindOf(r4.read(await r4.snapshot(bigSnap, bk.fetch), "huge", bk.fetch))) === "TooLarge", "codex 4: reading a node over MAX_FILE_BYTES is TooLarge before any fetch");
  // 5. malformed objects are CorruptBlob or BadKey, never a raw exception
  for (const [label, body] of [["not JSON", "{"], ["null", "null"], ["tree: null", JSON.stringify({ v: 1, time_ms: 1, tree: null })],
    ["version only, no tree", JSON.stringify({ v: 1, time_ms: 1 })], ["tree, wrong version", JSON.stringify({ v: 2, time_ms: 1, tree: {} })],
    ["a bad entry", JSON.stringify({ v: 1, time_ms: 1, tree: { f: { size: "1", mtime_ms: 1, mode: 420, blobs: [] } } })],
    // (#13580: a path that is both a file and a directory, at the root and deeper; the file's entry first or last)
    ["a file f and a file f/g under it", JSON.stringify({ v: 1, time_ms: 1, tree: { f: { size: 0, mtime_ms: 1, mode: 420, blobs: [] }, "f/g": { size: 0, mtime_ms: 1, mode: 420, blobs: [] } } })],
    ["a file a/b and a file a/b/c/d under it, listed first", JSON.stringify({ v: 1, time_ms: 1, tree: { "a/b/c/d": { size: 0, mtime_ms: 1, mode: 420, blobs: [] }, "a/b": { size: 0, mtime_ms: 1, mode: 420, blobs: [] } } })]]) {
    const id = await putHashed("snapshots", enc.encode(body));
    const rr = await mockCore.open(config, keyFile, "pw");
    ok((await kindOf(rr.snapshot(id, bk.fetch))) === "CorruptBlob", `codex 5: a snapshot that is ${label} is CorruptBlob`);
  }
  // (#13580's check stays linear in a path's depth: a snapshot naming one file 65536 segments deep loads in
  //  milliseconds, never one rebuilt ancestor at a time)
  {
    const deep = Array.from({ length: 65536 }, () => "a").join("/");
    const deepId = await putHashed("snapshots", enc.encode(JSON.stringify({ v: 1, time_ms: 1, tree: { [deep]: { size: 0, mtime_ms: 1, mode: 420, blobs: [] }, x: { size: 0, mtime_ms: 1, mode: 420, blobs: [] } } })));
    const rd = await mockCore.open(config, keyFile, "pw");
    const t0 = performance.now();
    const loaded = await kindOf(rd.snapshot(deepId, bk.fetch));
    const ms = performance.now() - t0;
    ok(loaded === null && ms < 1000, `#13580: a snapshot with a file 65536 segments deep loads in ${ms.toFixed(1)} ms (under 1 s)`);
  }
  const badIdx = await putHashed("index", enc.encode("{"));
  ok((await kindOf((await mockCore.open(config, keyFile, "pw")).loadIndex([badIdx], bk.fetch))) === "CorruptBlob", "codex 5: an index that isn't JSON is CorruptBlob");
  const five = enc.encode("abcde"), fiveId = await sha256(five);
  const tagged = new Uint8Array(6); tagged[0] = 0x44; tagged.set(five, 1);
  const packId = await sha256(tagged); bk.m.set(`data/${packId.slice(0, 2)}/${packId}`, tagged);
  const idx5 = await putHashed("index", enc.encode(JSON.stringify({ blobs: { [fiveId]: packId } })));
  const short = await putHashed("snapshots", enc.encode(JSON.stringify({ v: 1, time_ms: 1, tree: { f: { size: 4, mtime_ms: 1, mode: 420, blobs: [fiveId] } } })));
  const r5 = await mockCore.open(config, keyFile, "pw"); await r5.loadIndex([idx5], bk.fetch);
  ok((await kindOf(r5.read(await r5.snapshot(short, bk.fetch), "f", bk.fetch))) === "CorruptBlob", "codex 5: a 4-byte node backed by 5 bytes is CorruptBlob");
  ok((await kindOf(mockCore.open(config, enc.encode("null"), "pw"))) === "BadKey", "codex 5: a JSON null key file is BadKey");
  // 6. KDF parameters: invalid ones are refused when writing; open accepts existing lower costs (documented contract)
  for (const k of [{ N: NaN, r: 8, p: 1 }, { N: MIN_KDF.N + 1, r: 8, p: 1 }, { N: MIN_KDF.N, r: 8.5, p: 1 }, { N: Infinity, r: 8, p: 1 }]) {
    ok((await kindOf(mockCore.createKey("pw", k))) === "WeakKey", `codex 6: createKey refuses N=${k.N} r=${k.r} p=${k.p}`);
  }
  const lower = JSON.parse(dec.decode(keyFile)); lower.N = MIN_KDF.N / 2;
  ok((await kindOf(mockCore.open(config, enc.encode(JSON.stringify(lower)), "pw"))) === null, "codex 6: open accepts an existing key file with a lower (valid) cost; the floor is for keys the core writes");
  // 8. deleting a directory's path is refused, never a silent no-op
  const [, z8] = await step(null, [{ path: "d/a", bytes: enc.encode("1"), mtime_ms: 1 }, { path: "d/b", bytes: enc.encode("2"), mtime_ms: 1 }]);
  ok((await kindOf(r.edit(z8, [{ path: "d", bytes: null, mtime_ms: 2 }], bk.fetch, o))) === "Unsupported", "codex 8: deleting a directory's path is Unsupported");
  // 9. the commit validator's limits are refused before upload
  const many = Array.from({ length: MAX_STAGED_PACKS + 1 }, (_, i) => ({ path: `f${i}`, bytes: enc.encode(`v${i}`), mtime_ms: 1 }));
  ok((await kindOf((await mockCore.open(config, keyFile, "pw")).edit(null, many, bk.fetch, o))) === "TooLarge", "codex 9: more packs than the validator allows is TooLarge");
  const r9 = await mockCore.open(config, keyFile, "pw");
  const ids = [];
  for (let i = 0; i < MAX_INDEX_FILES; i++) ids.push(await putHashed("index", enc.encode(JSON.stringify({ blobs: {}, n: i }))));
  await r9.loadIndex(ids, bk.fetch);
  ok((await kindOf(r9.edit(null, [{ path: "new", bytes: enc.encode("chunk"), mtime_ms: 1 }], bk.fetch, o))) === "TooLarge", "codex 9: one more index file than the validator allows is TooLarge");
  // backlog: a write then a delete of one path in a batch stages nothing for it
  const stB = await (await mockCore.open(config, keyFile, "pw")).edit(null, [{ path: "x", bytes: enc.encode("gone"), mtime_ms: 1 }, { path: "x", bytes: null, mtime_ms: 2 }], bk.fetch, o);
  ok(stB.packs.length === 0 && stB.declared_bytes === 0 && stB.objects.length === 1, "codex backlog: a write then a delete of one path stages no data");
}

// (Codex review of #13525, round 2, at 4f2e8e4)
{
  const config = await mockCore.createConfig();
  const keyFile = await mockCore.createKey("pw");
  const o = { device: "d", time_ms: 1 };
  // r2-1. a time the snapshot can't hold is refused before staging; negative (pre-1970) times round trip
  const r = await mockCore.open(config, keyFile, "pw");
  const bk = bucket();
  ok((await kindOf(r.edit(null, [{ path: "notes.txt", bytes: enc.encode("hello"), mtime_ms: 1770000000000.25 }], bk.fetch, o))) === "Unsupported", "r2-1: a fractional mtime_ms is Unsupported, before anything is staged");
  ok((await kindOf(r.edit(null, [{ path: "notes.txt", bytes: enc.encode("hello"), mtime_ms: 1 }], bk.fetch, { device: "d", time_ms: 1.5 }))) === "Unsupported", "r2-1: a fractional time_ms is Unsupported");
  const negTimes = async () => {
    const neg = await r.edit(null, [{ path: "old", bytes: enc.encode("1969"), mtime_ms: -1000 }], bk.fetch, { device: "d", time_ms: -5 });
    bk.put(neg);
    const zn = await (await mockCore.open(config, keyFile, "pw")).snapshot(neg.snapshot, bk.fetch);
    return zn.time_ms === -5 && (await r.list(zn, "", bk.fetch))[0].mtime_ms === -1000;
  };
  ok(await negTimes().catch(() => false), "r2-1: negative times round trip (snapshot time and file mtime)");
  // r2-2. two pushes in a row on one repo, without a loadIndex between them, keep both files readable
  const r2 = await mockCore.open(config, keyFile, "pw");
  const b2 = bucket();
  await r2.loadIndex([], b2.fetch);
  const p1 = await r2.edit(null, [{ path: "a", bytes: enc.encode("one"), mtime_ms: 1 }], b2.fetch, o);
  b2.put(p1);
  const p2 = await r2.edit(await r2.snapshot(p1.snapshot, b2.fetch), [{ path: "b", bytes: enc.encode("two"), mtime_ms: 1 }, { path: "a-copy", bytes: enc.encode("one"), mtime_ms: 1 }], b2.fetch, o);
  b2.put(p2);
  ok(p2.packs.length === 1, "r2-2: the second push dedups against the first push's blobs (only \"two\" is uploaded)");
  ok(p2.index.length === 2 && p2.index.includes(p1.index[0]), "r2-2: the second push's index list keeps the first push's index file");
  const reader = await mockCore.open(config, keyFile, "pw");
  await reader.loadIndex(p2.index, b2.fetch);
  const z2 = await reader.snapshot(p2.snapshot, b2.fetch);
  ok(dec.decode(await reader.read(z2, "a", b2.fetch)) === "one" && dec.decode(await reader.read(z2, "b", b2.fetch)) === "two", "r2-2: a fresh reader of HEAD's index reads both files");
  await r2.loadIndex([], b2.fetch);
  const p3 = await r2.edit(null, [{ path: "a", bytes: enc.encode("one"), mtime_ms: 1 }], b2.fetch, o);
  ok(p3.packs.length === 1 && p3.index.length === 1, "r2-2: loadIndex still replaces the loaded set");
  // modes: setuid, setgid and sticky are kept; anything past 0o7777 is refused
  const p4 = await r2.edit(null, [{ path: "s", bytes: enc.encode("x"), mtime_ms: 1, mode: 0o1755 }], b2.fetch, o);
  b2.put(p4);
  ok((await r2.list(await r2.snapshot(p4.snapshot, b2.fetch), "", b2.fetch))[0].mode === 0o1755, "a sticky mode (01755) round trips");
  ok((await kindOf(r2.edit(null, [{ path: "s", bytes: enc.encode("x"), mtime_ms: 1, mode: 0o100644 }], b2.fetch, o))) === "Unsupported", "a mode with file-type bits (0o100644) is Unsupported");
  // backlog items: KDF limits, an index whose blob map isn't an object
  for (const k of [{ N: 4294967297, r: 8, p: 1 }, { N: 2 ** 32, r: 8, p: 1 }, { N: MIN_KDF.N, r: 2 ** 32, p: 1 }])
    ok((await kindOf(mockCore.createKey("pw", k))) === "WeakKey", `r2 backlog: createKey refuses N=${k.N} r=${k.r} p=${k.p} (WeakKey)`);
  ok((await kindOf(mockCore.createKey("pw", { N: 2 ** 20, r: 8, p: 1 }))) === "TooLarge", "r2 backlog: a valid KDF over the memory budget is TooLarge");
  const one = JSON.parse(dec.decode(keyFile)); one.N = 1;
  ok((await kindOf(mockCore.open(config, enc.encode(JSON.stringify(one)), "pw"))) === "BadKey", "r2 backlog: a key file with N=1 is BadKey");
  const arr = enc.encode(JSON.stringify({ blobs: [] })), arrId = await sha256(arr);
  b2.m.set(`index/${arrId}`, arr);
  ok((await kindOf((await mockCore.open(config, keyFile, "pw")).loadIndex([arrId], b2.fetch))) === "CorruptBlob", "r2 backlog: an index whose blobs is an array is CorruptBlob");
}

// The TESTS review of #13552, folded in, on each core: special mode bits, nested deletes and adds in either order,
// an emptied nested ancestor replaced by a file (sagebrush#13615, fixed), and the index-file cap at its edge.
for (const core of BOTH ? [mockCore, wasmCore] : [mockCore]) {
  const name = core === wasmCore ? "wasmCore" : "mockCore";
  const PW = "public-review-fixture-password";
  const config = await core.createConfig(), keyFile = await core.createKey(PW);
  const repo = await core.open(config, keyFile, PW);
  const m = new Map();
  const fetch = async (k, r) => { if (!m.has(k)) throw Object.assign(new Error("missing"), { status: 404 }); return r ? m.get(k).slice(r.start, r.end + 1) : m.get(k); };
  const save = async (st) => { for (const o of st.objects) m.set(o.key, o.bytes); return repo.snapshot(st.snapshot, fetch); };
  const opts = { device: "review", time_ms: 1 };
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const modes = [0o4755, 0o2755, 0o1755, 0o7755];
  const h = await save(await repo.edit(null, modes.map((mode, i) => ({ path: "m" + i, bytes: Uint8Array.of(i), mtime_ms: 1, mode })), fetch, opts));
  ok(JSON.stringify((await repo.list(h, "", fetch)).map((n) => n.mode)) === JSON.stringify(modes), `review ${name}: setuid, setgid, sticky and all three round trip`);
  const h2 = await save(await repo.edit(h, modes.map((_, i) => ({ path: "m" + i, bytes: Uint8Array.of(i), mtime_ms: 1, mode: 0o755 })), fetch, opts));
  ok((await repo.diff(h, h2, fetch)).length === 4, `review ${name}: a mode-only change to each is in the diff`);
  const ch = (path, bytes) => ({ path, bytes, mtime_ms: 1 });
  const a = await save(await repo.edit(null, [ch("d/e/a", Uint8Array.of(1))], fetch, opts));
  for (const changes of [[ch("d/e/a", null), ch("d/e/b", Uint8Array.of(2))], [ch("d/e/b", Uint8Array.of(2)), ch("d/e/a", null)]]) {
    const b = await save(await repo.edit(a, changes, fetch, opts));
    ok(same(await repo.read(b, "d/e/b", fetch), Uint8Array.of(2)) && JSON.stringify((await repo.list(b, "d/e", fetch)).map((n) => n.name)) === '["b"]',
      `review ${name}: a nested delete and add, ${changes[0].bytes === null ? "delete" : "add"} first`);
  }
  let replaced = null;
  try { replaced = await save(await repo.edit(a, [ch("d", Uint8Array.of(9)), ch("d/e/a", null)], fetch, opts)); } catch (e) { replaced = e?.kind ?? String(e); }
  const replacedOk = typeof replaced === "object" && replaced !== null && same(await repo.read(replaced, "d", fetch), Uint8Array.of(9));
  ok(replacedOk, `review ${name}: a file replaces d once deleting d/e/a empties it (sagebrush#13615; got ${typeof replaced === "string" ? replaced : "a snapshot"})`);
  // (but never a directory that still holds something this batch didn't empty: d/f/x untouched keeps d a directory)
  const two = await save(await repo.edit(null, [ch("d/e/a", Uint8Array.of(1)), ch("d/f/x", Uint8Array.of(7))], fetch, opts));
  ok(await kindOf(repo.edit(two, [ch("d/e/a", null), ch("d", Uint8Array.of(9))], fetch, opts)) === "Unsupported" &&
    same(await repo.read(two, "d/f/x", fetch), Uint8Array.of(7)), `review ${name}: a file never replaces a directory with untouched contents (d/f/x kept)`);
  // (an emptied chain 65,536 directories deep replaced by a file: no trap or stack overflow, and the core keeps
  //  answering, both snapshots readable; the rows after this one run on the same core)
  const deep = "d/".repeat(65536) + "a";
  let deepGot;
  try {
    const s1 = await save(await repo.edit(null, [ch(deep, Uint8Array.of(1))], fetch, opts));
    const s2 = await save(await repo.edit(s1, [ch(deep, null), ch("d", Uint8Array.of(2))], fetch, opts));
    deepGot = same(await repo.read(s2, "d", fetch), Uint8Array.of(2)) && same(await repo.read(s1, deep, fetch), Uint8Array.of(1));
  } catch (e) { deepGot = e?.kind ?? String(e?.message ?? e); }
  ok(deepGot === true, `review ${name}: an emptied chain 65,536 deep becomes a file, no trap (got ${deepGot})`);
  // (a folder's own changes: there with nothing in it, gone if it's empty, and beside a file's of the same path. The stand-in
  //  keeps files alone, and says so)
  const dir = (path, folder) => ({ path, bytes: null, folder, mtime_ms: 0 }), shown = async (h, d = "") => (await repo.list(h, d, fetch)).map((n) => n.name + (n.type === "dir" ? "/" : "")).sort().join(" ");
  if (repo.constructor.name === "MockRepo") ok(await kindOf(repo.edit(null, [dir("e", true)], fetch, opts)) === "Unsupported", `review ${name}: an empty folder is refused`);
  else {
    const e1 = await save(await repo.edit(null, [ch("e/x", Uint8Array.of(1)), ch("f", Uint8Array.of(2)), dir("a/b", true)], fetch, opts));
    ok(await shown(e1) === "a/ e/ f" && await shown(e1, "a") === "b/" && await shown(e1, "a/b") === "", `review ${name}: a folder with nothing in it is there`);
    const e2 = await save(await repo.edit(e1, [dir("e", true), ch("e/x", null), dir("f", true), ch("f", null), dir("a/b", false), ch("a", Uint8Array.of(3))], fetch, opts));
    ok(await shown(e2) === "a e/ f/" && await shown(e2, "e") === "", `review ${name}: kept once its last file is gone; a folder for a file, and a file for a folder (${await shown(e2)})`);
    ok(await shown(await save(await repo.edit(e1, [dir("e", false), dir("nothing", false)], fetch, opts))) === "a/ e/ f", `review ${name}: one with something in it stays`);
    ok(await kindOf(repo.edit(e1, [{ ...dir("n", true), bytes: Uint8Array.of(1) }], fetch, opts)) === "Unsupported" && await kindOf(repo.edit(e1, [dir("f", true)], fetch, opts)) === "Unsupported", `review ${name}: a folder with bytes, or over a file, is refused`);
  }
  // (the index-file cap: 1000 distinct loaded index files, then one edit more is TooLarge; 999 plus one fits, an edit
  //  adding nothing writes no index file at the cap, and a refused edit leaves the committed data readable)
  const ids = [];
  for (let i = 0; i < MAX_INDEX_FILES; i++) {
    await repo.loadIndex([], fetch);
    const st = await repo.edit(null, [{ path: "p", bytes: Uint8Array.of(i & 255, i >> 8), mtime_ms: i }], fetch, opts);
    for (const o of st.objects) m.set(o.key, o.bytes);
    ids.push(st.index[0]);
  }
  ok(new Set(ids).size === MAX_INDEX_FILES, `review ${name}: ${MAX_INDEX_FILES} distinct index files`);
  await repo.loadIndex(ids, fetch);
  const change = { path: "new", bytes: Uint8Array.of(1, 2, 3, 4), mtime_ms: 0 };
  ok(await kindOf(repo.edit(null, [change], fetch, opts)) === "TooLarge", `review ${name}: one edit past ${MAX_INDEX_FILES} index files is TooLarge`);
  await repo.loadIndex(ids.slice(0, MAX_INDEX_FILES - 1), fetch);
  const st = await repo.edit(null, [change], fetch, opts);
  const hc = await save(st);
  ok(st.index.length === MAX_INDEX_FILES, `review ${name}: ${MAX_INDEX_FILES - 1} plus one fits`);
  const none = await repo.edit(hc, [], fetch, { ...opts, time_ms: 2 });
  ok(none.index.length === MAX_INDEX_FILES && none.packs.length === 0 && none.objects.length === 1, `review ${name}: an edit adding nothing at the cap writes only its snapshot`);
  ok(await kindOf(repo.edit(hc, [{ ...change, path: "next", bytes: Uint8Array.of(5) }], fetch, { ...opts, time_ms: 3 })) === "TooLarge" &&
    same(await repo.read(hc, "new", fetch), change.bytes), `review ${name}: a refused edit at the cap leaves the committed data readable`);
}

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
