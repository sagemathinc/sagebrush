// The fs.* verbs: this host's files, for the person's own clients (files/place.ts has the rule: the host's own folder
// is never reachable). A refusal is a FILE error whose data.reason a client acts on (not_found, exists, conflict, …).
//   fs.home {} → {home, real?, place, sep}   (`real`: where home leads, when it is or goes through a link)
//   fs.list {path} → {path, entries: [{name, kind, target?, linkVersion?, size, mtime, etag?}], truncated?}   (folders first, then names;
//     etag as fs.stat gives it: the file, or a link's target; none for a link that leads nowhere this host shows)
//   fs.list {path, offset?, limit?, hidden?, find?} → {path, entries, offset, total, version, found?}   (a page)
//   fs.stat {path} → {path, kind, target?, linkVersion?, size, mtime, etag}
//   fs.runs {path, data?} → {run: "at once" | "press", why?, etag, size, data?}   (may this web page run as soon as it's
//     opened: page-runs.ts; etag: the SHA-256 of the bytes that was said of, hex; data (base64): those, up to 8 MiB)
//   fs.read {path, offset?, length?} → {path, data (base64), offset, size, mtime, etag, more?}   (8 MiB a read)
//   fs.write {path, data (base64), etag?, create?} → {etag, created} | {conflict: true, etag}   (8 MiB a write)
//   fs.mkdir {path} → {path, existed}
//   fs.rename {from, to}, fs.copy {from, to}   (never over anything)
//   fs.trash {path, expect?: {files, sum}} → {id, path, checked?}, fs.trashList {} → {items}, fs.restore {id} → {path, was?}
//   fs.watch {path} → {path, watching}, fs.unwatch {path} → {path, removed}   (fs.changed {path} to this connection)
//   fs.search {query, path?} → {path, results: [{path, kind}], truncated?}
import { realpathSync } from "node:fs";
import { ERR } from "../protocol.ts";
import { FsError, fsError, LIST_MAX, type Place } from "../files/place.ts";
import type { Runs } from "../files/page-runs.ts";
import { FolderWatches, WatchHub } from "../files/watch.ts";
import { obj, VerbError, type CallContext, type VerbTable } from "../verbs.ts";

const PATH_MAX = 4096;
/** What one call carries: a reply (or a request) must fit the channel's 16 MiB message as base64 inside JSON, so a read
 *  or a write is at most 8 MiB of bytes; a bigger file is read in slices (offset, length, more). */
export const VERB_READ_MAX = 8 << 20, VERB_WRITE_MAX = 8 << 20;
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

/** A folder that was closed: `name` in the folder listed, where a small text may lie; `folder`: its id, for away.back */
export type ClosedHere = { name: string; folder: string; at: number; by: string; why: string; files: number; bytes: number; trouble?: true };
export function registerFsVerbs(verbs: VerbTable, o: { place: Place; placeName: () => string; hub?: WatchHub; log?: (s: string) => void; moved?: (from: string, to: string) => void; runs?: (path: string, data?: boolean) => Runs; /** the folders right in this one (its real path) that were closed, and aren't there (drive/closed.ts) */ closed?: (dir: string) => ClosedHere[] }) {
  const P = o.place;
  P.recoverTrash(o.log ?? (() => {}));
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

  reg("fs.home", () => ({}), () => { const real = P.homeReal(); return { home: P.home, ...(real !== P.home ? { real } : {}), place: o.placeName(), sep: "/" }; });
  reg("fs.list", (p) => {
    if (p.find !== undefined && !Array.isArray(p.find)) throw new VerbError(ERR.BAD_PARAMS, "find: a list of names");
    return { path: path(p), offset: optInt(p, "offset", 1e9), limit: optInt(p, "limit", 1e9), hidden: p.hidden === undefined ? undefined : optBool(p, "hidden"), find: Array.isArray(p.find) ? p.find.slice(0, 50) : undefined };
  },
    // (any listing option asks for a page; none, the whole folder as it is (up to LIST_MAX))
    (p) => {
      const l = p.offset !== undefined || p.limit !== undefined || p.hidden !== undefined || p.find !== undefined ? P.page(p.path, { ...p, limit: p.limit ?? (p.offset === undefined ? LIST_MAX : undefined) }) : P.list(p.path);
      // (with every page of it: they aren't many)
      let closed: ClosedHere[] = []; try { closed = o.closed?.(realpathSync(l.path)) ?? []; } catch {}
      return closed.length ? { ...l, closed } : l;
    });
  reg("fs.stat", (p) => ({ path: path(p) }), (p) => P.stat(p.path));
  if (o.runs) reg("fs.runs", (p) => ({ path: path(p), data: optBool(p, "data") }), (p) => o.runs!(p.path, p.data));
  reg("fs.read", (p) => ({ path: path(p), offset: optInt(p, "offset", Number.MAX_SAFE_INTEGER), length: optInt(p, "length", VERB_READ_MAX) }), (p) => {
    const r = P.read(p.path, p.offset, p.length ?? VERB_READ_MAX);
    return { path: r.path, data: Buffer.from(r.data).toString("base64"), offset: r.offset, size: r.size, mtime: r.mtime, etag: r.etag, ...(r.more ? { more: true } : {}) };
  });
  reg("fs.write", (p) => {
    const data = p.data;
    // (canonical base64 only: what decodes is exactly what was sent, never a truncated or empty file)
    const bad = () => new VerbError(ERR.BAD_PARAMS, `data: the bytes, base64 with its padding (at most ${VERB_WRITE_MAX >> 20} MB)`);
    if (typeof data !== "string" || data.length > Math.ceil(VERB_WRITE_MAX / 3) * 4 || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) throw bad();
    if (Buffer.from(data, "base64").toString("base64") !== data) throw bad();
    // (the bytes it decodes to, exactly: at most VERB_WRITE_MAX)
    if ((data.length / 4) * 3 - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0) > VERB_WRITE_MAX) throw bad();
    if (p.etag !== undefined && (typeof p.etag !== "string" || p.etag.length > 100)) throw new VerbError(ERR.BAD_PARAMS, "etag: as stat or read gave it");
    return { path: path(p), data, etag: p.etag as string | undefined, create: optBool(p, "create") };
  }, (p) => {
    const r = P.write(p.path, Buffer.from(p.data, "base64"), { etag: p.etag, create: p.create });
    if ("conflict" in r) return { conflict: true, etag: r.etag };
    return { etag: r.etag, created: r.created };
  });
  reg("fs.mkdir", (p) => ({ path: path(p) }), (p) => P.mkdir(p.path));
  reg("fs.rename", (p) => ({ from: path(p, "from"), to: path(p, "to") }), (p) => { const r = P.rename(p.from, p.to); o.log?.(`[files] moved ${r.from} to ${r.to}`); o.moved?.(r.from, r.to); return r; });
  reg("fs.copy", (p) => ({ from: path(p, "from"), to: path(p, "to") }), async (p) => await P.copy(p.from, p.to));
  reg("fs.trash", (p) => {
    const at = path(p);
    if (p.expect === undefined) return { path: at, expect: undefined };
    const e = obj(p.expect), files = optInt(e, "files", Number.MAX_SAFE_INTEGER);
    if (files === undefined || typeof e.sum !== "string" || !/^[0-9a-f]{64}$/.test(e.sum)) throw new VerbError(ERR.BAD_PARAMS, "expect: a file count and SHA-256 sum");
    return { path: at, expect: { files, sum: e.sum } };
  }, async (p, ctx) => {
    const r = await P.trash(p.path, p.expect, ctx.signal, true).catch(e => {
      if (p.expect && ctx.signal?.aborted) o.log?.(`[files] ${fsError(e).message}`);
      throw e;
    });
    o.log?.(`[files] trashed ${r.path} (${r.id})`);
    return { id: r.id, path: r.path, ...(p.expect ? { checked: true } : {}) };
  });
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
