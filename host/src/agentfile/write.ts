// Making an agent's file (format.ts): each part written to the disk as it's added, so that a long chat's parts are never in
// memory together; the manifest, which names them all, last. Written beside its name and given that name only if still free once whole.
import { createHash } from "node:crypto";
import { closeSync, linkSync, openSync, rmSync, writeSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { crc32Final, crc32Init, crc32Update } from "../../../web/zip/crc32.ts";
import { renameNoReplace } from "../files/noreplace.ts";
import { FORMAT, FORMAT_VERSION, known, LIMITS, type Manifest } from "./format.ts";

const PACKED = /\.(?:png|jpe?g|gif|webp|zip|gz|xz|zst|mp4|webm|mp3|pdf)$/i;
export class AgentFile {
  private fd: number; private at = 0; private central: Buffer[] = []; private done = false;
  readonly files: Manifest["files"] = {};
  constructor(readonly path: string) { this.fd = openSync(path + ".part", "wx", 0o600); }
  private put(b: Uint8Array) { for (let n = 0; n < b.length;) n += writeSync(this.fd, b, n, b.length - n); this.at += b.length; }
  private member(name: string, data: Uint8Array) {
    const packed = PACKED.test(name) ? data : deflateRawSync(data), body = packed.length < data.length ? packed : data, n = Buffer.from(name);
    if (this.central.length >= LIMITS.entries || this.at + body.length > LIMITS.file) throw new Error("this chat is too large for one file");
    // (version, flags: the name is UTF-8, method, no time, checksum, sizes, the name's length, nothing extra)
    const h = Buffer.alloc(26); h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(body === data ? 0 : 8, 4); h.writeUInt16LE(0x21, 8);
    h.writeUInt32LE(crc32Final(crc32Update(crc32Init(), data)), 10); h.writeUInt32LE(body.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(n.length, 22);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6); c.writeUInt32LE(this.at, 42);
    this.central.push(Buffer.concat([c, n]));
    this.put(Buffer.from([0x50, 0x4b, 3, 4])); this.put(h); this.put(n); this.put(body);
  }
  add(name: string, data: Uint8Array | string) {
    const b = typeof data === "string" ? Buffer.from(data) : data;
    if (!known(name) || name === "manifest.json" || Object.hasOwn(this.files, name)) throw new Error(`an agent's file has no place for ${JSON.stringify(name)}`);
    if (b.length > LIMITS.one) throw new Error(`${name} is too large for an agent's file`);
    this.member(name, b);
    this.files[name] = { size: b.length, sha256: createHash("sha256").update(b).digest("hex") };
  }
  finish(m: Omit<Manifest, "format" | "version" | "files">) {
    this.member("manifest.json", Buffer.from(JSON.stringify({ format: FORMAT, version: FORMAT_VERSION, ...m, files: this.files }, null, 1)));
    const from = this.at, dir = Buffer.concat(this.central), end = Buffer.alloc(22);
    this.put(dir);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(this.central.length, 8); end.writeUInt16LE(this.central.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(from, 16);
    this.put(end); closeSync(this.fd); this.done = true;
    const part = this.path + ".part";
    try {
      if (renameNoReplace(part, this.path)) return;
      linkSync(part, this.path);
    } catch (e) {
      rmSync(part, { force: true });
      if ((e as { code?: string }).code === "EEXIST") throw new Error("there's a file of that name already");
      throw e;
    }
    rmSync(part);
  }
  /** Nothing of it left, if it wasn't finished. */
  abort() { if (this.done) return; this.done = true; try { closeSync(this.fd); } catch {} rmSync(this.path + ".part", { force: true }); }
}
