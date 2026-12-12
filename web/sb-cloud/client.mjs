// sb cloud in the browser (prototype): a lazy, read-only view of a volume, as a browser worker would run it. Every
// read is an HTTP GET (a Range for blobs) through the volume's endpoint (here proxy.mjs, standing in for the Worker),
// and every blob is opened and decompressed by sbwasm (restic's AES-256-CTR + Poly1305-AES, and zstd). Nothing is
// fetched until it is needed: ls reads only the trees on the path, and read(path, offset, length) only the chunks
// under the range. Every immutable blob is cached by id (in a browser: OPFS or IndexedDB, never invalidated).
import fs from "node:fs";

export async function loadWasm(path) {
  const { instance } = await WebAssembly.instantiate(fs.readFileSync(path), {});
  const w = instance.exports;
  const mem = () => new Uint8Array(w.memory.buffer);
  const copyIn = (bytes) => { const p = w.sb_alloc(bytes.length); mem().set(bytes, p); return p; };
  const take = (n, what) => {
    if (n < 0) throw new Error(`${what} failed (${({ "-1": "too short", "-2": "MAC mismatch: wrong key or damaged blob", "-3": "not zstd" })[n] ?? n})`);
    const out = mem().slice(w.out_ptr(), w.out_ptr() + n);
    w.out_free();
    return out;
  };
  return {
    open(key, data) {
      const k = copyIn(key), d = copyIn(data);
      try { return take(w.open_blob(k, d, data.length), "open"); } finally { w.sb_free(k, key.length); w.sb_free(d, data.length); }
    },
    seal(key, iv, data) {
      const k = copyIn(key), v = copyIn(iv), d = copyIn(data);
      try { return take(w.seal_blob(k, v, d, data.length), "seal"); } finally { w.sb_free(k, key.length); w.sb_free(v, iv.length); w.sb_free(d, data.length); }
    },
    unzstd(data) {
      const d = copyIn(data);
      try { return take(w.unzstd_blob(d, data.length), "unzstd"); } finally { w.sb_free(d, data.length); }
    },
  };
}

export class Volume {
  /** base: the volume's URL (GET <base>/<key>, with Range for blobs); key: the 64-byte master key */
  constructor(base, key, wasm) {
    this.base = base; this.key = key; this.wasm = wasm;
    this.blobs = new Map(); // (id -> plaintext: the immutable-blob cache)
    this.loc = new Map(); // (blob id -> {pack, offset, length, ulen, tree})
    this.fetched = 0; this.requests = 0;
  }
  async get(key, range) {
    this.requests++;
    const r = await fetch(`${this.base}/${key}`, range ? { headers: { range: `bytes=${range[0]}-${range[1] - 1}` } } : {});
    if (!r.ok && r.status !== 206) throw new Error(`GET ${key}: HTTP ${r.status}`);
    const b = new Uint8Array(await r.arrayBuffer());
    this.fetched += b.length;
    return b;
  }
  /** a repository file (config, snapshot, index): opened, then decompressed if it starts with version byte 2 */
  async file(key, root = "repo/") {
    const p = this.wasm.open(this.key, await this.get(root + key));
    return JSON.parse(new TextDecoder().decode(p[0] === 2 ? this.wasm.unzstd(p.subarray(1)) : p));
  }
  async open() {
    this.head = JSON.parse(new TextDecoder().decode(await this.get("HEAD")));
    this.config = await this.file("config"); // (proves the key: its MAC must verify)
    this.snapshot = await this.file(`snapshots/${this.head.snapshot}`);
    return this;
  }
  /** the blob locations, from HEAD's index files: the cost a browser can't pay at 10 TB (see the report) */
  async loadIndex() {
    const t0 = performance.now(), b0 = this.fetched;
    let trees = 0, data = 0;
    for (const id of this.head.index) {
      const ix = await this.file(`index/${id}`);
      for (const p of ix.packs) for (const b of p.blobs) {
        this.loc.set(b.id, { pack: p.id, offset: b.offset, length: b.length, ulen: b.uncompressed_length, tree: b.type === "tree" });
        if (b.type === "tree") trees++; else data++;
      }
    }
    return { files: this.head.index.length, bytes: this.fetched - b0, ms: performance.now() - t0, trees, data };
  }
  // ---- the sharded locator: blob id -> pack location, one small encrypted shard per id prefix, so a read loads
  //      one shard instead of every index file (the browser's 10 TB problem). Named by HEAD's index set: a new set,
  //      new shards; rebuildable from the index at any time.
  get locatorSet() {
    return [...this.head.index].sort().join("").split("").reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7).toString(16);
  }
  /** write the shards (in sb cloud: the push that writes the index files, or a compaction) */
  async buildLocator(prefixLen = 2) {
    const zlib = await import("node:zlib");
    const shards = new Map();
    for (const [id, l] of this.loc) {
      const k = id.slice(0, prefixLen);
      if (!shards.has(k)) shards.set(k, []);
      shards.get(k).push([id, l.pack, l.offset, l.length, l.ulen ?? 0, l.tree ? 1 : 0]);
    }
    let bytes = 0;
    for (const [k, rows] of shards) {
      const packs = [...new Set(rows.map((r) => r[1]))];
      const body = JSON.stringify({ v: 1, packs, blobs: rows.map((r) => [r[0], packs.indexOf(r[1]), r[2], r[3], r[4], r[5]]) });
      const z = zlib.zstdCompressSync(Buffer.from(body));
      const plain = new Uint8Array([2, ...z]);
      const sealed = this.wasm.seal(this.key, crypto.getRandomValues(new Uint8Array(16)), plain);
      const r = await fetch(`${this.base}/sbx/loc/${this.locatorSet}/${k}`, { method: "PUT", body: sealed });
      if (!r.ok) throw new Error(`PUT shard ${k}: HTTP ${r.status}`);
      bytes += sealed.length;
    }
    return { shards: shards.size, bytes };
  }
  /** the location of blob `id`, loading its shard on first use */
  async locate(id) {
    this.shards ??= new Map();
    const k = id.slice(0, this.prefixLen ?? 2);
    if (!this.shards.has(k)) {
      const s = await this.file(`loc/${this.locatorSet}/${k}`, "sbx/");
      for (const b of s.blobs) this.loc.set(b[0], { pack: s.packs[b[1]], offset: b[2], length: b[3], ulen: b[4] || undefined, tree: b[5] === 1 });
      this.shards.set(k, true);
    }
    return this.loc.get(id);
  }
  async blob(id) {
    const c = this.blobs.get(id);
    if (c) return c;
    if (!this.loc.has(id) && this.useLocator) await this.locate(id);
    const l = this.loc.get(id);
    if (!l) throw new Error(`blob ${id} isn't in the index`);
    const raw = await this.get(`repo/data/${l.pack.slice(0, 2)}/${l.pack}`, [l.offset, l.offset + l.length]);
    let p = this.wasm.open(this.key, raw);
    if (l.ulen) p = this.wasm.unzstd(p);
    this.blobs.set(id, p);
    return p;
  }
  async tree(id) { return JSON.parse(new TextDecoder().decode(await this.blob(id))); }
  /** the node at path ("" is the volume's root; sb cloud keeps the folder under /volume) */
  async node(path) {
    let t = await this.tree(this.snapshot.tree);
    let n = t.nodes.find((x) => x.name === "volume");
    for (const part of path.split("/").filter(Boolean)) {
      if (!n || n.type !== "dir") throw new Error(`no ${path}`);
      t = await this.tree(n.subtree);
      n = t.nodes.find((x) => x.name === part);
    }
    if (!n) throw new Error(`no ${path}`);
    return n;
  }
  async ls(path) {
    const n = await this.node(path);
    if (n.type !== "dir") return [n];
    return (await this.tree(n.subtree)).nodes.map((x) => ({ name: x.name, type: x.type, size: x.size ?? 0, mtime: x.mtime }));
  }
  async stat(path) { const n = await this.node(path); return { type: n.type, size: n.size ?? 0, mtime: n.mtime }; }
  /** bytes [offset, offset + length) of a file: only the chunks under the range are fetched */
  async read(path, offset = 0, length = Infinity) {
    const n = await this.node(path);
    if (n.type !== "file") throw new Error(`${path} isn't a file`);
    const end = Math.min(n.size ?? 0, offset + length);
    const out = new Uint8Array(Math.max(0, end - offset));
    let pos = 0;
    for (const id of n.content ?? []) {
      const l = this.loc.get(id) ?? (this.useLocator ? await this.locate(id) : undefined);
      const len = l.ulen ?? l.length - 32;
      if (pos + len > offset && pos < end) {
        const b = await this.blob(id);
        const from = Math.max(offset, pos), to = Math.min(end, pos + len);
        out.set(b.subarray(from - pos, to - pos), from - offset);
      }
      pos += len;
      if (pos >= end) break;
    }
    return out;
  }
}

// ---- demo: node client.mjs <volume> (with proxy.mjs on 127.0.0.1:8787, and the CLI's cached key for that volume)
if (import.meta.url === `file://${process.argv[1]}`) {
  const vol = process.argv[2];
  const kf = fs.readdirSync(`${process.env.HOME}/.cache/sb-cloud`).find((f) => f.endsWith(`-${vol}.masterkey`));
  const mk = JSON.parse(fs.readFileSync(`${process.env.HOME}/.cache/sb-cloud/${kf}`, "utf8"));
  const key = new Uint8Array([...Buffer.from(mk.encrypt, "base64"), ...Buffer.from(mk.mac.k, "base64"), ...Buffer.from(mk.mac.r, "base64")]);
  const wasm = await loadWasm(new URL("./sbwasm.wasm", import.meta.url).pathname);
  const v = new Volume(`http://127.0.0.1:8787/v/${vol}`, key, wasm);
  const step = async (what, f) => {
    const b0 = v.fetched, r0 = v.requests, t0 = performance.now();
    const r = await f();
    console.log(`${what.padEnd(44)} ${String(v.requests - r0).padStart(4)} requests ${String(v.fetched - b0).padStart(10)} bytes ${(performance.now() - t0).toFixed(0).padStart(6)} ms  ${r ?? ""}`);
  };
  await step("open (HEAD, config, snapshot)", async () => { await v.open(); return `snapshot ${v.head.snapshot.slice(0, 8)}`; });
  await step("load the index (all of HEAD's index files)", async () => { const s = await v.loadIndex(); return `${s.trees} tree blobs, ${s.data} data blobs`; });
  await step("ls /", async () => (await v.ls("")).length + " entries");
  const first = (await v.ls("")).find((e) => e.type === "dir");
  await step(`ls /${first.name}`, async () => (await v.ls(first.name)).length + " entries");
  const file = (await v.ls(first.name)).find((e) => e.type === "file");
  await step(`stat /${first.name}/${file.name}`, async () => JSON.stringify(await v.stat(`${first.name}/${file.name}`)));
  await step(`read 100 bytes at 1000 of /${first.name}/${file.name}`, async () => (await v.read(`${first.name}/${file.name}`, 1000, 100)).length + " bytes read");
  await step(`read all of it again (cached chunks)`, async () => (await v.read(`${first.name}/${file.name}`)).length + " bytes read");
  const last = (await v.ls("")).filter((e) => e.type === "dir").at(-1);
  await step(`ls /${last.name} (another folder)`, async () => (await v.ls(last.name)).length + " entries");
}
