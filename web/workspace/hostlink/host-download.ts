// A host's file or folder for a download (host-location.ts readInParts, walk): the file in small parts, in order, several
// asked for at once where the line is quick and one at a time where it's slow, so the host's other answers never wait
// long behind them; all of one version of the file, going on where it was after a dropped connection. The folder as the
// list of what's in it, links left out (one may lead anywhere, or round in a circle).
import type { FolderWalk } from "../locations";

export const PART = 128 << 10;
/** at most this many parts asked for at once */
const WINDOW_MAX = 8;
/** a part back this soon: one more at once from then on; this late: one at a time again */
const QUICK_MS = 400, SLOW_MS = 1500;
/** how long one part may take, and how long a host may be away meanwhile */
const PART_MS = 60_000, AWAY_MS = 120_000;
const LIST_PAGE = 2000;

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
    if (at + bytes.length > size || (!bytes.length && at < size)) throw refusal("the host's answer isn't the part asked for", "refused");
    at += bytes.length;
    if (bytes.length) part(bytes, size);
    if (at >= size) return;
    if (at !== first.offset + PART) from(at);
  }
}

type Listed = { entries?: { name?: unknown; kind?: string; size?: number; mtime?: number }[]; total?: number; version?: string; truncated?: boolean };
/** What's in the folder `dir` (a path of the location; `abs` gives the host's), folders first, at most `max.files` files
 *  of `max.bytes` in all. */
export async function walk(call: Call, abs: (p: string) => Promise<string>, dir: string, max: { files: number; bytes: number }, o: { signal?: AbortSignal; found?: (files: number) => void } = {}): Promise<FolderWalk> {
  const out: FolderWalk = { files: [], folders: [], bytes: 0, left: 0 };
  const queue = [dir];
  for (let d; (d = queue.shift()) !== undefined; ) {
    let entries: NonNullable<Listed["entries"]> = [];
    const path = await unlessStopped(abs(d), o.signal);
    try {
      for (let version: string | undefined, again = 0; ; ) {
        const r = await unlessStopped(call<Listed>("fs.list", { path, offset: entries.length, limit: LIST_PAGE, hidden: true }), o.signal);
        const page = Array.isArray(r?.entries) ? r.entries : [];
        // (changed between its pages: from its start)
        if (version !== undefined && r.version !== version && again++ < 3) { version = undefined; entries = []; continue; }
        version = r.version;
        entries.push(...page);
        if (r.truncated || entries.length + out.files.length + out.folders.length > max.files) throw refusal(`more than ${max.files.toLocaleString("en")} files, too many to download at once`, "too_large");
        // (an older host lists it whole, without a total)
        if (typeof r.total !== "number" || !page.length || entries.length >= r.total) break;
      }
    } catch (e) {
      // (one it may not read, or gone meanwhile: left out, said. The folder asked for itself: an error)
      if (d === dir || !["denied", "refused", "not_found", "not_a_folder"].includes(reasonOf(e) ?? "")) throw e;
      out.left++;
      continue;
    }
    for (const e of entries) {
      const n = e?.name;
      if (typeof n !== "string" || !n || n === "." || n === ".." || n.includes("/")) continue;
      const p = d === "/" ? `/${n}` : `${d}/${n}`;
      if (e.kind === "dir") { out.folders.push(p); queue.push(p); }
      else if (e.kind === "file") { out.files.push({ path: p, size: Number(e.size) || 0, mtime_ms: Number(e.mtime) || 0 }); out.bytes += Number(e.size) || 0; }
      else out.left++;
    }
    if (out.bytes > max.bytes) throw refusal(`more than ${Math.round(max.bytes / 2 ** 30)} GB, too large to download at once`, "too_large");
    o.found?.(out.files.length);
  }
  return out;
}
