// The fs.* verbs: this host's files, for the person's own clients (files/place.ts has the rule: the host's own folder
// is never reachable). A refusal is a FILE error whose data.reason a client acts on (not_found, exists, conflict, …).
//   fs.home {} → {home, place, sep}
//   fs.list {path} → {path, entries: [{name, kind, target?, size, mtime}], truncated?}   (folders first, then names)
//   fs.list {path, offset?, limit?, hidden?, find?} → {path, entries, offset, total, version, found?}   (a page)
//   fs.stat {path} → {path, kind, target?, size, mtime, etag}
//   fs.read {path, offset?, length?} → {path, data (base64), offset, size, mtime, etag, more?}   (16 MiB a read)
//   fs.write {path, data (base64), etag?, create?} → {etag, created} | {conflict: true, etag}
//   fs.mkdir {path} → {path, existed}
//   fs.rename {from, to}, fs.copy {from, to}   (never over anything)
//   fs.trash {path} → {id, path}, fs.trashList {} → {items}, fs.restore {id} → {path, was?}
//   fs.watch {path} → {path, watching}, fs.unwatch {path} → {path, removed}   (fs.changed {path} to this connection)
//   fs.search {query, path?} → {path, results: [{path, kind}], truncated?}
import { ERR } from "../protocol.ts";
import { FsError, fsError, READ_MAX, WRITE_MAX, type Place } from "../files/place.ts";
import { FolderWatches, WatchHub } from "../files/watch.ts";
import { obj, VerbError, type CallContext, type VerbTable } from "../verbs.ts";

const PATH_MAX = 4096;
/** A FILE error from anything thrown by Place. */
const fileErr = (e: unknown) => { const f = fsError(e); return new VerbError(ERR.FILE, f.message, { reason: f.reason }); };
const path = (p: Record<string, unknown>, k = "path") => {
  const v = p[k];
  if (typeof v !== "string" || !v || v.length > PATH_MAX) throw new VerbError(ERR.BAD_PARAMS, `${k}: an absolute path`);
  return v;
};
const optInt = (p: Record<string, unknown>, k: string, max: number) => {
  const v = p[k];
  if (v === undefined) return undefined;
  if (!Number.isSafeInteger(v) || (v as number) < 0 || (v as number) > max) throw new VerbError(ERR.BAD_PARAMS, `${k}: an integer from 0 to ${max}`);
  return v as number;
};
const optBool = (p: Record<string, unknown>, k: string) => {
  const v = p[k];
  if (v !== undefined && typeof v !== "boolean") throw new VerbError(ERR.BAD_PARAMS, `${k}: true or false`);
  return v === true;
};

export function registerFsVerbs(verbs: VerbTable, o: { place: Place; placeName: () => string; hub?: WatchHub; log?: (s: string) => void }) {
  const P = o.place;
  const hub = o.hub ?? new WatchHub();
  // (each connection's watches, ended when it closes)
  const byConn = new Map<string, FolderWatches>();
  const watchesOf = (ctx: CallContext) => {
    const c = ctx.conn;
    if (!c?.notify || !c.onClose || !c.id) throw new VerbError(ERR.NOT_ALLOWED, "folder watches need a connection that can be told of changes");
    const id = c.id;
    let w = byConn.get(id);
    if (!w) {
      w = new FolderWatches(hub, (p) => c.notify!("fs.changed", { path: p }), (abs) => { const why = P.whyNot(abs); if (why) throw new FsError(why, "denied"); });
      byConn.set(id, w);
      const mine = w;
      c.onClose(() => { mine.closeAll(); if (byConn.get(id) === mine) byConn.delete(id); });
    }
    return w;
  };
  const reg = <T>(name: string, params: (p: Record<string, unknown>) => T, run: (p: T, ctx: CallContext) => unknown) =>
    verbs.register({ name, params: (raw) => params(obj(raw)), handler: async (p, ctx) => { try { return await run(p, ctx); } catch (e) { throw e instanceof VerbError ? e : fileErr(e); } } });

  reg("fs.home", () => ({}), () => ({ home: P.home, place: o.placeName(), sep: "/" }));
  reg("fs.list", (p) => ({ path: path(p), offset: optInt(p, "offset", 1e9), limit: optInt(p, "limit", 1e9), hidden: optBool(p, "hidden"), find: Array.isArray(p.find) ? p.find.slice(0, 50) : undefined }),
    (p) => (p.offset !== undefined || p.limit !== undefined ? P.page(p.path, p) : P.list(p.path)));
  reg("fs.stat", (p) => ({ path: path(p) }), (p) => P.stat(p.path));
  reg("fs.read", (p) => ({ path: path(p), offset: optInt(p, "offset", Number.MAX_SAFE_INTEGER), length: optInt(p, "length", READ_MAX) }), (p) => {
    const r = P.read(p.path, p.offset, p.length);
    return { path: r.path, data: Buffer.from(r.data).toString("base64"), offset: r.offset, size: r.size, mtime: r.mtime, etag: r.etag, ...(r.more ? { more: true } : {}) };
  });
  reg("fs.write", (p) => {
    const data = p.data;
    if (typeof data !== "string" || data.length > Math.ceil(WRITE_MAX / 3) * 4 + 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) throw new VerbError(ERR.BAD_PARAMS, `data: the bytes, base64 (at most ${WRITE_MAX >> 20} MB)`);
    if (p.etag !== undefined && (typeof p.etag !== "string" || p.etag.length > 100)) throw new VerbError(ERR.BAD_PARAMS, "etag: as stat or read gave it");
    return { path: path(p), data, etag: p.etag as string | undefined, create: optBool(p, "create") };
  }, (p) => {
    const r = P.write(p.path, Buffer.from(p.data, "base64"), { etag: p.etag, create: p.create });
    if ("conflict" in r) return { conflict: true, etag: r.etag };
    return { etag: r.etag, created: r.created };
  });
  reg("fs.mkdir", (p) => ({ path: path(p) }), (p) => P.mkdir(p.path));
  reg("fs.rename", (p) => ({ from: path(p, "from"), to: path(p, "to") }), (p) => { const r = P.rename(p.from, p.to); o.log?.(`[files] moved ${r.from} to ${r.to}`); return r; });
  reg("fs.copy", (p) => ({ from: path(p, "from"), to: path(p, "to") }), async (p) => await P.copy(p.from, p.to));
  reg("fs.trash", (p) => ({ path: path(p) }), async (p) => { const r = await P.trash(p.path); o.log?.(`[files] trashed ${r.path} (${r.id})`); return { id: r.id, path: r.path }; });
  reg("fs.trashList", () => ({}), () => ({ items: P.trashList() }));
  reg("fs.restore", (p) => { if (typeof p.id !== "string" || !p.id || p.id.length > 300) throw new VerbError(ERR.BAD_PARAMS, "id: a Trash item's id"); return { id: p.id }; }, (p) => P.restore(p.id));
  reg("fs.watch", (p) => ({ path: path(p) }), (p, ctx) => watchesOf(ctx).add(p.path));
  reg("fs.unwatch", (p) => ({ path: path(p) }), (p, ctx) => ({ path: p.path, removed: watchesOf(ctx).remove(p.path) }));
  reg("fs.search", (p) => {
    if (typeof p.query !== "string" || !p.query.trim() || p.query.length > 200) throw new VerbError(ERR.BAD_PARAMS, "query: words to find in names (at most 200 characters)");
    return { query: p.query, path: p.path === undefined ? undefined : path(p) };
  }, (p) => P.search(p.query, p.path));
  return { hub, watching: () => [...byConn.values()].reduce((n, w) => n + w.size, 0), stop: () => { for (const w of byConn.values()) w.closeAll(); byConn.clear(); hub.closeAll(); } };
}
