// Whether the site's database is older than its files: put back from an earlier time (a copy without its log, a file from
// an old backup), while the store beside it wasn't.  It then doesn't list what people added since, and the daily jobs
// would delete those files, as nothing names them (web/cloud/share/server.ts reconcile, web/cloud/sync/server.ts
// syncScheduled).  So:
// - the database is stamped with the time at each start and once a day.
// - at a start, before the new stamp: a file in the store that came after the last stamp, and that the database doesn't
//   name, is one it doesn't know of.  (An upload has its row, a reservation, before its file, and a deletion leaves one.)
// - that is then noted in the database itself, for good: the stamps go on, and later nobody could tell.  While it is
//   there the daily jobs delete nothing for the reason that no row names it.  The right database, put back, has no note.
import type { Database } from "bun:sqlite";
import { openIndex } from "./store-check.ts";

/** In selfhost_meta: the last time (ms) at which this database was with its store */
export const STORE_STAMP = "store_stamp";
/** In selfhost_meta: {since, after, files}: when it was seen that the database is older than its files, the stamp it had
 * then (both ms), and how many files it didn't know (seen again: at least so many, as only those since the last stamp count) */
export const STORE_AHEAD = "store_ahead";
export interface Ahead { since: number; after: number; files: number }

const meta = (db: Database, k: string) => (db.query("SELECT v FROM selfhost_meta WHERE k = ?").get(k) as { v: string } | null)?.v;
/** Whether this is a site's database, which has a place for the two: `init` makes it, with either kind of sign-in */
export const kept = (db: Database) => has(db, "selfhost_meta");
const has = (db: Database, t: string) => !!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);

/** The last time this database shows: its stamp or, without one yet, the last thing it recorded; 0: nothing at all */
function lastTime(db: Database): number {
  const v = meta(db, STORE_STAMP);
  if (v !== undefined) return Number(v);
  const s = ["SELECT max(created) AS t FROM holdings", "SELECT max(created) AS t FROM versions", ...(has(db, "selfhost_jobs") ? ["SELECT max(last_attempt_at) AS t FROM selfhost_jobs"] : [])];
  return 1000 * Math.max(0, ...s.map((q) => Number((db.query(q).get() as { t: number | null }).t ?? 0)));
}

/** The files the database doesn't know of, as at a start; only read */
export function storeAhead(db: Database, bucket: string): { after: number; files: number } {
  const after = lastTime(db), index = openIndex(bucket), newer = new Map<string, number>();
  if (!index) return { after, files: 0 };
  try {
    for (const r of index.query("SELECT key, uploaded FROM objects WHERE uploaded > ?").iterate(after) as Iterable<{ key: Uint8Array; uploaded: number }>) {
      const key = new TextDecoder().decode(r.key);
      if (/^[as]\//.test(key)) newer.set(key, r.uploaded);
    }
  } finally {
    index.close();
  }
  // (each list read once: none has an index by key)
  if (newer.size) for (const r of db.query("SELECT key FROM holdings UNION ALL SELECT manifest_key FROM versions UNION ALL SELECT key FROM reservations UNION ALL SELECT key FROM r2_deletes WHERE prefix = 0").iterate() as Iterable<{ key: string }>) newer.delete(r.key);
  // (an account's deletion on its way: of its own "delete everything I shared", what came later isn't part)
  const going = db.query("SELECT 1 FROM r2_deletes d JOIN purges p ON p.account_id = d.account_id AND p.kind <> 'collection' AND p.status <> 'done' WHERE d.prefix = 1 AND substr(?1, 1, length(d.key)) = d.key AND (p.kind = 'admin' OR ?2 < (p.created + 1) * 1000) LIMIT 1");
  const synced = db.query("SELECT 1 FROM sync_accounts WHERE prefix = ? AND state <> 'purged'");
  let files = 0;
  for (const [key, uploaded] of newer) if (key.startsWith("a/") ? !going.get(key, uploaded) : !synced.get(key.split("/")[1])) files++;
  return { after, files };
}

/** The note, if there is one */
export function aheadNoted(db: Database): Ahead | null {
  const v = kept(db) ? meta(db, STORE_AHEAD) : undefined;
  return v === undefined ? null : JSON.parse(v);
}

const day = (ms: number) => new Date(ms).toISOString();
/** What it means, in a sentence for the log and for check */
export const aheadSaid = (a: Ahead) => `This site's database (data/share.sqlite) is older than its files: at least ${a.files} of them came after ${a.after ? day(a.after) : "all it has recorded"}, and it doesn't list them (seen ${day(a.since)}). They stay where they are: the daily jobs remove no file that isn't listed.`;

export function stamp(db: Database, now = Date.now()): void {
  db.query("INSERT INTO selfhost_meta (k, v) VALUES (?1, ?2) ON CONFLICT (k) DO UPDATE SET v = ?2").run(STORE_STAMP, String(now));
}

/** At a start, before anybody is served: compared, noted, and only then stamped */
export function atStart(db: Database, bucket: string, now = Date.now()): Ahead | null {
  return db.transaction(() => {
    // (a write first, of nothing: SQLite waits for another process's lock only at a transaction's first statement, not
    // when one that has read begins to write)
    db.query("DELETE FROM selfhost_meta WHERE k = ''").run();
    const a = storeAhead(db, bucket);
    // (seen again, the same older copy put back a second time, say: what it holds is from before now, so since when is now)
    const was = aheadNoted(db);
    if (a.files) db.query("INSERT INTO selfhost_meta (k, v) VALUES (?1, ?2) ON CONFLICT (k) DO UPDATE SET v = ?2").run(STORE_AHEAD, JSON.stringify({ since: now, after: was?.after ?? a.after, files: Math.max(a.files, was?.files ?? 0) }));
    stamp(db, now);
    return aheadNoted(db);
  })();
}
