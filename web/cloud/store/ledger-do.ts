// The volume ledger as a Durable Object (ledger.ts's LedgerCore over the object's storage): one per (bucket, volume),
// named "<bucket>/<volume>". Calls arrive one at a time through the object's input gate, and each call's storage
// writes land together. While reservations are open, an alarm settles the old ones by looking at their keys in the
// bucket (reconcile), and is set again while any remain.

import { DurableObject } from "cloudflare:workers";
import { LedgerCore, type KeyRec, type LedgerState, type LedgerStore, type Limits, type Look, type ReserveResult } from "./ledger.ts";
import type { R2Bucket } from "./backend-r2.ts";

/** How long a reservation's outcome may stay unknown before reconcile looks: past any request's life. */
export const RECONCILE_GRACE_MS = 10 * 60_000;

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
    this.core = new LedgerCore(store);
  }

  private async name(bucket: string) {
    if ((await this.storage.get<string>("bucket")) !== bucket) await this.storage.put("bucket", bucket);
  }

  private async arm() {
    if ((await this.storage.getAlarm()) === null) await this.storage.setAlarm(Date.now() + RECONCILE_GRACE_MS);
  }

  state(): Promise<LedgerState> { return this.core.state(); }
  current(epoch: number): Promise<boolean> { return this.core.current(epoch); }
  key(key: string): Promise<KeyRec | null> { return this.core.key(key); }
  fence(): Promise<number> { return this.core.fence(); }
  abandon(id: number): Promise<void> { return this.core.abandon(id); }
  deleted(key: string): Promise<number | null> { return this.core.deleted(key); }
  commit(o: { id: number; etag: string; size: number; h?: string }): Promise<void> { return this.core.commit(o); }

  async reserve(o: { bucket: string; key: string; bytes: number; epoch: number; limits: Limits }): Promise<ReserveResult> {
    await this.name(o.bucket);
    const r = await this.core.reserve(o);
    if (r.ok) await this.arm();
    return r;
  }

  /** Settle open reservations older than `graceMs` now (the alarm's work; also callable directly). */
  async reconcile(graceMs = RECONCILE_GRACE_MS): Promise<{ committed: number; released: number; remaining: number }> {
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
    const r = await this.core.reconcile(look, graceMs);
    if (r.remaining > 0) await this.storage.setAlarm(Date.now() + RECONCILE_GRACE_MS);
    return r;
  }

  async alarm(): Promise<void> {
    await this.reconcile();
  }
}
