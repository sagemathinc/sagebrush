// sb-store's disk backend: objects as files, for self-hosting and dev (Bun/Node: node:fs).
//
// Layout: <root>/buckets/<bucket>/<seg>/.../<last>~ ; each key segment is percent-encoded (everything but
// A-Z a-z 0-9 - _ and a non-leading "."), and a file's name ends in "~" (which an encoded segment never holds), so
// the keys "a" and "a/b" can both exist. A file is a 256-byte header ("SBO1" + JSON {etag, ct}, space-padded) and
// then the object's bytes. ETags are the body's SHA-256 (hex).
//
// Atomicity: a body is written to <root>/tmp/ (hashed and length-checked as it streams), then, under the key's lock
// (in this process: run one server per data directory), the condition is checked and the file renamed into place.
// A reader opens the file first, so it reads one version whole.

import { open, mkdir, rename, rm, readdir, unlink, type FileHandle } from "node:fs/promises";
import { existsSync, mkdirSync, readdirSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { BadBody, pageKeys, resolveRange, type Backend, type GetResult, type ListOpts, type ListResult, type ObjMeta, type PutOpts, type PutResult, type RangeReq } from "./backend.ts";

const HDR = 256;

function encode(s: string, fold: boolean): string {
  let o = "";
  for (const b of new TextEncoder().encode(s)) {
    const c = String.fromCharCode(b);
    // (upper-case letters escaped too: on a case-insensitive filesystem, "C" and "c" must still be two keys)
    o += /[a-z0-9_-]/.test(c) || (!fold && /[A-Z]/.test(c)) || (c === "." && o.length > 0) ? c : "%" + b.toString(16).toUpperCase().padStart(2, "0");
  }
  return o;
}
const decSeg = (s: string) => decodeURIComponent(s);

// A folding filesystem also needs the pre-upgrade names converted before
// accepting requests. Only rename canonical object paths. Re-running after
// interruption is safe. A first pass (`check`) stops startup before anything is
// renamed if a destination exists or its name would be too long.
export function upgradeNames(dir: string, check: boolean) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const suffix = ent.isDirectory() ? "" : "~";
    if (!ent.isDirectory() && !(ent.isFile() && ent.name.endsWith("~"))) continue;
    const path = join(dir, ent.name);
    const raw = ent.name.slice(0, ent.name.length - suffix.length);
    const key = decSeg(raw);
    if (encode(key, false) !== raw && encode(key, true) !== raw) throw new Error("unexpected disk key encoding");
    if (ent.isDirectory()) upgradeNames(path, check);
    const dest = join(dir, encode(key, true) + suffix);
    if (dest === path) continue;
    if (existsSync(dest)) throw new Error("ambiguous disk key upgrade");
    if (encode(key, true).length + suffix.length > 255) throw new Error("a disk key is too long to upgrade");
    if (!check) renameSync(path, dest);
  }
}

export class DiskBackend implements Backend {
  private locks = new Map<string, Promise<void>>();

  private encSeg: (s: string) => string;

  constructor(private root: string) {
    // Preserve the original layout and segment limits on case-sensitive disks.
    // Test the data filesystem itself, independent of the server OS.
    const dir = join(root, "buckets");
    mkdirSync(dir, { recursive: true });
    const id = randomBytes(12).toString("hex");
    const probe = join(dir, ".case-" + id);
    mkdirSync(probe);
    try {
      const fold = existsSync(join(dir, ".CASE-" + id));
      const marker = join(dir, ".fold-v1");
      if (fold && !existsSync(marker)) {
        const buckets = readdirSync(dir, { withFileTypes: true }).filter((b) => b.isDirectory() && !b.name.startsWith("."));
        for (const check of [true, false]) for (const b of buckets) upgradeNames(join(dir, b.name), check);
        writeFileSync(marker, "", { flag: "wx" });
      }
      const escapeUpper = fold || existsSync(marker);
      this.encSeg = (s) => encode(s, escapeUpper);
    } finally {
      rmdirSync(probe);
    }
  }

  private path(bucket: string, key: string): string {
    if (!/^[A-Za-z0-9._-]+$/.test(bucket) || bucket.startsWith(".")) throw new Error("bad bucket name");
    const segs = key.split("/");
    if (segs.some((s) => s === "" || s === "." || s === "..")) throw new Error("bad key");
    // (a file name is at most 255 bytes: a longer encoded segment is the request's error, not the store's)
    if (segs.some((s, i) => this.encSeg(s).length + (i === segs.length - 1 ? 1 : 0) > 255)) throw new BadBody("KeyTooLongError", "a key segment is too long for this store");
    return join(this.root, "buckets", bucket, ...segs.slice(0, -1).map(this.encSeg), this.encSeg(segs[segs.length - 1]) + "~");
  }

  private async withLock<T>(id: string, f: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(id) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => (release = r));
    const chain = prev.then(() => mine);
    this.locks.set(id, chain);
    await prev;
    try {
      return await f();
    } finally {
      release();
      if (this.locks.get(id) === chain) this.locks.delete(id);
    }
  }

  private async readHeader(fh: FileHandle): Promise<{ etag: string; ct?: string }> {
    const b = Buffer.alloc(HDR);
    await fh.read(b, 0, HDR, 0);
    if (b.subarray(0, 4).toString() !== "SBO1") throw new Error("not an sb-store object file");
    return JSON.parse(b.subarray(4).toString().trimEnd());
  }

  private async metaOf(p: string, key: string): Promise<ObjMeta | null> {
    let fh: FileHandle;
    try { fh = await open(p, "r"); } catch (e: any) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return null; throw e; }
    try {
      const st = await fh.stat();
      const h = await this.readHeader(fh);
      return { key, size: st.size - HDR, etag: h.etag, lastModified: st.mtime, contentType: h.ct };
    } finally {
      await fh.close();
    }
  }

  head(bucket: string, key: string) {
    return this.metaOf(this.path(bucket, key), key);
  }

  async get(bucket: string, key: string, range?: RangeReq): Promise<GetResult | null> {
    let fh: FileHandle;
    try { fh = await open(this.path(bucket, key), "r"); } catch (e: any) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return null; throw e; }
    try {
      const st = await fh.stat();
      const h = await this.readHeader(fh);
      const meta: ObjMeta = { key, size: st.size - HDR, etag: h.etag, lastModified: st.mtime, contentType: h.ct };
      let r: { start: number; end: number } | null = meta.size ? { start: 0, end: meta.size - 1 } : null;
      if (range) {
        r = resolveRange(range, meta.size);
        if (!r) return { ...meta, body: null, unsatisfiable: true };
      }
      if (!r) return { ...meta, body: new Uint8Array(0) };
      // (up to 4 MiB: read now through the open descriptor, so a rename meanwhile can't mix versions; larger, a Blob
      //  Bun sends from the file (only write-once keys are that large: HEAD, TRASH and the like are small))
      const n = r.end - r.start + 1;
      if (n <= 4 * 2 ** 20 || typeof Bun === "undefined") {
        const buf = new Uint8Array(n);
        let got = 0;
        while (got < n) {
          const { bytesRead } = await fh.read(buf, got, n - got, HDR + r.start + got);
          if (!bytesRead) throw new Error("the file is shorter than its header says");
          got += bytesRead;
        }
        return { ...meta, body: buf, ...(range ? { range: r } : {}) };
      }
      const body = Bun.file(this.path(bucket, key)).slice(HDR + r.start, HDR + r.end + 1);
      return { ...meta, body, ...(range ? { range: r } : {}) };
    } finally {
      await fh.close();
    }
  }

  async put(bucket: string, key: string, body: ReadableStream<Uint8Array> | Uint8Array | null, o: PutOpts): Promise<PutResult> {
    const final = this.path(bucket, key);
    // (a cheap early refusal, before the body is read; the real check is under the lock)
    if (o.ifNoneMatch || o.ifMatch) {
      const cur = await this.metaOf(final, key);
      if ((o.ifNoneMatch && cur) || (o.ifMatch && (!cur || cur.etag !== o.ifMatch))) {
        if (body && !(body instanceof Uint8Array)) await body.cancel().catch(() => {});
        return { ok: false, reason: "precondition" };
      }
    }
    await mkdir(join(this.root, "tmp"), { recursive: true });
    const tmp = join(this.root, "tmp", randomBytes(12).toString("hex"));
    const fh = await open(tmp, "wx", 0o600);
    let moved = false;
    try {
      const hash = createHash("sha256");
      let n = 0, pos = HDR;
      const write = async (chunk: Uint8Array) => {
        n += chunk.length;
        if (n > o.size) throw new BadBody("IncompleteBody", "the body is longer than its Content-Length");
        hash.update(chunk);
        let off = 0;
        while (off < chunk.length) {
          const { bytesWritten } = await fh.write(chunk, off, chunk.length - off, pos);
          off += bytesWritten; pos += bytesWritten;
        }
      };
      if (body instanceof Uint8Array) await write(body);
      else if (body) for await (const chunk of body as any as AsyncIterable<Uint8Array>) await write(chunk);
      if (n !== o.size) throw new BadBody("IncompleteBody", `the body has ${n} bytes, not its Content-Length ${o.size}`);
      const etag = hash.digest("hex");
      if (o.sha256 && o.sha256 !== etag) throw new BadBody("XAmzContentSHA256Mismatch", "the body doesn't match x-amz-content-sha256");
      // (the header is at most HDR bytes as written: a Content-Type is shortened until the escaped JSON fits, or dropped)
      let ct = o.contentType?.slice(0, 150) ?? "";
      let hdr = Buffer.from("SBO1" + JSON.stringify({ etag, ...(ct ? { ct } : {}) }));
      while (hdr.length > HDR) {
        ct = ct.slice(0, Math.max(0, ct.length - 16));
        hdr = Buffer.from("SBO1" + JSON.stringify({ etag, ...(ct ? { ct } : {}) }));
      }
      await fh.write(Buffer.concat([hdr, Buffer.alloc(HDR - hdr.length, " ")]), 0, HDR, 0);
      await fh.sync();
      await fh.close();
      return await this.withLock(`${bucket}/${key}`, async () => {
        const cur = await this.metaOf(final, key);
        if ((o.ifNoneMatch && cur) || (o.ifMatch && (!cur || cur.etag !== o.ifMatch))) return { ok: false, reason: "precondition" } as const;
        await mkdir(join(final, ".."), { recursive: true });
        await rename(tmp, final);
        moved = true;
        // (the directory entry made durable too: an acknowledged create-only object survives a crash)
        const dir = await open(join(final, ".."), "r");
        try { await dir.sync(); } finally { await dir.close(); }
        return { ok: true, etag, size: n, prevSize: cur ? cur.size : null } as const;
      });
    } finally {
      await fh.close().catch(() => {});
      if (!moved) await unlink(tmp).catch(() => {});
    }
  }

  async delete(bucket: string, key: string): Promise<number | null> {
    const p = this.path(bucket, key);
    return this.withLock(`${bucket}/${key}`, async () => {
      const cur = await this.metaOf(p, key);
      if (!cur) return null;
      await rm(p, { force: true });
      return cur.size;
    });
  }

  async list(bucket: string, o: ListOpts): Promise<ListResult> {
    // (the deepest directory the prefix fixes, walked whole; then sorted, paged and grouped like S3)
    const segs = o.prefix.split("/");
    const dirSegs = segs.slice(0, -1);
    if (dirSegs.some((s) => s === "" || s === "." || s === "..")) return { objects: [], prefixes: [], truncated: false };
    const base = join(this.root, "buckets", bucket, ...dirSegs.map(this.encSeg));
    const keys: string[] = [];
    const walk = async (dir: string, keyPrefix: string) => {
      let ents;
      // (only what isn't there has no names: a folder that can't be read is an error, as in get)
      try { ents = await readdir(dir, { withFileTypes: true }); } catch (e: any) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return; throw e; }
      for (const e of ents) {
        if (e.isDirectory()) await walk(join(dir, e.name), keyPrefix + decSeg(e.name) + "/");
        else if (e.name.endsWith("~")) {
          const k = keyPrefix + decSeg(e.name.slice(0, -1));
          if (k.startsWith(o.prefix)) keys.push(k);
        }
      }
    };
    await walk(base, dirSegs.length ? dirSegs.join("/") + "/" : "");
    keys.sort((a, b) => (Buffer.compare(Buffer.from(a), Buffer.from(b))));
    const pg = pageKeys(keys, o);
    const objects: ObjMeta[] = [];
    for (const k of pg.keys) {
      const m = await this.metaOf(this.path(bucket, k), k);
      if (m) objects.push(m);
    }
    return { objects, prefixes: pg.prefixes, truncated: pg.truncated, cursor: pg.cursor };
  }
}
