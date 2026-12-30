// What an account may keep in Cloud and send to it: bytes stored, and commits and bytes sent a day (UTC).  Asked when a push
// begins, before anything is uploaded; reading is never refused.
//
// The account's object ("own:<owner>") decides (AccountUse).  Each volume's object counts what is its own (VolumeUse) and tells it all
// of it each time, never what was added: what is stored now, what was sent and committed today, and what its pushes under
// way may still add.  Told twice, or late, it counts once; and a volume whose push ran out unheard of is asked.
//
// Only what was counted refuses a push.  Where the account's object, or a volume's count, fails, the push goes on (volume.ts known).
/** `deletes`: what pushes that only delete files may store at least, in an account without room */
export type Limits = { stored: number; commits: number; day: number; deletes: number };
/** of the server: decimal bytes, as storage is sold */
export interface LimitsEnv {
  CLOUD_STORED_BYTES?: string;
  CLOUD_COMMITS_A_DAY?: string;
  CLOUD_BYTES_A_DAY?: string;
  CLOUD_DELETES_BYTES?: string;
}
const DAY = 24 * 3600_000;
const setting = (v: string | undefined, otherwise: number) => (v !== undefined && /^\d{1,15}$/.test(v) ? Number(v) : otherwise);
export const limitsOf = (env: LimitsEnv): Limits => ({
  stored: setting(env.CLOUD_STORED_BYTES, 50e9),
  commits: setting(env.CLOUD_COMMITS_A_DAY, 20_000),
  day: setting(env.CLOUD_BYTES_A_DAY, 20e9),
  deletes: setting(env.CLOUD_DELETES_BYTES, 1e9),
});
/** `stored`: now. `commits`, `sent`: today */
export type Use = { stored: number; commits: number; sent: number };
export type Full = { what: "stored" | "commits" | "day"; used: number; max: number; again_ms?: number };

/** Of one push: what it may still add (`pushes`: 1, if its commit is to come), and till when.  Each by itself, so that the end of one
 *  takes no other's with it. */
export type Held = { push: string; stored: number; sent: number; pushes: number; until: number; deletes?: boolean };
/** What is asked for: how much more it may come to store, and to send (what it was given leave to upload is sent already).  `for`:
 *  a push that "begins", one that asks again ("wakes"), or an upload of one that didn't say how much ("sends"). */
export type More = { stored: number; sent: number; for: "begins" | "wakes" | "sends" };
/** All of one volume's numbers, those of `day`; `n` grows with each telling.  `deletes`: all that pushes which only
 *  delete files have ever stored. */
export type Told = Use & { n: number; deletes?: number; day: number; held: Held[] };
export const dayOf = (ms: number) => Math.floor(ms / DAY);

/** Why there is no room for `more`, or null.  One that only deletes files may go a tenth beyond each limit: it sends new
 *  lists of files, and nobody is to be kept from deleting.  (That it does is its client's word, so it is no more than a tenth.)
 *  And where an account has more than its room, however that came (the room was made smaller, or there is none), such pushes
 *  may store a tenth of what else is there, or `max.deletes`; `deleted`: what they stored, or may, since there was room.
 *  `others`: pushes under way, each a commit to come. */
export function fullFor(use: Use, max: Limits, more: More, deletes: boolean, now: number, others = 0, deleted = 0): Full | null {
  const most = (n: number) => (deletes ? n + Math.floor(n / 10) : n), again_ms = DAY - (now % DAY);
  const begins = more.for === "begins", over = (n: number, room: number) => n >= room || n + more.stored > room;
  if ((begins || more.stored > 0) && over(use.stored, most(max.stored)) && !(deletes && !over(deleted, Math.max(max.deletes, Math.floor((use.stored - deleted) / 10))))) return { what: "stored", used: use.stored, max: max.stored };
  if (use.commits + others >= most(max.commits)) return { what: "commits", used: use.commits, max: max.commits, again_ms };
  if ((begins || more.sent > 0) && (use.sent >= most(max.day) || use.sent + more.sent > most(max.day))) return { what: "day", used: use.sent, max: max.day, again_ms };
  return null;
}

/** The account's side: each volume's numbers as it last told them. */
export class AccountUse {
  constructor(private readonly sql: SqlStorage) {
    // (gone: a volume deleted; what was sent to it today was sent)
    sql.exec("CREATE TABLE IF NOT EXISTS volume_use (vid TEXT PRIMARY KEY, n INTEGER NOT NULL, stored INTEGER NOT NULL, day INTEGER NOT NULL, commits INTEGER NOT NULL, sent INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0)");
    sql.exec("CREATE TABLE IF NOT EXISTS push_held (vid TEXT NOT NULL, push TEXT NOT NULL, stored INTEGER NOT NULL, sent INTEGER NOT NULL, pushes INTEGER NOT NULL, until INTEGER NOT NULL, PRIMARY KEY (vid, push))");
    // (an account's object from before these were counted; `room`: what `deletes` was when the account last had room)
    for (const [t, c] of [["volume_use", "deletes"], ["volume_use", "room"], ["push_held", "deletes"]]) if (!sql.exec(`PRAGMA table_info(${t})`).toArray().some((x) => (x as { name: string }).name === c)) sql.exec(`ALTER TABLE ${t} ADD COLUMN ${c} INTEGER NOT NULL DEFAULT 0`);
  }
  told(vid: string, t: Told): void {
    const had = this.sql.exec("SELECT n, gone FROM volume_use WHERE vid = ?", vid).toArray()[0] as { n: number; gone: number } | undefined;
    // (one told late knows less than what was told already)
    if (had && (Number(had.gone) || Number(had.n) >= t.n)) return;
    this.sql.exec("INSERT INTO volume_use (vid, n, stored, day, commits, sent, deletes) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(vid) DO UPDATE SET n = excluded.n, stored = excluded.stored, day = excluded.day, commits = excluded.commits, sent = excluded.sent, deletes = MAX(deletes, excluded.deletes)", vid, t.n, t.stored, t.day, t.commits, t.sent, t.deletes ?? 0);
    this.sql.exec("DELETE FROM push_held WHERE vid = ?", vid);
    for (const h of t.held) this.sql.exec("INSERT INTO push_held (vid, push, stored, sent, pushes, until, deletes) VALUES (?, ?, ?, ?, ?, ?, ?)", vid, h.push, h.stored, h.sent, h.pushes, h.until, h.deletes ? 1 : 0);
  }
  /** The volumes, but for `vid`, with a push that has run out since they told of it: what it sent isn't known here. */
  unheard(vid: string, now: number): string[] {
    this.sql.exec("DELETE FROM volume_use WHERE gone = 1 AND day < ?", dayOf(now));
    return this.sql.exec("SELECT DISTINCT vid FROM push_held WHERE until <= ? AND vid <> ?", now, vid).toArray().map((r) => String((r as { vid: string }).vid));
  }
  /** What the account uses; with `held`, also all that pushes under way may still add, and how many there are (not one that ran out:
   *  its volume, asked, hasn't said what came of it). */
  use(now: number, held = false): Use & { pushes: number } {
    const row = (q: string, ...x: unknown[]) => this.sql.exec(q, ...x).toArray()[0] as Record<string, number | null>;
    const all = row("SELECT SUM(stored) AS stored FROM volume_use"), today = row("SELECT SUM(commits) AS commits, SUM(sent) AS sent FROM volume_use WHERE day = ?", dayOf(now));
    const more = held ? row("SELECT SUM(stored) AS stored, SUM(sent) AS sent, SUM(pushes) AS pushes FROM push_held WHERE until > ?", now) : {};
    return { stored: Number(all.stored ?? 0) + Number(more.stored ?? 0), commits: Number(today.commits ?? 0), sent: Number(today.sent ?? 0) + Number(more.sent ?? 0), pushes: Number(more.pushes ?? 0) };
  }
  /** What pushes that only delete files stored since the account last had room, and those under way still may.  (Counted by
   *  itself: what an account has stored grows and shrinks for other reasons too, also after its room was made smaller.) */
  private deleted(max: number, now: number): number {
    if (this.use(now).stored <= max) this.sql.exec("UPDATE volume_use SET room = deletes");
    const sum = (q: string, ...x: unknown[]) => Number((this.sql.exec(q, ...x).toArray()[0] as { n: number | null }).n ?? 0);
    return sum("SELECT SUM(deletes - room) AS n FROM volume_use WHERE gone = 0") + sum("SELECT SUM(stored) AS n FROM push_held WHERE deletes = 1 AND until > ?", now);
  }
  /** Whether `more` of `push`, which `t` holds already, has room: if not, it isn't held.  What was sent stays sent. */
  ask(vid: string, t: Told, push: string, more: More, deletes: boolean, max: Limits, now: number): { stored: number; full: Full | null } {
    this.told(vid, t);
    const deleted = this.deleted(max.stored, now), all = this.use(now, true), full = fullFor({ stored: all.stored - more.stored, commits: all.commits, sent: all.sent - more.sent }, max, more, deletes, now, all.pushes - 1, deletes ? deleted - more.stored : 0);
    if (full) this.sql.exec("UPDATE push_held SET stored = MAX(0, stored - ?), sent = MAX(0, sent - ?), pushes = MAX(0, pushes - ?) WHERE vid = ? AND push = ?", more.stored, more.sent, more.for === "sends" ? 0 : 1, vid, push);
    return { stored: this.use(now).stored, full };
  }
  /** a volume deleted: what it kept is no longer there */
  forget(vid: string): void {
    this.sql.exec("UPDATE volume_use SET gone = 1, stored = 0 WHERE vid = ?", vid);
    this.sql.exec("DELETE FROM push_held WHERE vid = ?", vid);
  }
}

/** A volume's side: its numbers, and of each push what it said it would send (null: a client that doesn't say), what it was
 *  given leave to upload (push_sent; `counted`: it is among what was sent), and how much of it is stored already.  A browser's
 *  push is `asleep` once it has begun another, for mostly it is given up: no room is held for it, and it asks again before it uploads
 *  or commits.  Of one that ended before its lease, what it was given leave to upload may still come until `over`. */
export class VolumeUse {
  constructor(private readonly sql: SqlStorage) {
    sql.exec("CREATE TABLE IF NOT EXISTS uses (k TEXT PRIMARY KEY, n INTEGER NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS push_may (push_id TEXT PRIMARY KEY, device TEXT NOT NULL, said INTEGER, deletes INTEGER NOT NULL, copied INTEGER NOT NULL DEFAULT 0, asleep INTEGER NOT NULL DEFAULT 0, over INTEGER)");
    sql.exec("CREATE TABLE IF NOT EXISTS push_sent (push_id TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, counted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (push_id, name))");
  }
  private n(k: string): number | null {
    const r = this.sql.exec("SELECT n FROM uses WHERE k = ?", k).toArray()[0] as { n: number } | undefined;
    return r ? Number(r.n) : null;
  }
  private put(k: string, n: number): void { this.sql.exec("INSERT INTO uses (k, n) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET n = excluded.n", k, n); }
  private today(k: "commits" | "sent", more: number, now: number): void {
    if (this.n("day") !== dayOf(now)) { this.put("day", dayOf(now)); this.put("commits", 0); this.put("sent", 0); }
    this.put(k, (this.n(k) ?? 0) + more);
  }
  get counted(): boolean { return this.n("stored") !== null; }
  count(stored: number): void {
    this.sql.exec("INSERT OR IGNORE INTO uses (k, n) VALUES ('stored', ?)", stored);
  }
  /** An object of that push's is stored now. */
  copied(push: string, bytes: number): void {
    // (what is stored isn't known until it was counted once: that count finds this too)
    const stored = this.n("stored");
    if (stored !== null) this.put("stored", stored + bytes);
    this.sql.exec("UPDATE push_may SET copied = copied + ? WHERE push_id = ?", bytes, push);
    if (this.sql.exec("SELECT 1 FROM push_may WHERE push_id = ? AND deletes = 1", push).toArray().length) this.put("deletes", (this.n("deletes") ?? 0) + bytes);
  }
  committed(now: number): void { this.today("commits", 1, now); }
  /** All of it, for the account's object. */
  tell(now: number, capMs: number): Told {
    this.today("sent", 0, now);
    const n = (this.n("told") ?? 0) + 1;
    this.put("told", n);
    const held: Held[] = [];
    for (const x of this.sql.exec("SELECT m.push_id, m.said, m.copied, m.deletes, m.asleep, m.over, COALESCE(m.over, MIN(p.expires, p.started + ?)) AS until, COALESCE((SELECT SUM(size) FROM push_sent s WHERE s.push_id = m.push_id), 0) AS sent, COALESCE((SELECT SUM(size) FROM push_sent s WHERE s.push_id = m.push_id AND s.counted = 1), 0) AS counted FROM push_may m LEFT JOIN pushes p ON p.push_id = m.push_id", capMs).toArray() as Record<string, number | string | null>[]) {
      const until = Number(x.until ?? 0), live = x.over === null && !Number(x.asleep) && until > now, all = Math.max(live ? Number(x.said ?? 0) : 0, Number(x.sent));
      // (one that ran out: what it sent isn't counted yet, and the account's object asks for it, as its time is over)
      if (until <= now && all <= Number(x.counted)) continue;
      const h = { push: String(x.push_id), stored: live ? Math.max(0, all - Number(x.copied)) : 0, sent: Math.max(0, all - Number(x.counted)), pushes: live ? 1 : 0, until, ...(Number(x.deletes) ? { deletes: true } : {}) };
      if (h.stored || h.sent || h.pushes) held.push(h);
    }
    return { n, day: dayOf(now), stored: this.n("stored") ?? 0, commits: this.n("commits") ?? 0, sent: this.n("sent") ?? 0, deletes: this.n("deletes") ?? 0, held };
  }
  begin(push: string, device: string, said: number | null, deletes: boolean): void {
    this.sql.exec("INSERT INTO push_may (push_id, device, said, deletes) VALUES (?, ?, ?, ?)", push, device, said, deletes ? 1 : 0);
  }
  /** The pushes of which nothing more can come. */
  over(now: number, capMs: number): string[] {
    return this.sql.exec("SELECT m.push_id, COALESCE(m.over, MIN(p.expires, p.started + ?)) AS until FROM push_may m LEFT JOIN pushes p ON p.push_id = m.push_id", capMs).toArray()
      .map((r) => r as { push_id: string; until: number | null }).filter((r) => Number(r.until ?? 0) <= now).map((r) => r.push_id);
  }
  /** `device`'s pushes, but for those `busy` (a commit of theirs is under way), wait until they ask again. */
  sleep(device: string, busy: { has(push: string): boolean }): void {
    for (const { push_id } of this.sql.exec("SELECT push_id FROM push_may WHERE device = ? AND over IS NULL", device).toArray() as { push_id: string }[]) if (!busy.has(push_id)) this.sql.exec("UPDATE push_may SET asleep = 1 WHERE push_id = ?", push_id);
  }
  /** One asleep is held again, to be asked for: how much, and `undo`, if it may not. */
  wake(push: string): { more: More; deletes: boolean; undo: () => void } | null {
    const m = this.sql.exec("SELECT said, deletes, copied, COALESCE((SELECT SUM(size) FROM push_sent s WHERE s.push_id = push_may.push_id), 0) AS sent FROM push_may WHERE push_id = ? AND asleep = 1 AND over IS NULL", push).toArray()[0] as Record<string, number | null> | undefined;
    if (!m) return null;
    const set = (asleep: number) => void this.sql.exec("UPDATE push_may SET asleep = ? WHERE push_id = ?", asleep, push);
    const all = Math.max(Number(m.said ?? 0), Number(m.sent));
    set(0);
    return { more: { stored: Math.max(0, all - Number(m.copied)), sent: all - Number(m.sent), for: "wakes" }, deletes: Number(m.deletes) === 1, undo: () => set(1) };
  }
  /** It can't commit any more; what it was given leave to upload may still come, till then. */
  end(push: string, until: number): void {
    if (this.sql.exec("SELECT 1 FROM push_sent WHERE push_id = ? AND counted = 0 LIMIT 1", push).toArray().length) this.sql.exec("UPDATE push_may SET over = ? WHERE push_id = ?", until, push);
    else this.forget(push);
  }
  forget(push: string): void {
    for (const t of ["push_may", "push_sent"]) this.sql.exec(`DELETE FROM ${t} WHERE push_id = ?`, push);
  }
  /** These of a push's are in its staging: counted, each once, if they came today. */
  arrived(push: string, objects: { name: string; size: number; at: number }[], now: number): void {
    // (forgotten: counted before that)
    if (!this.sql.exec("SELECT 1 FROM push_may WHERE push_id = ?", push).toArray().length) return;
    for (const { name, size, at } of objects) {
      const had = this.sql.exec("SELECT counted FROM push_sent WHERE push_id = ? AND name = ?", push, name).toArray()[0] as { counted: number } | undefined;
      if (Number(had?.counted ?? 0)) continue;
      this.sql.exec("INSERT INTO push_sent (push_id, name, size, counted) VALUES (?, ?, ?, 1) ON CONFLICT(push_id, name) DO UPDATE SET counted = 1", push, name, size);
      if (dayOf(at) === dayOf(now)) this.today("sent", size, now);
    }
  }
  /** These are about to be uploaded, each name once however often it is sent.  "said": it is more than the push said; else how much
   *  more they are for a push that didn't say, to be asked for (0: it may), and `undo`, if it may not. */
  sends(push: string, objects: { name: string; size: number }[]): "said" | { more: number; deletes: boolean; undo: () => void } {
    const m = this.sql.exec("SELECT said, deletes FROM push_may WHERE push_id = ?", push).toArray()[0] as { said: number | null; deletes: number } | undefined;
    // (a push from before there were limits)
    if (!m) return { more: 0, deletes: false, undo() {} };
    const was = new Map<string, number>(), sizes = new Map<string, number>();
    for (const { name, size } of objects) {
      if (!was.has(name)) was.set(name, Number((this.sql.exec("SELECT size FROM push_sent WHERE push_id = ? AND name = ?", push, name).toArray()[0] as { size: number } | undefined)?.size ?? 0));
      sizes.set(name, Math.max(size, was.get(name)!, sizes.get(name) ?? 0));
    }
    const more = [...sizes].reduce((n, [name, size]) => n + size - was.get(name)!, 0);
    if (m.said !== null) {
      const before = Number((this.sql.exec("SELECT COALESCE(SUM(size), 0) AS n FROM push_sent WHERE push_id = ?", push).toArray()[0] as { n: number }).n);
      if (before + more > Number(m.said)) return "said";
    }
    const set = (name: string, size: number) => this.sql.exec("INSERT INTO push_sent (push_id, name, size) VALUES (?, ?, ?) ON CONFLICT(push_id, name) DO UPDATE SET size = excluded.size", push, name, size);
    for (const [name, size] of sizes) if (size !== was.get(name)) set(name, size);
    return { more: m.said === null ? more : 0, deletes: Number(m.deletes) === 1, undo: () => { for (const [name, size] of was) if (size) set(name, size); else this.sql.exec("DELETE FROM push_sent WHERE push_id = ? AND name = ? AND counted = 0", push, name); } };
  }
}
