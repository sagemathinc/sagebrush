// What this browser notes of the histories kept elsewhere (tt-store.ts): how far each history here was read back there, and
// which history each file has. In a database of its own ("sagebrush-timetravel"), as rows under [what, place, name]. It holds
// identities, paths and numbers, none of a file's text. A note lost costs a second look, never a version.
import type { Waits } from "./tt-again";

export type Sent = {
  /** of the versions here, up to and with the id `through`, all `n` are there (or can't be: `left`) */
  through: string; n: number;
  /** ids that can't go: too long for a line, or another account's */
  left?: string[];
  /** how much was sent since a whole document last was (tt-history.ts linesFor); null: not known */
  since: number | null;
};
/** A file's history in the drive: which, and the path it had there when that was last read back. `pulled`: the file was made
 *  here by a sync, from the drive's: its history is the one the drive has for its path. */
export type FileNote = { h?: string; path: string; pulled?: true };
/** A rename here the drive's index doesn't have yet. */
export type Rename = { seq: number; path: string; to: string; folder: boolean };

type What = "sent" | "file" | "rename" | "place" | "again";
const wrap = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

export class Notes {
  private db: Promise<IDBDatabase> | null = null;
  constructor(private readonly name = "sagebrush-timetravel") {}
  private open(): Promise<IDBDatabase> {
    return (this.db ??= new Promise<IDBDatabase>((ok, no) => {
      const r = indexedDB.open(this.name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore("notes");
      r.onsuccess = () => { const db = r.result; db.onversionchange = db.onclose = () => { db.close(); this.db = null; }; ok(db); };
      r.onerror = () => { this.db = null; no(r.error); };
    }));
  }
  private async tx<T>(mode: IDBTransactionMode, f: (st: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const tx = (await this.open()).transaction("notes", mode), done = new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error); });
    const got = await wrap(f(tx.objectStore("notes")));
    await done;
    return got;
  }
  get<T>(what: What, place: string, name: string): Promise<T | undefined> { return this.tx("readonly", (st) => st.get([what, place, name])); }
  put(what: What, place: string, name: string, v: Sent | FileNote | Rename | Waits | string | number): Promise<unknown> { return this.tx("readwrite", (st) => st.put(v, [what, place, name])); }
  drop(what: What, place: string, name: string): Promise<unknown> { return this.tx("readwrite", (st) => st.delete([what, place, name])); }
  /** Every one of a place's, by its name. */
  async all<T>(what: What, place: string): Promise<Map<string, T>> {
    const tx = (await this.open()).transaction("notes", "readonly"), st = tx.objectStore("notes"), range = IDBKeyRange.bound([what, place, ""], [what, place, "\uffff"]);
    const [keys, values] = await Promise.all([wrap(st.getAllKeys(range)), wrap(st.getAll(range))]);
    return new Map(keys.map((k, i) => [(k as string[])[2], values[i] as T]));
  }
  close() { void this.db?.then((db) => db.close(), () => {}); this.db = null; }
}
