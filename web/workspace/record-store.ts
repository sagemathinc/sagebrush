// What My files has agreed with Cloud, kept in this browser's IndexedDB, a row a file. As one text in localStorage it was at an
// end at some 25,000 files: a site has 5 MB there in all.
//
// The sync asks and says at once, as before: what is kept is in memory here too. Written is what changed, in the order it was
// said, in one transaction each time. Before the sync touches a file, sends a commit or says it is done it waits until all of
// it is written (`kept`). Two tabs: each transaction checks that nobody else wrote since this one read; if somebody did,
// nothing of it is written, and the sync starts again from what is there (`Moved`).
//
// The record a browser has from before, in localStorage, is read once, where there is none here yet: so a file that differs is
// known to be changed here or there, and isn't kept twice. It never says by itself that a file was deleted here: one it names
// that is missing is listed in Cloud again, and comes back (`UNSURE`). It stays there for a day, for an older page that is
// still open beside this one; where that one has synced further since, it is read again. (Not once a
// file has gone from this record, or this browser's copies were deleted or are only listed here: an older page would take
// those for files the person deleted, one that was put back elsewhere since too.) A note beside it says that it
// was read, and when: after that day it is dropped, and never read again.
import { copyOf, Moved, readBase, RECORD_TEXTS as TEXTS, UNSURE, type Base, type BaseRecord, type BaseStore, type Ident, type RecordText } from "./cloud-volume";

/** Rows asked for at once. */
const AT_ONCE = 1000;
type What = RecordText;
/** `rev`: one more at each write. `base`: the record but for its files and their identities. `n`: the next piece of a text */
type Meta = { rev: number; base: Omit<Base, "files" | "idents"> | null; n: number };
/** What is still to be written: files and their identities (null: no more), the rest of the record, and texts, anew (`all`) or longer. */
type Todo = { files: Map<string, string | null>; idents: Map<string, Ident | null>; base?: Meta["base"]; texts: Map<What, { all: boolean; more: string[] }> };

const NAME = "sagebrush-my-files-record";
// (one for the page: other tabs hear of each write)
let channel: BroadcastChannel | null = null;
const others = () => (typeof BroadcastChannel === "undefined" ? null : (channel ??= new BroadcastChannel(NAME)));

const asked = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
/** The identities are rows of `files` too, under a key of their own: a page from before them reads none of those, and what it
 *  writes beside them leaves them of other bytes, which says nothing (Base.idents). */
const IDENTS = ":idents";
/** How long an older page may go on beside this one with the record of before (ms), and where it's noted when that was read. */
const BESIDE = 24 * 3600_000, READ = ":read";
const rows = (key: string) => IDBKeyRange.bound([key], [key, []]);

export class RecordStore implements BaseRecord {
  readonly sure = true;
  private meta: Meta = { rev: 0, base: null, n: 0 };
  private files = new Map<string, string>();
  private idents = new Map<string, Ident>();
  private texts: Record<What, string> = { ":pull": "", ":copies": "", ":joined": "", ":sought": "", ":taking": "" };
  private loaded = false;
  /** what was said last wasn't written, another tab having written: so until it is read again */
  private lost = false;
  private todo: Todo | null = null;
  private writing: Promise<void> | null = null;
  private db: Promise<IDBDatabase> | null = null;
  private loading: Promise<void> | null = null;

  /** `old`: where the record of before is kept */
  constructor(readonly key: string, private readonly old: BaseStore | null = null, private readonly idb: IDBFactory = indexedDB) {}

  private open(): Promise<IDBDatabase> {
    return (this.db ??= new Promise<IDBDatabase>((ok, no) => {
      const r = this.idb.open(NAME, 1);
      r.onupgradeneeded = () => { for (const s of ["meta", "files", "texts"]) r.result.createObjectStore(s); };
      r.onerror = () => no(r.error);
      r.onsuccess = () => {
        r.result.onversionchange = () => r.result.close();
        r.result.onclose = () => { this.db = null; };
        ok(r.result);
      };
    }).catch((e) => {
      this.db = null;
      throw Object.assign(new Error(`this browser didn't open its storage for My files (${e?.message || e?.name || "refused"})`), { name: e?.name });
    }));
  }
  /** `f` in one transaction: done once it is all kept. */
  private async tx<T>(mode: IDBTransactionMode, f: (s: (name: string) => IDBObjectStore) => Promise<T>): Promise<T> {
    for (let again = false; ; again = true) {
      const db = await this.open();
      let t: IDBTransaction;
      try { t = db.transaction(["meta", "files", "texts"], mode); } catch (e) {
        this.db = null; // (closed under us)
        if (again) throw e;
        continue;
      }
      const end = new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onabort = () => no(t.error ?? new Error("this browser didn't keep the record of My files")); });
      end.catch(() => {});
      try {
        const got = await f((n) => t.objectStore(n));
        await end;
        return got;
      } catch (e) {
        try { t.abort(); } catch {}
        // (a write that is refused says so by its transaction)
        if (e instanceof Moved) throw e;
        await end.catch((x) => { if (x?.name === "QuotaExceededError") throw x; });
        throw e;
      }
    }
  }
  private async read(s: (name: string) => IDBObjectStore) {
    const [names, shas, whose, ids, pieces, meta] = await Promise.all([asked(s("files").getAllKeys(rows(this.key))), asked(s("files").getAll(rows(this.key))), asked(s("files").getAllKeys(rows(this.key + IDENTS))), asked(s("files").getAll(rows(this.key + IDENTS))), Promise.all(TEXTS.map((w) => asked(s("texts").getAll(rows(this.key + w))))), asked(s("meta").get(this.key))]);
    const files = new Map<string, string>();
    for (const [i, k] of names.entries()) files.set((k as string[])[1], shas[i]);
    const idents = new Map(whose.map((k, i) => [(k as string[])[1], ids[i] as Ident]));
    return { meta: (meta as Meta | undefined) ?? null, files, idents, texts: Object.fromEntries(TEXTS.map((w, i) => [w, pieces[i].join("")])) as Record<What, string> };
  }

  // ---- as the sync sees it (cloud-volume.ts BaseRecord)
  fresh(): Promise<void> {
    return (this.loading ??= this.load().finally(() => { this.loading = null; }));
  }
  private async load(): Promise<void> {
    // (what couldn't be written stands here all the same, unless another tab wrote)
    if (this.todo || this.writing) await this.kept().catch(() => {});
    if (this.todo) return;
    do await this.look(); while (!(await this.before()));
  }
  private async look(): Promise<void> {
    if (this.loaded && (await this.tx("readonly", (s) => asked(s("meta").get(this.key) as IDBRequest<Meta | undefined>)))?.rev === this.meta.rev) return;
    const got = await this.tx("readonly", (s) => this.read(s));
    this.meta = got.meta ?? { rev: 0, base: null, n: 0 };
    this.files = got.files;
    this.idents = got.idents;
    this.texts = got.texts;
    this.loaded = true;
    this.lost = false;
  }
  /** the record of before as it was last looked at here */
  private seen: string | null = null;
  /** The record of before taken over, where it says more than this one. False: another tab wrote meanwhile, look again. */
  private async before(): Promise<boolean> {
    const from = this.old, none = this.meta.base === null;
    if (!from) return true;
    let read: string | null, t: string | null;
    try { read = from.get(this.key + READ); t = from.get(this.key); } catch { return true; }
    const young = !!read && Math.abs(Date.now() - Number(read)) < BESIDE;
    // (seen here, and read by another tab, whose note is still to come: it stays)
    if (read ? !young : !none) { if (read || t !== this.seen) this.drop(); return true; }
    if (!t || t === this.seen) return true;
    const b = readBase(t), { base } = this.meta;
    if (!b && !read) this.drop();
    // (read before: only where an older page has synced further since than any page with this record)
    if (!b || (read && !(base && b.generation > base.generation))) { this.seen = t; return true; }
    this.take({ ...b, cloud: UNSURE });
    for (const w of TEXTS) if (w !== ":copies" || !this.texts[w]) this.write(w, from.get(this.key + w) ?? "");
    try { await this.kept(); } catch (e) {
      if (e instanceof Moved) { this.seen = t; return false; }
      this.unsaid(); // (nothing of it: read again the next time)
      throw e;
    }
    this.seen = t;
    try { from.set(this.key + READ, String(Date.now())); } catch {}
    return true;
  }
  /** the record of before, dropped: a write there that is refused changes nothing here */
  private drop() { try { for (const w of ["", ...TEXTS]) if (this.old?.get(this.key + w)) this.old.set(this.key + w, ""); } catch {} }
  mark() { return this.meta.base === null ? null : `${this.meta.rev} ${this.said}`; }
  private said = 0;
  base(): Base | null {
    const { base } = this.meta;
    if (!base) return null;
    const files: Record<string, string> = Object.create(null);
    for (const [p, sha] of this.files) files[p] = sha;
    return copyOf({ ...base, files, ...(this.idents.size ? { idents: Object.assign(Object.create(null), Object.fromEntries(this.idents)) } : {}) });
  }
  keep(b: Base | null) {
    const fewer = this.take(b);
    // (an older page would take what isn't here any more, or is only listed, for deleted by the person just now)
    if (fewer || !b || (b.cloud && b.cloud !== UNSURE)) this.drop();
  }
  /** …and whether a file has gone from the record by it */
  private take(b: Base | null): boolean {
    const t = this.next(), files = b?.files ?? {};
    let fewer = false;
    for (const p of this.files.keys()) if (!Object.hasOwn(files, p)) { this.files.delete(p); t.files.set(p, null); fewer = true; }
    for (const p of Object.keys(files)) if (this.files.get(p) !== files[p]) { this.files.set(p, files[p]); t.files.set(p, files[p]); }
    const idents = b?.idents ?? {};
    for (const p of this.idents.keys()) if (!Object.hasOwn(idents, p)) { this.idents.delete(p); t.idents.set(p, null); }
    for (const p of Object.keys(idents)) { const x = this.idents.get(p), now = idents[p]; if (x?.[0] !== now[0] || x[1] !== now[1]) { this.idents.set(p, now); t.idents.set(p, now); } }
    t.base = this.meta.base = b && rest(b);
    return fewer;
  }
  text(w: What) { return this.texts[w]; }
  write(w: What, text: string) {
    if (text === this.texts[w]) return;
    this.next().texts.set(w, { all: true, more: text === "" ? [] : [text] });
    this.texts[w] = text;
  }
  append(w: What, more: string) {
    const t = this.next().texts, x = t.get(w) ?? { all: false, more: [] };
    x.more.push(more);
    t.set(w, x);
    this.texts[w] += more;
  }
  private next(): Todo {
    this.said++;
    if (!this.todo) {
      this.todo = { files: new Map(), idents: new Map(), texts: new Map() };
      void Promise.resolve().then(() => { this.start(); });
    }
    return this.todo;
  }
  /** Everything said so far is written: or why not. (Tried once more, if it failed before.) */
  async kept(): Promise<void> {
    while (this.todo || this.writing) await this.start();
    if (this.lost) throw new Moved();
  }
  unsaid() {
    if (!this.todo) return;
    this.todo = null;
    this.loaded = false;
    this.said++;
  }
  private start(): Promise<void> {
    if (!this.writing) {
      const p = this.flush().finally(() => { this.writing = null; });
      this.writing = p;
      p.catch(() => {});
    }
    return this.writing;
  }
  private async flush(): Promise<void> {
    const t = this.todo;
    if (!t) return;
    this.todo = null;
    try {
      const rev = await this.tx("readwrite", async (s) => {
        const had = (await asked(s("meta").get(this.key))) as Meta | undefined;
        if ((had?.rev ?? 0) !== this.meta.rev) throw new Moved();
        const next: Meta = { rev: this.meta.rev + 1, base: t.base === undefined ? had?.base ?? null : t.base, n: had?.n ?? 0 };
        await this.put(s, t, next);
        return next;
      });
      this.meta = { ...this.meta, rev: rev.rev, n: rev.n };
      others()?.postMessage(this.key);
    } catch (e) {
      if (e instanceof Moved) { this.todo = null; this.loaded = false; this.lost = true; throw e; } // (what is there is read by `fresh`)
      this.todo = joined(t, this.todo);
      throw e;
    }
  }
  private async put(s: (name: string) => IDBObjectStore, t: Todo, next: Meta) {
    let n = 0;
    for (const [key, rows] of [[this.key, t.files], [this.key + IDENTS, t.idents]] as const) for (const [p, x] of rows) {
      const r = x === null ? s("files").delete([key, p]) : s("files").put(x, [key, p]);
      if (++n % AT_ONCE === 0) await asked(r as IDBRequest<unknown>); // (all in one transaction, but the page isn't held up)
    }
    for (const [w, { all, more }] of t.texts) {
      if (all) s("texts").delete(rows(this.key + w));
      if (more.length) s("texts").put(more.join(""), [this.key + w, next.n++]);
    }
    s("meta").put(next, this.key);
  }
  /** `f`, whenever another tab has written the record `key`. */
  static onOther(key: string, f: () => void): () => void {
    const ch = others(), on = (e: MessageEvent) => { if (e.data === key) f(); };
    ch?.addEventListener("message", on);
    return () => ch?.removeEventListener("message", on);
  }
}
const rest = (b: Base): Omit<Base, "files" | "idents"> => { const { files: _, idents: _i, ...r } = b; return r; };
/** `a`, which failed, and then `b`. */
function joined(a: Todo, b: Todo | null): Todo {
  if (!b) return a;
  for (const [p, sha] of b.files) a.files.set(p, sha);
  for (const [p, x] of b.idents) a.idents.set(p, x);
  if (b.base !== undefined) a.base = b.base;
  for (const [w, x] of b.texts) { const y = a.texts.get(w); a.texts.set(w, x.all || !y ? x : { all: y.all, more: [...y.more, ...x.more] }); }
  return a;
}
