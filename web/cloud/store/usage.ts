// sb-store's metering and rate limits.
//
// A volume's day counts live in its ledger (ledger.ts), which counts a write or a delete in the same step that changes
// what the volume stores: bytes are never lost, and never counted twice. The ledger writes a copy into the volume's
// own bucket, under `_sb/` (no token's prefix can reach it), at most once a minute per volume (COPY_MS):
//   _sb/usage/<bucket>/<volume>/total.json      {bytes, objects}: what the volume stores now
//   _sb/usage/<bucket>/<volume>/<YYYY-MM-DD>.json {bytesAdded, bytesRemoved, A, B, roles: {role: {...}}} per UTC day
// Each copy is the ledger's own numbers, whole: a missed or repeated one is late, never wrong.
// Class A: writes, deletes and lists; class B: reads and heads (R2's billing classes).
//
// Reads, heads and lists change nothing in the ledger, so they're counted in memory (ReadCounts) and handed to it every
// few seconds. If the process or Worker isolate stops first, or the hand-over fails, those requests are missing from
// the counts: a few seconds of A and B, never any bytes.

export interface DayCounts { bytesAdded: number; bytesRemoved: number; A: number; B: number }
export interface DayRecord extends DayCounts { roles: Record<string, DayCounts> }
export interface Totals { bytes: number; objects: number }

const zero = (): DayCounts => ({ bytesAdded: 0, bytesRemoved: 0, A: 0, B: 0 });
export const emptyDay = (): DayRecord => ({ ...zero(), roles: {} });
export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The least time between two copies of a volume's records (R2 takes one write per second to a key). */
export const COPY_MS = 60_000;
export const usageKey = (bucket: string, volume: string, name: string) => `_sb/usage/${bucket}/${volume}/${name}.json`;

function addCounts(a: DayCounts, b: DayCounts) {
  a.bytesAdded += b.bytesAdded; a.bytesRemoved += b.bytesRemoved; a.A += b.A; a.B += b.B;
}

/** The most roles a day tells apart: a token's role is free text, and a day is one stored value. */
export const DAY_ROLES = 64;

/** Add `b` to the day record `a`, its roles too (past DAY_ROLES, and a name an object can't hold, as "other"). */
export function addDay(a: DayRecord, b: DayRecord) {
  addCounts(a, b);
  for (const [name, c] of Object.entries(b.roles ?? {})) {
    const known = name !== "__proto__" && (Object.hasOwn(a.roles, name) || Object.keys(a.roles).length < DAY_ROLES);
    const role = known ? name : "other";
    if (!Object.hasOwn(a.roles, role)) a.roles[role] = zero();
    addCounts(a.roles[role], c);
  }
}

/** One request's counts, as a day record. */
export function oneCount(role: string | undefined, c: Partial<DayCounts>): DayRecord {
  const d = { ...zero(), ...c };
  return { ...d, roles: role ? { [role]: { ...d } } : {} };
}

/** The requests that don't reach a ledger, counted in memory until flush() hands them over. */
export class ReadCounts {
  private pending = new Map<string, { bucket: string; volume: string; days: Record<string, DayRecord> }>();

  constructor(private now: () => number, private hand: (bucket: string, volume: string, days: Record<string, DayRecord>) => Promise<void>) {}

  count(bucket: string, volume: string, role: string | undefined, cls: "A" | "B") {
    const id = `${bucket}/${volume}`;
    let p = this.pending.get(id);
    if (!p) this.pending.set(id, (p = { bucket, volume, days: {} }));
    addDay((p.days[utcDay(this.now())] ??= emptyDay()), oneCount(role, { [cls]: 1 }));
  }

  hasPending() { return this.pending.size > 0; }

  /** Hand everything over, one call per volume. (One that fails isn't sent again: it may have been counted.) */
  async flush(): Promise<void> {
    const batch = [...this.pending.values()];
    this.pending.clear();
    await Promise.all(batch.map((p) => this.hand(p.bucket, p.volume, p.days).catch(() => {})));
  }
}

/** Token buckets in memory (per process or Worker isolate: production would use a Durable Object or CF's limiter). */
export class RateLimiter {
  private b = new Map<string, { tokens: number; at: number }>();
  constructor(private now: () => number) {}
  /** Take one token from `key`'s bucket (`perSec` refill, `burst` capacity); false if empty. */
  take(key: string, perSec: number, burst: number): boolean {
    const t = this.now();
    let s = this.b.get(key);
    if (!s) {
      if (this.b.size > 50000) this.b.clear();
      this.b.set(key, (s = { tokens: burst, at: t }));
    }
    // (a clock that stepped back refills nothing, and takes nothing away)
    s.tokens = Math.min(burst, s.tokens + (Math.max(0, t - s.at) / 1000) * perSec);
    s.at = t;
    if (s.tokens < 1) return false;
    s.tokens -= 1;
    return true;
  }
}
