// ci: inline (ci.yml's cloud-core job runs it: write DIR, cargo test --test review, read DIR)
// The TESTS review of #13552: the BUILT .wasm against rustic_core, both ways, through a directory (ci.yml's
// cloud-core job; locally after node scripts/build-cloud-core.mjs):
//   bun web/workspace/test-cloud-core-interop.mjs write DIR   the .wasm writes a repository (size boundaries around the
//                                                             1 MiB chunk, a file over 8 MiB across packs) to DIR/wasm-repo,
//                                                             after its own reads, a corrupt, truncated and missing pack;
//   CLOUD_CORE_INTEROP=DIR cargo test --locked --test review  (in cloud-core/) rustic checks and restores it, and writes
//                                                             rustic repositories, compression on and off, to DIR;
//   bun web/workspace/test-cloud-core-interop.mjs read DIR    the .wasm reads those: two snapshots, a 9 MiB file, an
//                                                             empty one, a symlink and their diff.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { wasmCore } from "./cloud-core-wasm.ts";
import { keepParts } from "./cloud-volume.ts";
import { openCopy } from "./copy-reader.ts";

const [mode, dir] = process.argv.slice(2);
if (!["write", "read"].includes(mode) || !dir) throw new Error("usage: test-cloud-core-interop.mjs write|read DIR");
const PASS = "public-review-fixture-password";
let failures = 0;
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };
const missing = () => Object.assign(new Error("missing"), { status: 404 });
const kindOf = (p) => p.then(() => null, (e) => e?.kind ?? String(e));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

if (mode === "write") {
  const M = 1 << 20;
  const config = await wasmCore.createConfig();
  const key = await wasmCore.createKey(PASS);
  const repo = await wasmCore.open(config, key, PASS);
  const objects = new Map();
  let fetched = 0;
  const fetch = async (k, r) => {
    if (!objects.has(k)) throw missing();
    const bytes = r ? objects.get(k).subarray(r.start, r.end + 1) : objects.get(k);
    fetched += bytes.length;
    return bytes;
  };
  const files = [0, 1, M - 1, M, M + 1, 8 * M + 1].map((n, j) => {
    const bytes = new Uint8Array(n);
    for (let i = 0; i < n; i++) bytes[i] = (i * 17 + j * 31) % 251;
    return { path: "f" + j, bytes, mtime_ms: 0 };
  });
  const staged = await repo.edit(null, files, fetch, { device: "interop", time_ms: 1 });
  for (const o of staged.objects) objects.set(o.key, o.bytes);
  await repo.loadIndex(staged.index, fetch);
  const head = await repo.snapshot(staged.snapshot, fetch);
  for (const f of files) ok(same(await repo.read(head, f.path, fetch), f.bytes), `the .wasm reads back ${f.bytes.length} bytes`);
  const pack = staged.objects.find((o) => o.role === "data");
  // (of a large pack only the file's own bytes; an answer of another length isn't one)
  fetched = 0;
  ok(same(await repo.read(head, "f1", fetch), files[1].bytes) && fetched < M, `a file of one byte, in a pack of ${pack.bytes.length}: ${fetched} bytes fetched`);
  ok(await kindOf(repo.read(head, "f1", (k) => fetch(k))) === "CorruptBlob", "…the whole pack in the part's place is CorruptBlob");
  ok(await kindOf(repo.read(head, "f1", (k, r) => r ? Promise.reject(Object.assign(new Error("416"), { status: 416 })) : fetch(k))) === "CorruptBlob", "…and so is a pack that ends before it");
  // (a host's saved folder, read by the page from whole objects)
  {
    const all = new Map([["repo/config", config], ["repo/keys/k", key], ...[...objects].map(([k, b]) => [`repo/${k}`, b])]);
    const copy = await openCopy({ password: PASS, keys: async () => ["k"], object: async (k) => all.get(k) });
    await copy.at({ snapshot: staged.snapshot, index: staged.index });
    ok((await copy.list("")).length === files.length && same(await copy.read("f1"), files[1].bytes) && same(await copy.read("f5"), files[5].bytes), "a copy read from whole objects, its pack a large one");
  }
  const good = pack.bytes;
  const flipped = good.slice(); flipped[flipped.length >> 1] ^= 1;
  for (const [name, bytes] of [["truncated", good.slice(0, good.length >> 1)], ["changed", flipped]]) {
    objects.set(pack.key, bytes);
    ok(await kindOf(repo.read(head, "f5", fetch)) === "CorruptBlob", `a ${name} pack is CorruptBlob`);
  }
  objects.delete(pack.key);
  ok(await kindOf(repo.read(head, "f1", fetch)) === "MissingBlob", "a missing pack is MissingBlob");
  // Files read one after another, their folders' lists in a large pack and they in a small one: each is asked for once.
  {
    const repo = await wasmCore.open(config, key, PASS), objects = new Map(), pad = "n".repeat(150);
    let asked = 0;
    const fetch = async (k, r) => { asked++; if (!objects.has(k)) throw missing(); return r ? objects.get(k).slice(r.start, r.end + 1) : objects.get(k); };
    const names = Array.from({ length: 1200 }, (_, i) => `a/b/d${i % 60}/${pad}${i}`), text = (i) => new TextEncoder().encode(`file ${i}`);
    const s = await repo.edit(null, names.map((path, i) => ({ path, bytes: text(i), mtime_ms: i })), fetch, { device: "", time_ms: 3 });
    for (const o of s.objects) objects.set(o.key, o.bytes);
    await repo.loadIndex(s.index, fetch);
    const head = await repo.snapshot(s.snapshot, fetch), packs = s.objects.filter((o) => o.role === "data");
    const all = async (f) => { asked = 0; for (const [i, p] of names.entries()) if (!same(await repo.read(head, p, f), text(i))) return -1; return asked; };
    const kept = keepParts(fetch), n = await all(kept);
    ok(packs.length === 2 && packs.every((o) => o.bytes.length < 16 * M) && n > 2 && n <= 12, `${names.length} files of 60 folders: ${n} requests`);
    ok(await all(kept) === 0, "…again: none");
    // (the repository keeps the last small packs itself, till its index is read again)
    kept.clear(); await repo.loadIndex(s.index, fetch);
    ok(await all(kept) === n, "…and once let go of, all are asked for anew");
    ok(await all(keepParts(fetch, 1 << 16)) > n, "…with little room, right as well");
    // (what is kept can't be spoilt by who was given it)
    const [k, r] = [packs[0].key, { start: 5, end: 9 }], first = await kept(k, r);
    first.fill(0);
    (await kept(k, r)).fill(0);
    ok(same(await kept(k, r), objects.get(k).subarray(5, 10)), "a part given out is a copy");
    let views = 0;
    const own = keepParts(async () => { views++; return Buffer.from("0123456789").subarray(2, 5); });
    (await own("x")).fill(0); (await own("x")).fill(0);
    ok(views === 1 && Buffer.from(await own("x")).toString() === "234", "…also of a view of something larger");
  }
  // Files read one after another, as a new device does: of their large pack a few parts, then all of it; the rest once.
  {
    const repo = await wasmCore.open(config, key, PASS), objects = new Map(), names = Array.from({ length: 120 }, (_, i) => `a/b/d${i % 12}/f${i}`);
    let asked = 0, bytes = 0, x = 1;
    const fetch = async (k, r) => { if (!objects.has(k)) throw missing(); const o = objects.get(k), b = r ? o.slice(r.start, r.end + 1) : o; asked++; bytes += b.length; return b; };
    const text = names.map((_, i) => Uint8Array.from({ length: i % 2 ? 9000 : 20 }, () => (x = (x * 48271) % 2147483647) & 255));
    const s = await repo.edit(null, names.map((path, i) => ({ path, bytes: text[i], mtime_ms: i })), fetch, { device: "", time_ms: 3 });
    for (const o of s.objects) objects.set(o.key, o.bytes);
    await repo.loadIndex(s.index, fetch);
    const head = await repo.snapshot(s.snapshot, fetch), packs = s.objects.filter((o) => o.role === "data"), size = packs.reduce((n, o) => n + o.bytes.length, 0);
    const all = async (f, list = names) => { asked = bytes = 0; for (const [i, p] of list.entries()) if (!same(await repo.read(head, p, f), text[i])) return -1; return asked; };
    const kept = keepParts(fetch), n = await all(kept);
    ok(size > 1 << 19 && n === packs.length + 1 + 8 && bytes < size + 80000, `${names.length} files, ${size} bytes in ${packs.length} packs: ${n} requests, ${bytes} bytes`);
    ok(await all(kept) === 0, "…again: none");
    // (the repository keeps the last small packs itself, till its index is read again)
    kept.clear(); await repo.loadIndex(s.index, fetch);
    ok(await all(kept) === n, "…and once let go of, all are asked for anew");
    const back = async (f) => { asked = bytes = 0; for (let i = names.length; i--;) if (!same(await repo.read(head, names[i], f), text[i])) return -1; return asked; };
    const some = await back(keepParts(fetch, 1 << 22));
    ok(some > 0 && some < 40 && bytes < size + 160000, `…backwards, in blocks of 64 KB: ${some} requests, ${bytes} bytes`);
    ok(await all(keepParts(fetch, 1 << 16), names.slice(0, 40)) > n, "…with little room, right as well");
    // (what is kept can't be spoilt by who was given it, the first time or later)
    let from = 0;
    const own = keepParts(async (k) => { from++; return Uint8Array.of(1, 2, 3); });
    (await own("x")).fill(0); (await own("x")).fill(0);
    ok(from === 1 && [...await own("x")].join() === "1,2,3", "what is given out is a copy");
    // (room for three of these: what was used longest ago goes, one of more than half the room is never kept)
    const asks = [], three = keepParts(async (k) => { asks.push(k); return new Uint8Array(k === "big" ? 160 : 100); }, 310);
    for (const k of ["a", "b", "c", "a", "d", "a", "c", "b", "big", "big", "a", "c", "b"]) await three(k);
    ok(asks.join() === "a,b,c,d,b,big,big", "…and what is kept never more than there is room for: asked for " + asks.join());
  }
  objects.set(pack.key, good);
  ok(same(await repo.read(head, "f1", fetch), files[1].bytes), "the restored pack reads again");
  // (the repository on disk for rustic, and the files it must restore)
  const root = join(dir, "wasm-repo");
  mkdirSync(join(root, "keys"), { recursive: true });
  writeFileSync(join(root, "config"), config);
  writeFileSync(join(root, "keys", createHash("sha256").update(key).digest("hex")), key);
  for (const [name, bytes] of objects) { mkdirSync(dirname(join(root, name)), { recursive: true }); writeFileSync(join(root, name), bytes); }
  writeFileSync(join(dir, "wasm-head"), staged.snapshot);
  mkdirSync(join(dir, "wasm-expected"), { recursive: true });
  for (const f of files) writeFileSync(join(dir, "wasm-expected", f.path), f.bytes);
  console.log(`wrote ${objects.size} objects to ${root}`);
} else {
  const dec = new TextDecoder();
  for (const kind of ["on", "off"]) {
    const root = join(dir, "rustic-" + kind);
    const config = new Uint8Array(readFileSync(join(root, "config")));
    const key = new Uint8Array(readFileSync(join(root, "keys", readdirSync(join(root, "keys"))[0])));
    const repo = await wasmCore.open(config, key, PASS);
    const fetch = async (k, r) => { try { return new Uint8Array(readFileSync(join(root, k))).subarray(r?.start ?? 0, r ? r.end + 1 : undefined); } catch { throw missing(); } };
    await repo.loadIndex(readdirSync(join(root, "index")), fetch);
    const [a, b] = JSON.parse(readFileSync(join(dir, `rustic-${kind}.heads`), "utf8"));
    const first = await repo.snapshot(a, fetch), second = await repo.snapshot(b, fetch);
    ok(dec.decode(await repo.read(first, "a", fetch)) === "first" && dec.decode(await repo.read(second, "a", fetch)) === "second",
      `compression ${kind}: both snapshots' versions of a`);
    ok((await repo.read(second, "empty", fetch)).length === 0, `compression ${kind}: the empty file`);
    const large = await repo.read(second, "d/b", fetch);
    ok(large.length === 9 << 20 && large.every((x) => x === 5), `compression ${kind}: the 9 MiB file`);
    ok((await repo.list(second, "d", fetch)).find((x) => x.name === "link")?.target === "b", `compression ${kind}: the symlink's target`);
    ok(JSON.stringify((await repo.diff(first, second, fetch)).map((x) => [x.path, x.kind])) === JSON.stringify([["a", "changed"], ["empty", "added"]]),
      `compression ${kind}: the diff`);
  }
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
