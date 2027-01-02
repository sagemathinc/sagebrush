// A paired host's files as a Files location (locations.ts): the host's home folder is the location's top, and its
// fs.* verbs (host/src/verbs/fs.ts) answer every read and write over the host's one connection (host-conn). So a host
// folder opens in place in the Files panel, its files open beside the chat, and they're edited as any location's are
// (location-doc.ts: written only over the version the shown text came from).
//
// - Versions: a file's version is the host's etag (its inode, size and both times). It's also what writeIfUnchanged's
//   base is: an opaque token, given back as it came, so a change in place that keeps the time is still a change.
// - Nothing is thrown away by a refusal: writeIfUnchanged answers {conflict} with what's there now, or {missing}; any
//   other refusal (the host's own folder, a permission, the host unreachable) is an Error whose message a person
//   reads, and the person's text stays where it is.
// - Changes: each folder listed (the last WATCH_MAX of them) and the folder of each open file is watched (fs.watch, this
//   connection only), again after the connection comes back, and fs.changed tells the panel to read again. An open file's
//   folder that can't be watched (it's gone for now, or too many are) is looked at every now and then. While the host
//   can't be reached and the location is shown, it's tried again now and then, so a host that comes back is shown again.
// - The host's Trash: listed at "trash:" (outside the home folder's own paths, so it hides no folder), one entry per
//   item at trash:/<id>/<where it was>, so two items from one path never collide; restore takes that path.
// - The host out of reach, and its folder saved in Cloud (host-copy.ts): listed and read from that copy, read only, till
//   the host is back; `copied` says so. The status stays "offline": nothing is written anywhere, and what's typed waits.
//   What a file shown came from is kept by path: only one read from the copy is compared with it, so a file read from
//   the host itself, maybe a newer one, is never replaced by the copy's.
import type { FileLocation, ListAsk, ListedPage, LocationEntry, LocationStatus, WriteResult } from "../locations";
import { HOME_MOVED } from "../address";
import type { FileCache } from "../file-cache";
import { NotDevice } from "./drive-ask";
import type { HostCopy, NotShown } from "./host-copy";
import type { Reply } from "./host-client";
import { listing, readInParts, unlessStopped, walk } from "./host-download";

/** The host's connection, as this location needs it (the page shares one per host with its chats). */
export type HostConn = {
  call(method: string, params?: unknown, ms?: number): Promise<Reply>;
  online(): boolean;
  /** connected now, or connect (one attempt; false when the host can't be reached) */
  ensure(): Promise<boolean>;
  /** the same, asked for by the person: also when it isn't tried by itself (it let this browser go; the browser would
   *  ask something) */
  reach?(): Promise<boolean>;
  onNotify(cb: (method: string, params: unknown) => void): () => void;
  /** told when the connection opens or closes */
  onState(cb: () => void): () => void;
  /** the openings so far: a connection may be followed by another without being closed first */
  gen?(): number;
  /** it opens again by itself (the page's own link does): nothing is tried from here */
  persists?: true;
};

export const HOST_TRASH_DIR = "trash:";
export const WATCH_MAX = 40;
/** and with those of open files, this many (the host takes 50 of a connection) */
export const WATCH_ALL = 48;
/** how long the host may take to connect before its saved copy is looked for, and how often that's asked again */
export const COPY_AFTER_MS = 1_500, COPY_AGAIN_MS = 60_000;
export const RETRY_MIN_MS = 5_000, RETRY_MAX_MS = 60_000;
/** what one read of a file may total (a text file's editor; bigger files aren't opened here) */
export const READ_MAX = 64 << 20;
/** how much of a file is asked for first where a larger one isn't wanted (read's `max`) */
const FIRST = 128 << 10;
/** a kept file this big is compared with the host's before it's read again (a smaller one is as quick to read) */
export const COMPARE_MIN = 32 << 10;
/** what one save may carry (the host's own limit for one call) */
export const WRITE_MAX = 8 << 20;

type HostEntry = { name: string; linkVersion?: string; kind: "file" | "dir" | "link"; target?: "file" | "dir"; size: number; mtime: number };
type TrashItem = { id: string; path: string; time: number; kind: "file" | "dir" | "link"; size: number };

/** A host's refusal, as an Error a person reads (data.reason kept for callers that act on it). */
export class HostFileError extends Error {
  /** the same word as `reason`, where the page's callers (location-doc.ts) look: "not_found" (a file gone), "exists" */
  readonly code?: string;
  constructor(message: string, readonly reason?: string) { super(message); this.code = reason; }
}
function failure(r: Reply): HostFileError {
  if (r.error) return new HostFileError(r.error.message, (r.error.data as { reason?: string } | undefined)?.reason);
  if (r.closed) return new HostFileError(`that computer's connection closed${r.closed.reason ? ` (${r.closed.reason})` : ""}`, "offline");
  if (r.timeout) return new HostFileError("that computer didn't answer in time", "offline");
  return new HostFileError("no answer from that computer", "offline");
}
const b64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const sizeText = (n: number) => (n < 2 ** 30 ? `${Math.round(n / 2 ** 20)} MB` : `${(n / 2 ** 30).toFixed(1)} GB`);
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
/** A location path as given ("/a/b", a trailing "/" taken off), or null if it isn't one ("..", ".", empty segments). */
const pathOf = (p: string): string | null => {
  if (typeof p !== "string" || !p.startsWith("/")) return null;
  const q = p.length > 1 ? p.replace(/\/+$/, "") || "/" : p;
  return q === "/" || !q.split("/").slice(1).some((s) => s === "" || s === "." || s === "..") ? q : null;
};

export type HostLocationOptions = {
  /** the host's id (the location's id is machine:<id>) */
  id: string;
  /** the node's heading: the host's name */
  label: string;
  /** the address name agents use for this host (host/src/address.ts placeOf) */
  place: string;
  /** the host's files this browser read lately, kept in it (file-cache.ts); none: every open reads from the host */
  cache?: FileCache;
  /** its folder saved in Cloud, read while the host is out of reach */
  copy?: HostCopy;
  copyAfterMs?: number;
};

export function hostLocation(conn: HostConn, o: HostLocationOptions): FileLocation & { readonly place: { name: string }; /** its saved copies changed: looked at again, when one was looked for here */ copyChanged(): void; close(): void } {
  // (`told`: as last said, kept while the host is away)
  let home: string | null = null, told: readonly string[] = [];
  /** the home folder as first said. Every path the page has of this location is from it, so another one (said on a later
   *  connection, or by the saved copy) is refused: the same path there is another file */
  let base: string | null = null;
  const sameHome = (h: string): string => {
    if (base !== null && h !== base) throw new HostFileError(`${o.label}'s home folder was ${base} and is ${h} now: reload this page to see its files there`, HOME_MOVED);
    return (base = h);
  };
  const listeners = new Set<() => void>();
  const tell = () => { for (const f of [...listeners]) { try { f(); } catch {} } };
  // (the folders listed, the last one last; those of open files, with who follows them; and those watched on this
  //  connection now, or just asked for)
  const listed: string[] = [], open = new Map<string, Set<() => void>>(), watched = new Set<string>();
  // (…and the open files' folders that couldn't be watched when last asked for)
  const missing = new Set<string>(), tellOf = (dir: string) => { for (const f of [...(open.get(dir) ?? [])]) { try { f(); } catch {} } };
  let opened = 0; // (which connection this is)

  // (while it can't be reached and something shows it, over a connection that doesn't do so by itself: tried again
  //  now and then (5 s, doubling to a minute), so a host that comes back is shown again without the person having to do anything)
  let retry: ReturnType<typeof setTimeout> | null = null, backoff = RETRY_MIN_MS, closed = false;
  const tryAgain = () => {
    if (conn.persists || retry || closed || conn.online() || listeners.size === 0) return;
    retry = setTimeout(async () => {
      retry = null;
      if (closed || conn.online()) return;
      if (await conn.ensure().catch(() => false)) backoff = RETRY_MIN_MS;
      else { backoff = Math.min(backoff * 2, RETRY_MAX_MS); tryAgain(); }
    }, backoff);
  };

  // ---- the saved copy, while the host is out of reach
  /** why the site gives this browser nothing of the copy, if it said so */
  let barred: string | null = null;
  let saved: { time: number } | null = null, older: NotShown = false, lookedAt = 0, looking: Promise<void> | null = null, waiting: ReturnType<typeof setTimeout> | null = null;
  /** the paths last read from the copy, with the version given */
  const fromCopy = new Map<string, string>();
  /** …and those last shown as this browser keeps them, with when they were read from the host */
  const fromKept = new Map<string, number>();
  const standIn = () => (!closed && !conn.online() ? saved : null);
  /** Whether there's a copy to show, asked of the site; told when that changed. */
  const look = (): Promise<void> => (looking ??= (async () => {
    if (!o.copy || closed || conn.online()) return;
    lookedAt = Date.now();
    let now = saved;
    let no: string | null = null;
    // (the site can't be asked: as it was; it gives nothing to this browser: that is said)
    try { now = await o.copy.look(); } catch (e) { if (e instanceof NotDevice) { now = null; no = e.message; } }
    if (closed || conn.online()) return;
    const was = saved?.time, late = older, shut = barred;
    saved = now; barred = no;
    older = now ? false : o.copy.older();
    if (saved?.time !== was || older !== late || barred !== shut) tell();
  })().finally(() => { looking = null; }));
  const lookSoon = () => { if (o.copy && !waiting && !closed) waiting = setTimeout(() => { waiting = null; if (!conn.online()) void look(); }, o.copyAfterMs ?? COPY_AFTER_MS); };
  /** `live`, or `copy` while the host is out of reach and its copy is there */
  async function orCopy<T>(live: () => Promise<T>, copy: () => Promise<T>): Promise<T> {
    if (!standIn()) {
      try { return await live(); }
      catch (e) {
        if (!o.copy || (e as HostFileError).reason !== "offline" || conn.online()) throw e;
        await look();
        if (!standIn()) throw barred === null ? e : new HostFileError(`${o.label} isn't connected. Its saved copy: ${barred}`, "offline");
      }
    } else if (Date.now() - lookedAt > COPY_AGAIN_MS) await look();
    tryAgain();
    return copy();
  }
  /** whether what's asked for now is the copy's to give */
  const copyNow = async () => { if (o.copy && !conn.online() && !standIn()) await look(); return !!standIn(); };
  const absIn = (p: string) => { const c = o.copy!.home(), h = c === null ? "/" : sameHome(c); return p === "/" ? h : h === "/" ? p : h + p; };
  const notSaved = (p: string) => new HostFileError(`${o.label} isn't connected, and ${p} isn't in its saved copy`, "offline");
  /** (one of many that are) */
  const notInCopy = (p: string) => new HostFileError(`${p} isn't in ${o.label}'s saved copy`, "not_saved");

  async function call<T>(method: string, params: unknown, ms?: number, signal?: AbortSignal): Promise<T> {
    if (closed) throw new HostFileError(`${o.label} isn't paired with this browser now`, "refused");
    if (!conn.online() && !(await conn.ensure())) { tryAgain(); throw new HostFileError(`${o.label} isn't connected`, "offline"); }
    // (stopped while it waited to be connected: not asked at all)
    if (signal?.aborted) throw new HostFileError("stopped", "stopped");
    const r = await conn.call(method, params, ms);
    if (r.result === undefined) throw failure(r);
    return r.result as T;
  }
  const clean = (h: string) => h.replace(/\/+$/, "") || "/";
  async function top(): Promise<string> {
    if (home !== null && conn.online()) return home;
    const mine = opened, h = await call<{ home: string; real?: string }>("fs.home", {});
    // (another connection meanwhile: what this one said isn't kept for it)
    if (mine !== opened) return top();
    if (typeof h?.home !== "string" || !h.home.startsWith("/")) throw new HostFileError("that computer didn't say where its home folder is");
    const now = clean(h.home);
    // (moved: an address is read by the first one still, and its file refused, saying why)
    if (base !== null && now !== base) told = [base];
    home = sameHome(now);
    // (`real`: where a home folder that is a link leads, by which an agent there may write its files' paths)
    told = [...new Set([home, ...(typeof h.real === "string" && h.real.startsWith("/") ? [clean(h.real)] : [])])];
    return home;
  }
  const abs = async (given: string) => {
    const p = pathOf(given);
    if (p === null) throw new HostFileError(`not a path here: ${given}`, "refused");
    const h = await top();
    return p === "/" ? h : (h === "/" ? p : h + p);
  };
  const rel = (a: string): string | null => {
    const h = base ?? "/";
    if (a === h) return "/";
    if (h === "/") return a;
    return a.startsWith(h + "/") ? a.slice(h.length) : null;
  };
  const join = (dir: string, name: string) => (dir === "/" ? "/" + name : dir + "/" + name);
  // (the host's etag, the version read and versions() give too; a host before listings carried it: its size and time)
  const version = (e: { mtime: number; size: number; etag?: string }) => (typeof e.etag === "string" && e.etag ? e.etag : `m${e.mtime}:${e.size}`);

  /** Which folders to watch: open files' first, then those listed last. */
  const wanted = () => { const w = new Set([...open.keys()].slice(0, WATCH_ALL)); let n = 0; for (const d of [...listed].reverse()) if (n < WATCH_MAX && w.size < WATCH_ALL) { n++; w.add(d); } return w; };
  /** Asked again on each listing and change too: the host's watch is the same one if it's still there, and a fresh one if
   *  the folder was removed and made again, which ends the old watch. */
  async function ask(dir: string) {
    const mine = opened;
    watched.add(dir);
    try {
      await call("fs.watch", { path: await abs(dir) });
      // (there again: what's open in it is looked at, whoever asked)
      if (mine === opened && missing.delete(dir)) tellOf(dir);
    } catch (e) {
      // (another connection meanwhile: asked for on that one)
      if (mine !== opened) return;
      watched.delete(dir);
      if (open.has(dir)) missing.add(dir);
      // (one the host refuses is let go; no answer is no refusal)
      const k = (e as HostFileError).reason === "offline" ? -1 : listed.indexOf(dir);
      if (k >= 0) listed.splice(k, 1);
      askLater();
    }
  }
  /** What isn't wanted any more is let go, and what is and isn't watched is asked for. */
  function settle() {
    if (closed || !conn.online()) return;
    const w = wanted();
    for (const d of [...watched]) if (!w.has(d)) { watched.delete(d); void abs(d).then((path) => conn.call("fs.unwatch", { path })).catch(() => {}); }
    for (const d of w) if (!watched.has(d)) void ask(d);
    askLater();
  }
  // (an open file whose folder isn't watched: asked for again, and the file looked at, after 5 s, doubling to a minute)
  let later: ReturnType<typeof setTimeout> | null = null, wait = RETRY_MIN_MS;
  const unwatched = () => [...open.keys()].filter((d) => !watched.has(d));
  function askLater() {
    if (later || closed) return;
    if (!unwatched().length) { wait = RETRY_MIN_MS; return; }
    later = setTimeout(async () => {
      later = null;
      if (closed || !conn.online()) return;
      wait = Math.min(wait * 2, RETRY_MAX_MS);
      const w = wanted();
      await Promise.all(unwatched().map(async (d) => { if (w.has(d)) await ask(d); if (!watched.has(d)) tellOf(d); }));
      askLater();
    }, wait);
  }

  const offNotify = conn.onNotify((method, params) => {
    if (method !== "fs.changed") return;
    const p = (params as { path?: unknown } | null)?.path;
    const dir = typeof p === "string" ? rel(p) : null;
    if (dir === null) return;
    // (it may have been its removal, which ends the watch: asked for before anything there is looked at)
    if (open.has(dir) && watched.has(dir)) void ask(dir);
    tell();
  });
  let wasOnline = conn.online(), wasGen = conn.gen?.();
  const offState = conn.onState(() => {
    // (another connection counts too, with none missing between them)
    const now = conn.online(), gen = conn.gen?.();
    if (now === wasOnline && gen === wasGen) return;
    wasOnline = now; wasGen = gen;
    if (!now) { tryAgain(); lookSoon(); }
    else {
      saved = null;
      backoff = RETRY_MIN_MS;
      // (a new connection has none of the old one's watches; told again once they're there, for what changed until then)
      home = null;
      told = [];
      watched.clear();
      const mine = ++opened;
      void Promise.all([...wanted()].map(ask)).then(() => { if (!closed && mine === opened) tell(); askLater(); });
    }
    tell();
  });

  if (!wasOnline) lookSoon();

  async function stat(p: string): Promise<{ kind: string; target?: string; size: number; mtime: number; etag: string }> {
    return call("fs.stat", { path: await abs(p) });
  }
  async function entryOf(p: string): Promise<LocationEntry> {
    const s = await stat(p);
    const folder = s.kind === "dir" || s.target === "dir";
    return { path: p, kind: folder ? "folder" : "file", size: folder ? 0 : s.size, mtime_ms: s.mtime, version: version(s) };
  }
  /** A folder was listed: it's watched from now on. */
  function looked(dir: string) {
    const at = listed.indexOf(dir);
    if (at >= 0) listed.splice(at, 1);
    listed.push(dir);
    if (listed.length > WATCH_MAX) listed.shift();
    if (watched.has(dir)) void ask(dir);
    settle();
  }
  /** the folders that hold more than the host lists at once: asked for by pages from then on */
  const long = new Set<string>();
  /** A page of such a folder. Each entry keeps its place in the host's order, so a link that leads nowhere is there too. */
  async function pageLive(dir: string, x: ListAsk): Promise<ListedPage> {
    const r = await call<{ entries: HostEntry[]; offset?: number; total?: number; version?: string; truncated?: boolean; found?: Record<string, number> }>("fs.list", { path: await abs(dir), ...x });
    // (a host before pages, or more than even its pages hold: as `listing` has it, which says it's cut short)
    if (typeof r?.total !== "number" || typeof r.version !== "string" || !Array.isArray(r.entries) || r.truncated) return { full: true, ...(await listLive(dir)) };
    // (it fits in a page, maybe but for its hidden files: given with them, so they're there to be shown)
    if (r.total <= x.limit) { long.delete(dir); const { entries } = await wholeLive(dir); looked(dir); return { full: true, entries }; }
    if (!x.offset) looked(dir);
    return { offset: r.offset ?? x.offset, total: r.total, version: r.version, ...(r.found ? { found: r.found } : {}),
      entries: r.entries.map((e) => shownIn(dir, [e])[0] ?? { path: join(dir, String(e.name)), kind: "file" as const, size: 0, mtime_ms: e.mtime, version: version(e) }) };
  }
  /** a folder as the host lists it now, and watched */
  async function listLive(dir: string, wanted?: string): Promise<{ entries: LocationEntry[]; truncated?: boolean }> {
    const r = await call<{ entries: HostEntry[]; truncated?: boolean }>("fs.list", { path: await abs(dir) });
    looked(dir);
    const out = shownIn(dir, Array.isArray(r?.entries) ? r.entries : []);
    // A link may name an entry beyond the end of the listing.
    if (r.truncated && wanted && (wanted.replace(/\/[^/]*$/, "") || "/") === dir && !out.some((e) => e.path === wanted)) {
      try { out.push(await entryOf(wanted)); }
      catch (e) { if ((e as HostFileError).reason !== "not_found") throw e; }
    }
    return { entries: out, ...(r.truncated ? { truncated: true } : {}) };
  }
  /** every entry of a folder as the host has it now, by pages of one version of it; refused if it can't be had whole */
  async function wholeLive(dir: string): Promise<{ entries: LocationEntry[]; left: number; links?: Map<string, string> }> {
    const all = (await listing(call, await abs(dir), () => {}, { sure: true })) as HostEntry[], entries = shownIn(dir, all);
    // Keep link versions even for links left out of the copy. These are the links themselves, not their targets.
    const links = new Map<string, string>();
    for (const e of all) if (e.kind === "link") links.set(e.name, e.linkVersion ?? "");
    return { entries, left: all.length - entries.length, links };
  }
  function shownIn(dir: string, entries: HostEntry[]): LocationEntry[] {
    const out: LocationEntry[] = [];
    for (const e of entries) {
      if (typeof e?.name !== "string" || !e.name || e.name.includes("/")) continue;
      // (a link is shown as what it leads to; one that leads nowhere this host shows (gone, or into the host's own
      //  folder) isn't a file anyone can open here)
      const kind = e.kind === "dir" || e.target === "dir" ? "folder" : e.kind === "file" || e.target === "file" ? "file" : null;
      if (!kind) continue;
      out.push({ path: join(dir, e.name), kind, size: kind === "folder" ? 0 : e.size, mtime_ms: e.mtime, version: version(e) });
    }
    return out;
  }
  /** …and as its saved copy has it */
  async function listCopy(dir: string): Promise<LocationEntry[]> {
    const es = pathOf(dir) === null ? null : await o.copy!.list(absIn(dir));
    if (!es) throw notSaved(dir);
    return es.map((e) => ({ path: join(dir, e.name), kind: e.dir ? "folder" as const : "file" as const, size: e.dir ? 0 : e.size, mtime_ms: e.mtime, version: e.version }));
  }
  async function listingOf(dir: string, wanted?: string): Promise<{ entries: LocationEntry[]; truncated?: boolean }> {
    if (dir === HOST_TRASH_DIR) {
      await top(); // (its items are named by where they were, from the home folder: known first)
      const r = await call<{ items: TrashItem[] }>("fs.trashList", {});
      return { entries: (Array.isArray(r?.items) ? r.items : []).map((t) => ({ path: trashPath(t), kind: t.kind === "dir" ? "folder" as const : "file" as const, size: t.size, mtime_ms: t.time, version: `t${t.id}` })) };
    }
    const at = pathOf(dir) ?? dir;
    return orCopy(() => listLive(at, wanted), async () => ({ entries: await listCopy(at) }));
  }
  const trashPath = (t: TrashItem) => { const r = rel(t.path) ?? t.path; return `${HOST_TRASH_DIR}/${t.id}${r}`; };
  const trashId = (p: string) => {
    if (!p.startsWith(HOST_TRASH_DIR + "/")) return null;
    const id = p.slice(HOST_TRASH_DIR.length + 1).split("/")[0];
    return id && !id.startsWith(".") ? id : null;
  };

  /** the files found too large to open, with the version that was */
  const large = new Map<string, string>();
  const tooLarge = (size: number) => new HostFileError(`too large to open here (${sizeText(size)})`, "too_large");
  /** …and too large to be saved there: said with what a person can do about it */
  const tooLargeToSave = (p: string) => new HostFileError(`the file is over the ${sizeText(WRITE_MAX)} that can be saved on ${o.label} at once${/\.ipynb$/i.test(p) ? ". If the notebook is open here, use File → Download → .ipynb before you close or reload it" : ""}`, "too_large");
  const keep = (p: string, bytes: Uint8Array, etag: string) => { if (!closed) o.cache?.put(o.id, pathOf(p) ?? p, { bytes, version: etag, sha256: etag }); };
  const unkeep = (p: string) => o.cache?.drop(o.id, pathOf(p) ?? p);

  /** a file as the host has it now */
  async function readLive(p: string, x: { max?: number; signal?: AbortSignal } = {}): Promise<{ bytes: Uint8Array; version: string; sha256: string }> {
    const path = await abs(p), max = Math.min(x.max ?? READ_MAX, READ_MAX);
    // (a bigger file kept here, and the host's version still that one: not sent again)
    const had = await o.cache?.get(o.id, pathOf(p)!);
    if (had && had.bytes.length >= COMPARE_MIN && had.bytes.length <= max && (await stat(p)).etag === had.version) { fromCopy.delete(pathOf(p)!); fromKept.delete(pathOf(p)!); return had; }
    // (one that was too large, and still is: the host isn't asked for its bytes again)
    if (large.has(path)) { const s = await stat(p); if (s.etag === large.get(path)) throw tooLarge(s.size); large.delete(path); }
    // (in slices of the host's own size; the same version from first to last, or read again once)
    for (let attempt = 0; attempt < 2; attempt++) {
      const parts: Uint8Array[] = [];
      let total = 0, etag: string | null = null, offset = 0, same = true;
      for (;;) {
        if (x.signal?.aborted) throw new HostFileError("stopped", "stopped");
        // (where only so much is wanted, a small part first: it says how large the file is)
        const r = await call<{ data: string; size: number; etag: string; more?: boolean }>("fs.read", { path, offset, ...(x.max !== undefined && !offset ? { length: FIRST } : {}) });
        if (etag === null) etag = r.etag;
        else if (r.etag !== etag) { same = false; break; }
        if (r.size > READ_MAX) large.set(path, r.etag);
        if (r.size > max || total > max) throw tooLarge(Math.max(r.size, total));
        const b = unb64(r.data);
        parts.push(b); total += b.length; offset += b.length;
        if (!r.more || b.length === 0) break;
      }
      if (!same) continue;
      const bytes = new Uint8Array(total);
      let at = 0; for (const b of parts) { bytes.set(b, at); at += b.length; }
      keep(p, bytes, etag!);
      fromCopy.delete(pathOf(p)!); fromKept.delete(pathOf(p)!);
      return { bytes, version: etag!, sha256: etag! };
    }
    throw new HostFileError(`${p} kept changing while it was read`, "conflict");
  }

  return {
    id: `machine:${o.id}`,
    label: o.label,
    kind: "machine",
    place: { name: o.place },
    homes: () => told,
    async homesSoon() {
      if (!told.length && conn.online()) try { await top(); } catch {}
      return told;
    },
    caps: { restore: true },
    trashDir: HOST_TRASH_DIR,
    // ("trash:/<id>/where/it/was")
    trashedFrom: (p) => { const at = trashId(p); return at === null ? "" : p.slice(HOST_TRASH_DIR.length + 1 + at.length).replace(/\/[^/]*$/, "") || "/"; },
    writable: () => conn.online(),
    status: (): LocationStatus => (conn.online() ? "online" : "offline"),
    ...(conn.reach ? { reach: async () => !closed && conn.reach!() } : {}),
    notShown: () => (closed || conn.online() ? false : barred !== null ? "barred" : older),
    older: () => (closed || conn.online() || barred !== null || (older !== "older" && older !== "unsaid") ? null : o.copy?.asks() ?? null),
    async openOlder(snapshot) {
      if (o.copy?.asks()?.snapshot !== snapshot) return false;
      o.copy.yes(snapshot);
      // (a look that was on its way asked before the yes)
      await looking?.catch(() => {});
      await look();
      // (the site gives this browser nothing of it any more)
      if (barred !== null) throw new NotDevice();
      // (still asked about, after the yes: the site didn't answer)
      if (!saved && o.copy.asks()?.snapshot === snapshot) throw new Error("Cloud can't be reached now. Try again.");
      return !!saved;
    },
    copied: (p) => { const s = standIn(); return s && (p === undefined || fromCopy.has(pathOf(p) ?? p)) ? { time: s.time } : null; },
    onChange(cb, path) {
      // (told once for each time it asked: the same function may follow several files)
      const f = () => cb(), p = path === undefined ? null : pathOf(path), dir = p === null ? null : p.replace(/\/[^/]*$/, "") || "/";
      listeners.add(f);
      if (dir !== null) {
        const its = open.get(dir) ?? new Set();
        if (!its.size) { wait = RETRY_MIN_MS; if (later) clearTimeout(later); later = null; }
        open.set(dir, its.add(f));
        // (asked for even if it's watched: the folder may have been made anew since)
        if (conn.online() && watched.has(dir)) void ask(dir);
        settle();
      }
      return () => {
        listeners.delete(f);
        const its = dir === null ? undefined : open.get(dir);
        if (!its?.delete(f) || its.size) return;
        open.delete(dir!); missing.delete(dir!);
        settle();
      };
    },

    list: async (dir, wanted) => (await listingOf(dir, wanted)).entries,
    listing: listingOf,
    async listPage(given, x) {
      const dir = pathOf(given) ?? given;
      // (one that isn't known to be long is listed as ever, in one answer)
      if (!x.offset && !long.has(dir)) {
        const l = await listingOf(dir);
        if (!l.truncated) return { full: true, ...l };
        long.add(dir);
      }
      return orCopy(() => pageLive(dir, x), async () => ({ full: true as const, entries: await listCopy(dir) }));
    },
    async listWhole(dir, x) {
      const at = pathOf(dir) ?? dir;
      return x?.live ? wholeLive(at) : orCopy(() => wholeLive(at), async () => ({ entries: await listCopy(at), left: 0 }));
    },

    // (sha256 here is a content token, not a digest: the host's etag, given back as writeIfUnchanged's base, which the
    //  host compares; the file's bytes are never hashed in the page)
    read: (p, x = {}) => x.live ? readLive(p, x) : orCopy(() => readLive(p, x), async () => {
      const r = pathOf(p) === null ? null : await o.copy!.read(absIn(pathOf(p)!));
      if (!r) throw notSaved(p);
      if (r.bytes.length > (x.max ?? READ_MAX)) throw tooLarge(r.bytes.length);
      fromCopy.set(pathOf(p)!, r.version); fromKept.delete(pathOf(p)!);
      return { bytes: r.bytes, version: r.version, sha256: r.version, copied: true as const };
    }),

    // (the host out of reach: from the saved copy, whole. What's shown from where isn't changed by it. A folder's files are
    //  all from where the folder was listed, also when the host goes or comes back meanwhile: never some of each.
    //  Where a file is on the host is asked for with each part: the host may be away before the first one, too)
    async readInParts(p, part, x) {
      if (!(x?.saved ?? (await unlessStopped(copyNow(), x?.signal)))) return readInParts(async (m, q, ms) => call(m, { ...(q as object), path: await unlessStopped(abs(p), x?.signal) }, ms, x?.signal), p, part, x);
      // (no copy any more: the end of it, not of this file)
      if (o.copy!.home() === null) throw notSaved(p);
      const r = pathOf(p) === null ? null : await unlessStopped(o.copy!.read(absIn(pathOf(p)!)).catch((e) => {
        // (a part of the copy that isn't there, or is damaged: this one's, not the others')
        if (["MissingBlob", "CorruptBlob", "TooLarge"].includes((e as { kind?: string })?.kind ?? "")) return null;
        throw e;
      }), x?.signal);
      if (!r) throw x?.saved ? notInCopy(p) : notSaved(p);
      if (r.bytes.length) part(r.bytes, r.bytes.length);
    },
    async walk(dir, max, x) {
      if (!(await unlessStopped(copyNow(), x?.signal))) return walk((m, q, ms) => call(m, q, ms, x?.signal), abs, pathOf(dir) ?? dir, max, x).then((w) => ({ ...w, saved: false }));
      const at = pathOf(dir) ?? dir, listed = async (_: string, q: unknown) => {
        const { path } = q as { path: string }, es = await o.copy!.list(path);
        if (!es) throw path === absIn(at) ? notSaved(path) : notInCopy(path);
        return { entries: es.map((e) => ({ ...e, kind: e.dir ? "dir" : e.link ? "link" : "file" })) };
      };
      const w = await walk(listed as typeof call, async (q) => absIn(q), at, max, x);
      return { ...w, saved: true };
    },

    // (the host out of reach: the saved copy's, unless what's kept here was read after that was saved)
    ...(o.cache ? { recent: async (p: string) => {
      const q = pathOf(p), k = q === null ? null : await o.cache!.get(o.id, q);
      if (!k || closed) return null;
      const s = standIn(), seen = k.seen ?? 0;
      if (s && seen < s.time && (await o.copy!.version(absIn(q!)).catch(() => null))) return null;
      if (closed) return null;
      fromKept.set(q!, seen);
      return k;
    } } : {}),

    async versions(paths) {
      const out: ({ path: string; version: string } | { path: string; missing: true })[] = [];
      const s = standIn();
      if (s) {
        // (compared only with what came from the copy, or was kept here before it was saved: of anything else the copy
        //  says nothing)
        tryAgain();
        for (const p of paths) {
          const q = pathOf(p), old = q !== null && (fromCopy.has(q) || (fromKept.get(q) ?? Infinity) < s.time);
          const v = old ? await o.copy!.version(absIn(q)) : null;
          if (!v) throw new HostFileError(`${o.label} isn't connected`, "offline");
          out.push({ path: p, version: v });
        }
        return out;
      }
      for (const p of paths) {
        // (a Trash item, or a path this location can't name: nothing there to compare)
        if (pathOf(p) === null) { out.push({ path: p, missing: true }); continue; }
        try { out.push({ path: p, version: (await stat(p)).etag }); fromKept.delete(pathOf(p)!); }
        // (gone: no such file, or a file where a folder of its path was. A refusal (a permission, for now) isn't gone:
        //  it's an error the person reads, and the file is read again once it can be)
        catch (e) { const why = (e as HostFileError).reason; if (why === "not_found" || why === "not_a_folder") { unkeep(p); out.push({ path: p, missing: true }); } else throw e; }
      }
      return out;
    },

    async writeIfUnchanged(p, bytes, baseSha): Promise<WriteResult> {
      if (bytes.length > WRITE_MAX) throw tooLargeToSave(p);
      const path = await abs(p);
      let r: { etag?: string; conflict?: boolean };
      try { r = await call("fs.write", { path, data: b64(bytes), etag: baseSha }); }
      catch (e) { if ((e as HostFileError).reason === "not_found") return { missing: true }; throw e; }
      // (a conflict with no version now: the file isn't there)
      if (r.conflict) return r.etag ? { conflict: true, current: { version: r.etag, sha256: r.etag } } : { missing: true };
      if (typeof r.etag !== "string") throw new HostFileError("that computer didn't say what it wrote");
      keep(p, bytes, r.etag);
      tell();
      return { ok: true, version: r.etag, sha256: r.etag };
    },

    async create(p, bytes) {
      if (bytes.length > WRITE_MAX) throw tooLargeToSave(p);
      const w = await call<{ etag?: string }>("fs.write", { path: await abs(p), data: b64(bytes), create: true });
      if (typeof w?.etag === "string" && w.etag) keep(p, bytes, w.etag);
      tell();
      return entryOf(p);
    },
    async rename(from, to) {
      await call("fs.rename", { from: await abs(from), to: await abs(to) });
      unkeep(from); unkeep(to);
      tell();
      return entryOf(to);
    },
    async trash(p, expect) {
      // Older hosts accept only path and omit checked. Their move is already done. Never send it twice.
      const folder = expect?.folder;
      const r = await call<{ id: string; path: string; checked?: true }>("fs.trash", { path: await abs(p), ...(folder ? { expect: folder } : {}) }, folder ? 120_000 : undefined);
      unkeep(p);
      tell();
      // (what went, as the Trash lists it: its kind and size)
      let it: TrashItem | undefined;
      try { it = (await call<{ items: TrashItem[] }>("fs.trashList", {}))?.items?.find((x) => x.id === r.id); } catch {}
      const t: TrashItem = it ?? { id: r.id, path: r.path, time: Date.now(), kind: "file", size: 0 };
      return { path: trashPath(t), kind: t.kind === "dir" ? "folder" : "file", size: t.size, mtime_ms: t.time, version: `t${t.id}` };
    },
    async restore(p) {
      const id = trashId(p);
      if (!id) throw new HostFileError(`not in that computer's Trash: ${p}`, "refused");
      await top();
      // (an item from outside the home folder would come back where this location can't show it: refused, said)
      const it = (await call<{ items: TrashItem[] }>("fs.trashList", {}))?.items?.find((x) => x.id === id);
      if (!it) throw new HostFileError(`not in that computer's Trash: ${p}`, "not_found");
      if (rel(it.path) === null) throw new HostFileError(`${it.path} was outside the home folder: restore it on ${o.label} itself`, "refused");
      const r = await call<{ path: string }>("fs.restore", { id });
      tell();
      const back = rel(r.path);
      if (back === null) throw new HostFileError(`restored on ${o.label} to ${r.path}, outside the home folder`, "refused");
      return entryOf(back);
    },
    async mkdir(p) {
      const { existed } = await call<{ existed?: boolean }>("fs.mkdir", { path: await abs(p) });
      tell();
      return { ...(await entryOf(p)), ...(existed ? { existed } : {}) };
    },
    async unlink() {
      throw new HostFileError("emptying a computer's Trash isn't possible from here yet", "refused");
    },
    // (one on its way may have asked before the change)
    copyChanged() { if (lookedAt) void (looking ?? Promise.resolve()).then(look); },
    close() {
      closed = true;
      saved = null;
      o.copy?.forget();
      if (retry) clearTimeout(retry);
      retry = null;
      if (waiting) clearTimeout(waiting);
      waiting = null;
      // (its folders let go on the connection, which another location (this host's next) may share)
      if (conn.online() && home !== null) for (const d of watched) { const a = d === "/" ? home : (home === "/" ? d : home + d); void conn.call("fs.unwatch", { path: a }).catch(() => {}); }
      watched.clear(); open.clear();
      if (later) clearTimeout(later);
      later = null;
      offNotify(); offState(); listeners.clear();
    },
  };
}
