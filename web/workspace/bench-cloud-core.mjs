// bun web/workspace/bench-cloud-core.mjs after node scripts/build-cloud-core.mjs
import { wasmCore } from "./cloud-core-wasm.ts";
import { partsOf } from "./cloud-core.ts";
import { strict as assert } from "node:assert";

const passphrase = crypto.randomUUID();
const repo = await wasmCore.open(await wasmCore.createConfig(), await wasmCore.createKey(passphrase), passphrase);
const objects = new Map();
const fetch = partsOf(async (key) => {
  if (!objects.has(key)) throw Object.assign(new Error("missing object"), { status: 404 });
  return objects.get(key);
});
const bytes = new Uint8Array(10 * 1024 * 1024);
for (let i = 0; i < bytes.length; i += 65536) crypto.getRandomValues(bytes.subarray(i, i + 65536));
const before = performance.now();
const staged = await repo.edit(null, [{ path: "file", bytes, mtime_ms: 0 }], fetch, { device: "", time_ms: 0 });
const edit = performance.now() - before;
for (const o of staged.objects) objects.set(o.key, o.bytes);
await repo.loadIndex(staged.index, fetch);
const snap = await repo.snapshot(staged.snapshot, fetch);
const start = performance.now();
const back = await repo.read(snap, "file", fetch);
const read = performance.now() - start;
assert.deepEqual(back, bytes);
console.log(`10 MiB, in memory, edit ${edit.toFixed(1)} ms, read ${read.toFixed(1)} ms, byte comparison passed`);
