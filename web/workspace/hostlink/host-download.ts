// A host's file or folder for a download (host-location.ts readInParts, walk): the file in small parts, in order, several
// asked for at once where the line is quick and one at a time where it's slow, so the host's other answers never wait
// long behind them; all of one version of the file, going on where it was after a dropped connection. The folder as the
// list of what's in it, links left out (one may lead anywhere, or round in a circle).
import type { FolderWalk } from "../locations";
import { leaveOut, nothingLeft, whyLeft } from "../place-download";

export const PART = 128 << 10;
/** at most this many parts asked for at once */
const WINDOW_MAX = 8;
/** a part back this soon: one more at once from then on; this late: one at a time again */
const QUICK_MS = 400, SLOW_MS = 1500;
/** how long one part may take, and how long a host may be away meanwhile */
const PART_MS = 60_000, AWAY_MS = 120_000;
/** a folder's entries asked for at once: at first; and once it has changed between two such pages (all a host gives) */
const LIST_PAGE = 2000, LIST_PAGE_MAX = 5000;
/** how often a folder that keeps changing is listed again, a little later each time */
const LIST_TRIES = 5, LIST_WAIT_MS = 250;

/** at most this many entries looked at for one download, links and all else that's left out too */
export const ENTRIES_MAX = 100_000;

type Call = <T>(method: string, params: unknown, ms?: number) => Promise<T>;
type Slice = { data: string; size: number; etag: string };
const reasonOf = (e: unknown) => (e as { reason?: string } | null)?.reason;
const refusal = (text: string, reason: string) => Object.assign(new Error(text), { reason, code: reason });
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
/** `p`, or a rejection as soon as `signal` says stop. */
export function unlessStopped<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p;
  return new Promise<T>((yes, no) => {
    const stop = () => no(refusal("stopped", "stopped"));
    if (signal.aborted) { p.catch(() => {}); stop(); return; }
    signal.addEventListener("abort", stop, { once: true });
    p.then(yes, no).finally(() => signal.removeEventListener("abort", stop));
  });
}

/** The file at `path` (the host's own path): `part` is given its bytes in order, with the size of the whole. */
export async function readInParts(call: Call, path: string, part: (bytes: Uint8Array, size: number) => void, o: { signal?: AbortSignal; wait?: (ms: number) => Promise<void>; now?: () => number } = {}): Promise<void> {
  const wait = o.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))), now = o.now ?? (() => performance.now());
  let at = 0, next = 0, size = -1, etag = "", room = 1, away = 0, pause = 1000;
  let asked: { offset: number; since: number; answer: Promise<Slice | { failed: unknown }> }[] = [];
  const ask = () => {
    const offset = next;
    next += PART;
    asked.push({ offset, since: now(), answer: call<Slice>("fs.read", { path, offset, length: PART }, PART_MS).catch((failed: unknown) => ({ failed })) });
  };
  // (what was asked for and isn't wanted now: its answers go unread)
  const from = (offset: number) => { asked = []; next = offset; };
  for (;;) {
    // (stopped as a part was given: nothing more is asked for)
    if (o.signal?.aborted) throw refusal("stopped", "stopped");
    while (asked.length < room && (size < 0 ? !asked.length : next < size)) ask();
    const first = asked.shift();
    if (!first) return;
    const r = await unlessStopped(first.answer, o.signal);
    if ("failed" in r) {
      if (reasonOf(r.failed) !== "offline") throw r.failed;
      // (the host is away, or a part never came: on from here once it's back)
      away ||= now();
      if (now() - away > AWAY_MS) throw r.failed;
      room = 1;
      from(at);
      await unlessStopped(wait(pause), o.signal);
      pause = Math.min(pause * 2, 10_000);
      continue;
    }
    away = 0; pause = 1000;
    if (size < 0) { size = r.size; etag = r.etag; }
    else if (r.etag !== etag) throw refusal("it changed meanwhile: download it again", "conflict");
    const took = now() - first.since, bytes = unb64(r.data);
    room = took < QUICK_MS ? Math.min(room + 1, WINDOW_MAX) : took > SLOW_MS ? 1 : room;
    if (at + bytes.length > size || (!bytes.length && at < size)) throw refusal("that computer's answer isn't the part asked for", "refused");
    at += bytes.length;
    if (bytes.length) part(bytes, size);
    if (at >= size) return;
    if (at !== first.offset + PART) from(at);
  }
}

type Entry = { name?: unknown; kind?: string; size?: number; mtime?: number };
type Listed = { entries?: Entry[]; total?: number; version?: string; truncated?: boolean };
/** (`sure`: an answer that doesn't say how many there are in all, as an older host's, is refused too) */
type WalkOptions = { sure?: boolean; signal?: AbortSignal; found?: (files: number) => void; wait?: (ms: number) => Promise<void> };
/** All that's in one folder (the host's path), as it was at one moment: its pages are all of one version of it, or it's
 *  listed again from its start; one that never holds still is refused, never given in part. `page` may refuse more. */
export async function listing(call: Call, path: string, page: (all: Entry[]) => void, o: WalkOptions): Promise<Entry[]> {
  const wait = o.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let again = 0; again <= LIST_TRIES; again++) {
    if (again) await unlessStopped(wait(LIST_WAIT_MS * 2 ** (again - 1)), o.signal);
    const all: Entry[] = [];
    for (let version: string | undefined; ; ) {
      const r = await unlessStopped(call<Listed>("fs.list", { path, offset: all.length, limit: again ? LIST_PAGE_MAX : LIST_PAGE, hidden: true }), o.signal);
      if (r?.truncated) throw refusal("a folder in it holds more than Sagebrush there lists", "too_large");
      if (!Array.isArray(r?.entries)) throw refusal("that computer's answer isn't a folder's listing", "refused");
      if (o.sure && typeof r.total !== "number") throw refusal("that computer doesn't say whether a folder's list is whole: update Sagebrush there", "refused");
      if (version !== undefined && r.version !== version) break;
      version = r.version;
      for (const e of r.entries) all.push(e);
      page(all);
      // (an older host lists it whole, without a total)
      if (typeof r.total !== "number" || all.length >= r.total) return all;
      if (!r.entries.length) break;
    }
  }
  throw refusal("it kept changing while it was listed: try again", "conflict");
}
/** What's in the folder `dir` (a path of the location; `abs` gives the host's), folders first, at most `max.files` files
 *  and `max.folders` folders of `max.bytes` in all, wherever they are; links, and what can't be had, left out and
 *  counted, up to ENTRIES_MAX with the rest. */
export async function walk(call: Call, abs: (p: string) => Promise<string>, dir: string, max: { files: number; folders: number; bytes: number }, o: WalkOptions = {}): Promise<FolderWalk> {
  const out: FolderWalk = { files: [], folders: [], bytes: 0, left: nothingLeft() };
  const many = (n: number, most: number, what: string) => { if (n > most) throw refusal(`more than ${most.toLocaleString("en")} ${what}, too many to download at once`, "too_large"); };
  const within = (all: Entry[]) => {
    let files = out.files.length, folders = out.folders.length;
    for (const e of all) if (e?.kind === "file") files++; else if (e?.kind === "dir") folders++;
    many(files, max.files, "files"); many(folders, max.folders, "folders");
    many(out.files.length + out.folders.length + out.left.links + out.left.others + all.length, ENTRIES_MAX, "files, folders and links");
  };
  const queue = [dir];
  for (let d; (d = queue.shift()) !== undefined; ) {
    const path = await unlessStopped(abs(d), o.signal);
    let entries: Entry[];
    try { entries = await listing(call, path, within, o); }
    catch (e) {
      // (the folder asked for itself: an error)
      const why = d === dir ? null : whyLeft(e);
      if (why === null) throw e;
      out.folders.splice(out.folders.lastIndexOf(d), 1);
      leaveOut(out.left, `${d}/`, why);
      continue;
    }
    for (const e of entries) {
      const n = e?.name, name = typeof n === "string" ? n : "", p = d === "/" ? `/${name}` : `${d}/${name}`;
      if (e?.kind === "link") out.left.links++;
      else if (!name || name === "." || name === ".." || name.includes("/")) leaveOut(out.left, p, "can't be read");
      else if (e.kind === "dir") { out.folders.push(p); queue.push(p); }
      else if (e.kind === "file") { out.files.push({ path: p, size: Number(e.size) || 0, mtime_ms: Number(e.mtime) || 0 }); out.bytes += Number(e.size) || 0; }
      else leaveOut(out.left, p, "not a file");
    }
    if (out.bytes > max.bytes) throw refusal(`more than ${Math.round(max.bytes / 2 ** 30)} GB, too large to download at once`, "too_large");
    o.found?.(out.files.length);
  }
  return out;
}
