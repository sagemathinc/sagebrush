// Whether the site's files (its disk bucket) are the ones its database lists.  Only read: nothing is made or changed.
// The database's rows (holdings, versions) are written after their files and removed before them, so a row whose file the
// bucket doesn't have is never a deletion or an upload on its way; a file that nothing names may be.
import { Database } from "bun:sqlite";
import { lstatSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { bucketFiles, fileSize, halfMade, indexLost, isThere, onlyItsLog } from "./disk-gate.ts";

/** (SQLite, asked anything of such a database, would remove the log, which has all there is of it) */
export const ONLY_ITS_LOG = (f: string) => `${f} is empty, with its log still beside it: it isn't opened. Restore the site from a backup`;

/** Every key the site's database lists, once each */
function* listed(shareDb: string): Generator<string> {
  if (!isThere(shareDb)) return;
  if (onlyItsLog(shareDb)) throw new Error(ONLY_ITS_LOG(shareDb));
  const db = new Database(shareDb, { readonly: true });
  try {
    // (an init cut short can leave any of the tables out)
    const has = db.query("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('holdings', 'versions')").get() as { n: number };
    if (has.n !== 2) return;
    for (const r of db.query("SELECT key FROM holdings UNION SELECT manifest_key FROM versions").iterate() as Iterable<{ key: string }>) yield r.key;
  } finally {
    db.close();
  }
}

/** The bucket's index, null for a bucket without one, or without its table (none yet, or killed in its first write).  The
 * caller closes it */
export function openIndex(bucket: string): Database | null {
  const f = join(bucket, "index.sqlite");
  if (!isThere(f) || onlyItsLog(f)) return null;
  const db = new Database(f, { readonly: true });
  try {
    if (db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'objects'").get()) return db;
  } catch (e) {
    if (!halfMade(f, e)) {
      db.close();
      throw e;
    }
  }
  db.close();
  return null;
}

/** Whether the bucket's index has a key, whether that key's file is there too, and whether it is there whole: with the size
 * it was stored with, and not as a link to another file of the bucket's; every key is missing without an index */
function indexOf(bucket: string): { has(key: string): boolean; file(key: string): boolean; whole(key: string): boolean; rows(): { id: string; size: number }[]; close(): void } {
  const db = openIndex(bucket);
  if (!db) return { has: () => false, file: () => false, whole: () => false, rows: () => [], close: () => {} };
  const one = db.query("SELECT id, size FROM objects WHERE key = ?"), row = (key: string) => one.get(new TextEncoder().encode(key)) as { id: string; size: number } | null, id = (key: string) => row(key)?.id;
  const inside = (f: string) => dirname(realpathSync(f)) === realpathSync(join(bucket, "data"));
  return {
    has: (key) => id(key) !== undefined,
    file: (key) => { const i = id(key); return i !== undefined && (fileSize(join(bucket, "data", i)) ?? -1) >= 0; },
    whole: (key) => {
      const r = row(key), f = r && join(bucket, "data", r.id);
      return !!f && fileSize(f) === r.size && !(lstatSync(f).isSymbolicLink() && inside(f));
    },
    rows: () => db.query("SELECT id, size FROM objects").all() as { id: string; size: number }[],
    close: () => db.close(),
  };
}

/** Why the site's bucket can't be the one its database was written with, so that it must not be opened; null: it can */
export function storeLost(shareDb: string, bucket: string): string | null {
  const ix = join(bucket, "index.sqlite");
  if (isThere(bucket) && isThere(ix) && onlyItsLog(ix)) return ONLY_ITS_LOG(ix).replace(/: it isn't opened.*/, "");
  const lost = indexLost(bucket);
  if (lost) return lost;
  let n = 0, ids: Set<string>;
  const index = indexOf(bucket);
  try {
    for (const key of listed(shareDb)) {
      if (index.file(key)) return null;
      n++;
    }
    if (!n) return null;
    ids = new Set(index.rows().map((r) => r.id));
  } finally {
    index.close();
  }
  // (the index may be older than the files, or made anew over them)
  const files = bucketFiles(join(bucket, "data")).filter((f) => !ids.has(f)).length;
  return `${bucket}: none of the ${n} files the site's database lists is there (${files ? `its data folder has ${files} files that its index doesn't name: they may be the same ones, with an index that isn't theirs` : "if the folder is on a disk of its own: is that mounted?"})`;
}

/** In selfhost_meta: since when (seconds) files that the store's index doesn't name wait to be removed (auth/delete.ts) */
export const SWEEP_OWED = "sweep_owed";

/** Why the store's files that its index doesn't name must stay for now; null: they may go.  While a file the site's
 * database lists isn't where the index says, whole, the index may be older than the files, and that one (or the good copy of
 * it, or the file that it is a link to) among them */
export function sweepHeld(shareDb: string, bucket: string): string | null {
  try {
    const index = indexOf(bucket);
    try {
      let n = 0;
      for (const key of listed(shareDb)) if (!index.whole(key)) n++;
      return n ? `${n} of the files the site's database lists aren't where the index of ${bucket} says, as they were stored` : null;
    } finally {
      index.close();
    }
  } catch (e) {
    return `${bucket} can't be compared with the site's database (${(e as Error).message})`;
  }
}

export interface StoreCounts {
  /** the files the site's database lists, and how many of them the bucket's index doesn't have */
  listed: number;
  missing: number;
  /** the files the index has, and how many of them aren't there, or have another size */
  indexed: number;
  damaged: number;
  /** files that the index doesn't name */
  unnamed: number;
}

export function storeCounts(shareDb: string, bucket: string): StoreCounts {
  const data = join(bucket, "data");
  const look = () => {
    const files = bucketFiles(data), keys = [...listed(shareDb)], index = indexOf(bucket);
    try {
      const rows = index.rows(), ids = new Set(rows.map((r) => r.id));
      return {
        keys, rows,
        missing: keys.filter((k) => !index.has(k)),
        damaged: rows.filter((r) => fileSize(join(data, r.id)) !== r.size).map((r) => r.id),
        unnamed: files.filter((f) => !ids.has(f)),
      };
    } finally {
      index.close();
    }
  };
  const a = look();
  // (of a running server, what was on its way in or out just then: only what is so twice counts)
  const b = a.missing.length + a.damaged.length + a.unnamed.length ? look() : a;
  const twice = (x: string[], y: string[]) => { const s = new Set(y); return x.filter((v) => s.has(v)).length; };
  return { listed: b.keys.length, missing: twice(a.missing, b.missing), indexed: b.rows.length, damaged: twice(a.damaged, b.damaged), unnamed: twice(a.unnamed, b.unnamed) };
}
