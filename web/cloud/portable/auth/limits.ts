// Sign-in's limits, kept in SQLite so a restart doesn't reset them: failures per canonical email (unknown addresses
// counted the same way) and per source address in fixed windows, a lockout once a window's count is reached, and the
// site's total.  The table is bounded: expired windows are reclaimed first, and an unexpired lockout is never evicted
// to make room; at capacity a failure from a new key is refused (fail closed) rather than tracked by evicting another.
// And at most a few scrypt computations at once, with a short bounded queue behind them.
import type { Database } from "bun:sqlite";
import { nowS } from "./store.ts";

export const WINDOW_S = 15 * 60;
export const EMAIL_FAILS = 10, ADDRESS_FAILS = 30, GLOBAL_FAILS = 2000;
export const MAX_ROWS = 100_000;

type Row = { window_start: number; count: number; locked_until: number | null };
const keyEmail = (e: string) => "e:" + e, keyAddr = (a: string) => "a:" + a, GLOBAL = "g";

/** Whether sign-in is refused now for this email (canonical, or null when it isn't one) and source address. */
export function blocked(db: Database, email: string | null, addr: string): boolean {
  const t = nowS();
  const locked = (k: string) => {
    const r = db.query("SELECT window_start, count, locked_until FROM selfhost_failures WHERE k = ?").get(k) as Row | null;
    return !!r && r.locked_until !== null && r.locked_until > t;
  };
  return locked(keyAddr(addr)) || locked(GLOBAL) || (email !== null && locked(keyEmail(email)));
}

/**
 * A failed attempt, counted for its email (when canonical: an unknown address counts like a known one), its source
 * address and the site.  False when the table is full and a new key couldn't be tracked: the caller refuses then.
 */
export function fail(db: Database, email: string | null, addr: string): boolean {
  const t = nowS();
  let tracked = true;
  db.transaction(() => {
    const bump = (k: string, max: number) => {
      const r = db.query("SELECT window_start, count, locked_until FROM selfhost_failures WHERE k = ?").get(k) as Row | null;
      if (!r) {
        if (!room(db, t)) {
          tracked = false;
          return;
        }
        db.query("INSERT INTO selfhost_failures (k, window_start, count, locked_until) VALUES (?, ?, 1, ?)").run(k, t, max <= 1 ? t + WINDOW_S : null);
        return;
      }
      const fresh = r.window_start + WINDOW_S <= t && !(r.locked_until !== null && r.locked_until > t);
      const count = fresh ? 1 : r.count + 1;
      db.query("UPDATE selfhost_failures SET window_start = ?, count = ?, locked_until = ? WHERE k = ?")
        .run(fresh ? t : r.window_start, count, count >= max ? t + WINDOW_S : r.locked_until, k);
    };
    if (email !== null) bump(keyEmail(email), EMAIL_FAILS);
    bump(keyAddr(addr), ADDRESS_FAILS);
    bump(GLOBAL, GLOBAL_FAILS);
  })();
  return tracked;
}

/** A successful sign-in clears its email's count only: never its source address's, nor the site's */
export function succeeded(db: Database, email: string) {
  db.query("DELETE FROM selfhost_failures WHERE k = ?").run(keyEmail(email));
}

/** New accounts asked for by sign-up in one window: from one source address (an institute's many people can share one),
 * and on the whole site */
export const SIGNUP_ADDRESS = 30, SIGNUP_GLOBAL = 300;
/**
 * One more sign-up from this source address: counted, and true, while its address and the site are both under their
 * count in this window; else false, and nothing is counted (a refused address can't use up the site's share).  Kept
 * apart from sign-in's failures: people signing up never lock anyone's sign-in.  False when the table is full.
 */
export function admitSignup(db: Database, addr: string): boolean {
  const t = nowS();
  return db.transaction(() => {
    const keys: [string, number][] = [["sa:" + addr, SIGNUP_ADDRESS], ["sg", SIGNUP_GLOBAL]];
    const rows = keys.map(([k]) => db.query("SELECT window_start, count, locked_until FROM selfhost_failures WHERE k = ?").get(k) as Row | null);
    const live = rows.map((r) => (r && r.window_start + WINDOW_S > t ? r.count : 0));
    if (live.some((n, i) => n >= keys[i][1])) return false;
    for (const [i, [k]] of keys.entries()) {
      if (!rows[i] && !room(db, t)) return false;
      db.query("INSERT INTO selfhost_failures (k, window_start, count, locked_until) VALUES (?, ?, 1, NULL) ON CONFLICT (k) DO UPDATE SET window_start = ?, count = ?, locked_until = NULL")
        .run(k, t, live[i] ? rows[i]!.window_start : t, live[i] + 1);
    }
    return true;
  })();
}

/** Room for one more key: expired windows (no live lockout) reclaimed first; false if the table is still full */
function room(db: Database, t: number): boolean {
  const n = () => Number((db.query("SELECT COUNT(*) AS n FROM selfhost_failures").get() as { n: number }).n);
  if (n() < MAX_ROWS) return true;
  db.query("DELETE FROM selfhost_failures WHERE window_start + ? <= ? AND (locked_until IS NULL OR locked_until <= ?)").run(WINDOW_S, t, t);
  return n() < MAX_ROWS;
}

/**
 * At most `max` scrypt computations at once, and at most `queue` waiting, each at most `waitMs`: past either, the
 * caller answers 429 (busy) before computing anything.
 */
export class Gate {
  private running = 0;
  private waiting: (() => void)[] = [];
  constructor(readonly max = 1, readonly queue = 16, readonly waitMs = 5000) {}
  /** Run `f` when a slot is free; null if the queue is full or the wait ran out */
  async run<T>(f: () => Promise<T>): Promise<T | null> {
    if (this.running >= this.max) {
      if (this.waiting.length >= this.queue) return null;
      const got = await new Promise<boolean>((resolve) => {
        const go = () => {
          clearTimeout(timer);
          resolve(true);
        };
        const timer = setTimeout(() => {
          const i = this.waiting.indexOf(go);
          if (i >= 0) this.waiting.splice(i, 1);
          resolve(false);
        }, this.waitMs);
        this.waiting.push(go);
      });
      if (!got) return null;
    } else this.running++;
    try {
      return await f();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.running--;
    }
  }
}
