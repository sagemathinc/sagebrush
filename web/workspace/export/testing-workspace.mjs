// A workspace in memory, for the export's unit rows (test-export-unit.mjs; not shipped): the methods the export reads
// (entriesPage, stat, present, read, readLocked, contentIds, lastSeq, opsFloor, opsPage, setLastExport, and list /
// readUpTo for a board's pictures), over entries made the way the real Workspace makes them: a notebook through
// fromNbformat and withCellIds (its mode, name and id added; give it the notebook object, as the page's create takes it),
// a board's default document ({title, nodes: []}, rev 1), a data file's bytes with its fid (rev 0, then 1 at its first
// write, as the real one's).  Each op carries `after`, as the real log's. Each change is an op with a seq, as the real ops log is. What a test needs to
// break (bytes gone, an entry remote) is a method here, named for what it does.
import { fromNbformat, withCellIds } from "../../notebook/nbformat.js";
import { kindOf } from "../paths.ts";

export class FakeError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export const isMissing = (e) => e?.code === "missing";

const enc = new TextEncoder();
const nameOf = (p) => p.slice(p.lastIndexOf("/") + 1);
const stem = (n) => (n.includes(".") ? n.slice(0, n.indexOf(".")) : n);
const parentOf = (p) => p.slice(0, p.lastIndexOf("/")) || "/";

export class FakeWorkspace {
  #entries = new Map(); // path -> entry
  #bytes = new Map(); // fid -> Uint8Array
  #docs = new Map(); // ref -> { doc, rev } (a notebook's doc carries its rev too)
  #ops = [];
  #n = 0;
  #t;
  lastExport = null;
  constructor({ start = 1_765_000_000_000 } = {}) { this.#t = start; }
  #now() { return (this.#t += 1000); }
  #id(prefix) { return `${prefix}${String(++this.#n).padStart(6, "0")}`; }
  /** An op as the real log records one (api.ts log): with `after`, what the entry is after it (its identity, its
   *  folder's identity or null at the top, its name and kind), as the export's tree check reads it. */
  #op(op, e, extra = {}) {
    const folder = parentOf(e.path), after = { id: e.ident, parent: folder === "/" ? null : this.#entries.get(folder)?.fid ?? null, name: nameOf(e.path), kind: e.kind, trashed: false };
    if (e.kind === "file") Object.assign(after, { size: e.size });
    this.#ops.push({ seq: this.#ops.length + 1, t: this.#t, device: "test", by: "test", op, path: e.path, kind: e.kind, ...extra, after, ...(after.parent ? { parent: after.parent } : {}) });
  }

  // ---- making (the way the real Workspace does)
  async mkdir(p) {
    if (p === "/" || this.#entries.has(p)) return this.#entries.get(p);
    await this.mkdir(parentOf(p));
    const t = this.#now(), fid = this.#id("fold");
    const e = { path: p, kind: "folder", ref: null, created: t, updated: t, fid, ident: fid };
    this.#entries.set(p, e);
    this.#op("mkdir", e, { fid });
    return e;
  }
  async create(p, { content, mode } = {}) {
    if (this.#entries.has(p)) throw new FakeError("exists", `${p} exists`);
    await this.mkdir(parentOf(p));
    const kind = kindOf(p), t = this.#now();
    let e;
    if (kind === "notebook") {
      const ref = this.#id("nb");
      const given = fromNbformat(content ?? {});
      const { id: _i, rev: _r, updated: _u, baseRev: _b, ...doc } = given;
      const m = mode ?? doc.mode ?? "python";
      this.#docs.set(ref, { doc: { ...doc, cells: withCellIds(ref, doc.cells ?? []), mode: m, name: stem(nameOf(p)), id: ref, rev: 1 }, rev: 1 });
      e = { path: p, kind, ref, mode: m, created: t, updated: t, ident: ref };
    } else if (kind === "board") {
      const ref = this.#id("bd");
      this.#docs.set(ref, { doc: content ?? { title: stem(nameOf(p)), nodes: [] }, rev: 1 });
      e = { path: p, kind, ref, mode: mode ?? "python", created: t, updated: t, ident: ref };
    } else {
      const fid = this.#id("file");
      const bytes = typeof content === "string" ? enc.encode(content) : content instanceof Uint8Array ? content.slice() : new Uint8Array(0);
      this.#bytes.set(fid, bytes);
      e = { path: p, kind: "file", ref: p, size: bytes.length, created: t, updated: t, rev: 0, fid, ident: fid };
    }
    this.#entries.set(p, e);
    this.#op("create", e, e.fid ? { fid: e.fid } : { ref: e.ref });
    return e;
  }
  /** New contents: a data file's bytes (its rev and size moved on), or a document's content (its rev moved on). */
  async write(p, content, _opts = {}) {
    const e = this.#mustStat(p), t = this.#now();
    if (e.kind === "file") {
      const bytes = typeof content === "string" ? enc.encode(content) : content.slice();
      this.#bytes.set(e.fid, bytes);
      Object.assign(e, { size: bytes.length, rev: (e.rev ?? 0) + 1, updated: t });
    } else {
      const d = this.#docs.get(e.ref);
      d.rev += 1;
      d.doc = e.kind === "notebook" ? { ...content, rev: d.rev } : content;
      e.updated = t;
    }
    this.#op("write", e);
    return { entry: e, rev: e.kind === "file" ? e.rev : this.#docs.get(e.ref).rev };
  }

  // ---- what the export reads
  #mustStat(p) {
    const e = this.#entries.get(p);
    if (!e) throw new FakeError("missing", `${p} isn't there`);
    return e;
  }
  async entriesPage(after, limit) {
    return [...this.#entries.values()].filter((e) => after === null || e.path > after).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)).slice(0, limit).map((e) => ({ ...e }));
  }
  async stat(p) { const e = this.#entries.get(p); return e && { ...e }; }
  async present(p) { const e = this.#entries.get(p); return !!e && e.kind === "file" && this.#bytes.has(e.fid); }
  async read(p) {
    const e = this.#mustStat(p);
    if (e.kind === "folder") return { entry: { ...e }, content: await this.list(p), rev: 0 };
    if (e.kind === "file") {
      const b = this.#bytes.get(e.fid);
      if (!b) throw new FakeError("missing", `the contents of ${p} are not in this browser`);
      return { entry: { ...e }, content: b.slice(), rev: e.rev ?? 0 };
    }
    const d = this.#docs.get(e.ref);
    if (!d) throw new FakeError("missing", `the contents of ${p} are not in this browser`);
    return { entry: { ...e }, content: structuredClone(d.doc), rev: d.rev };
  }
  async readLocked(p, _signal) { return this.read(p); }
  async readUpTo(p, max) {
    const r = await this.read(p);
    if (r.content instanceof Uint8Array && r.content.length > max) throw new FakeError("limit", `${p} is over ${max} bytes`);
    return r;
  }
  async list(folder) {
    const pre = folder === "/" ? "/" : folder + "/";
    return [...this.#entries.values()].filter((e) => e.path.startsWith(pre) && !e.path.slice(pre.length).includes("/")).map((e) => ({ ...e }));
  }
  async contentIds() {
    const notebook = new Set(), board = new Set();
    for (const e of this.#entries.values()) if (this.#docs.has(e.ref)) (e.kind === "notebook" ? notebook : board).add(e.ref);
    return { notebook, board };
  }
  async lastSeq() { return this.#ops.length; }
  async opsFloor() { return 0; }
  async opsPage(after, limit) { return this.#ops.filter((o) => o.seq > after).slice(0, limit).map((o) => ({ ...o })); }
  async setLastExport(r) { this.lastExport = { ...r }; }

  /** The bytes of a data file, as the workspace holds them (the archive's members are checked against these). */
  bytesOf(p) { return this.#bytes.get(this.#mustStat(p).fid)?.slice(); }
}
