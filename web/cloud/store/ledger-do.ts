// The volume ledger as a Durable Object (ledger.ts's LedgerCore over the object's storage): one per (bucket, volume),
// named "<bucket>/<volume>". Calls arrive one at a time through the object's input gate, and each call's storage
// writes land together. While reservations are open, an alarm settles the old ones by looking at their keys in the
// bucket (reconcile), and is set again while any remain.

import { DurableObject } from "cloudflare:workers";
import { GRACE_MS, LedgerCore, type KeyRec, type LedgerState, type LedgerStore, type Limits, type Look, type ReserveResult } from "./ledger.ts";
import type { R2Bucket } from "./backend-r2.ts";


interface DoStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<boolean>;
  list<T>(o: { prefix: string }): Promise<Map<string, T>>;
  getAlarm(): Promise<number | null>;
  setAlarm(at: number): Promise<void>;
}

const bucketBinding = (env: Record<string, unknown>, name: string) =>
  (name === "sb" ? env.BUCKET : env[`R2_${name.toUpperCase().replace(/[-.]/g, "_")}`]) as R2Bucket | undefined;

export class VolumeLedger extends DurableObject<Record<string, unknown>> {
  private core: LedgerCore;
  private store: LedgerStore;
  private storage: DoStorage;

  constructor(ctx: { storage: unknown }, env: Record<string, unknown>) {
    super(ctx as never, env);
    this.storage = ctx.storage as DoStorage;
    const st = this.storage;
    const store: LedgerStore = {
      get: (k) => st.get(k),
      put: (k, v) => st.put(k, v),
      delete: async (k) => { await st.delete(k); },
      list: (prefix) => st.list({ prefix }),
    };
    this.store = store;
    // (LEDGER_TEST_GRACE_MS: tests only, to see the alarm work in seconds; never set on a deployed Worker)
    const g = Number(env.LEDGER_TEST_GRACE_MS);
    this.grace = Number.isFinite(g) && g > 0 ? g : GRACE_MS;
    this.core = new LedgerCore(store, Date.now, this.grace);
  }

  private grace: number;

  /** When the alarm is set to run, or null (tests). */
  alarmAt(): Promise<number | null> { return this.storage.getAlarm(); }

  private async name(bucket: string) {
    if ((await this.storage.get<string>("bucket")) !== bucket) await this.storage.put("bucket", bucket);
  }

  private async arm() {
    if ((await this.storage.getAlarm()) === null) await this.storage.setAlarm(Date.now() + this.grace);
  }

  state(): Promise<LedgerState> { return this.core.state(); }
  epoch(): Promise<number> { return this.core.epoch(); }
  current(epoch: number): Promise<boolean> { return this.core.current(epoch); }
  key(key: string): Promise<KeyRec | null> { return this.core.key(key); }
  fence(): Promise<number> { return this.core.fence(); }
  setBudget(b: { q?: number | null; b?: number | null; l?: number | null; snapshot?: string | null }) { return this.core.setBudget(b); }
  async adopt(items: { key: string; etag: string; size: number }[], bucket: string): Promise<number> {
    await this.name(bucket);
    const n = await this.core.adopt(items);
    if ((await this.core.state()).checking > 0) await this.arm();
    return n;
  }
  abandon(id: number): Promise<void> { return this.core.abandon(id); }
  deleted(key: string): Promise<number | null> { return this.core.deleted(key); }
  // R2 lacks conditional delete. Keep new reservations outside the final
  // HEAD/delete pair, and refuse to race a previously admitted upload.
  async prune(bucket: string, key: string, epoch: number, cutoff: number) {
    return this.ctx.blockConcurrencyWhile(async (): Promise<number | null | "young" | "busy" | "epoch"> => {
      if (!(await this.core.current(epoch))) return "epoch";
      if (await this.core.writing(key)) return "busy";
      const b = bucketBinding(this.env, bucket);
      if (!b) throw new Error("storage unavailable");
      const h = await b.head(key);
      if (h && h.uploaded.getTime() > cutoff) return "young";
      await this.name(bucket);
      await this.deleting(key, epoch);
      if (h) await b.delete(key);
      await this.core.deleted(key);
      return h?.size ?? null;
    });
  }
  async deleting(key: string, epoch: number): Promise<boolean> {
    const ok = await this.core.deleting(key, epoch);
    if (ok) await this.arm();
    return ok;
  }
  async commit(o: { id: number; etag: string; size: number; h?: string }, key?: string): Promise<void> {
    await this.core.commit(o, key);
    if ((await this.core.state()).checking > 0) await this.arm();
  }

  async reserve(o: { bucket: string; key: string; bytes: number; epoch: number; limits: Limits; bindH?: string | null; pruning?: boolean }): Promise<ReserveResult> {
    await this.name(o.bucket);
    const r = await this.core.reserve(o);
    if (r.ok) await this.arm();
    return r;
  }

  /** Settle what can be settled now (the alarm's work; also callable directly, `graceMs` for tests). */
  async reconcile(graceMs = this.grace): Promise<{ committed: number; released: number; checked: number; remaining: number }> {
    const bucket = await this.storage.get<string>("bucket");
    const b = bucket ? bucketBinding(this.env, bucket) : undefined;
    const look = async (key: string): Promise<Look> => {
      if (!b) return "error";
      try {
        const h = await b.head(key);
        return h ? { etag: h.etag, size: h.size } : null;
      } catch {
        return "error";
      }
    };
    const core = graceMs === this.grace ? this.core : new LedgerCore(this.store, Date.now, graceMs);
    const r = await core.reconcile(look);
    if (r.remaining > 0) await this.storage.setAlarm(Date.now() + Math.min(60_000, this.grace));
    return r;
  }

  async alarm(): Promise<void> {
    await this.reconcile();
  }
}
