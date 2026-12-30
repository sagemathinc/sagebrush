// The index files of a volume, kept in this browser as they are in Cloud (sealed), so that a page opened again asks Cloud
// only for those that are new. Each is what its name says (its SHA-256), which whoever reads it here checks. Nothing depends
// on them: what isn't here, can't be read or doesn't come in time is asked of Cloud, as before; and they make room when the
// browser has little.
import type { Bytes } from "./cloud-core";

const NAME = "sagebrush-my-files-index";
export const INDEX_STORE = {
  /** no longer than this is waited for one of them, or for their end (ms) */
  wait: 3000,
  /** the room is looked at again after so long (ms) */
  look: 60_000,
  /** with less than this free in the browser's storage none is kept (bytes) */
  free: 256 << 20,
  /** those of a volume that no page has opened for so long go (ms) */
  unused: 30 * 864e5,
};

export interface IndexKeep {
  /** the bytes kept under `id`, not looked at; null: none */
  get(id: string): Promise<Bytes | null>;
  put(id: string, bytes: Bytes): void;
  /** HEAD names these: any other goes */
  only(ids: string[]): void;
}

const asked = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
/** `p`, or a failure once INDEX_STORE.wait is over */
const inTime = <T>(p: Promise<T>): Promise<T> => {
  let late: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<never>((_, no) => { late = setTimeout(() => no(new Error("it didn't answer")), INDEX_STORE.wait); })]).finally(() => clearTimeout(late));
};
const rows = (vid: string) => IDBKeyRange.bound([vid], [vid, []]);

export class IndexStore implements IndexKeep {
  private db: Promise<IDBDatabase> | null = null;
  /** no more of it in this page */
  private off = false;
  private last: Promise<void> = Promise.resolve();
  private named: string | null = null;
  private looked = -Infinity;

  constructor(readonly vid: string, private readonly idb: IDBFactory = indexedDB, private readonly estimate: () => Promise<{ quota?: number; usage?: number }> = async () => (await navigator.storage?.estimate?.()) ?? {}, private readonly now: () => number = Date.now) {}

  private open(): Promise<IDBDatabase> {
    return (this.db ??= new Promise<IDBDatabase>((ok, no) => {
      const r = this.idb.open(NAME, 1);
      const late = setTimeout(() => no(new Error("it didn't open")), INDEX_STORE.wait);
      r.onupgradeneeded = () => { for (const s of ["parts", "used"]) r.result.createObjectStore(s); };
      r.onerror = () => no(r.error);
      r.onsuccess = () => {
        clearTimeout(late);
        r.result.onversionchange = () => r.result.close();
        r.result.onclose = () => { this.db = null; };
        ok(r.result);
      };
    }).catch((e) => {
      this.db = null; // (tried anew the next time)
      throw e;
    }));
  }
  private async tx(f: (parts: IDBObjectStore, used: IDBObjectStore) => Promise<void>): Promise<void> {
    const t = (await this.open()).transaction(["parts", "used"], "readwrite");
    const end = new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onabort = () => no(t.error ?? new Error("not kept")); });
    end.catch(() => {});
    await f(t.objectStore("parts"), t.objectStore("used")).catch(async (e) => { try { t.abort(); } catch {} await end; throw e; });
    await end;
  }
  /** One after another, and never waited for. One that fails ends it for this page: what is here goes, for the room. */
  private then(f: () => Promise<void>) {
    this.last = this.last.then(async () => {
      if (this.off) return;
      try {
        if (await inTime(this.room())) await inTime(f());
        else { this.off = true; await inTime(this.clear()); }
      } catch (e) {
        this.off = true;
        console.warn("my files: the index isn't kept in this browser:", e);
        await inTime(this.clear()).catch(() => {});
      }
    });
  }
  /** Whether there is room for them: the person's files come first. Looked at once a minute at most. */
  private async room(): Promise<boolean> {
    const now = this.now();
    if (now - this.looked < INDEX_STORE.look) return true;
    const e = await this.estimate();
    this.looked = now;
    return e.quota === undefined || e.quota - (e.usage ?? 0) >= INDEX_STORE.free;
  }

  async get(id: string): Promise<Bytes | null> {
    if (this.off) return null;
    const read = async () => {
      const got: unknown = await asked((await this.open()).transaction("parts").objectStore("parts").get([this.vid, id]));
      return got instanceof Uint8Array ? got : null;
    };
    try {
      return await inTime(read());
    } catch (e) {
      this.off = true; // (each of a thousand would wait as long)
      console.warn("my files: the index kept in this browser can't be read:", e);
      return null;
    }
  }
  put(id: string, bytes: Bytes) {
    if (this.named === "") this.named = null; // (`only` none, said before, is to be done anew)
    // (with the time this volume was used: it is what says when they go)
    this.then(() => this.tx(async (parts, used) => { parts.put(bytes, [this.vid, id]); await asked(used.put(this.now(), this.vid)); }));
  }
  only(ids: string[]) {
    if (this.now() - this.looked >= INDEX_STORE.look) this.then(async () => {}); // (the room, also when nothing is new)
    const named = ids.join();
    if (named === this.named) return;
    this.named = named;
    this.then(() => this.tx(async (parts, used) => {
      const all = new Set(ids), now = this.now(), every = IDBKeyRange.bound("", "\uffff");
      for (const k of await asked(parts.getAllKeys(rows(this.vid)))) if (!all.has((k as string[])[1])) parts.delete(k);
      const [vids, days] = await Promise.all([asked(used.getAllKeys(every)), asked(used.getAll(every))]) as [string[], number[]];
      for (const [i, vid] of vids.entries()) if (vid !== this.vid && now - days[i] > INDEX_STORE.unused) { parts.delete(rows(vid)); used.delete(vid); }
      await asked(used.put(now, this.vid));
    }));
  }
  /** None is kept by this one from now on; done once nothing of it is being written, or INDEX_STORE.wait is over. */
  async stop(): Promise<void> {
    this.off = true;
    await inTime(this.last).catch(() => {});
  }
  /** `stop`, and all of this volume's gone. Not done by then: it fails. */
  drop(): Promise<void> {
    return inTime(this.stop().then(() => this.clear()));
  }
  private clear() { return this.tx(async (parts, used) => { parts.delete(rows(this.vid)); await asked(used.delete(this.vid)); }); }
  /** All that was asked for so far is done (or given up). */
  async done(): Promise<void> { await this.last; }
}
