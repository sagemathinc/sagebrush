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
  const fetch = async (k) => { if (!objects.has(k)) throw missing(); return objects.get(k); };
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
  const good = pack.bytes;
  const flipped = good.slice(); flipped[flipped.length >> 1] ^= 1;
  for (const [name, bytes] of [["truncated", good.slice(0, -1)], ["changed", flipped]]) {
    objects.set(pack.key, bytes);
    ok(await kindOf(repo.read(head, "f1", fetch)) === "CorruptBlob", `a ${name} pack is CorruptBlob`);
  }
  objects.delete(pack.key);
  ok(await kindOf(repo.read(head, "f1", fetch)) === "MissingBlob", "a missing pack is MissingBlob");
  // Files read one after another, as a new device does: the snapshot, their pack and their folders' lists are asked for once.
  {
    const repo = await wasmCore.open(config, key, PASS), objects = new Map(), names = Array.from({ length: 120 }, (_, i) => `a/b/d${i % 12}/f${i}`);
    let asked = 0, bytes = 0, x = 1;
    const fetch = async (k) => { if (!objects.has(k)) throw missing(); asked++; bytes += objects.get(k).length; return objects.get(k); };
    const text = names.map((_, i) => Uint8Array.from({ length: i % 2 ? 9000 : 20 }, () => (x = (x * 48271) % 2147483647) & 255));
    const s = await repo.edit(null, names.map((path, i) => ({ path, bytes: text[i], mtime_ms: i })), fetch, { device: "", time_ms: 3 });
    for (const o of s.objects) objects.set(o.key, o.bytes);
    await repo.loadIndex(s.index, fetch);
    const head = await repo.snapshot(s.snapshot, fetch), packs = s.objects.filter((o) => o.role === "data"), size = packs.reduce((n, o) => n + o.bytes.length, 0);
    const all = async (f, list = names) => { asked = bytes = 0; for (const [i, p] of list.entries()) if (!same(await repo.read(head, p, f), text[i])) return -1; return asked; };
    const kept = keepParts(fetch), n = await all(kept);
    ok(size > 1 << 19 && n === packs.length + 1 && bytes < size + 1000, `${names.length} files, ${size} bytes in ${packs.length} packs: ${n} requests, ${bytes} bytes`);
    ok(await all(kept) === 0, "…again: none");
    kept.clear();
    ok(await all(kept) === n, "…and once let go of, all are asked for anew");
    ok(await all(keepParts(fetch, 1 << 16), names.slice(0, 8)) > n, "…with little room, right as well");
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
    const fetch = async (k) => { try { return new Uint8Array(readFileSync(join(root, k))); } catch { throw missing(); } };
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
