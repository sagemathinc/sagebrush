// When the newest finished night of the records began (one row of the share database's `meta`).  The site forgets that a volume
// was deleted only once such a night has read it (../../sync/e2e-chain.ts, volumeGone): so what was deleted while nights
// failed is still told to the first one that is finished.

export interface Db { prepare(sql: string): { first(): Promise<unknown> } }
const KEY = "records_night_read";

/** Said by a night once its list is stored.  `at`: when it began, in ms */
export async function noteRead(db: Db, at: number): Promise<void> {
  if (!Number.isSafeInteger(at) || at < 0) throw new Error("no time of a night");
  await db.prepare(`INSERT INTO meta (k, v) VALUES ('${KEY}', '${at}') ON CONFLICT(k) DO UPDATE SET v = excluded.v RETURNING k`).first();
}
/** The latest time of a deletion that may be forgotten at `now`: `kept` ms ago, but never after the newest finished night
 * began.  Where no night was ever begun, only the first.  If it can't be asked, or one was begun and none finished yet,
 * nothing is forgotten */
export async function forgetUntil(db: Db | undefined, now: number, kept: number): Promise<number> {
  if (!db) return now - kept;
  let r: { read?: unknown; begun?: unknown } | null;
  try { r = (await db.prepare(`SELECT (SELECT v FROM meta WHERE k = '${KEY}') AS read, (SELECT v FROM meta WHERE k = 'records_night') AS begun`).first()) as typeof r; } catch { return 0; }
  if (!r || (r.read === null && r.begun !== null) || (r.read !== null && !/^\d{1,15}$/.test(String(r.read)))) return 0;
  return r.read === null ? now - kept : Math.min(now - kept, Number(r.read));
}
