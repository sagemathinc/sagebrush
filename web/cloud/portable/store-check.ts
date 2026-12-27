// Whether the site's files (its disk bucket) are the ones its database lists.  Only read: nothing is made or changed.
// The database's rows (holdings, versions) are written after their files and removed before them, so a row whose file the
// bucket doesn't have is never a deletion or an upload on its way; a file that nothing names may be.
import { Database } from "bun:sqlite";
import { statSync } from "node:fs";
import { join } from "node:path";
import { bucketFiles, indexLost, isThere, onlyItsLog } from "./disk-gate.ts";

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

/** Whether the bucket's index has a key; every key is missing from a bucket without an index, or without its table */
function indexOf(bucket: string): { has(key: string): boolean; rows(): { id: string; size: number }[]; close(): void } {
  const f = join(bucket, "index.sqlite");
  const db = isThere(f) && !onlyItsLog(f) ? new Database(f, { readonly: true }) : null;
  const none = { has: () => false, rows: () => [], close: () => db?.close() };
  if (!db?.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'objects'").get()) return none;
  const one = db.query("SELECT 1 FROM objects WHERE key = ?");
  return {
    has: (key) => !!one.get(new TextEncoder().encode(key)),
    rows: () => db.query("SELECT id, size FROM objects").all() as { id: string; size: number }[],
    close: () => db.close(),
  };
}

/** Why the site's bucket can't be the one its database was written with, so that it must not be opened; null: it can */
export function storeLost(shareDb: string, bucket: string): string | null {
  const lost = indexLost(bucket);
  if (lost) return lost;
  let n = 0;
  const index = indexOf(bucket);
  try {
    for (const key of listed(shareDb)) {
      if (index.has(key)) return null;
      n++;
    }
  } finally {
    index.close();
  }
  if (!n) return null;
  // (its index names none of them, and may be older than they are, or made anew over them)
  const files = bucketFiles(join(bucket, "data")).length;
  return `${bucket}: none of the ${n} files the site's database lists is ${files ? `in its index, and its data folder has ${files} files: they may be the same ones, with an index that isn't theirs` : "there (if the folder is on a disk of its own: is that mounted?)"}`;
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
        damaged: rows.filter((r) => statSync(join(data, r.id), { throwIfNoEntry: false })?.size !== r.size).map((r) => r.id),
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
