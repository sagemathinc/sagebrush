// The saved copy of a host's folder (host/docs/drive.md), as the host's Files location (host-location.ts) needs it while
// the host is out of reach: asked of the site this page is on (drive-ask.ts), and opened with what the host
// gave this browser (copy-access.ts). Looking whether there's one costs one small request; the copy itself, and the
// code that opens it (sagebrush-cloud.js), are fetched when a folder or a file of it is.
import type { AccessStore, CopyAccess } from "./copy-access";
import { later, nameOf, withSeen } from "./copy-seen";
import type { CopyReader, openCopy } from "../copy-reader";
import { openAbout, type About } from "../../../host/src/drive/about";
import { DRIVE_API } from "./drive-ask";

export type CopyEntry = { name: string; dir: boolean; link?: true; size: number; mtime: number; version: string };
/** A file as it was: the first save it was like that in (`time`, ms), and a version of the folder that has it (`of`). */
export type PastFile = { version: string; size: number; time: number; of: string };
/** where looking back got to: the next version of the folder, the file's version that may go on in it, and the last one
 *  of the folder that was seen to have that */
export type Back = { of: string; run: PastFile | null; last?: string };
export interface HostCopy {
  /** when the copy was saved, if there's one this browser opens; throws when the site can't be asked, or gives
   *  nothing to this browser (drive-ask.ts NotDevice) */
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
  /** The one that is "older": its name, when it was saved, by the time inside it, and when the newest one was that this browser knows
   *  of (ms; each where that's known: it may be as new as that one, and another). It opens once the person says yes to it, to that version alone; what was seen stays remembered. */
  asks(): Asks | null;
  yes(snapshot: string): void;
  /** All it holds let go, what opens the copy too; what's on its way gives nothing. The next look() begins anew */
  forget(): void;
}
export type Asks = { snapshot: string; time?: number; seen?: number; /** it says neither whose it is nor which folder: "unsaid" */ unsaid?: true };
export type NotShown = false | "older" | "unsaid" | "waits";
type Head = { snapshot: string; generation: number; time: number; index: string[]; about?: string };
const HEX = /^[0-9a-f]{64}$/;
/** what one object may be: more than any the host writes */
const OBJECT_MAX = 100 << 20;

export function hostCopy(host: string, access: AccessStore, load: () => Promise<{ openCopy: typeof openCopy }>, ask: (url: string, init?: RequestInit) => Promise<Response> = (u, init) => fetch(u, init)): HostCopy {
  let a: CopyAccess | null = null, head: Head | null = null, etag = "", said: { volume: string; about: About } | null = null, late: NotShown = false, asked: Asks | null = null, yes = "";
  /** the time inside `head`, where the host wrote one */
  let headAt: number | undefined;
  /** …and inside each version that was opened */
  const times = new Map<string, number>();
  /** Whether a version is to be asked about first: older than the newest known of, by the time inside it, whatever its number; or of the
   *  same time and another one; or with a lower number, where no time tells. The newest one itself never is, unless its host said that it
   *  saved more since. */
  const isOlder = (h: Head, t: number | undefined): boolean => {
    if (h.snapshot === yes) return false;
    const { at, bare = 0, generation } = a!, name = nameOf(a!);
    if (h.generation < bare) return true;
    if (name === h.snapshot) return false;
    if (t === undefined || at === undefined || t === at) return h.generation < generation || (t !== undefined && t === at && !!name);
    return t < at;
  };
  const ask1st = (h: Head, t: number | undefined) => { late = "older"; asked = { snapshot: h.snapshot, ...(t === undefined ? {} : { time: t }), ...(a!.at === undefined ? {} : { seen: a!.at }) }; head = null; return null; };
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
  /** the copy, open, and the version look() found: what is read is read of that one, whatever is opened meanwhile */
  async function open(): Promise<{ r: CopyReader; of: string }> {
    const h = head!, of = a!, { r, t } = await opened(h);
    // (HEAD's number is only what the site says; the version's own time is inside it. Another tab, or the host, may know of a
    //  later one by now, too)
    if (a?.volume !== of.volume) return { r, of: h.snapshot };
    if (isOlder(h, t)) { if (head === h) ask1st(h, t); throw new Error(OLDER); }
    if (h.snapshot !== yes && (a.at !== t || !nameOf(a))) { a = withSeen(a, later(a, { generation: h.generation, at: t, snapshot: { id: h.snapshot, at: t } })); void access.saw(host, a).catch(() => {}); }
    return { r, of: h.snapshot };
  }
  async function opened(h: Head): Promise<{ r: CopyReader; t: number }> {
    const of = a!, who = JSON.stringify([of.volume, of.password]);
    if (!reader || readerOf !== who) {
      readerOf = who; at = null;
      const mine = (reader = load().then((m) => m.openCopy({ password: a!.password, keys, object })));
      mine.catch(() => { if (reader === mine) reader = null; });
    }
    const r = await reader;
    if (at?.head !== h) {
      // (each version is opened once what reads the one before is done: the reader is one)
      const before = at?.ready.catch(() => {}) ?? Promise.resolve(), now = (at = { head: h, ready: before.then(() => r.at(h)).then((t) => { times.set(h.snapshot, t); return t; }) });
      now.ready.catch(() => { if (at === now) at = null; });
    }
    return { r, t: await at!.ready };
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
    const { r, of } = await open(), n = await nodeAt(r, path, of);
    return n && n.type !== "dir" ? { r, of, path, n } : null;
  };
  return {
    home: () => (head ? a!.home : null),
    about: () => (head ? said?.about ?? null : null),
    older: () => late,
    asks: () => asked,
    yes(snapshot) { yes = snapshot; etag = ""; },
    forget() { turn++; a = head = said = reader = at = null; readerOf = etag = ""; late = false; asked = null; yes = ""; headAt = undefined; times.clear(); },
    async look() {
      const mine = turn, now = await access.get(host);
      still(mine);
      // (where the site can't be asked, what was said before stays, the question too)
      const anew = () => { late = false; asked = null; };
      if (!now) { anew(); a = head = null; return null; }
      if (a?.volume !== now.volume) { anew(); head = null; etag = ""; said = null; }
      a = said ? { ...now, folder: said.about.folder, home: said.about.home } : now;
      // (opened by the person's yes, and it isn't known which folder it is: the copy's own top)
      if (!a.folder && yes) a = { ...a, folder: "/", home: "/" };
      const r = await ask(url("object", "HEAD"), { credentials: "same-origin", ...(head && etag ? { headers: { "if-none-match": etag } } : {}) });
      still(mine);
      // (the same as before: which may be older than what this browser, in another tab, or the host knows of by now)
      if (r.status === 304 && head) { anew(); const t = headAt ?? times.get(head.snapshot); if (isOlder(head, t)) return ask1st(head, t); return { time: head.time * 1000 }; }
      // (no session, another person's, no such copy: none to show)
      if ([400, 401, 403, 404].includes(r.status)) { anew(); void r.body?.cancel(); head = null; return null; }
      if (!r.ok) { void r.body?.cancel(); throw new Error(`the saved copy can't be read now (${r.status})`); }
      const text = await r.text();
      still(mine);
      anew();
      let h: Head;
      try { h = JSON.parse(text); } catch { head = null; return null; }
      if (!h || !HEX.test(h.snapshot) || !Number.isSafeInteger(h.generation) || !Number.isFinite(h.time) || !Array.isArray(h.index) || !h.index.every((i) => typeof i === "string" && HEX.test(i))) { head = null; return null; }
      // (what the host wrote of it, which the site can't change nor give with another version: the same number, a time no
      //  earlier than the last one seen, and which folder it is, that may be another since this browser met the host)
      const about = typeof h.about === "string" ? await openAbout(a.password, { host, snapshot: h.snapshot }, h.about) : null;
      still(mine);
      if (h.about !== undefined && about?.generation !== h.generation) { head = null; return null; }
      // (none written in it: an older host's. Where that isn't known here, or a version that has it was opened here, the person is asked first)
      if (!about && h.snapshot !== yes && (!now.folder || now.about || said)) { head = null; late = "unsaid"; asked = { snapshot: h.snapshot, unsaid: true }; return null; }
      // (one that says no time outside itself is opened for it, but only where its number says that it's older)
      let t = about?.at ?? times.get(h.snapshot);
      if (t === undefined && h.generation < Math.max(a.generation, a.bare ?? 0)) { t = await opened(h).then((x) => x.t, () => undefined); still(mine); }
      // (older than one this browser has seen, or the host says it saved: not shown as what was saved last)
      if (isOlder(h, t)) return ask1st(h, t);
      const known = a;
      if (about) { said = { volume: a.volume, about }; a = { ...a, folder: about.folder, home: about.home, about: true }; }
      // (one opened by the person's yes: what was seen before stays)
      if (h.snapshot !== yes) {
        a = withSeen(a, t !== undefined ? later(a, { generation: h.generation, at: t, snapshot: { id: h.snapshot, at: t } }) : { ...later(a, null), generation: Math.max(a.generation, h.generation) });
        if ((about && !now.about) || a.generation !== known.generation || a.at !== known.at || nameOf(a) !== nameOf(known)) void access.saw(host, a).catch(() => {});
      }
      head = h; headAt = about?.at; etag = r.headers.get("etag") ?? "";
      return { time: h.time * 1000 };
    },
    async list(abs) {
      if (!head) return null;
      const dir = inside(abs);
      if (dir !== null) return (await open().then(({ r, of }) => listIn(r, dir, of)))?.map((n) => ({ name: n.name, dir: n.type === "dir", ...(n.type === "symlink" ? { link: true as const } : {}), size: n.size, mtime: n.mtime_ms, version: version(n) })) ?? null;
      // (above it: the way there)
      if (!a!.folder.startsWith(slash(abs))) return null;
      return [{ name: a!.folder.slice(slash(abs).length).split("/")[0], dir: true, size: 0, mtime: head.time * 1000, version: `saved:${head.time}:0` }];
    },
    async read(abs) {
      const f = await fileAt(abs);
      return f && { bytes: await f.r.read(f.path, f.of), version: version(f.n) };
    },
    async version(abs) { const f = await fileAt(abs); return f && version(f.n); },
    async earlier(abs, found, { from, most = 20, steps = 100, signal, looked } = {}) {
      const path = head && inside(abs);
      if (!path) return null;
      const { r, of: first } = await open();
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
      const { r } = await open();
      return r.past(f.of).then(() => r.read(path, f.of)).catch((e) => { throw e?.kind === "MissingBlob" ? new Error("a part of the saved copy isn't there") : e; });
    },
  };
}
