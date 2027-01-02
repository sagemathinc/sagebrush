// A file too large to be read whole (over FILE_MAX), stored a part at a time (host/docs/drive.md, "Large files"): first what
// its pieces are, by their hashes, read from the disk alone; then those that the copy's index doesn't have. No version has it
// before all of them are there.
//   - So it's known before the first byte is sent how much there is to send, and whether there's room for it.
//   - Each piece is read twice, and has to be the same both times: else the file has changed.
//   - It ends a step after STEP_BYTES or STEP_MS, whichever is first: what a stop leaves unnamed stays small. And it lets go
//     at a step's end when its time is up, so that what's small and new is saved in between.
//   - The hashes are kept in the host's own list (LargeList), to go on from. They're only a help: what is there, and what isn't, the
//     index is asked each time.
import { Database } from "bun:sqlite";
import { fstatSync, readSync } from "node:fs";
import { join } from "node:path";
import type { Parts, StagedObject } from "../../../web/workspace/cloud-core.ts";
import { idOf, type Found } from "./walk.ts";

/** A piece: all of a file's are so long, but for its last. (The core's) */
export const PIECE = 1 << 20;
export const LARGE_STEP = { bytes: 256 << 20, ms: 300_000 };
/** So many pieces are read, or handed on, at once */
const AT_ONCE = 16;

export type Half = { path: string; size: number; done: number; since: number; last: number };
/** The host's own list of large files that are on their way: which file it was, and its pieces so far. */
export class LargeList {
  constructor(private db: Database) {
    db.exec("CREATE TABLE IF NOT EXISTS large (path TEXT PRIMARY KEY, size INTEGER, mtime REAL, ctime REAL, id TEXT, since INTEGER, last INTEGER, done INTEGER) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS pieces (path TEXT, n INTEGER, id TEXT, PRIMARY KEY (path, n)) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS busy (path TEXT PRIMARY KEY, since INTEGER, tries INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID");
  }
  /** its pieces as far as they're known, if it's still that very file; else it begins afresh */
  begin(f: Found, now: number): string[] {
    const r = this.db.query("SELECT size, mtime, ctime, id FROM large WHERE path = ?").get(f.path) as { size: number; mtime: number; ctime: number; id: string } | null;
    if (r && r.size === f.size && r.mtime === f.mtimeMs && r.ctime === f.ctimeMs && r.id === f.id) return (this.db.query("SELECT id FROM pieces WHERE path = ? ORDER BY n").all(f.path) as { id: string }[]).map((x) => x.id);
    this.db.transaction(() => { this.end(f.path); this.db.query("INSERT INTO large VALUES (?, ?, ?, ?, ?, ?, 0, 0)").run(f.path, f.size, f.mtimeMs, f.ctimeMs, f.id, now); })();
    return [];
  }
  /** more of its pieces, from the `n`th on */
  know(path: string, n: number, ids: string[]) { const add = this.db.query("INSERT OR REPLACE INTO pieces VALUES (?, ?, ?)"); this.db.transaction(() => ids.forEach((id, i) => add.run(path, n + i, id)))(); }
  /** a step of it is stored, so many bytes of it by now */
  stepped(path: string, now: number, done: number) { this.db.query("UPDATE large SET last = ?, done = ? WHERE path = ?").run(now, done, path); }
  end(path: string) { this.db.query("DELETE FROM large WHERE path = ?").run(path); this.db.query("DELETE FROM pieces WHERE path = ?").run(path); }
  /** since when it couldn't be saved as it kept changing: from now on, where that's new */
  busy(path: string, now: number): number { this.db.query("INSERT OR IGNORE INTO busy (path, since) VALUES (?, ?)").run(path, now); const { since } = this.db.query("SELECT since FROM busy WHERE path = ?").get(path) as { since: number }; if (since <= now) return since; this.calm(path); return this.busy(path, now); }
  /** …if it's one of those */
  busySince(path: string): number | null { return (this.db.query("SELECT since FROM busy WHERE path = ?").get(path) as { since: number } | null)?.since ?? null; }
  /** whether it has waited long enough to be read twice: `ms`, and twice as long after each time that this came to nothing, up to 32 times */
  due(path: string, now: number, ms: number): boolean { const r = this.db.query("SELECT since, tries FROM busy WHERE path = ?").get(path) as { since: number; tries: number } | null; return !!r && now - r.since >= ms * 2 ** Math.min(r.tries, 5); }
  /** that came to nothing: it waits anew */
  failed(path: string, now: number) { this.db.query("UPDATE busy SET since = ?, tries = tries + 1 WHERE path = ?").run(now, path); }
  calm(path: string) { this.db.query("DELETE FROM busy WHERE path = ?").run(path); }
  /** those that aren't in the folder any more, or are no large files now, are given up */
  only(paths: Set<string>) { for (const { path } of this.db.query("SELECT path FROM busy").all() as { path: string }[]) if (!paths.has(path)) this.calm(path);
    for (const { path } of this.db.query("SELECT path FROM large").all() as { path: string }[]) if (!paths.has(path)) this.end(path); }
  /** those with a step stored, and when the last of each was */
  half(): Half[] { return this.db.query("SELECT path, size, done, since, last FROM large WHERE last > 0 ORDER BY path").all() as Half[]; }
}

/** Files that nothing more was stored of for so long are given up on, as far as anybody else has to wait for them */
const GIVEN_UP = 7 * 24 * 3600_000;
/** Whether a large file is half stored in the copy whose list is in `state`: when it began, and its last step. No list of old versions to be
 *  removed is begun meanwhile. (Only so that nothing is sent twice: the end of a large file looks up every piece) */
export function halfStored(state: string, now = Date.now()): { since: number; last: number } | null {
  let db: Database;
  try { db = new Database(join(state, "saved.sqlite"), { readonly: true }); } catch { return null; }
  try {
    const r = db.query("SELECT MIN(since) AS since, MAX(last) AS last FROM large WHERE last > ?").get(now - GIVEN_UP) as { since: number | null; last: number | null };
    return r.last === null ? null : { since: r.since!, last: r.last };
  } catch { return null; } finally { db.close(); }
}

export type LargeOptions = {
  repo: Pick<Parts, "add" | "step" | "missing" | "letGo">; list: LargeList;
  /** objects stored, in this order */
  send: (l: StagedObject[]) => Promise<void>;
  /** the index files that HEAD names, by the last reading or writing of it */
  index: () => string[];
  /** HEAD moved to the same version, with these index files, or it throws: what's loaded is ahead of HEAD then, and this repo isn't used
   *  any more. true: the index was loaded anew since, so what was known to it may not be any more */
  named: (index: string[]) => Promise<boolean>;
  /** whether there's room for so many bytes; false: nothing is sent */
  room: (bytes: number) => boolean;
  progress?: (done: number, of: number) => void;
  /** tests only: before pieces are read from the disk, from the `n`th on */
  read?: (n: number) => void;
  now?: () => number;
  /** when it's to let go, at a step's end (ms, by `now`) */
  until?: number;
  step?: { bytes: number; ms: number };
  /** it's written to all the time: stored as it is at one moment, as far as it reaches now */
  moment?: boolean;
};
/** whole: all its pieces are in the index, and it can be put in a version; pause: more to come; changed: it isn't the file any more that it was;
 *  unreadable: the disk fails in the middle of it */
export type LargeEnd = { end: "whole"; ids: string[] } | { end: "pause" | "changed" | "unreadable" } | { end: "no room"; needs: number };

class Unreadable extends Error {}
/** The pieces of the open file `fd`, which is `f`, stored. The caller closes it. */
export async function storeLarge(fd: number, f: Found, o: LargeOptions): Promise<LargeEnd> {
  try { return await storing(fd, f, o); } catch (e) { if (e instanceof Unreadable) return { end: "unreadable" }; throw e; }
}
async function storing(fd: number, f: Found, o: LargeOptions): Promise<LargeEnd> {
  const now = o.now ?? Date.now, step = o.step ?? LARGE_STEP, count = Math.ceil(f.size / PIECE), up = () => o.until !== undefined && now() >= o.until;
  // (one written to all the time: the same file, and no shorter. That its contents are of one moment is seen below)
  const same = () => { const s = fstatSync(fd); if (o.moment) return s.isFile() && s.size >= f.size && idOf(s) === f.id; return s.isFile() && s.size === f.size && s.mtimeMs === f.mtimeMs && s.ctimeMs === f.ctimeMs && idOf(s) === f.id; };
  const long = (n: number) => Math.min(PIECE, f.size - n * PIECE), hash = (b: Uint8Array) => new Bun.CryptoHasher("sha256").update(b).digest("hex");
  const buf = new Uint8Array(AT_ONCE * PIECE);
  /** `k` pieces from the `n`th on, or null where the file has ended before */
  const read = (n: number, k: number): Uint8Array | null => {
    const want = Math.min(k * PIECE, f.size - n * PIECE);
    let got = 0;
    while (got < want) { let r; try { o.read?.(n); r = readSync(fd, buf, got, want - got, n * PIECE + got); } catch (e) { throw new Unreadable(String((e as { code?: string }).code)); } if (r <= 0) return null; got += r; }
    return buf.subarray(0, want);
  };
  const turn = () => new Promise<void>((r) => setImmediate(r));
  if (!same()) return { end: "changed" };

  // ---- what its pieces are
  if (o.moment) o.list.end(f.path);
  const ids = o.list.begin(f, now()).slice(0, count);
  while (ids.length < count) {
    const n = ids.length, b = read(n, AT_ONCE);
    if (!b) return { end: "changed" };
    const l: string[] = [];
    for (let i = 0; i < b.length; i += PIECE) l.push(hash(b.subarray(i, i + PIECE)));
    ids.push(...l); o.list.know(f.path, n, l);
    await turn();
    // (for a file as it is at one moment, what was read isn't good for another turn)
    if (up() && ids.length < count) return same() && !o.moment ? { end: "pause" } : { end: "changed" };
  }
  // (each piece read a second time, only once all were read a first time: where none differs, they were so together at the
  //  moment in between, unless something was written over and put back exactly meanwhile. A log that only grows is so always; a disk in use
  //  or a database, when nothing was written over)
  if (o.moment) for (let n = 0; n < count; n += AT_ONCE) {
    const b = read(n, AT_ONCE);
    if (!b) return { end: "changed" };
    for (let i = 0; i < b.length; i += PIECE) if (hash(b.subarray(i, i + PIECE)) !== ids[n + i / PIECE]) return { end: "changed" };
    await turn();
    if (up()) return { end: "changed" };
  }
  if (!same()) return { end: "changed" };

  // ---- those that the index doesn't have
  const most = Math.max(1, Math.min(AT_ONCE, Math.floor(step.bytes / PIECE)));
  let anew = false, fewest = Infinity, first = true, size = 0, since = now(), open = false, left = 0;
  const end = async () => {
    const s = await o.repo.step(o.index());
    open = false;
    if (s.objects.length) { await o.send(s.objects); anew = await o.named(s.index); o.list.stepped(f.path, now(), f.size - left); }
    size = 0; since = now();
  };
  try {
    // (again: what an older one of its steps stored may be gone by the time that the last one is; three times, and it's another day's work)
    for (let tries = 0; tries < 3; tries++) {
      const miss = await o.repo.missing(ids);
      if (!miss.length) return same() ? { end: "whole", ids } : { end: "changed" };
      const need = new Map(miss.map((n) => [ids[n], long(n)])), bytes = [...need.values()].reduce((n, x) => n + x, 0);
      if (first && !o.room(bytes)) return { end: "no room", needs: bytes };
      first = false;
      left = bytes;
      const less = bytes < fewest; fewest = Math.min(fewest, bytes);
      const tell = () => o.progress?.(f.size - left, f.size);
      tell();
      anew = false;
      for (let i = 0; i < miss.length && !anew; ) {
        let k = 1;
        while (k < most && miss[i + k] === miss[i] + k) k++;
        const n = miss[i], b = read(n, k);
        i += k;
        if (!b) return { end: "changed" };
        // (compared before it's handed on: nothing of another file's is ever stored for this one)
        for (let j = 0; j < k; j++) if (hash(b.subarray(j * PIECE, (j + 1) * PIECE)) !== ids[n + j]) return { end: "changed" };
        open = true;
        // (TooLarge: nothing of it is taken, and a step has to come first)
        const add = () => o.repo.add(b);
        const a = await add().catch(async (e) => { if ((e as { kind?: string }).kind !== "TooLarge" || !size) throw e; await end(); if (anew) return null; open = true; return add(); });
        if (!a) break;
        if (a.ids.length !== k || a.ids.some((x, j) => x !== ids[n + j])) throw new Error("the encrypted copy names a piece otherwise");
        await o.send(a.objects);
        for (let j = 0; j < k; j++) { const x = need.get(ids[n + j]); if (x !== undefined) { need.delete(ids[n + j]); left -= x; size += x; } }
        tell();
        if (size >= step.bytes || now() - since >= step.ms) { await end(); if (up() && i < miss.length) return same() ? { end: "pause" } : { end: "changed" }; }
        else await turn();
      }
      await end();
      // (looked up again only because the index was loaded anew, and there's more of it than before: that isn't one of the tries)
      if (anew && less) tries--;
    }
    return { end: "pause" };
  } finally { if (open) await o.repo.letGo(); }
}
