// A volume's ledger: the one authority that admits writes to the volume and keeps its accounting exact. One per
// (bucket, volume): a Durable Object on Cloudflare (ledger-do.ts), or an in-process object with a file under Bun
// (ledger-disk.ts). Every call is serialized per volume.
//
// A write is reserved before its body is sent (reserve), and then committed with the stored object's size (commit), or
// abandoned when it surely didn't happen (a failed precondition, a body that wasn't what it declared). A reservation
// whose outcome is unknown (a dropped reply, a restart) stays open, its bytes still counted, until reconcile looks at
// the object after a grace period: there and changed, it's committed; absent, released; an error looking, nothing.
// So a write is counted exactly once, and admission never forgets bytes that may be on their way.
//
// Admission: the stored bytes, plus every open reservation, plus this one, must fit the volume's byte limit; likewise
// objects. A token minted before the volume's epoch (fence) is refused for every new write and delete.
//
// The ledger counts the objects it has seen written: an object stored before the ledger existed isn't in its records.

export interface LedgerState { epoch: number; bytes: number; objects: number; nextId: number; outstanding: number; open: number }
export interface Reservation { id: number; key: string; bytes: number; newObject: boolean; epoch: number; at: number }
export interface KeyRec { size: number; etag: string; h?: string }
export interface Limits { bytes: number; objects: number }

export type ReserveResult =
  | { ok: true; id: number }
  | { ok: false; why: "epoch" | "bytes" | "objects"; message: string };

/** A transactional key-value store for one ledger: a Durable Object's storage, or a file's contents in memory. */
export interface LedgerStore {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  list<T>(prefix: string): Promise<Map<string, T>>;
}

/** What reconcile learns of a key: the object's etag and size, null if there's none, "error" if it couldn't look. */
export type Look = { etag: string; size: number } | null | "error";

interface Meta { epoch: number; bytes: number; objects: number; nextId: number }
const META = "meta", R = "r:", K = "k:";

export class LedgerCore {
  constructor(private s: LedgerStore, private now: () => number = Date.now) {}

  private async meta(): Promise<Meta> {
    return (await this.s.get<Meta>(META)) ?? { epoch: 0, bytes: 0, objects: 0, nextId: 1 };
  }

  private async open(): Promise<Map<string, Reservation>> {
    return this.s.list<Reservation>(R);
  }

  async state(): Promise<LedgerState> {
    const m = await this.meta();
    let outstanding = 0, open = 0;
    for (const r of (await this.open()).values()) { outstanding += r.bytes; open++; }
    return { ...m, outstanding, open };
  }

  /** Whether a token of this epoch may still write or delete. */
  async current(epoch: number): Promise<boolean> {
    return epoch >= (await this.meta()).epoch;
  }

  async reserve(o: { key: string; bytes: number; epoch: number; limits: Limits }): Promise<ReserveResult> {
    const m = await this.meta();
    if (o.epoch < m.epoch) return { ok: false, why: "epoch", message: "the token predates the volume's current epoch; mint a new one" };
    const rs = await this.open();
    let outBytes = 0, outObjects = 0;
    const pendingKeys = new Set<string>();
    for (const r of rs.values()) {
      outBytes += r.bytes;
      // (an open reservation on a new key may become an object; two on one key become one at most)
      if (r.newObject && !pendingKeys.has(r.key)) { outObjects++; pendingKeys.add(r.key); }
    }
    const known = await this.s.get<KeyRec>(K + o.key);
    const newObject = !known;
    if (m.bytes + outBytes + o.bytes > o.limits.bytes) {
      return { ok: false, why: "bytes", message: `the volume's quota is ${o.limits.bytes} bytes; it stores ${m.bytes}, with ${outBytes} more on their way` };
    }
    if (newObject && !pendingKeys.has(o.key) && m.objects + outObjects + 1 > o.limits.objects) {
      return { ok: false, why: "objects", message: `the volume's quota is ${o.limits.objects} objects` };
    }
    const id = m.nextId;
    await this.s.put(R + id, { id, key: o.key, bytes: o.bytes, newObject, epoch: o.epoch, at: this.now() } satisfies Reservation);
    await this.s.put(META, { ...m, nextId: id + 1 });
    return { ok: true, id };
  }

  /** The write landed: count the stored object. Once per reservation; a second call (or after reconcile) is a no-op. */
  async commit(o: { id: number; etag: string; size: number; h?: string }): Promise<void> {
    const r = await this.s.get<Reservation>(R + o.id);
    if (!r) return;
    await this.record(r.key, o.etag, o.size, o.h);
    await this.s.delete(R + o.id);
  }

  /** The write surely didn't happen: release its reservation. */
  async abandon(id: number): Promise<void> {
    await this.s.delete(R + id);
  }

  /** The key was deleted from the store: uncount it. Twice, or for a key it never saw, is a no-op. */
  async deleted(key: string): Promise<number | null> {
    const k = await this.s.get<KeyRec>(K + key);
    if (!k) return null;
    const m = await this.meta();
    await this.s.delete(K + key);
    await this.s.put(META, { ...m, bytes: Math.max(0, m.bytes - k.size), objects: Math.max(0, m.objects - 1) });
    return k.size;
  }

  /** The key's record: its size, etag and the writer's host claim, if the ledger saw it written. */
  async key(key: string): Promise<KeyRec | null> {
    return (await this.s.get<KeyRec>(K + key)) ?? null;
  }

  /** A new epoch: every token minted before it is refused for new writes from now on. Returns the new epoch. */
  async fence(): Promise<number> {
    const m = await this.meta();
    await this.s.put(META, { ...m, epoch: m.epoch + 1 });
    return m.epoch + 1;
  }

  /**
   * Settle reservations older than `graceMs` by looking at their keys: an object there whose etag differs from the
   * ledger's record is committed (once: a second open reservation on the key then sees the record match and is
   * released); no object, released; an error looking, left open. Returns how many were settled, and whether any remain.
   */
  async reconcile(look: (key: string) => Promise<Look>, graceMs: number): Promise<{ committed: number; released: number; remaining: number }> {
    let committed = 0, released = 0, remaining = 0;
    const rs = [...(await this.open()).values()].sort((a, b) => a.id - b.id);
    for (const r of rs) {
      if (this.now() - r.at < graceMs) { remaining++; continue; }
      const l = await look(r.key);
      if (l === "error") { remaining++; continue; }
      // (read again after the look: a commit may have settled it meanwhile)
      if (!(await this.s.get<Reservation>(R + r.id))) continue;
      const rec = await this.s.get<KeyRec>(K + r.key);
      if (l && (!rec || rec.etag !== l.etag)) {
        await this.record(r.key, l.etag, l.size, rec?.h);
        committed++;
      } else released++;
      await this.s.delete(R + r.id);
    }
    return { committed, released, remaining };
  }

  private async record(key: string, etag: string, size: number, h?: string) {
    const m = await this.meta();
    const prev = await this.s.get<KeyRec>(K + key);
    await this.s.put(K + key, { size, etag, ...(h ?? prev?.h ? { h: h ?? prev?.h } : {}) } satisfies KeyRec);
    await this.s.put(META, { ...m, bytes: Math.max(0, m.bytes - (prev?.size ?? 0) + size), objects: m.objects + (prev ? 0 : 1) });
  }
}

/** An in-memory LedgerStore (tests, and under the file store). */
export class MemStore implements LedgerStore {
  constructor(public data: Record<string, unknown> = {}) {}
  async get<T>(k: string) { return structuredClone(this.data[k]) as T | undefined; }
  async put(k: string, v: unknown) { this.data[k] = structuredClone(v); }
  async delete(k: string) { delete this.data[k]; }
  async list<T>(prefix: string) {
    const m = new Map<string, T>();
    for (const [k, v] of Object.entries(this.data)) if (k.startsWith(prefix)) m.set(k, structuredClone(v) as T);
    return m;
  }
}

/** What the handler calls: one volume's ledger (a Durable Object stub, or the in-process one). */
export interface Ledger {
  state(): Promise<LedgerState>;
  current(epoch: number): Promise<boolean>;
  reserve(o: { key: string; bytes: number; epoch: number; limits: Limits }): Promise<ReserveResult>;
  commit(o: { id: number; etag: string; size: number; h?: string }): Promise<void>;
  abandon(id: number): Promise<void>;
  deleted(key: string): Promise<number | null>;
  key(key: string): Promise<KeyRec | null>;
  fence(): Promise<number>;
}
