// The volume ledger as a Durable Object (ledger.ts's LedgerCore over the object's storage): one per (bucket, volume),
// named "<bucket>/<volume>". Calls arrive one at a time through the object's input gate, and each call's storage
// writes land together. While reservations are open, an alarm settles the old ones by looking at their keys in the
// bucket (reconcile), and is set again while any remain. The same alarm copies the volume's changed usage records to
// its bucket (copyUsage), at most once per COPY_MS; a copy that fails is tried again at the next.

import { DurableObject } from "cloudflare:workers";
import { GRACE_MS, LedgerCore, copyUsage, everUsed, type DayUsage, type KeyRec, type LedgerState, type LedgerStore, type Limits, type Look, type ReserveResult } from "./ledger.ts";
import { R2Backend, type R2Bucket } from "./backend-r2.ts";
import { bindingOf, placeProblem, readTable, type Jurisdiction } from "./jurisdiction.ts";
import { errorLine } from "./log.ts";
import { configProblem } from "./worker-config.ts";
import { COPY_MS, usageKey, type DayRecord } from "./usage.ts";


interface DoStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<boolean>;
  list<T>(o: { prefix: string; limit?: number; start?: string; end?: string }): Promise<Map<string, T>>;
  getAlarm(): Promise<number | null>;
  setAlarm(at: number): Promise<void>;
}

const bucketBinding = (env: Record<string, unknown>, name: string) =>
  env[bindingOf(name)] as R2Bucket | undefined;

type Claimed = "late" | "new" | "recorded";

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
      // (no key holds a control character, so "\u0001" after one is before any other key)
      list: (prefix, after, to) => st.list({ prefix, ...(after === undefined ? {} : { start: prefix + after + "\u0001" }), ...(to === undefined ? {} : { end: prefix + to + "\u0001" }) }),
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

  // (which volume this is, from a key of it: the alarm needs both names)
  private async name(bucket: string, key?: string) {
    if ((await this.storage.get<string>("bucket")) !== bucket) await this.storage.put("bucket", bucket);
    const volume = /^(?:lock\/)?vols\/([^/]+)\//.exec(key ?? "")?.[1];
    if (volume && (await this.storage.get<string>("volume")) !== volume) await this.storage.put("volume", volume);
  }

  private here = false;
  /**
   * The volume's bucket, if this object may still read and write it: the configuration serves, the table has the bucket in
   * this object's jurisdiction, and the bucket holds the volume's record (so the name wasn't bound to another R2 bucket).
   * Otherwise undefined, and the alarm's work waits. (A deploy restarts the object, so a yes is remembered.)
   */
  private async ownBucket(bucket: string | undefined): Promise<R2Bucket | undefined> {
    const b = bucket ? bucketBinding(this.env, bucket) : undefined;
    if (!bucket || !b || this.here) return b;
    let why: string | null;
    try {
      const volume = await this.storage.get<string>("volume"), mine = await this.storage.get<Jurisdiction>("jurisdiction"), t = readTable(this.env.BUCKET_JURISDICTIONS);
      why = configProblem({ ...this.env, LEDGER_TEST_GRACE_MS: undefined })
        ?? (typeof t === "string" || !volume || !mine || t.get(bucket) !== mine ? "the bucket isn't in the ledger's jurisdiction"
          : await placeProblem(new R2Backend(() => b), bucket, volume, mine));
    } catch (e) { why = errorLine(e); }
    if (why !== null) {
      console.error("sb-store: a volume's ledger waits: " + (why === "none" ? "its bucket holds no record of the volume" : why));
      return undefined;
    }
    this.here = true;
    // (the request that recorded the place may have been cut off before it said so)
    if ((await this.storage.get("claimed")) !== "recorded") await this.storage.put("claimed", "recorded");
    return b;
  }

  // The object has one alarm for two jobs: each keeps when it's due, and the alarm is set for the earlier.
  private async due(job: "settleAt" | "copyAt", at: number, move = false) {
    // (a job already due keeps its time, but its alarm is looked for all the same: one that kept failing is dropped)
    const was = move ? undefined : await this.storage.get<number>(job);
    if (was === undefined) await this.storage.put(job, at);
    else at = was;
    const cur = await this.storage.getAlarm();
    if (cur === null || cur > at) await this.storage.setAlarm(at);
  }
  private arm() { return this.due("settleAt", Date.now() + this.grace); }
  private changed() { return this.due("copyAt", Date.now() + Math.min(COPY_MS, this.grace)); }

  /**
   * This object is the volume's ledger, in jurisdiction `j`: said before the volume's place is recorded, and kept. "late"
   * if it had been used by then, as by a version that recorded no places, else "new"; "recorded" once the place is
   * (which says the jurisdiction too: a record written by hand comes with no claim before it). It's told both its names as
   * well: a ledger from before it kept its volume's may hold nothing but open writes, which its alarm couldn't settle.
   */
  async claim(j: Jurisdiction, recorded = false, bucket?: string, volume?: string): Promise<void> {
    if (bucket && volume) await this.name(bucket, `vols/${volume}/`);
    const known = (await this.storage.get("jurisdiction")) !== undefined;
    if (recorded ? (await this.storage.get("claimed")) !== "recorded" : !known) await this.storage.put("claimed", recorded ? "recorded" : everUsed(await this.core.state()) ? "late" : "new");
    if (!known) await this.storage.put("jurisdiction", j);
  }
  async state(): Promise<LedgerState & { claimed?: Claimed }> {
    const s = await this.core.state(), claimed = await this.storage.get<Claimed>("claimed");
    return claimed ? { ...s, claimed } : s;
  }
  epoch(): Promise<number> { return this.core.epoch(); }
  current(epoch: number): Promise<boolean> { return this.core.current(epoch); }
  key(key: string): Promise<KeyRec | null> { return this.core.key(key); }
  fence(): Promise<number> { return this.core.fence(); }
  setBudget(b: { q?: number | null; b?: number | null; l?: number | null; snapshot?: string | null }) { return this.core.setBudget(b); }
  async adopt(items: { key: string; etag: string; size: number }[], bucket: string): Promise<number> {
    await this.name(bucket, items[0]?.key);
    const n = await this.core.adopt(items);
    if (n) await this.changed();
    if ((await this.core.state()).checking > 0) await this.arm();
    return n;
  }
  async compare(o: { line: string; n: number; prefix: string; after?: string; items: { key: string; size: number }[]; last: boolean }): Promise<number | null> {
    const n = await this.core.compare(o);
    if (n) await this.arm();
    return n;
  }
  async abandon(id: number, refused = false): Promise<void> {
    await this.core.abandon(id, refused);
    if (refused) await this.changed();
  }
  async count(days: Record<string, DayRecord>, bucket: string, volume: string): Promise<void> {
    await this.name(bucket, `vols/${volume}/`);
    await this.core.count(days);
    await this.changed();
  }
  usage(day: string, old?: DayRecord | null): Promise<DayUsage | null> { return this.core.usage(day, old); }
  async deleted(key: string, id?: number, role?: string): Promise<number | null> {
    const n = await this.core.deleted(key, id, role);
    await this.changed();
    await this.arm();
    return n;
  }
  undelete(key: string, id: number): Promise<void> { return this.core.undelete(key, id); }
  async deleting(key: string, epoch: number, alone?: boolean, bucket?: string): Promise<false | "busy" | number> {
    // (a volume's first request may be a delete: the alarm needs its name all the same)
    if (bucket) await this.name(bucket, key);
    const id = await this.core.deleting(key, epoch, alone);
    if (typeof id === "number") await this.arm();
    return id;
  }
  async commit(o: { id: number; etag: string; size: number; h?: string; role?: string }, key?: string): Promise<void> {
    await this.core.commit(o, key);
    await this.changed();
    await this.arm();
  }

  async reserve(o: { bucket: string; key: string; bytes: number; epoch: number; limits: Limits; bindH?: string | null; pruning?: boolean; role?: string }): Promise<ReserveResult> {
    await this.name(o.bucket, o.key);
    const r = await this.core.reserve(o);
    if (r.ok) await this.arm();
    return r;
  }

  /** Settle what can be settled now (the alarm's work; also callable directly, `graceMs` for tests). */
  async reconcile(graceMs = this.grace): Promise<{ committed: number; released: number; checked: number; remaining: number }> {
    const bucket = await this.storage.get<string>("bucket"), b = await this.ownBucket(bucket);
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
    if (r.remaining > 0) await this.due("settleAt", Date.now() + Math.min(60_000, this.grace), true);
    if (r.committed + r.checked > 0) await this.changed();
    return r;
  }

  /** Copy the usage records that changed (the alarm's work): returns how many are left. */
  async copyUsage(): Promise<number> {
    // (a ledger from before it kept its volume's name: any key it knows has it)
    const bk = await this.storage.get<string>("bucket");
    if (bk && (await this.storage.get("volume")) === undefined) {
      for (const p of ["k:", "q:"]) { const [k] = (await this.storage.list({ prefix: p, limit: 1 })).keys(); if (k) await this.name(bk, k.slice(2)); }
    }
    const [bucket, volume] = [await this.storage.get<string>("bucket"), await this.storage.get<string>("volume")];
    // (into the volume's own bucket, so the copy stays in the bucket's jurisdiction)
    const b = await this.ownBucket(bucket);
    if (!bucket || !volume || !b) return (await this.core.uncopied()).length;
    return copyUsage(this.core, async (name) => {
      const o = await b.get(usageKey(bucket, volume, name));
      return o ? JSON.parse(await new Response(o.body).text()) : null;
    }, async (name, v) => { await b.put(usageKey(bucket, volume, name), JSON.stringify(v), { httpMetadata: { contentType: "application/json" } }); });
  }

  async alarm(): Promise<void> {
    const now = Date.now(), jobs = ["settleAt", "copyAt"] as const;
    // (an alarm set by a version that kept no due times was for settling)
    if ((await this.storage.get<number>("settleAt")) === undefined) {
      const s = await this.core.state();
      if (s.open + s.checking > 0) await this.storage.put("settleAt", now);
    }
    for (const job of jobs) {
      if (((await this.storage.get<number>(job)) ?? Infinity) > now) continue;
      // (due again soon, before it runs, so one that fails or is cut off isn't forgotten; cleared when nothing is left)
      await this.due(job, now + Math.min(COPY_MS, this.grace), true);
      if (job === "copyAt") await this.copyUsage();
      else await this.reconcile();
      const s = await this.core.state();
      if (job === "copyAt" ? (await this.core.uncopied()).length === 0 : s.open + s.checking === 0) await this.storage.delete(job);
    }
    for (const job of jobs) {
      const t = await this.storage.get<number>(job);
      if (t !== undefined) await this.due(job, t, true);
    }
  }
}
