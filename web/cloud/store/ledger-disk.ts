// Volume ledgers under Bun (ledger.ts's LedgerCore), in one SQLite database: <root>/ledger.sqlite (WAL, synchronous
// FULL), or in memory with no root (tests). Each call runs alone, in its own transaction: a call that fails changes
// nothing. One server per data directory, as for the disk backend.

import { Database } from "bun:sqlite";
import { closeSync, fsyncSync, mkdirSync, openSync } from "node:fs";
import { dirname, join } from "node:path";
import { GRACE_MS, LedgerCore, copyUsage, type Ledger, type LedgerStore, type Look } from "./ledger.ts";
import type { DayRecord, Totals } from "./usage.ts";

const NAME = /^[A-Za-z0-9._-]{1,64}$/;

export class FileLedgers {
  private db: Database;
  private chain: Promise<unknown> = Promise.resolve();

  /** `open`: how its database is opened (a server that opens all of its own through one place); `sync`: how its folder is
   *  made durable once it has its log, before there is any data (the undo journal of the switch to it, back after a power
   *  cut, would take the database back to nothing) */
  constructor(root: string | null, private now: () => number = Date.now, private graceMs = GRACE_MS, open = (file: string) => new Database(file, { create: true }), sync = (file: string) => { const fd = openSync(dirname(file), "r"); try { fsyncSync(fd); } finally { closeSync(fd); } }) {
    if (root) mkdirSync(root, { recursive: true, mode: 0o700 });
    this.db = open(root ? join(root, "ledger.sqlite") : ":memory:");
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
    if (root) sync(join(root, "ledger.sqlite"));
    this.db.exec("CREATE TABLE IF NOT EXISTS kv (vol TEXT NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, PRIMARY KEY (vol, k)) WITHOUT ROWID");
  }

  private store(vol: string): LedgerStore {
    const db = this.db;
    const get = db.query<{ v: string }, [string, string]>("SELECT v FROM kv WHERE vol = ? AND k = ?");
    const put = db.query("INSERT INTO kv (vol, k, v) VALUES (?, ?, ?) ON CONFLICT (vol, k) DO UPDATE SET v = excluded.v");
    const del = db.query("DELETE FROM kv WHERE vol = ? AND k = ?");
    const list = db.query<{ k: string; v: string }, [string, string, string]>("SELECT k, v FROM kv WHERE vol = ? AND k >= ? AND k < ? ORDER BY k");
    return {
      async get<T>(k: string) { const r = get.get(vol, k); return r ? (JSON.parse(r.v) as T) : undefined; },
      async put(k: string, v: unknown) { put.run(vol, k, JSON.stringify(v)); },
      async delete(k: string) { del.run(vol, k); },
      async list<T>(prefix: string, after?: string, to?: string) {
        const m = new Map<string, T>();
        // (no key holds a control character, so "\u0001" after one is before any other key)
        for (const r of list.all(vol, after === undefined ? prefix : prefix + after + "\u0001", to === undefined ? prefix + "￿" : prefix + to + "\u0001")) m.set(r.k, JSON.parse(r.v) as T);
        return m;
      },
    };
  }

  /** Run `f` on the volume's ledger after every earlier call, in one transaction. */
  private run<T>(bucket: string, volume: string, f: (c: LedgerCore) => Promise<T>): Promise<T> {
    if (!NAME.test(bucket) || !NAME.test(volume) || bucket.startsWith(".") || volume.startsWith(".")) return Promise.reject(new Error("bad ledger name"));
    const p = this.chain.then(async () => {
      this.db.exec("BEGIN IMMEDIATE");
      try {
        const r = await f(new LedgerCore(this.store(`${bucket}/${volume}`), this.now, this.graceMs));
        this.db.exec("COMMIT");
        return r;
      } catch (e) {
        this.db.exec("ROLLBACK");
        throw e;
      }
    });
    this.chain = p.catch(() => {});
    return p;
  }

  for(bucket: string, volume: string): Ledger {
    return {
      state: () => this.run(bucket, volume, (c) => c.state()),
      epoch: () => this.run(bucket, volume, (c) => c.epoch()),
      current: (epoch) => this.run(bucket, volume, (c) => c.current(epoch)),
      reserve: (o) => this.run(bucket, volume, (c) => c.reserve(o)),
      setBudget: (b) => this.run(bucket, volume, (c) => c.setBudget(b)),
      adopt: (items) => this.run(bucket, volume, (c) => c.adopt(items)),
      compare: (o) => this.run(bucket, volume, (c) => c.compare(o)),
      commit: (o, key) => this.run(bucket, volume, (c) => c.commit(o, key)),
      abandon: (id, refused) => this.run(bucket, volume, (c) => c.abandon(id, refused)),
      deleting: (key, epoch, alone) => this.run(bucket, volume, (c) => c.deleting(key, epoch, alone)),
      undelete: (key, id) => this.run(bucket, volume, (c) => c.undelete(key, id)),
      deleted: (key, id, role) => this.run(bucket, volume, (c) => c.deleted(key, id, role)),
      count: (days) => this.run(bucket, volume, (c) => c.count(days)),
      usage: (day, old) => this.run(bucket, volume, (c) => c.usage(day, old)),
      key: (key) => this.run(bucket, volume, (c) => c.key(key)),
      fence: () => this.run(bucket, volume, (c) => c.fence()),
    };
  }

  /** Settle every volume with open reservations or keys to check (after a restart too: the database knows them). */
  async reconcileAll(look: (bucket: string, key: string) => Promise<Look>): Promise<void> {
    const vols = this.db.query<{ vol: string }, []>("SELECT DISTINCT vol FROM kv WHERE (k >= 'c:' AND k < 'c;') OR (k >= 'r:' AND k < 'r;') OR (k >= 'd:' AND k < 'd;')").all();
    for (const { vol } of vols) {
      const [bucket, volume] = vol.split("/");
      await this.run(bucket, volume, (c) => c.reconcile((k) => look(bucket, k))).catch(() => {});
    }
  }

  /** Copy out the usage records that changed, of every volume (serve.ts, every minute and on its way out). */
  async copyUsageAll(read: (bucket: string, volume: string, name: string) => Promise<DayRecord | null>, write: (bucket: string, volume: string, name: string, v: DayRecord | Totals) => Promise<void>): Promise<void> {
    const vols = this.db.query<{ vol: string }, []>("SELECT DISTINCT vol FROM kv WHERE k >= 'w:' AND k < 'w;'").all();
    for (const { vol } of vols) {
      const [b, v] = vol.split("/");
      await copyUsage({
        uncopied: () => this.run(b, v, (c) => c.uncopied()),
        usage: (day, old) => this.run(b, v, (c) => c.usage(day, old)),
        usageRecord: (name) => this.run(b, v, (c) => c.usageRecord(name)),
        copied: (name, x) => this.run(b, v, (c) => c.copied(name, x)),
      }, (name) => read(b, v, name), (name, x) => write(b, v, name, x));
    }
  }

  close() { this.db.close(); }
}
