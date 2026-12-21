// Volume ledgers under Bun (ledger.ts's LedgerCore): one per (bucket, volume), each call serialized in this process,
// its state kept in <root>/ledger/<bucket>/<volume>.json, written whole (a temporary file, synced, then renamed) before
// the call answers. One server per data directory, as for the disk backend. Without a root, in memory only (tests).

import { mkdir, open, readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { LedgerCore, MemStore, type Ledger, type Look } from "./ledger.ts";

const NAME = /^[A-Za-z0-9._-]{1,64}$/;

export class FileLedgers {
  private ledgers = new Map<string, { core: LedgerCore; store: MemStore; chain: Promise<unknown>; loaded: Promise<void> }>();

  constructor(private root: string | null, private now: () => number = Date.now) {}

  private path(bucket: string, volume: string) {
    return join(this.root!, "ledger", bucket, volume + ".json");
  }

  private entry(bucket: string, volume: string) {
    if (!NAME.test(bucket) || !NAME.test(volume) || bucket.startsWith(".") || volume.startsWith(".")) throw new Error("bad ledger name");
    const id = `${bucket}/${volume}`;
    let e = this.ledgers.get(id);
    if (!e) {
      const store = new MemStore();
      const loaded = this.root
        ? readFile(this.path(bucket, volume), "utf8").then((t) => { store.data = JSON.parse(t); }, (err) => { if (err?.code !== "ENOENT") throw err; })
        : Promise.resolve();
      e = { core: new LedgerCore(store, this.now), store, chain: Promise.resolve(), loaded };
      this.ledgers.set(id, e);
    }
    return e;
  }

  private async save(bucket: string, volume: string, store: MemStore) {
    if (!this.root) return;
    const final = this.path(bucket, volume);
    await mkdir(join(final, ".."), { recursive: true });
    const tmp = final + "." + randomBytes(6).toString("hex") + ".tmp";
    const fh = await open(tmp, "wx", 0o600);
    try {
      await fh.writeFile(JSON.stringify(store.data));
      await fh.sync();
    } finally {
      await fh.close();
    }
    await rename(tmp, final);
    const dir = await open(join(final, ".."), "r");
    try { await dir.sync(); } finally { await dir.close(); }
  }

  /** Run `f` on the volume's ledger, after every earlier call on it, and save before answering. */
  private run<T>(bucket: string, volume: string, f: (c: LedgerCore) => Promise<T>, mutates = true): Promise<T> {
    const e = this.entry(bucket, volume);
    const p = e.chain.then(async () => {
      await e.loaded;
      const snapshot = structuredClone(e.store.data);
      try {
        const r = await f(e.core);
        if (mutates) await this.save(bucket, volume, e.store);
        return r;
      } catch (err) {
        // (a call that failed, or whose state couldn't be saved, changes nothing)
        e.store.data = snapshot;
        throw err;
      }
    });
    e.chain = p.catch(() => {});
    return p;
  }

  for(bucket: string, volume: string): Ledger {
    return {
      state: () => this.run(bucket, volume, (c) => c.state(), false),
      current: (epoch) => this.run(bucket, volume, (c) => c.current(epoch), false),
      reserve: (o) => this.run(bucket, volume, (c) => c.reserve(o)),
      commit: (o) => this.run(bucket, volume, (c) => c.commit(o)),
      abandon: (id) => this.run(bucket, volume, (c) => c.abandon(id)),
      deleted: (key) => this.run(bucket, volume, (c) => c.deleted(key)),
      key: (key) => this.run(bucket, volume, (c) => c.key(key), false),
      fence: () => this.run(bucket, volume, (c) => c.fence()),
    };
  }

  /** Settle old open reservations on every ledger this process has open. */
  async reconcileAll(look: (bucket: string, key: string) => Promise<Look>, graceMs: number): Promise<void> {
    for (const id of this.ledgers.keys()) {
      const [bucket, volume] = id.split("/");
      await this.run(bucket, volume, (c) => c.reconcile((k) => look(bucket, k), graceMs)).catch(() => {});
    }
  }
}
