// The saved copy of a host's folder (host/docs/drive.md), as the host's Files location (host-location.ts) needs it while
// the host is out of reach: asked of the site this page is on, by the person's session, and opened with what the host
// gave this browser (copy-access.ts). Looking whether there's one costs one small request; the copy itself, and the
// code that opens it (sagebrush-cloud.js), are fetched when a folder or a file of it is.
import type { AccessStore, CopyAccess } from "./copy-access";
import type { CopyReader, openCopy } from "../copy-reader";
import { openAbout, type About } from "../../../host/src/drive/about";

export type CopyEntry = { name: string; dir: boolean; link?: true; size: number; mtime: number; version: string };
/** A file as it was: the first save it was like that in (`time`, ms), and a version of the folder that has it (`of`). */
export type PastFile = { version: string; size: number; time: number; of: string };
/** where looking back got to: the next version of the folder, the file's version that may go on in it, and the last one
 *  of the folder that was seen to have that */
export type Back = { of: string; run: PastFile | null; last?: string };
export interface HostCopy {
  /** when the copy was saved, if there's one this browser opens; throws when the site can't be asked */
  look(): Promise<{ time: number } | null>;
  /** a folder's entries, by its absolute path on the host; null: it isn't in the copy. A folder above the saved one has
   *  only the way to it */
  list(abs: string): Promise<CopyEntry[] | null>;
  read(abs: string): Promise<{ bytes: Uint8Array; version: string } | null>;
  /** a file's version there, as read gives it */
  version(abs: string): Promise<string | null>;
  /** The versions of a file that the copy has, the newest first, each told as it's found. Stops after `most` of them, or
   *  `steps` versions of the folder: where to go on from; null: nothing older is kept. `looked`: how far back it is, and where to go
   *  on from if it ends in an error */
  earlier(abs: string, found: (f: PastFile) => void, o?: { from?: Back; most?: number; steps?: number; signal?: AbortSignal; looked?: (time: number, back: Back) => void }): Promise<Back | null>;
  /** a file as it was in a version that earlier() told of */
  readPast(abs: string, f: PastFile): Promise<Uint8Array>;
  /** the host's home folder; null before look() found a copy */
  home(): string | null;
  /** what the copy says of itself, once look() found it (none in one an older host wrote) */
  about(): About | null;
  /** why the last look() showed none though there is one: "older" than this browser has seen; or "unsaid", written by an older
   *  host that doesn't write whose copy it is, where this browser has to know */
  older(): NotShown;
  /** All it holds let go, what opens the copy too; what's on its way gives nothing. The next look() begins anew */
  forget(): void;
}
export type NotShown = false | "older" | "unsaid" | "waits";
type Head = { snapshot: string; generation: number; time: number; index: string[]; about?: string };
const HEX = /^[0-9a-f]{64}$/;
/** what one object may be: more than any the host writes */
const OBJECT_MAX = 100 << 20;

export const DRIVE_API = "/api/drive/v1/";

export function hostCopy(host: string, access: AccessStore, load: () => Promise<{ openCopy: typeof openCopy }>, ask: (url: string, init?: RequestInit) => Promise<Response> = (u, init) => fetch(u, init)): HostCopy {
  let a: CopyAccess | null = null, head: Head | null = null, etag = "", said: { volume: string; about: About } | null = null, late: NotShown = false;
  /** the time inside `head`, where the host wrote one */
  let headAt: number | undefined;
  /** how often it was let go; what began before the last time ends there */
  let turn = 0;
  const still = (t: number) => { if (t !== turn) throw new Error("the saved copy isn't open here any more"); };
  const OLDER = "the site has an older copy than the last one saved";
  let reader: Promise<CopyReader> | null = null, readerOf = "", at: { head: Head; ready: Promise<number> } | null = null;
  const url = (what: string, key?: string) => `${DRIVE_API}${what}?host=${encodeURIComponent(host)}${key === undefined ? "" : `&key=${encodeURIComponent(key)}`}`;
  const object = async (key: string): Promise<Uint8Array> => {
    const r = await ask(url("object", key), { credentials: "same-origin" });
    if (!r.ok) { void r.body?.cancel(); throw Object.assign(new Error(r.status === 404 ? "a part of the saved copy isn't there" : `the saved copy can't be read now (${r.status})`), { status: r.status }); }
    if (Number(r.headers.get("content-length") ?? 0) > OBJECT_MAX) { void r.body?.cancel(); throw new Error("a part of the saved copy is too big"); }
    return new Uint8Array(await r.arrayBuffer());
  };
  const keys = async () => {
    const r = await ask(url("keys"), { credentials: "same-origin" });
    if (!r.ok) throw new Error(`the saved copy can't be read now (${r.status})`);
    return ((await r.json()) as { keys: string[] }).keys;
  };
  /** the copy, open at the version look() found */
  async function open(): Promise<CopyReader> {
    const h = head!, of = a!, who = JSON.stringify([of.volume, of.password]);
    if (!reader || readerOf !== who) {
      readerOf = who; at = null;
      const mine = (reader = load().then((m) => m.openCopy({ password: a!.password, keys, object })));
      mine.catch(() => { if (reader === mine) reader = null; });
    }
    const r = await reader;
    if (at?.head !== h) {
      // (each version is opened once what reads the one before is done: the reader is one)
      const before = at?.ready.catch(() => {}) ?? Promise.resolve(), now = (at = { head: h, ready: before.then(() => r.at(h)).then((t) => { newest(of, t); return t; }) });
      now.ready.catch(() => { if (at === now) at = null; });
    }
    const t = await at!.ready;
    // (another tab, or the host, may know of a later one since it was opened)
    if (a?.volume === of.volume && a.at !== undefined && t < a.at) throw new Error(OLDER);
    return r;
  }
  /** (HEAD's number is only what the site says; the version's own time is inside it) */
  function newest(of: CopyAccess, t: number) {
    const known = a?.volume === of.volume ? a : of;
    if (known.at !== undefined && t < known.at) throw new Error(OLDER);
    if (t === known.at) return;
    const now = { ...known, at: t };
    if (a === known) a = now;
    void access.saw(host, now).catch(() => {});
  }
  const slash = (p: string) => (p === "/" ? "/" : p + "/");
  /** `abs` in the saved folder ("" its top); null: outside it */
  const inside = (abs: string) => (abs === a!.folder ? "" : abs.startsWith(slash(a!.folder)) ? abs.slice(slash(a!.folder).length) : null);
  const version = (n: { mtime_ms: number; size: number }) => `saved:${n.mtime_ms}:${n.size}`;
  const listIn = async (r: CopyReader, dir: string, of?: string) => {
    try { return await r.list(dir, of); } catch (e) { if ((e as { kind?: string }).kind === "MissingBlob") return null; throw e; }
  };
  const nodeAt = async (r: CopyReader, path: string, of?: string) => {
    const up = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    return (await listIn(r, up, of))?.find((x) => x.name === path.slice(up ? up.length + 1 : 0));
  };
  const fileAt = async (abs: string) => {
    const path = head && inside(abs);
    if (!path) return null;
    const r = await open(), n = await nodeAt(r, path);
    return n && n.type !== "dir" ? { r, path, n } : null;
  };
  return {
    home: () => (head ? a!.home : null),
    about: () => (head ? said?.about ?? null : null),
    older: () => late,
    forget() { turn++; a = head = said = reader = at = null; readerOf = etag = ""; late = false; headAt = undefined; },
    async look() {
      const mine = turn, now = await access.get(host);
      still(mine);
      late = false;
      if (!now) { a = head = null; return null; }
      if (a?.volume !== now.volume) { head = null; etag = ""; said = null; }
      a = said ? { ...now, folder: said.about.folder, home: said.about.home } : now;
      const r = await ask(url("object", "HEAD"), { credentials: "same-origin", ...(head && etag ? { headers: { "if-none-match": etag } } : {}) });
      still(mine);
      // (the same as before: which may be older than what this browser, in another tab, or the host knows of by now)
      if (r.status === 304 && head) { if (head.generation < a.generation || (headAt !== undefined && a.at !== undefined && headAt < a.at)) { head = null; late = "older"; return null; } return { time: head.time * 1000 }; }
      // (no session, another person's, no such copy: none to show)
      if ([400, 401, 403, 404].includes(r.status)) { void r.body?.cancel(); head = null; return null; }
      if (!r.ok) { void r.body?.cancel(); throw new Error(`the saved copy can't be read now (${r.status})`); }
      const text = await r.text();
      still(mine);
      let h: Head;
      try { h = JSON.parse(text); } catch { head = null; return null; }
      if (!h || !HEX.test(h.snapshot) || !Number.isSafeInteger(h.generation) || !Number.isFinite(h.time) || !Array.isArray(h.index) || !h.index.every((i) => typeof i === "string" && HEX.test(i))) { head = null; return null; }
      // (older than one this browser has seen, or the host says it saved: not shown as what was saved last)
      if (h.generation < a.generation) { head = null; late = "older"; return null; }
      // (what the host wrote of it, which the site can't change nor give with another version: the same number, a time no
      //  earlier than the last one seen, and which folder it is, that may be another since this browser met the host)
      const about = typeof h.about === "string" ? await openAbout(a.password, { host, snapshot: h.snapshot }, h.about) : null;
      still(mine);
      // (none written in it: an older host's, but not where a version that has it was opened here)
      if ((h.about !== undefined && about?.generation !== h.generation) || (!about && (!now.folder || now.about || said))) { head = null; if (h.about === undefined) late = "unsaid"; return null; }
      let newer = false;
      if (about) {
        if (a.at !== undefined && about.at < a.at) { head = null; late = "older"; return null; }
        said = { volume: a.volume, about };
        newer = about.at !== a.at || !now.about;
        a = { ...a, folder: about.folder, home: about.home, at: about.at, about: true };
      }
      if (newer || h.generation > a.generation) { a = { ...a, generation: h.generation }; void access.saw(host, a).catch(() => {}); }
      head = h; headAt = about?.at; etag = r.headers.get("etag") ?? "";
      return { time: h.time * 1000 };
    },
    async list(abs) {
      if (!head) return null;
      const dir = inside(abs);
      if (dir !== null) return (await listIn(await open(), dir))?.map((n) => ({ name: n.name, dir: n.type === "dir", ...(n.type === "symlink" ? { link: true as const } : {}), size: n.size, mtime: n.mtime_ms, version: version(n) })) ?? null;
      // (above it: the way there)
      if (!a!.folder.startsWith(slash(abs))) return null;
      return [{ name: a!.folder.slice(slash(abs).length).split("/")[0], dir: true, size: 0, mtime: head.time * 1000, version: `saved:${head.time}:0` }];
    },
    async read(abs) {
      const f = await fileAt(abs);
      return f && { bytes: await f.r.read(f.path), version: version(f.n) };
    },
    async version(abs) { const f = await fileAt(abs); return f && version(f.n); },
    async earlier(abs, found, { from, most = 20, steps = 100, signal, looked } = {}) {
      const path = head && inside(abs);
      if (!path) return null;
      const first = head!.snapshot, r = await open();
      let of = from?.of ?? first, run = from?.run ?? null, last = from?.last ?? run?.of ?? "";
      for (let told = 0, n = 0; ; n++) {
        signal?.throwIfAborted();
        if (told >= most || n >= steps) return { of, run, last };
        // (an older one that isn't there any more: what's kept begins after it)
        const s = await r.past(of).catch((e) => { if (of !== first && e?.kind === "MissingBlob") return null; throw e; });
        if (!s) { if (run) found(run); return null; }
        const x = await nodeAt(r, path, of);
        // (not there in one, and as it was before in an older one: the same version. By its bytes: a program can change
        //  them and leave the size and the time)
        if (x?.type === "file") {
          const v = version(x);
          if (run && (run.version !== v || !(await r.same(path, of, last).catch((e) => { if (e?.kind === "MissingBlob") return false; throw e; })))) { found(run); told++; run = null; }
          run = run ? { ...run, time: s.time_ms } : { version: v, size: x.size, time: s.time_ms, of };
          last = of;
        }
        if (!s.parent) { if (run) found(run); return null; }
        of = s.parent;
        looked?.(s.time_ms, { of, run, last });
      }
    },
    async readPast(abs, f) {
      const path = head && inside(abs);
      if (!path) throw new Error("the saved copy isn't there now");
      const r = await open();
      return r.past(f.of).then(() => r.read(path, f.of)).catch((e) => { throw e?.kind === "MissingBlob" ? new Error("a part of the saved copy isn't there") : e; });
    },
  };
}
