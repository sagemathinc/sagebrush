// The backup's tar stream (backup/tar.ts): what the writer makes, the reader reads back exactly, and GNU tar lists and
// extracts it the same; the reader refuses each thing this archive never has (one control per rule), a truncation at
// every kind of boundary, and data after the end.
//   bun web/cloud/portable/test/backup-tar.ts <run dir>
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { END, TarError, TarReader, header, padding, tarSize, type TarEntry } from "../backup/tar.ts";

const dir = process.argv[2];
if (!dir) throw new Error("usage: backup-tar.ts <run dir>");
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

const long = "data/objects/" + "c".repeat(40) + "/" + "f".repeat(64) + ".sqlite";
const items: { e: TarEntry; body?: Uint8Array }[] = [
  { e: { path: "MANIFEST.json", type: "file", mode: 0o600, size: 7 }, body: new TextEncoder().encode('{"v":1}') },
  { e: { path: "data", type: "dir", mode: 0o700, size: 0 } },
  { e: { path: "data/empty", type: "file", mode: 0o600, size: 0 }, body: new Uint8Array(0) },
  { e: { path: "data/block", type: "file", mode: 0o644, size: 512 }, body: new Uint8Array(512).fill(9) },
  { e: { path: "data/objects", type: "dir", mode: 0o700, size: 0 } },
  { e: { path: "data/objects/" + "c".repeat(40), type: "dir", mode: 0o700, size: 0 } },
  { e: { path: long, type: "file", mode: 0o600, size: 70001 }, body: new Uint8Array(70001).map((_, i) => (i * 31) & 0xff) },
];
function build(list: typeof items): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const { e, body } of list) {
    parts.push(header(e));
    if (body) parts.push(body, padding(body.length));
  }
  parts.push(END);
  return Buffer.concat(parts);
}
const bytes = build(items);
ok(bytes.length === tarSize(items.map((i) => i.e)), `tarSize predicts the stream's length (${bytes.length})`);

/** the stream cut into chunks of `step` bytes (the reader must not care where chunks end) */
const chunked = (b: Uint8Array, step: number) => new ReadableStream<Uint8Array>({
  start(c) {
    for (let i = 0; i < b.length; i += step) c.enqueue(b.slice(i, i + step));
    c.close();
  },
});
async function readAll(b: Uint8Array, step = 4096): Promise<{ e: TarEntry; body: Uint8Array }[]> {
  const r = new TarReader(chunked(b, step));
  const out: { e: TarEntry; body: Uint8Array }[] = [];
  for (let e; (e = await r.next()); ) {
    const parts: Uint8Array[] = [];
    if (e.type === "file") await r.body((c) => void parts.push(c.slice()));
    out.push({ e, body: Buffer.concat(parts) });
  }
  return out;
}
const same = (got: { e: TarEntry; body: Uint8Array }[]) => got.length === items.length && got.every((g, i) => JSON.stringify(g.e) === JSON.stringify(items[i].e) && Buffer.compare(Buffer.from(g.body), Buffer.from(items[i].body ?? new Uint8Array(0))) === 0);
for (const step of [1, 7, 512, 513, 65536]) ok(same(await readAll(bytes, step)), `read back exactly, in chunks of ${step}`);

// ---- GNU tar reads it the same: lists every path with its size, extracts every byte
writeFileSync(join(dir, "a.tar"), bytes);
const tv = spawnSync("tar", ["-tvf", join(dir, "a.tar")], { encoding: "utf8" });
const listed = tv.stdout.trim().split("\n").map((l) => {
  const f = l.trim().split(/\s+/);
  return `${f[f.length - 1].replace(/\/$/, "")} ${f[2]}`;
});
ok(tv.status === 0 && JSON.stringify(listed) === JSON.stringify(items.map((i) => `${i.e.path} ${i.e.size}`)), `GNU tar lists the same paths and sizes${tv.status ? ": " + tv.stderr : ""}`);
const x = join(dir, "x");
mkdirSync(x);
const xv = spawnSync("tar", ["-xf", join(dir, "a.tar"), "-C", x], { encoding: "utf8" });
ok(xv.status === 0 && items.filter((i) => i.e.type === "file").every((i) => Buffer.compare(readFileSync(join(x, i.e.path)), Buffer.from(i.body!)) === 0), "GNU tar extracts every file's bytes");
// (and the other way: a GNU tar stream is refused, not half-read: its magic is GNU's unless told posix, and posix has
// pax headers; ours is the only form accepted)
const gt = spawnSync("tar", ["-cf", "-", "-C", x, "data/block"]);
ok(await refused(new Uint8Array(gt.stdout)), "a GNU-format tar stream is refused");

// ---- big sizes: base-256 at 8 GiB and up, read back
{
  const h = header({ path: "big", type: "file", mode: 0o600, size: 8 ** 11 + 5 });
  ok(h[124] === 0x80, "a size of 8 GiB or more is written base-256");
  const r = new TarReader(chunked(h, 512));
  const e = await r.next();
  ok(e?.size === 8 ** 11 + 5, `a base-256 size reads back (${e?.size})`);
  await r.cancel();
}

// ---- refusals: one per rule (each a well-formed stream except for the one thing)
async function refused(b: Uint8Array): Promise<string | false> {
  try {
    await readAll(b, 999);
    return false;
  } catch (e) {
    return e instanceof TarError ? e.message : false;
  }
}
/** a header with `edit` applied, its checksum recomputed (so only the edited rule can refuse it) */
function forged(e: TarEntry, edit: (h: Uint8Array) => void): Uint8Array {
  const h = header(e);
  edit(h);
  h.fill(0x20, 148, 156);
  let s = 0;
  for (const x of h) s += x;
  h.set(new TextEncoder().encode(s.toString(8).padStart(6, "0")), 148);
  h[154] = 0;
  h[155] = 0x20;
  return h;
}
const f1 = { path: "a", type: "file" as const, mode: 0o600, size: 3 };
const withBody = (h: Uint8Array, body = new Uint8Array([1, 2, 3])) => Buffer.concat([h, body, padding(body.length), END]);
const set = (off: number, s: string) => (h: Uint8Array) => {
  h.fill(0, off, off + (off === 0 ? 100 : off === 345 ? 155 : 1));
  h.set(new TextEncoder().encode(s), off);
};
const cases: [string, Uint8Array, RegExp][] = [
  ["a bad checksum", (() => { const h = header(f1); h[0] ^= 1; return withBody(h); })(), /checksum/],
  ["a symlink", withBody(forged(f1, (h) => { h[156] = 0x32; h.set(new TextEncoder().encode("target"), 157); })), /entry type/],
  ["a hard link", withBody(forged(f1, (h) => { h[156] = 0x31; })), /entry type/],
  ["a character device", withBody(forged(f1, (h) => { h[156] = 0x33; })), /entry type/],
  ["a FIFO", withBody(forged(f1, (h) => { h[156] = 0x36; })), /entry type/],
  ["a pax extended header", withBody(forged(f1, (h) => { h[156] = 0x78; })), /entry type/],
  ["a GNU long name", withBody(forged(f1, (h) => { h[156] = 0x4c; })), /entry type/],
  ["an old-style regular file ('\\0')", withBody(forged(f1, (h) => { h[156] = 0; })), /entry type/],
  ["a link name on a file", withBody(forged(f1, (h) => h.set(new TextEncoder().encode("x"), 157))), /link name/],
  ["a device number", withBody(forged(f1, (h) => h.set(new TextEncoder().encode("0000001"), 329))), /device/],
  ["an absolute path", withBody(forged(f1, set(0, "/etc/passwd"))), /absolute/],
  ["a .. component", withBody(forged(f1, set(0, "data/../../x"))), /"\.\." component/],
  ["a . component", withBody(forged(f1, set(0, "./a"))), /"\." component/],
  ["an empty component", withBody(forged(f1, set(0, "data//a"))), /"" component/],
  ["a .. in the prefix", withBody(forged(f1, set(345, ".."))), /"\.\." component/],
  ["a backslash", withBody(forged(f1, set(0, "a\\b"))), /backslash/],
  ["a mode with type bits", withBody(forged(f1, (h) => h.set(new TextEncoder().encode("0100600"), 100))), /mode/],
  ["GNU magic", withBody(forged(f1, (h) => h.set(new TextEncoder().encode("ustar  \0"), 257))), /ustar/],
  ["a directory with a size", Buffer.concat([forged({ path: "d", type: "dir", mode: 0o700, size: 0 }, (h) => h.set(new TextEncoder().encode("00000000003"), 124)), END]), /directory with a size/],
  ["a duplicate path", Buffer.concat([withBody(header(f1)).subarray(0, 1024), withBody(header(f1))]), /duplicate/],
  ["padding that isn't zeros", Buffer.concat([header(f1), new Uint8Array([1, 2, 3]), new Uint8Array(509).fill(1), END]), /padding/],
  ["data after the end", Buffer.concat([withBody(header(f1)), new Uint8Array([0])]), /after the end/],
  ["one zero block, then data", Buffer.concat([header(f1), new Uint8Array([1, 2, 3]), padding(3), new Uint8Array(512), header({ ...f1, path: "b" })]), /one zero block/],
  ["a non-UTF-8 name", withBody(forged(f1, (h) => { h[0] = 0xff; })), /UTF-8/],
  ["bytes after a field's NUL", withBody(forged(f1, (h) => { h[50] = 0x41; })), /after a field's NUL/],
];
for (const [what, b, want] of cases) {
  const m = await refused(b);
  ok(m && want.test(m), `refused: ${what}${m ? "" : " (accepted)"}${m && !want.test(m) ? ` (for another reason: ${m})` : ""}`);
}
// (each truncation: inside a header, inside a body, inside padding, between entries, inside the end marker, and with
// no end marker at all)
for (const at of [100, 512 + 3, 512 + 7 + 100, 1024, bytes.length - 700, bytes.length - 512, bytes.length - 1024]) {
  const m = await refused(bytes.subarray(0, at));
  ok(m && /ends/.test(m), `refused: truncated at byte ${at} of ${bytes.length}${m ? ` (${m})` : " (accepted)"}`);
}

console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
