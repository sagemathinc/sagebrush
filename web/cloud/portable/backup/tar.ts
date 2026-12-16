// The backup's plaintext: a POSIX ustar stream, written and read here (no tar library).  The writer makes only regular
// files ('0') and directories ('5'), owner 0, mtime 0, with the path split into prefix and name when it is longer than
// 100 bytes, and sizes of 8 GiB and up in GNU's base-256 form; GNU tar reads it (`age -d -i KEY f.age | tar -x` recovers a
// site without this program).  The reader is strict: it accepts what the writer makes and refuses everything else
// (a bad checksum, any other entry type or magic, a link name, a device number, an absolute path, an empty, "." or ".."
// component, a duplicate path, data after the end), and it needs the two zero blocks that end the stream and nothing
// after them.

const BLOCK = 512;
const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });

export interface TarEntry {
  /** relative, "/"-separated, no trailing slash */
  path: string;
  type: "file" | "dir";
  /** permission bits (at most 0o7777) */
  mode: number;
  /** bytes; 0 for a directory */
  size: number;
}

export class TarError extends Error {}

/** A path's problem as a tar member name, if any (the reader's rule and the writer's) */
export function pathProblem(p: string): string | null {
  if (!p) return "an empty path";
  if (p.startsWith("/")) return `an absolute path (${p.slice(0, 80)})`;
  if (p.includes("\0")) return "a NUL in a path";
  if (p.includes("\\")) return `a backslash in a path (${p.slice(0, 80)})`;
  for (const c of p.split("/")) if (c === "" || c === "." || c === "..") return `a "${c}" component in ${p.slice(0, 80)}`;
  return null;
}

function octal(buf: Uint8Array, off: number, len: number, n: number) {
  const s = n.toString(8).padStart(len - 1, "0");
  if (s.length > len - 1) throw new TarError(`${n} doesn't fit a ${len}-byte octal field`);
  buf.set(enc.encode(s), off);
  buf[off + len - 1] = 0;
}

/** One entry's header block */
export function header(e: TarEntry): Uint8Array {
  const bad = pathProblem(e.path);
  if (bad) throw new TarError(bad);
  if (!Number.isSafeInteger(e.size) || e.size < 0 || (e.type === "dir" && e.size !== 0)) throw new TarError(`bad size for ${e.path}`);
  if (!Number.isInteger(e.mode) || e.mode < 0 || e.mode > 0o7777) throw new TarError(`bad mode for ${e.path}`);
  const h = new Uint8Array(BLOCK);
  const full = enc.encode(e.type === "dir" ? e.path + "/" : e.path);
  let name = full, prefix = new Uint8Array(0);
  if (full.length > 100) {
    // (split at a "/" so that the name is at most 100 bytes and the prefix at most 155)
    let cut = -1;
    for (let i = full.length - 1; i > 0; i--) if (full[i] === 0x2f && full.length - i - 1 <= 100 && i <= 155 && full.length - i - 1 > 0) { cut = i; break; }
    if (cut < 0) throw new TarError(`a path too long for ustar: ${e.path.slice(0, 80)}…`);
    prefix = full.subarray(0, cut);
    name = full.subarray(cut + 1);
  }
  h.set(name, 0);
  octal(h, 100, 8, e.mode);
  octal(h, 108, 8, 0);
  octal(h, 116, 8, 0);
  if (e.size < 8 ** 11) octal(h, 124, 12, e.size);
  else {
    // (GNU's base-256: the top bit of the first byte set, then the size big-endian)
    h[124] = 0x80;
    let n = BigInt(e.size);
    for (let i = 135; i > 124; i--) { h[i] = Number(n & 0xffn); n >>= 8n; }
  }
  octal(h, 136, 12, 0);
  h[156] = e.type === "dir" ? 0x35 : 0x30;
  h.set(enc.encode("ustar\0"), 257);
  h.set(enc.encode("00"), 263);
  octal(h, 329, 8, 0);
  octal(h, 337, 8, 0);
  h.set(prefix, 345);
  h.fill(0x20, 148, 156);
  let sum = 0;
  for (const b of h) sum += b;
  const s = enc.encode(sum.toString(8).padStart(6, "0"));
  h.set(s, 148);
  h[154] = 0;
  h[155] = 0x20;
  return h;
}

/** The zero bytes that pad a body of `size` to a whole block */
export const padding = (size: number) => new Uint8Array((BLOCK - (size % BLOCK)) % BLOCK);
/** The stream's end: two zero blocks */
export const END = new Uint8Array(2 * BLOCK);

/** The bytes a stream of these entries takes, end included */
export const tarSize = (entries: TarEntry[]) => entries.reduce((n, e) => n + BLOCK + e.size + padding(e.size).length, 0) + END.length;

// ---- reading

const zero = (b: Uint8Array) => b.every((x) => x === 0);
function field(h: Uint8Array, off: number, len: number): string {
  const f = h.subarray(off, off + len);
  const nul = f.indexOf(0);
  if (nul >= 0 && !zero(f.subarray(nul))) throw new TarError("bytes after a field's NUL");
  try {
    return dec.decode(nul >= 0 ? f.subarray(0, nul) : f);
  } catch {
    throw new TarError("a field that isn't UTF-8");
  }
}
function readOctal(h: Uint8Array, off: number, len: number, what: string): number {
  const s = field(h, off, len);
  if (!/^[0-7]{1,12}$/.test(s)) throw new TarError(`a malformed ${what}`);
  return parseInt(s, 8);
}

/**
 * Reads a tar stream strictly.  Call next() for each entry's header (null at the end, after which the stream must
 * hold nothing more), then body() exactly once for a file, before the next next().
 */
export class TarReader {
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private chunks: Uint8Array[] = [];
  private have = 0;
  private pending: TarEntry | null = null;
  private seen = new Set<string>();
  private done = false;

  constructor(stream: ReadableStream<Uint8Array>) {
    this.reader = stream.getReader();
  }

  /** at least n bytes buffered, or false at the stream's end */
  private async fill(n: number): Promise<boolean> {
    while (this.have < n) {
      const { done, value } = await this.reader.read();
      if (done) return false;
      if (value.length) {
        this.chunks.push(value);
        this.have += value.length;
      }
    }
    return true;
  }
  /** up to n bytes from the buffer (as few copies as can be) */
  private take(n: number): Uint8Array {
    const first = this.chunks[0];
    if (first.length >= n) {
      const out = first.subarray(0, n);
      if (first.length === n) this.chunks.shift();
      else this.chunks[0] = first.subarray(n);
      this.have -= n;
      return out;
    }
    const out = new Uint8Array(n);
    let o = 0;
    while (o < n) {
      const c = this.chunks[0];
      const k = Math.min(c.length, n - o);
      out.set(c.subarray(0, k), o);
      o += k;
      if (k === c.length) this.chunks.shift();
      else this.chunks[0] = c.subarray(k);
    }
    this.have -= n;
    return out;
  }
  private async block(what: string): Promise<Uint8Array> {
    if (!(await this.fill(BLOCK))) throw new TarError(`the stream ends inside ${what}`);
    return this.take(BLOCK);
  }

  async next(): Promise<TarEntry | null> {
    if (this.pending) throw new TarError("an entry's body wasn't read");
    if (this.done) return null;
    const h = await this.block("a header");
    if (zero(h)) {
      const h2 = await this.block("the end marker");
      if (!zero(h2)) throw new TarError("one zero block, then data");
      if (this.have > 0 || (await this.fill(1))) throw new TarError("data after the end of the archive");
      this.done = true;
      return null;
    }
    let sum = 0;
    for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 0x20 : h[i];
    const stored = field(h, 148, 7).trim();
    if (!/^[0-7]{1,7}$/.test(stored) || parseInt(stored, 8) !== sum) throw new TarError("a header's checksum doesn't match");
    if (field(h, 257, 6) !== "ustar" || h[262] !== 0 || field(h, 263, 2) !== "00") throw new TarError("not a POSIX ustar header");
    const t = h[156];
    if (t !== 0x30 && t !== 0x35) throw new TarError(`an entry type this archive never has (${JSON.stringify(String.fromCharCode(t))})`);
    if (!zero(h.subarray(157, 257))) throw new TarError("a link name");
    if (readOctal(h, 329, 8, "device major") !== 0 || readOctal(h, 337, 8, "device minor") !== 0) throw new TarError("a device number");
    const mode = readOctal(h, 100, 8, "mode");
    if (mode > 0o7777) throw new TarError("a mode with type bits");
    let size: number;
    if (h[124] === 0x80) {
      let n = 0n;
      for (let i = 125; i < 136; i++) n = (n << 8n) | BigInt(h[i]);
      if (n > BigInt(Number.MAX_SAFE_INTEGER) || n < 8n ** 11n) throw new TarError("a malformed base-256 size");
      size = Number(n);
    } else size = readOctal(h, 124, 12, "size");
    const name = field(h, 0, 100), prefix = field(h, 345, 155);
    let path = prefix ? `${prefix}/${name}` : name;
    const type = t === 0x35 ? "dir" : "file";
    if (type === "dir") {
      if (!path.endsWith("/")) throw new TarError("a directory without its trailing slash");
      path = path.slice(0, -1);
      if (size !== 0) throw new TarError("a directory with a size");
    } else if (path.endsWith("/")) throw new TarError("a file whose name ends in a slash");
    const bad = pathProblem(path);
    if (bad) throw new TarError(bad);
    if (this.seen.has(path)) throw new TarError(`a duplicate path: ${path.slice(0, 80)}`);
    this.seen.add(path);
    const e: TarEntry = { path, type, mode, size };
    if (type === "file") this.pending = e;
    return e;
  }

  /** The current file's bytes, in chunks, to `sink`; then its padding, which must be zeros */
  async body(sink: (chunk: Uint8Array) => void | Promise<void>): Promise<void> {
    const e = this.pending;
    if (!e) throw new TarError("no file to read");
    let left = e.size;
    while (left > 0) {
      if (!this.have && !(await this.fill(1))) throw new TarError(`the stream ends inside ${e.path.slice(0, 80)}`);
      const k = Math.min(left, this.chunks[0].length);
      await sink(this.take(k));
      left -= k;
    }
    const pad = padding(e.size).length;
    if (pad) {
      if (!(await this.fill(pad))) throw new TarError(`the stream ends inside ${e.path.slice(0, 80)}'s padding`);
      if (!zero(this.take(pad))) throw new TarError("padding that isn't zeros");
    }
    this.pending = null;
  }

  /** Stop reading (an error elsewhere): the stream is cancelled */
  async cancel(reason?: unknown) {
    try {
      await this.reader.cancel(reason);
    } catch {}
  }
}
