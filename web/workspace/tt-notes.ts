// What this browser notes of the histories kept elsewhere (tt-store.ts): how far each history here was read back there, and
// which history each file has. In a database of its own ("sagebrush-timetravel"), as rows under [what, place, name]. It holds
// identities, paths and numbers, none of a file's text. A note lost costs a second look, never a version.
import type { Waits } from "./tt-again";
import type { Cut } from "./tt-store";

export type Sent = {
  /** of the versions here, up to and with the id `through`, all `n` are there (or can't be: `left`) */
  through: string; n: number;
  /** ids that can't go: too long for a line, or another account's */
  left?: string[];
  /** how much was sent since a whole document last was (tt-history.ts linesFor); null: not known */
  since: number | null;
  /** the file they are of, by the id its place gave with it (a host's): it holds as long as the version `through` is here */
  h?: string;
  /** the versions up to and with this one are another file's, whose place this one took (Anew `before`) */
  cut?: string;
  /** of `left`, those that are to go to another file's history (Anew `cuts`), by it, with the `cut` there was before them; and
   *  those that are there */
  back?: Back[]; went?: string[];
  /** the last time its place said it was another file up to (Anew `before`): what was made before is seen to in this note */
  told?: number;
};
export type Back = { h: string; ids: string[]; upTo?: string };
/** This document is the drive's file at `path` (tt-names.ts life), as of the last sync, noted once for all of them (the place's
 *  row "at"). `at`: it was, in that commit, and isn't known to be since: in Trash, renamed, or gone from the drive. `h`: the
 *  history its versions here went to. `is`: it is the file at `path` since this commit and time; which file that is may have
 *  changed since, with nothing written here where both had the same contents (tt-drive.ts cuts). `old`: `h` before a sync wrote
 *  the drive's file into it. `got`: that was in these commits and at these times, and before them it was the file at `path` as of
 *  the commit `seen` (`else`: or one of another path). `cut`: what it was before, and the versions made here up to then are those
 *  files': kept until the history here is seen to have been told (Sent `told`). */
export type FileNote = { h?: string; is?: [at: number, ms: number]; old?: string; got?: { seen: number; all: [at: number, ms: number][]; else?: true }; cut?: Cut[]; path: string; at?: number };
/** The commits this browser's files agreed with the drive at, and when, the last ones (the place's row "agreed"). */
export type Agreed = [at: number, ms: number][];
/** A folder renamed here that the drive's index doesn't have yet. */
export type Rename = { seq: number; path: string; to: string };

/** ("owner": whose what is kept here of a host's files is, by the host: web/agents/host-timetravel.ts) */
type What = "sent" | "file" | "rename" | "place" | "again" | "owner";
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
  put(what: What, place: string, name: string, v: Sent | FileNote | Rename | Agreed | [path: string, doc: string][] | Waits | string | number): Promise<unknown> { return this.tx("readwrite", (st) => st.put(v, [what, place, name])); }
  drop(what: What, place: string, name: string): Promise<unknown> { return this.tx("readwrite", (st) => st.delete([what, place, name])); }
  async putAll(what: What, place: string, l: Iterable<[name: string, v: FileNote]>): Promise<void> {
    const tx = (await this.open()).transaction("notes", "readwrite"), st = tx.objectStore("notes");
    for (const [name, v] of l) st.put(v, [what, place, name]);
    await new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error); });
  }
  /** Every one of a place's, by its name. */
  async all<T>(what: What, place: string): Promise<Map<string, T>> {
    const tx = (await this.open()).transaction("notes", "readonly"), st = tx.objectStore("notes"), range = IDBKeyRange.bound([what, place, ""], [what, place, "\uffff"]);
    const [keys, values] = await Promise.all([wrap(st.getAllKeys(range)), wrap(st.getAll(range))]);
    return new Map(keys.map((k, i) => [(k as string[])[2], values[i] as T]));
  }
  /** Those of every place under a name, and under what is in it if it's a folder, forgotten. */
  async dropUnder(what: What, name: string): Promise<void> {
    const tx = (await this.open()).transaction("notes", "readwrite"), st = tx.objectStore("notes"), done = new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error); });
    for (const k of await wrap(st.getAllKeys(IDBKeyRange.bound([what, ""], [what, []]))) as string[][]) if (k[2] === name || k[2].startsWith(name + "/")) st.delete(k);
    await done;
  }
  close() { void this.db?.then((db) => db.close(), () => {}); this.db = null; }
}
