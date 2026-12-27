// The history.* verbs: TimeTravel's versions of this host's files (history/history.ts), for the person's own clients (never
// another host). Which files: those fs.* lets them at (files/place.ts), the host's own folder never. The packed files of a
// history go over the wire as they lie here, or as the browser packs them (web/workspace/tt-logs.ts).
//   history.read {path} → {h, path, files: [{name, size, etag}], unknown?} | {h: null, as?}   (path: what the file is called now;
//     `as`: the id that its history will have, given with the file)
//     With `snaps: true` (or {h, snaps: true}) also snaps: [{name, size, etag}], the history's snapshots (tt-snap.ts)
//   history.read {h} → {h, files, unknown?} | {h: null}   (a history by its name, whatever became of its file: for a file that was
//     moved to another host, or to the person's drive, whose versions go there later)
//   history.which {paths} → {paths}   (those of at most 2,000 files that have a history)
//   history.get {h, want: [{name, offset?}]} → {files: [{name, offset, size, etag, data (base64)}], gone: [name]}
//     (its snapshots too; as many as fit in 8 MiB, in order, the last one perhaps in part: the rest is asked for again)
//   history.put {to, name, offset, size, data} → {}   (a file of a sending too long for one call, `to` its random name: kept
//     for this connection until it's added)
//   history.add {path, kind, files: [{name, data}], put?, all?, h?} → {h, path, kept: [id], tooLong: [id]} | {anew: true}   (`h`: the
//     file they are of, by the id it was given with: it is that one's history, whatever `path` is by now; `put`: with
//     what was put to it; `kept`: the ids that were read again from this host's disk; `all`: false if they aren't all this
//     browser has of the file, `anew`: they are all to be sent, for the others aren't there)
//   history.snap {h, name, data | put} → {kept}   (a snapshot a browser made of this history, kept beside its versions: at most
//     16 MiB, 64 MiB unpacked; `put`: put before, in parts; `kept`: false if there's no such history any more; one that
//     is there is never written again. Of more than 2,000, or 2 GiB, every second older one goes)
//   history.watch {} → {}   (history.changed {path} to this connection, when a history got lines from another one)
// A refusal is a FILE error with data.reason: damaged, forgotten, newer, refused, too_large, not_found, denied.
import { ERR } from "../protocol.ts";
import { fsError, FsError, type Place } from "../files/place.ts";
import { HistoryError, LIMITS, realName, type Histories } from "../history/history.ts";
import { obj, str, int, VerbError, type CallContext, type VerbTable } from "../verbs.ts";
import { isId, parseName, type LogFiles } from "../../../web/workspace/tt-logs.ts";
import { parseSnap } from "../../../web/workspace/tt-snap.ts";
import { KINDS, type Kind } from "../../../web/workspace/tt-store.ts";

const DATA_MAX = 8 << 20, FILES_MAX = 2000;
/** What one connection may have put and not added yet, and all of them together. */
export const PUT_MAX = 96 << 20, PUT_ALL_MAX = 256 << 20;
const bad = (m: string) => new VerbError(ERR.BAD_PARAMS, m);
const refusal = (e: unknown) => {
  if (e instanceof VerbError) return e;
  if (e instanceof HistoryError) return new VerbError(ERR.FILE, e.message, { reason: e.reason });
  const f = fsError(e);
  return new VerbError(ERR.FILE, f.message, { reason: f.reason });
};
const bytesOf = (v: unknown): Buffer => {
  if (typeof v !== "string" || v.length > Math.ceil(DATA_MAX / 3) * 4) throw bad(`data: the bytes, base64 (at most ${DATA_MAX >> 20} MB)`);
  const b = Buffer.from(v, "base64");
  if (b.toString("base64") !== v) throw bad("data: base64 with its padding");
  return b;
};
const name = (v: unknown): string => { if (typeof v !== "string" || !parseName(v)) throw bad("name: a file of a history"); return v; };
/** …or one of its snapshots */
const any = (v: unknown): string => (typeof v === "string" && parseSnap(v) ? v : name(v));
const snapName = (v: unknown): string => { if (typeof v !== "string" || !parseSnap(v)) throw bad("name: a snapshot"); return v; };
const list = (v: unknown, what: string): unknown[] => { if (!Array.isArray(v) || v.length > FILES_MAX) throw bad(`${what}: a list of at most ${FILES_MAX}`); return v; };

export function registerHistoryVerbs(verbs: VerbTable, o: { history: Histories; place: Place; name: (key: string) => string }) {
  type Put = { to: string; name: string; size: number; got: number; chunks: Buffer[] };
  const put = new Map<string, Put[]>(), watching = new Map<string, (path: string) => void>();
  let all = 0;
  const sizeOf = (l: Put[]) => l.reduce((n, p) => n + p.size, 0);
  /** What a connection put is let go of: all of it, or some. */
  const drop = (id: string, which: (p: Put) => boolean = () => true) => {
    const l = put.get(id) ?? [], stay = l.filter((p) => !which(p));
    all += sizeOf(stay) - sizeOf(l);
    if (put.has(id)) put.set(id, stay);
  };
  const reg = <T>(verb: string, params: (p: Record<string, unknown>) => T, run: (p: T, ctx: CallContext) => unknown) =>
    verbs.register({ name: verb, params: (raw) => params(obj(raw)), handler: async (p, ctx) => { try { return await run(p, ctx); } catch (e) { throw refusal(e); } } });
  /** A file these clients may be let at, by its real path. */
  const fileAt = (path: string): string => {
    const why = o.place.whyNot(path);
    if (why) throw new FsError(why, "denied");
    const n = realName(path);
    if (n === null) throw new HistoryError("refused", "a file with this name can't have a history");
    return n;
  };
  const conn = (ctx: CallContext) => { const c = ctx.conn; if (!c?.id || !c.onClose) throw new VerbError(ERR.NOT_ALLOWED, "this needs a connection"); return { ...c, id: c.id, key: c.key, notify: c.notify?.bind(c), onClose: c.onClose.bind(c) }; };

  reg("history.read", (p) => { if (p.h !== undefined && !isId(p.h)) throw bad("h: a history"); return { h: p.h as string | undefined, path: p.h === undefined ? str(p, "path") : undefined, snaps: p.snaps === true }; }, async (p) => {
    const r = p.h !== undefined ? await o.history.readOf(p.h, p.snaps) : await o.history.read(fileAt(p.path!), p.snaps);
    if (!r || "as" in r) return { h: null, ...(r ?? {}) };
    return { h: p.h, ...("h" in r ? { h: r.h, path: r.path } : {}), files: r.parts, ...(r.unknown ? { unknown: r.unknown } : {}), ...(r.snaps ? { snaps: r.snaps } : {}) };
  });
  reg("history.which", (p) => ({ paths: list(p.paths, "paths").map((x) => str({ path: x }, "path")) }), async (p) => {
    const by = new Map<string, string>();
    for (const x of p.paths) if (!o.place.whyNot(x)) { const n = realName(x); if (n !== null) by.set(n, x); }
    return { paths: (await o.history.which([...by.keys()])).map((n) => by.get(n)!) };
  });
  reg("history.get", (p) => {
    if (!isId(p.h)) throw bad("h: a history");
    return { h: p.h, want: list(p.want, "want").map((w) => { const x = obj(w); return { name: any(x.name), offset: int(x, "offset", { def: 0 }) }; }) };
  }, async (p) => {
    const files: object[] = [], gone: string[] = [];
    let left = DATA_MAX;
    for (const w of p.want) {
      if (left <= 0) break;
      const r = await o.history.get(p.h, w.name, w.offset, left);
      if (!r) { gone.push(w.name); continue; }
      left -= r.data.length;
      files.push({ name: w.name, offset: w.offset, size: r.size, etag: r.etag, data: Buffer.from(r.data).toString("base64") });
    }
    return { files, gone };
  });
  const isTo = (v: unknown): string => { if (!isId(v)) throw bad("to: a random name"); return v; };
  reg("history.put", (p) => ({ to: isTo(p.to), name: any(p.name), offset: int(p, "offset"), size: int(p, "size", { max: PUT_MAX }), data: bytesOf(p.data) }), (p, ctx) => {
    const c = conn(ctx), its = (x: Put) => x.to === p.to && x.name === p.name;
    if (!put.has(c.id)) { put.set(c.id, []); c.onClose(() => { drop(c.id); put.delete(c.id); }); }
    if (parseSnap(p.name) && p.size > LIMITS.snap) throw new HistoryError("too_large", "this snapshot is too long");
    // (from its start again: a sending given up is begun anew)
    if (p.offset === 0) {
      drop(c.id, its);
      const l = put.get(c.id)!;
      if (l.length >= FILES_MAX || sizeOf(l) + p.size > PUT_MAX || all + p.size > PUT_ALL_MAX) throw new HistoryError("too_large", "too much at once: add what was put first");
      l.push({ to: p.to, name: p.name, size: p.size, got: 0, chunks: [] });
      all += p.size;
    }
    const f = put.get(c.id)!.find(its);
    if (!f || f.got !== p.offset || f.size !== p.size || f.got + p.data.length > f.size || (!p.data.length && p.size)) throw new HistoryError("refused", "not the next part of this file");
    f.chunks.push(p.data);
    f.got += p.data.length;
    return {};
  });
  reg("history.add", (p) => {
    if (!KINDS.includes(p.kind as Kind)) throw bad(`kind: one of ${KINDS.join(", ")}`);
    const files = list(p.files, "files").map((f) => { const x = obj(f); return [name(x.name), bytesOf(x.data)] as const; });
    return { path: str(p, "path"), kind: p.kind as Kind, files, to: p.put === undefined ? undefined : isTo(p.put), all: p.all !== false, h: p.h === undefined ? undefined : isId(p.h) ? p.h : (() => { throw bad("h: a history"); })() };
  }, async (p, ctx) => {
    const c = conn(ctx), sent: LogFiles = new Map(p.files);
    for (const f of put.get(c.id) ?? []) if (f.to === p.to) { if (f.got !== f.size) throw new HistoryError("refused", "a file that was put isn't whole"); sent.set(f.name, Buffer.concat(f.chunks)); }
    const r = await o.history.append(fileAt(p.path), p.kind, sent, { key: c.key, name: o.name(c.key) }, { by: c.id, all: p.all, h: p.h });
    // (kept until it's written: a call that failed can be made again)
    if (p.to !== undefined) drop(c.id, (f) => f.to === p.to);
    return r ?? { anew: true };
  });
  reg("history.snap", (p) => {
    if (!isId(p.h)) throw bad("h: a history");
    return { h: p.h, name: snapName(p.name), data: p.put === undefined ? bytesOf(p.data) : null, to: p.put === undefined ? undefined : isTo(p.put) };
  }, async (p, ctx) => {
    const c = conn(ctx), f = p.to === undefined ? undefined : put.get(c.id)?.find((x) => x.to === p.to && x.name === p.name);
    // (one that isn't whole isn't a snapshot: the store checks)
    if (!p.data && !f) throw new HistoryError("refused", "no such snapshot was put");
    const kept = await o.history.snap(p.h, p.name, p.data ?? Buffer.concat(f!.chunks));
    if (p.to !== undefined) drop(c.id, (x) => x.to === p.to);
    return { kept };
  });
  reg("history.watch", () => ({}), (_p, ctx) => {
    const c = conn(ctx);
    if (!c.notify) throw new VerbError(ERR.NOT_ALLOWED, "this needs a connection that can be told of changes");
    if (!watching.has(c.id)) { watching.set(c.id, (path) => { c.notify!("history.changed", { path }); }); c.onClose(() => { watching.delete(c.id); }); }
    return {};
  });
  o.history.onChange((path, by) => { for (const [id, f] of watching) if (id !== by) try { f(path); } catch {} });
}
