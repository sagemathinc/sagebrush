// The disk bucket's read-only mode (r2-disk.ts), as a self-hosted server opens its engines: a bucket filled through
// its own put and sealed, then opened with the directory itself unwritable (as under systemd's ProtectSystem=strict):
// get (whole and ranged), head and list work; put and delete refuse; nothing is written beside the index (no -wal,
// no -shm), and no file in the bucket changes.
//   bun web/cloud/portable/test/r2-readonly.ts <run dir>
import { chmodSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { PortableDiskBucket } from "../r2-disk.ts";

const dir = process.argv[2];
if (!dir) throw new Error("usage: r2-readonly.ts <run dir>");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};
const b = join(dir, "bucket");
const w = new PortableDiskBucket(b);
await w.put("engine/abc/manifest.json", JSON.stringify({ files: {} }));
await w.put("engine/abc/big.wasm", new Uint8Array(200_000).fill(3));
w.seal();
const snapshot = () => {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d).sort()) {
      const f = join(d, n);
      const st = statSync(f);
      if (st.isDirectory()) walk(f);
      else out.push(`${f.slice(b.length)} ${st.size} ${st.mtimeMs}`);
    }
  };
  walk(b);
  return out.join("\n");
};
const before = snapshot();
ok(!/-wal|-shm/.test(before), "sealed: nothing but index.sqlite and the data files");
const lock = (mode: number) => {
  chmodSync(join(b, "data"), mode);
  chmodSync(b, mode);
};
lock(0o555);
try {
  const r = new PortableDiskBucket(b, { readonly: true });
  const m = await r.get("engine/abc/manifest.json");
  ok(m && (await (m as { text(): Promise<string> }).text()) === JSON.stringify({ files: {} }), "read-only: get returns the object");
  const part = await r.get("engine/abc/big.wasm", { range: { offset: 10, length: 5 } } as never);
  ok(part && (await (part as { arrayBuffer(): Promise<ArrayBuffer> }).arrayBuffer()).byteLength === 5, "…a range of it");
  ok((await r.head("engine/abc/big.wasm"))?.size === 200_000, "…head");
  ok((await r.list({ prefix: "engine/abc/" } as never)).objects.length === 2, "…list");
  ok(await r.get("engine/abc/nope") === null, "…and a missing key is null");
  let refusedPut = false, refusedDelete = false;
  try {
    await r.put("engine/abc/new", "x");
  } catch {
    refusedPut = true;
  }
  try {
    await r.delete("engine/abc/manifest.json");
  } catch {
    refusedDelete = true;
  }
  ok(refusedPut && refusedDelete, "put and delete refuse");
} finally {
  lock(0o755);
}
ok(snapshot() === before, "the bucket's files are exactly as before: nothing written");
// ---- the build's deterministic mode: the same puts make the same bucket, byte for byte, wherever and whenever
{
  const make = async (d: string, order: string[]) => {
    const w2 = new PortableDiskBucket(d, { deterministic: { uploaded: 0 } });
    for (const k of order) await w2.put(k, `bytes of ${k}`);
    await w2.put(order[0], `bytes of ${order[0]}`);
    w2.seal();
    const files: string[] = [];
    const walk = (x: string) => {
      for (const n of readdirSync(x).sort()) {
        const f = join(x, n);
        if (statSync(f).isDirectory()) walk(f);
        else files.push(`${f.slice(d.length)} ${new Bun.CryptoHasher("sha256").update(readFileSync(f)).digest("hex")}`);
      }
    };
    walk(d);
    return files.join("\n");
  };
  const keys = ["engine/e1/a.wasm", "engine/e1/lib/b.json", "engine/e1/c.js"];
  const one = await make(join(dir, "det-1"), keys);
  await Bun.sleep(20);
  const two = await make(join(dir, "det-2"), keys);
  ok(one === two && one.length > 0, "deterministic: two buckets from the same puts, in two directories at two times, are identical file for file, the index included");
  const r = new PortableDiskBucket(join(dir, "det-1"), { readonly: true });
  ok((await (await r.get("engine/e1/a.wasm") as { text(): Promise<string> }).text()) === "bytes of engine/e1/a.wasm", "…and a re-put of the same bytes kept its file (never removed as the old one)");
}
console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
