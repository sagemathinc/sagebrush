// ci: inline (ci.yml's cloud-core job runs it, on the module it built)
// A file larger than MAX_FILE_BYTES through the built core (cloud-core.ts Parts): stored a part at a time over several
// steps, named by a version, and brought back a part at a time by another instance; and the module's memory, which stays
// as it is however long the file.
//   bun web/workspace/test-cloud-core-parts.mjs        (GB=20: that long)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, openSync, readSync, closeSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const memories = [], Instance = WebAssembly.Instance;
WebAssembly.Instance = function (...a) { const i = new Instance(...a); memories.push(i.exports.memory); return i; };
const { wasmCore, useCoreModule } = await import("./cloud-core-wasm.ts");
useCoreModule(readFileSync(new URL("../../wasm/sagebrush-cloud-core.wasm", import.meta.url)));

let count = 0, failures = 0;
const ok = (c, what, detail) => { count++; if (!c) failures++; console.log((c ? "ok   " : "FAIL ") + what + (c || detail === undefined ? "" : "  " + JSON.stringify(detail)?.slice(0, 400))); };
const refused = (p) => p.then(() => null, (e) => e.kind ?? String(e));
const MIB = 1 << 20, PART = 16 * MIB, N = Math.round(Number(process.env.GB ?? 1) * 64), root = mkdtempSync(join(tmpdir(), "sb-core-parts-"));
const fetch = async (key, range) => {
  const f = join(root, key);
  if (!existsSync(f)) throw Object.assign(new Error("not there"), { status: 404 });
  if (!range) return new Uint8Array(readFileSync(f));
  const fd = openSync(f, "r"), b = new Uint8Array(range.end - range.start + 1);
  try { readSync(fd, b, 0, b.length, range.start); } finally { closeSync(fd); }
  return b;
};
const keep = (objects) => { for (const o of objects) { const f = join(root, o.key); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, o.bytes); } };
/** the file's part i, no piece of which is like another */
const made = (i, len = PART) => { const b = new Uint32Array(PART / 4); for (let k = 0; k < b.length; k++) b[k] = Math.imul(k + i * b.length + 1, 0x9e3779b1); return new Uint8Array(b.buffer, 0, len); };
const last = (i) => (i === N - 1 ? 5 * MIB + 3 : PART), size = (N - 1) * PART + last(N - 1);
try {
  const { config, key } = await wasmCore.newVolume();
  const repo = await wasmCore.openWithKey(config, key), opts = { device: "", time_ms: 1 };
  const one = await repo.edit(null, [{ path: "small", bytes: new Uint8Array([1]), mtime_ms: 1 }], fetch, opts);
  keep(one.objects);
  const base = await repo.snapshot(one.snapshot, fetch), ids = [];
  let index = one.index, core = 0;
  const timed = async (f) => { const t = performance.now(); try { return await f(); } finally { core += performance.now() - t; } };
  for (let i = 0; i < N; i++) {
    const part = made(i, last(i)), a = await timed(() => repo.parts.add(part));
    keep(a.objects);
    ids.push(...a.ids);
    if (i === 1) ok((await refused(repo.edit(base, [], fetch, opts))) === "BadPieces" && (await refused(repo.loadIndex(index, fetch))) === "BadPieces", "with something added still open, a version and another index are refused");
    if (i === 1) ok((await refused(repo.parts.step([]))) === "OtherIndex" && (await refused(repo.parts.step([...index, "0".repeat(64)]))) === "OtherIndex", "a step where HEAD names other index files than those loaded: refused");
    if (i % 16 === 15 || i === N - 1) { const s = await timed(() => repo.parts.step(index)); keep(s.objects); index = s.index; if (i === N - 1) ok(s.snapshot === "" && !s.objects.some((o) => o.role === "snapshot"), "a step makes no version"); }
  }
  const change = { path: "dir/large", bytes: null, pieces: { ids, size }, mtime_ms: 7, mode: 0o600 };
  ok((await refused(repo.edit(base, [{ ...change, pieces: { ids, size: size - 1 } }], fetch, opts))) === "BadPieces", "not its size: refused");
  ok((await refused(repo.edit(base, [{ ...change, pieces: { ids: ["0".repeat(64), ...ids.slice(1)], size } }], fetch, opts))) === "MissingBlob", "a piece that isn't there: refused");
  ok((await refused(repo.edit(base, [{ ...change, bytes: new Uint8Array(1) }], fetch, opts))) === "Unsupported", "pieces and contents both: refused");
  const v = await repo.edit(base, [change], fetch, opts);
  keep(v.objects);
  // (superseded in its own batch: a deletion after it is what counts)
  const gone = await repo.edit(base, [change, { path: "dir/large", bytes: null, mtime_ms: 7 }], fetch, opts);
  ok(gone.declared_bytes === 1, "written by its pieces, and deleted in the same batch: not there");

  // (a large file in one edit; with a row beside it that is wrong: refused, and nothing of it is in what is saved next)
  const own = await wasmCore.openWithKey(config, key), big = new Uint8Array(65 * MIB).map((_, i) => (i >>> 20) + 1), large = { path: "big", bytes: big, mtime_ms: 1 };
  for (const [what, wrong] of [["by its form", { link: "a", dir: true }], ["by the core", { link: "" }]]) {
    const said = await refused(own.edit(null, [large, { path: "x", bytes: null, mtime_ms: 1, ...wrong }], fetch, opts));
    const next = await own.edit(null, [{ path: "s", bytes: new TextEncoder().encode(what), mtime_ms: 1 }], fetch, opts);
    const brought = next.objects.filter((o) => o.role === "data").map((o) => o.sha256);
    ok(said === "Unsupported" && next.packs.length > 0 && [...next.packs].sort().join() === brought.sort().join(), `a large file beside a row that is wrong ${what}: refused, and the next save names only what it brings`, [said, next.packs.length, brought.length]);
  }
  ok((await refused(own.edit(null, [{ ...large, link: "a" }], fetch, opts))) === "Unsupported", "a large file that is a link too: refused");
  await own.loadIndex([], fetch);
  const whole = await own.edit(null, [large], fetch, opts);
  keep(whole.objects);
  const at = await own.snapshot(whole.snapshot, fetch);
  ok(Buffer.compare(await own.read(at, "big", fetch), big) === 0 && (await own.holds(at, "big", big, fetch)) && !(await own.holds(at, "big", big.with(9, 0), fetch)), "a large file in one edit: read whole, and known by its bytes");

  const other = await wasmCore.openWithKey(config, key);
  await other.loadIndex(v.index, fetch);
  const snap = await other.snapshot(v.snapshot, fetch), [node] = await other.list(snap, "dir", fetch);
  ok(node.size === size && node.mtime_ms === 7 && node.mode === 0o600, "its size, time and mode", node);
  const pieces = await other.parts.pieces(snap, "dir/large", fetch), a = createHash("sha256"), b = createHash("sha256");
  ok(pieces.length === ids.length && pieces.every((p, i) => p.id === ids[i]) && (await other.parts.missing(ids)).length === 0, "its pieces, in their order, all in the index");
  let read = 0;
  for (let i = 0; i < N; i++) {
    const t = performance.now(), got = await other.parts.part(pieces.slice(i * 16, i * 16 + 16).map((p) => p.id), fetch);
    read += performance.now() - t;
    a.update(got);
    b.update(made(i, last(i)));
  }
  ok(a.digest("hex") === b.digest("hex"), "brought back a part at a time: the same bytes");
  const lie = await other.tables(fetch), ends = await Promise.all(lie.map(async ({ id, from, bytes }) => ({ id, end: await fetch(`data/${id.slice(0, 2)}/${id}`, { start: from, end: bytes - 1 }) })));
  ok(lie.length > N && lie.every((p) => p.bytes - p.from < 4096), `where each of ${lie.length} packs has its own table: a few KB at its end`);
  const odd = { id: ends[1].id, end: ends[1].end.with(9, ends[1].end[9] ^ 1) };
  ok(JSON.stringify(await other.ends([odd, ends[0]])) === JSON.stringify([odd.id]) && (await refused(other.ends([ends[0]]))) === "MissingBlob", "one byte off in one: that one is named, and the other is done");
  ok((await other.ends(ends.slice(1))).length === 0, "every other says of itself what the index says");
  ok((await refused(other.parts.pieces(snap, "dir/none", fetch))) === "MissingBlob", "no such file: said");
  const most = Math.max(...memories.map((m) => m.buffer.byteLength)) / MIB;
  // (a part, its pack, what is being made of them; and of each piece its name, in the index and in the file's list)
  ok(most < 128 + N * 16 / 512, `the module's memory for ${(size / 2 ** 30).toFixed(1)} GB: ${most} MB at most`);
  console.log(`     (storing: ${(size / MIB / (core / 1000)).toFixed(0)} MB/s in the core; bringing back: ${(size / MIB / (read / 1000)).toFixed(0)} MB/s, reading the disk too)`);
} catch (e) { console.error(e); ok(false, "the run threw: " + e); }
rmSync(root, { recursive: true, force: true });
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
