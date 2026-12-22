// sb-store's metering, quotas and rate limits.
//
// Usage is kept in the store's own objects, under `_sb/` in the meta bucket (no token's prefix can reach it):
//   _sb/usage/<bucket>/<volume>/total.json      {bytes, objects}: what the volume stores now (the quota's measure)
//   _sb/usage/<bucket>/<volume>/<YYYY-MM-DD>.json {bytesAdded, bytesRemoved, A, B, roles: {role: {...}}} per UTC day
// Class A: writes, deletes and lists; class B: reads and heads (R2's billing classes).
// Counts accumulate in memory and are merged in by compare-and-swap (so several processes or Worker isolates add up),
// after each write and at least every few seconds. A quota is checked against the last total read plus what this
// process hasn't flushed yet: concurrent writers elsewhere may overshoot it a little, until the per-volume ledger replaces this count.

import type { Backend } from "./backend.ts";
import { errorLine } from "./log.ts";

export interface DayCounts { bytesAdded: number; bytesRemoved: number; A: number; B: number }
export interface DayRecord extends DayCounts { roles: Record<string, DayCounts> }
export interface Totals { bytes: number; objects: number }

const zero = (): DayCounts => ({ bytesAdded: 0, bytesRemoved: 0, A: 0, B: 0 });
export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

interface Pending { bucket: string; volume: string; total: Totals; days: Map<string, DayRecord> }

export class Usage {
  private pending = new Map<string, Pending>();
  private totals = new Map<string, { t: Totals; at: number }>();
  private inflight = new Map<string, Totals>();
  private flushing: Promise<void> | null = null;
  private again = false;

  constructor(private be: Backend, private metaBucket: string, private now: () => number) {}

  private id(bucket: string, volume: string) { return `${bucket}/${volume}`; }
  private key(bucket: string, volume: string, name: string) { return `_sb/usage/${bucket}/${volume}/${name}.json`; }

  private pend(bucket: string, volume: string): Pending {
    const id = this.id(bucket, volume);
    let p = this.pending.get(id);
    if (!p) this.pending.set(id, (p = { bucket, volume, total: { bytes: 0, objects: 0 }, days: new Map() }));
    return p;
  }

  /** Count a request (and, for writes, the bytes and objects it added or removed). */
  count(bucket: string, volume: string, role: string | undefined, cls: "A" | "B", d: { added?: number; removed?: number; objects?: number } = {}) {
    const p = this.pend(bucket, volume);
    const day = utcDay(this.now());
    let r = p.days.get(day);
    if (!r) p.days.set(day, (r = { ...zero(), roles: {} }));
    const targets = [r as DayCounts];
    if (role) targets.push((r.roles[role] ??= zero()));
    for (const t of targets) {
      t[cls]++;
      t.bytesAdded += d.added ?? 0;
      t.bytesRemoved += d.removed ?? 0;
    }
    p.total.bytes += (d.added ?? 0) - (d.removed ?? 0);
    p.total.objects += d.objects ?? 0;
  }

  /** What the volume stores now, as far as this process knows (the last total read, plus its own unflushed counts). */
  async stored(bucket: string, volume: string): Promise<Totals> {
    const id = this.id(bucket, volume);
    let c = this.totals.get(id);
    if (!c || this.now() - c.at > 5000) {
      c = { t: (await this.read<Totals>(this.key(bucket, volume, "total")))?.v ?? { bytes: 0, objects: 0 }, at: this.now() };
      this.totals.set(id, c);
    }
    // (plus what this process counted and hasn't written yet: pending, and what a flush is writing now)
    const p = this.pending.get(id)?.total, f = this.inflight.get(id);
    return { bytes: Math.max(0, c.t.bytes + (p?.bytes ?? 0) + (f?.bytes ?? 0)), objects: Math.max(0, c.t.objects + (p?.objects ?? 0) + (f?.objects ?? 0)) };
  }

  async day(bucket: string, volume: string, day: string): Promise<DayRecord> {
    await this.flush();
    return (await this.read<DayRecord>(this.key(bucket, volume, day)))?.v ?? { ...zero(), roles: {} };
  }

  /** Merge everything pending into the stored records (one flush at a time; a call during one runs another after). */
  flush(): Promise<void> {
    if (this.flushing) { this.again = true; return this.flushing; }
    if (this.pending.size === 0) return Promise.resolve();
    // (the promise is set before it runs, and cleared only if it is still this one: a flush with nothing to await
    //  would otherwise clear `flushing` before it was set, and every later flush would wait on a finished promise)
    const run = (async () => {
      do {
        this.again = false;
        const batch = [...this.pending.values()];
        this.pending.clear();
        for (const p of batch) {
          const id = this.id(p.bucket, p.volume);
          this.inflight.set(id, p.total);
          let totalDone = false;
          const daysDone = new Set<string>();
          try {
            await this.merge<Totals>(this.key(p.bucket, p.volume, "total"), { bytes: 0, objects: 0 }, (t) => {
              // (never below zero: a count that drifted, e.g. two deletes of one key both counted, can't make room)
              t.bytes = Math.max(0, t.bytes + p.total.bytes); t.objects = Math.max(0, t.objects + p.total.objects);
            }, (t) => { this.totals.set(id, { t, at: this.now() }); this.inflight.delete(id); });
            totalDone = true;
            for (const [day, r] of p.days) {
              await this.merge<DayRecord>(this.key(p.bucket, p.volume, day), { ...zero(), roles: {} }, (cur) => {
                addCounts(cur, r);
                for (const [role, c] of Object.entries(r.roles)) addCounts((cur.roles[role] ??= zero()), c);
              });
              daysDone.add(day);
            }
          } catch (e) {
            // (not lost, and never counted twice: only the records not yet merged go back into pending)
            this.inflight.delete(id);
            const q = this.pend(p.bucket, p.volume);
            if (!totalDone) { q.total.bytes += p.total.bytes; q.total.objects += p.total.objects; }
            for (const [day, r] of p.days) {
              if (daysDone.has(day)) continue;
              const cur = q.days.get(day) ?? { ...zero(), roles: {} };
              addCounts(cur, r);
              for (const [role, c] of Object.entries(r.roles)) addCounts((cur.roles[role] ??= zero()), c);
              q.days.set(day, cur);
            }
            console.error("sb-store: usage flush failed: " + errorLine(e));
          }
        }
      } while (this.again);
    })();
    this.flushing = run;
    run.finally(() => { if (this.flushing === run) this.flushing = null; }).catch(() => {});
    return run;
  }

  hasPending() { return this.pending.size > 0; }

  private async read<T>(key: string): Promise<{ v: T; etag: string } | null> {
    const g = await this.be.get(this.metaBucket, key);
    if (!g || !g.body) return null;
    return { v: JSON.parse(await new Response(g.body).text()), etag: g.etag };
  }

  private async merge<T>(key: string, init: T, f: (cur: T) => void, done?: (cur: T) => void) {
    for (let i = 0; i < 20; i++) {
      const cur = await this.read<T>(key);
      const v = cur ? cur.v : structuredClone(init);
      f(v);
      const body = new TextEncoder().encode(JSON.stringify(v));
      const r = await this.be.put(this.metaBucket, key, body, { size: body.length, contentType: "application/json", ...(cur ? { ifMatch: cur.etag } : { ifNoneMatch: true }) });
      if (r.ok) { done?.(v); return; }
    }
    throw new Error(`${key}: kept changing`);
  }
}

function addCounts(a: DayCounts, b: DayCounts) {
  a.bytesAdded += b.bytesAdded; a.bytesRemoved += b.bytesRemoved; a.A += b.A; a.B += b.B;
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
