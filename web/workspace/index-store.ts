// The index files of a volume, kept in this browser as they are in Cloud (sealed), so that a page opened again asks Cloud
// only for those that are new. Each is what its name says (its SHA-256), which whoever reads it here checks. Nothing depends
// on them: what isn't here, can't be read or doesn't come in time is asked of Cloud, as before; and they make room when the
// browser has little.
import type { Bytes } from "./cloud-core";

const NAME = "sagebrush-my-files-index";
export const INDEX_STORE = {
  /** no longer than this is waited for one of them (ms) */
  wait: 3000,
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
const rows = (vid: string) => IDBKeyRange.bound([vid], [vid, []]);

export class IndexStore implements IndexKeep {
  private db: Promise<IDBDatabase> | null = null;
  /** no more of it in this page */
  private off = false;
  private last: Promise<void> = Promise.resolve();
  private named = "";
  private roomy: Promise<boolean> | null = null;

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
      try { await f(); } catch (e) {
        this.off = true;
        console.warn("my files: the index isn't kept in this browser:", e);
        await this.clear().catch(() => {});
      }
    });
  }

  async get(id: string): Promise<Bytes | null> {
    if (this.off) return null;
    let late: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      const got: unknown = await asked((await this.open()).transaction("parts").objectStore("parts").get([this.vid, id]));
      return got instanceof Uint8Array ? got : null;
    };
    try {
      return await Promise.race([read(), new Promise<never>((_, no) => { late = setTimeout(() => no(new Error("it didn't answer")), INDEX_STORE.wait); })]);
    } catch (e) {
      this.off = true; // (each of a thousand would wait as long)
      console.warn("my files: the index kept in this browser can't be read:", e);
      return null;
    } finally { clearTimeout(late); }
  }
  put(id: string, bytes: Bytes) {
    this.then(async () => {
      // (asked once a page: the room is the person's files' first)
      if (!(await (this.roomy ??= this.estimate().then((e) => e.quota === undefined || e.quota - (e.usage ?? 0) >= INDEX_STORE.free)))) {
        this.off = true;
        return this.clear();
      }
      await this.tx(async (parts) => { await asked(parts.put(bytes, [this.vid, id])); });
    });
  }
  only(ids: string[]) {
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
  /** All of this volume's, gone; none is kept by this one from then on. */
  async drop(): Promise<void> {
    this.off = true;
    await this.last;
    await this.clear();
  }
  private clear() { return this.tx(async (parts, used) => { parts.delete(rows(this.vid)); await asked(used.delete(this.vid)); }); }
  /** All that was asked for so far is done (or given up). */
  async done(): Promise<void> { await this.last; }
}
