// What an account may keep in Cloud and send to it: bytes stored, and commits and bytes sent a day (UTC).  Asked when a push
// begins, before anything is uploaded; reading is never refused.
//
// Each volume's object counts what is its own, in numbers that only grow or say how it is now (VolumeUse).  The account's object
// ("own:<owner>") adds them up (AccountUse): it is told the numbers themselves, never what was added, so that one told
// twice, or not at all until later, counts once.
export type Limits = { stored: number; commits: number; day: number };
/** of the server: decimal bytes, as storage is sold */
export interface LimitsEnv {
  CLOUD_STORED_BYTES?: string;
  CLOUD_COMMITS_A_DAY?: string;
  CLOUD_BYTES_A_DAY?: string;
}
const DAY = 24 * 3600_000;
const setting = (v: string | undefined, otherwise: number) => (v !== undefined && /^\d{1,15}$/.test(v) ? Number(v) : otherwise);
export const limitsOf = (env: LimitsEnv): Limits => ({
  stored: setting(env.CLOUD_STORED_BYTES, 50e9),
  commits: setting(env.CLOUD_COMMITS_A_DAY, 20_000),
  day: setting(env.CLOUD_BYTES_A_DAY, 20e9),
});
/** `stored`: now. `commits`, `sent`: of a volume, all there ever were; of an account, today's */
export type Use = { stored: number; commits: number; sent: number };
export type Full = { what: "stored" | "commits" | "day"; used: number; max: number; again_ms?: number };

/** Why a push of `bytes` can't begin, or null.  One that only deletes files may go a tenth beyond each limit: it sends new
 *  lists of files, and nobody is to be kept from deleting.  (That it does is its client's word, so it is no more than a tenth.) */
export function fullFor(use: Use, max: Limits, bytes: number, deletes: boolean, now: number): Full | null {
  const most = (n: number) => (deletes ? n + Math.floor(n / 10) : n), again_ms = DAY - (now % DAY);
  if (use.stored >= most(max.stored) || use.stored + bytes > most(max.stored)) return { what: "stored", used: use.stored, max: max.stored };
  if (use.commits >= most(max.commits)) return { what: "commits", used: use.commits, max: max.commits, again_ms };
  if (use.sent >= most(max.day) || use.sent + bytes > most(max.day)) return { what: "day", used: use.sent, max: max.day, again_ms };
  return null;
}

/** The account's side: each volume's numbers as it last told them, and what was added to them today. */
export class AccountUse {
  constructor(private readonly sql: SqlStorage) {
    sql.exec("CREATE TABLE IF NOT EXISTS volume_use (vid TEXT PRIMARY KEY, stored INTEGER NOT NULL, commits INTEGER NOT NULL, sent INTEGER NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS day_use (day INTEGER PRIMARY KEY, commits INTEGER NOT NULL, sent INTEGER NOT NULL)");
  }
  told(vid: string, use: Use, now: number): Use {
    const day = Math.floor(now / DAY), had = this.sql.exec("SELECT commits, sent FROM volume_use WHERE vid = ?", vid).toArray()[0] as Omit<Use, "stored"> | undefined;
    // (one told late: it knows less than what was told already)
    if (!had || use.commits >= Number(had.commits) && use.sent >= Number(had.sent)) {
      this.sql.exec("DELETE FROM day_use WHERE day < ?", day);
      this.sql.exec("INSERT INTO day_use (day, commits, sent) VALUES (?, ?, ?) ON CONFLICT(day) DO UPDATE SET commits = commits + excluded.commits, sent = sent + excluded.sent", day, use.commits - Number(had?.commits ?? 0), use.sent - Number(had?.sent ?? 0));
      this.sql.exec("INSERT INTO volume_use (vid, stored, commits, sent) VALUES (?, ?, ?, ?) ON CONFLICT(vid) DO UPDATE SET stored = excluded.stored, commits = excluded.commits, sent = excluded.sent", vid, use.stored, use.commits, use.sent);
    }
    const all = this.sql.exec("SELECT SUM(stored) AS stored FROM volume_use").toArray()[0] as { stored: number }, today = this.sql.exec("SELECT commits, sent FROM day_use WHERE day = ?", day).toArray()[0] as Omit<Use, "stored"> | undefined;
    return { stored: Number(all.stored), commits: Number(today?.commits ?? 0), sent: Number(today?.sent ?? 0) };
  }
  /** a volume deleted: what it kept is no longer there (what was sent today was sent) */
  forget(vid: string): void {
    this.sql.exec("DELETE FROM volume_use WHERE vid = ?", vid);
  }
}

/** A volume's side: its numbers, and of each push under way what it said it would send (null: a client that doesn't say) and
 *  what it has. */
export class VolumeUse {
  constructor(private readonly sql: SqlStorage) {
    sql.exec("CREATE TABLE IF NOT EXISTS uses (k TEXT PRIMARY KEY, n INTEGER NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS push_may (push_id TEXT PRIMARY KEY, said INTEGER, may INTEGER NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS push_sent (push_id TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, PRIMARY KEY (push_id, name))");
  }
  private n(k: keyof Use): number | null {
    const r = this.sql.exec("SELECT n FROM uses WHERE k = ?", k).toArray()[0] as { n: number } | undefined;
    return r ? Number(r.n) : null;
  }
  add(k: keyof Use, n: number): void {
    // (what is stored isn't known until it was counted once: that count finds this too)
    if (k === "stored" && this.n(k) === null) return;
    this.sql.exec("INSERT INTO uses (k, n) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET n = n + excluded.n", k, n);
  }
  get counted(): boolean { return this.n("stored") !== null; }
  count(stored: number): void {
    this.sql.exec("INSERT OR IGNORE INTO uses (k, n) VALUES ('stored', ?)", stored);
  }
  get now(): Use { return { stored: this.n("stored") ?? 0, commits: this.n("commits") ?? 0, sent: this.n("sent") ?? 0 }; }
  /** Forgets the pushes that have ended. */
  tidy(): void {
    for (const t of ["push_may", "push_sent"]) this.sql.exec(`DELETE FROM ${t} WHERE push_id NOT IN (SELECT push_id FROM pushes)`);
  }
  /** What the pushes under way may still send, but for `device`'s own: a browser has one at a time, and one that was cut
   *  short doesn't stand in its way when it begins again. */
  taken(device: string): { stored: number; sent: number } {
    const r = this.sql.exec("SELECT COALESCE(m.said, 0) AS said, COALESCE((SELECT SUM(size) FROM push_sent s WHERE s.push_id = m.push_id), 0) AS sent FROM push_may m JOIN pushes p ON p.push_id = m.push_id WHERE p.device <> ?", device).toArray() as { said: number; sent: number }[];
    return { stored: r.reduce((n, x) => n + Math.max(Number(x.said), Number(x.sent)), 0), sent: r.reduce((n, x) => n + Math.max(0, Number(x.said) - Number(x.sent)), 0) };
  }
  begin(push: string, said: number | null, may: number): void {
    this.sql.exec("INSERT INTO push_may (push_id, said, may) VALUES (?, ?, ?)", push, said, may);
  }
  /** These are about to be uploaded: counted, each name once however often it is sent. False: it is more than the push may. */
  sends(push: string, objects: { name: string; size: number }[]): boolean {
    const m = this.sql.exec("SELECT may FROM push_may WHERE push_id = ?", push).toArray()[0] as { may: number } | undefined;
    // (a push from before there were limits)
    if (!m) return true;
    const sent = () => Number((this.sql.exec("SELECT COALESCE(SUM(size), 0) AS n FROM push_sent WHERE push_id = ?", push).toArray()[0] as { n: number }).n);
    const before = sent();
    let more = 0;
    for (const { name, size } of objects) {
      const had = this.sql.exec("SELECT size FROM push_sent WHERE push_id = ? AND name = ?", push, name).toArray()[0] as { size: number } | undefined;
      more += Math.max(0, size - Number(had?.size ?? 0));
    }
    if (before + more > Number(m.may)) return false;
    for (const { name, size } of objects) this.sql.exec("INSERT INTO push_sent (push_id, name, size) VALUES (?, ?, ?) ON CONFLICT(push_id, name) DO UPDATE SET size = MAX(size, excluded.size)", push, name, size);
    if (more) this.add("sent", more);
    return true;
  }
}
