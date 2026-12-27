// TimeTravel's versions of a paired host's files, kept by the host in its own private folder (host/src/history/history.ts)
// for every browser paired with it: a place of tt-store.ts, over the host's one connection. The history.* calls are in
// host/src/verbs/history.ts.
//
//   - This browser's versions are packed as a log's files are (tt-logs.ts addTo), sent, and written there by the host. Only
//     the ids the host read again from its disk are answered, so nothing here is let go of for having been sent.
//   - What comes from the host is as it lies there. Programs on that host can change it, so whoever reads it checks it
//     (readLogs, with a limit). Here only its names and sizes count.
//   - A host without these calls (an older one) or out of reach: NotNow. The versions stay here, and are sent when it can be.
//   - They go to this host only: nothing of them is sent anywhere else.
import { addTo, isId, newId, parseName, type Line, type LogFiles } from "./tt-logs";
import { parseSnap, type Listed, type Opened } from "./tt-snap";
import { Anew, Changed, NotNow, type TtFile, type TtPlace } from "./tt-store";
import { b64, HostFileError, unb64, type HostConn } from "./hostlink/host-location";
import type { Reply } from "./hostlink/host-client";

/** One call's bytes (the host's own limit), and how long one may take. */
const DATA = 8 << 20, MS = 60_000;
/** One sending: this many lines, or characters of them (but one line alone may be longer). */
const LINES = 2000, CHARS = 16 << 20;
/** A history's files together, packed: a longer one isn't read here. */
const MOST = 256 << 20;
/** One snapshot, packed (the host's own limit). */
const SNAP = 16 << 20;
/** What was read is kept for the next reading, for the last few histories: most of a long one's files never change. */
const KEPT = 4, KEPT_BYTES = 32 << 20;
/** JSON-RPC's "no such method": a host from before histories. */
const NO_METHOD = -32601;

type Part = { name: string; size: number; etag: string };
const isPart = (x: any): x is Part => typeof x?.name === "string" && !!parseName(x.name) && Number.isSafeInteger(x.size) && x.size >= 0 && typeof x.etag === "string";

const isSnap = (x: any): x is Part => typeof x?.name === "string" && !!parseSnap(x.name) && Number.isSafeInteger(x.size) && x.size >= 0 && x.size <= SNAP && typeof x.etag === "string";
const keepLast = <V>(m: Map<string, V>, k: string, v: V, most: number) => { m.delete(k); m.set(k, v); if (m.size > most) m.delete(m.keys().next().value!); };

export type HostPlace = TtPlace & {
  /** the name of the history a file has, which stays whatever becomes of the file; null: none */
  idOf(path: string): Promise<string | null>;
  /** the id of the file there now, whether it has versions yet; null: no file, or a host that gives none */
  fileId(path: string): Promise<string | null>;
  /** …and what is in that */
  byId(h: string): Promise<LogFiles | null>;
  /** whether the host has this file now */
  there(path: string): Promise<boolean>;
};
/** The histories of a host's files. `account`: a hash of whose browser this is. */
export function hostTimeTravel(conn: HostConn, o: { host: string; account: string }): HostPlace {
  let closed = false, home: string | null = null, old = false, noSnaps = false, gen = conn.gen?.();
  /** which history was opened for a path: a snapshot is of that one, whatever has the path by now. Null: two were, so it can't
   *  be known which one a snapshot is of, and none is sent */
  const opened = new Map<string, string | null>();
  const kept = new Map<string, Map<string, { etag: string; bytes: Uint8Array }>>(), tells = new Set<(path: string | null) => void>();
  const tell = (path: string | null) => { for (const f of [...tells]) try { f(path); } catch {} };

  async function call<T>(method: string, params: unknown, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    if (closed) throw new NotNow("gone");
    if (!conn.online()) throw new NotNow("later");
    if (old && method.startsWith("history.")) throw new NotNow("old");
    const on = conn.gen?.(), r: Reply = await conn.call(method, params, MS);
    if (closed) throw new NotNow("gone");
    if (r.result !== undefined) return r.result as T;
    if (!r.error) throw new NotNow("later");
    const reason = (r.error.data as { reason?: string } | undefined)?.reason;
    if (r.error.code === NO_METHOD && method === "history.snap") throw new NotNow("old");
    if (r.error.code === NO_METHOD) { if (on === conn.gen?.()) old = true; throw new NotNow("old"); }
    if (reason === "removed" || reason === "unknown") throw new NotNow("gone");
    throw new HostFileError(r.error.message, reason);
  }
  const offState = conn.onState(() => {
    // (another connection: maybe to a newer version of the host, or one whose home folder is another)
    const now = conn.gen?.();
    if (conn.online() && now !== undefined && now === gen) return;
    gen = now; old = noSnaps = false; home = null;
    if (conn.online() && tells.size) { void watchNow(); tell(null); }
  });
  const offNotify = conn.onNotify((method, params) => {
    const p = (params as { path?: unknown } | null)?.path;
    if (method === "history.changed" && !closed) tell(typeof p === "string" && home !== null && p.startsWith(home + "/") ? p.slice(home.length) : null);
  });
  const watchNow = async () => { try { await top(); await call("history.watch", {}); } catch {} };

  /** The host's home folder ("" if that is the root): a location's paths are under it. */
  async function top(): Promise<string> {
    if (home !== null) return home;
    const h = (await call<{ home?: unknown }>("fs.home", {}))?.home;
    if (typeof h !== "string" || !h.startsWith("/")) throw new HostFileError("the host didn't say where its home folder is");
    return (home = h.replace(/\/+$/, ""));
  }
  const full = async (path: string) => {
    if (!path.startsWith("/") || path.split("/").slice(1).some((s) => s === "" || s === "." || s === "..")) throw new HostFileError(`not a path here: ${path}`, "refused");
    return (await top()) + path;
  };

  const read = async (file: TtFile, { signal }: { signal?: AbortSignal } = {}) => readOf({ path: await full(file.path) }, signal);
  /** What a history has, by the host's list. */
  async function listed(which: { path: string } | { h: string }, signal?: AbortSignal, more: object = {}) {
    const r = await call<{ h?: unknown; files?: unknown; unknown?: unknown; snaps?: unknown }>("history.read", { ...which, ...more }, signal);
    if (r?.h === null) return null;
    const h = r?.h, parts = r?.files;
    if (typeof h !== "string" || !Array.isArray(parts) || !parts.every(isPart)) throw new HostFileError("the host's answer isn't a history");
    return { h, parts, unknown: !!r.unknown, snaps: Array.isArray(r.snaps) ? r.snaps.filter(isSnap) : null };
  }
  /** Some of a history's files, those read before from here; null: one of them is another by now. `all`: what there is of it. */
  async function give(h: string, want: Part[], all: ReadonlyMap<string, Part>, signal?: AbortSignal) {
    const was = new Map([...(kept.get(h) ?? [])].filter(([name, k]) => all.get(name)?.etag === k.etag)), names = new Set(want.map((p) => p.name));
    const got = new Map([...was].filter(([name]) => names.has(name)));
    if (!(await fetchParts(h, want.filter((p) => !got.has(p.name)), got, signal))) return null;
    const now = new Map([...was, ...got]);
    kept.delete(h);
    if ([...now.values()].reduce((n, x) => n + x.bytes.length, 0) <= KEPT_BYTES) kept.set(h, now);
    while (kept.size > KEPT) kept.delete(kept.keys().next().value!);
    return got;
  }
  /** What a history has, by names and sizes, and those of its files that are asked for. */
  async function open(file: TtFile, { signal }: { signal?: AbortSignal } = {}): Promise<Opened | null> {
    const r = await listed({ path: await full(file.path) }, signal, { snaps: true });
    if (!r) return null;
    const { h, parts } = r, all = new Map([...parts, ...(r.snaps ?? [])].map((p) => [p.name, p]));
    noSnaps = !r.snaps;
    keepLast(opened, file.path, (opened.get(file.path) ?? h) === h && opened.get(file.path) !== null ? h : null, 500);
    const said = (l: Part[]): Listed[] => l.map((p) => ({ name: p.name, size: p.size, tag: p.etag }));
    return {
      parts: [...said(parts), ...(r.unknown ? [{ name: "?", size: 0, tag: "" }] : [])], snaps: said(r.snaps ?? []),
      async get(names, signal) {
        const want = [...new Set(names)].filter((n) => n !== "?").map((n) => { const p = all.get(n); if (!p) throw new Changed(); return p; });
        if (want.reduce((n, p) => n + p.size, 0) > MOST) throw new HostFileError("this is too much to be read here at once", "too_large");
        const got = await give(h, want, all, signal);
        if (!got) throw new Changed();
        return new Map([...[...got].map(([name, x]) => [name, x.bytes] as const), ...(names.includes("?") ? [["?", new Uint8Array()] as const] : [])]);
      },
    };
  }
  async function snap(file: TtFile, name: string, bytes: Uint8Array): Promise<boolean> {
    const h = opened.get(file.path);
    // (a host from before snapshots keeps none)
    if (!h || noSnaps || bytes.length > SNAP) return false;
    const to = newId(), put = bytes.length > DATA;
    for (let at = 0; put && at < bytes.length; at += DATA) await call("history.put", { to, name, offset: at, size: bytes.length, data: b64(bytes.subarray(at, at + DATA)) });
    return (await call<{ kept?: unknown }>("history.snap", { h, name, ...(put ? { put: to } : { data: b64(bytes) }) }))?.kept === true;
  }
  async function readOf(which: { path: string } | { h: string }, signal?: AbortSignal): Promise<LogFiles | null> {
    // (the host may have packed some files into one between two calls: then from the start)
    for (let i = 0; i < 6; i++) {
      const r = await listed(which, signal);
      if (!r) return null;
      const { h, parts } = r;
      if (parts.reduce((n, p) => n + p.size, 0) > MOST) throw new HostFileError("this history is too long to be read here", "too_large");
      const got = await give(h, parts, new Map(parts.map((p) => [p.name, p])), signal);
      if (!got) continue;
      const out: LogFiles = new Map([...got].map(([name, x]) => [name, x.bytes]));
      // (something is there that this host doesn't know: a reader says so by a file it can't name)
      if (r.unknown) out.set("?", new Uint8Array());
      return out;
    }
    throw new NotNow("later");
  }
  /** These files, whole, into `got`; false if one of them is another by now. */
  async function fetchParts(h: string, parts: Part[], got: Map<string, { etag: string; bytes: Uint8Array }>, signal?: AbortSignal): Promise<boolean> {
    let todo = parts.map((p) => ({ ...p, at: 0, bytes: new Uint8Array(p.size) }));
    while (todo.length) {
      const r = await call<{ files?: { name?: unknown; offset?: unknown; etag?: unknown; data?: unknown }[]; gone?: unknown[] }>("history.get", { h, want: todo.slice(0, 200).map((p) => ({ name: p.name, offset: p.at })) }, signal);
      if (!Array.isArray(r?.files) || r.gone?.length || !r.files.length) return false;
      for (const f of r.files) {
        const p = todo.find((x) => x.name === f?.name), data = typeof f?.data === "string" ? unb64(f.data) : null;
        if (!p || !data || f.etag !== p.etag || f.offset !== p.at || p.at + data.length > p.size || (!data.length && p.size)) return false;
        p.bytes.set(data, p.at);
        p.at += data.length;
        if (p.at === p.size) got.set(p.name, { etag: p.etag, bytes: p.bytes });
      }
      todo = todo.filter((p) => !got.has(p.name));
    }
    return true;
  }

  // (one sending after another: the host writes one at a time anyway)
  let turn: Promise<unknown> = Promise.resolve();
  const add = (file: TtFile, lines: Line[], { all = true, is }: { all?: boolean; is?: (h: string) => void } = {}): Promise<Set<string>> => {
    const r = turn.then(async () => {
      const path = await full(file.path), out = new Set<string>();
      for (let i = 0; i < lines.length; ) {
        const some: Line[] = [];
        for (let n = 0; i < lines.length && some.length < LINES; i++) { const l = JSON.stringify(lines[i].at).length; if (n && n + l > CHARS) break; n += l; some.push(lines[i]); }
        // (where a sending fails, those before it are there all the same: the next time finds them)
        for (const id of await send(path, file, some, all || out.size > 0, is)) out.add(id);
      }
      return out;
    });
    turn = r.catch(() => {});
    return r;
  };
  async function send(path: string, { kind, h }: TtFile, lines: Line[], all: boolean, is?: (h: string) => void): Promise<string[]> {
    const { write } = await addTo(new Map(), newId(), lines), to = newId(), files: { name: string; data: string }[] = [], sent = new Set(lines.map((l) => l.id));
    if (!write.size) return [];
    let room = DATA, put = false;
    for (const [name, bytes] of write) {
      if (bytes.length <= room) { room -= bytes.length; files.push({ name, data: b64(bytes) }); continue; }
      put = true;
      for (let at = 0; at < bytes.length; at += DATA) await call("history.put", { to, name, offset: at, size: bytes.length, data: b64(bytes.subarray(at, at + DATA)) });
    }
    const r = await call<{ h?: unknown; kept?: unknown; anew?: unknown }>("history.add", { path, kind, files, all, ...(h ? { h } : {}), ...(put ? { put: to } : {}) });
    if (r?.anew) throw new Anew();
    if (isId(r?.h)) is?.(r.h);
    return Array.isArray(r?.kept) ? r.kept.filter((id): id is string => typeof id === "string" && sent.has(id)) : [];
  }

  return {
    id: `host:${o.host}:${o.account}`,
    read, open, snap, add,
    async idOf(path) { const h = (await call<{ h?: unknown }>("history.read", { path: await full(path) }))?.h; return typeof h === "string" ? h : null; },
    async fileId(path) { const r = await call<{ h?: unknown; as?: unknown }>("history.read", { path: await full(path) }); return isId(r?.h) ? r.h : isId(r?.as) ? r.as : null; },
    byId: (h) => readOf({ h }),
    async there(path) { try { await call("fs.stat", { path: await full(path) }); return true; } catch (e) { if (e instanceof HostFileError && e.reason === "not_found") return false; throw e; } },
    async which(paths) {
      const out: string[] = [], h = await top();
      for (let i = 0; i < paths.length; i += 1000) {
        const r = await call<{ paths?: unknown }>("history.which", { paths: await Promise.all(paths.slice(i, i + 1000).map(full)) });
        if (!Array.isArray(r?.paths)) throw new HostFileError("the host's answer isn't a list of files");
        const has = new Set(r.paths);
        out.push(...paths.slice(i, i + 1000).filter((p) => has.has(h + p)));
      }
      return out;
    },
    // (the host sees for itself what becomes of its files)
    moved: async () => {},
    watch(f) {
      if (!tells.size && conn.online()) void watchNow();
      tells.add(f);
      return () => void tells.delete(f);
    },
    close() { closed = true; offState(); offNotify(); tells.clear(); kept.clear(); opened.clear(); },
  };
}
