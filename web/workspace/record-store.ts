// What My files has agreed with Cloud, kept in this browser's IndexedDB, a row a file. As one text in localStorage it was at an
// end at some 25,000 files: a site has 5 MB there in all.
//
// The sync asks and says at once, as before: what is kept is in memory here too. Written is what changed, in the order it was
// said, in one transaction each time. Before the sync touches a file, sends a commit or says it is done it waits until all of
// it is written (`kept`). Two tabs: each transaction checks that nobody else wrote since this one read; if somebody did,
// nothing of it is written, and the sync starts again from what is there (`Moved`).
//
// The record a browser has from before moves over at the first write, by the tab that syncs: written here in one transaction,
// read back and compared, and only then replaced in localStorage by MARK. A build from before finds MARK there: a record later
// than any HEAD, by which it changes nothing, here or in Cloud. Anything else found there means that such a build has written
// it since, or that this browser's storage was cleared: then that is the record, and what is here is not.
import { copyOf, Moved, readBase, type Base, type BaseRecord, type BaseStore } from "./cloud-volume";

/** What an old build finds in the place of the record. */
export const MARK = JSON.stringify({ generation: Number.MAX_SAFE_INTEGER, snapshot: null, files: {}, moved: "indexeddb" });
/** Rows asked for at once. */
const AT_ONCE = 1000;
const TEXTS = [":pull", ":copies"] as const;
type What = (typeof TEXTS)[number];
/** `rev`: one more at each write. `base`: the record but for its files. `n`: the next piece of a text. `of`: only until the
 *  first write after the move: the texts of localStorage it was moved from */
type Meta = { rev: number; base: Omit<Base, "files"> | null; n: number; of?: string };
/** What is still to be written: files (null: no more), the rest of the record, and texts, anew (`all`) or longer. */
type Todo = { files: Map<string, string | null>; base?: Meta["base"]; texts: Map<What, { all: boolean; more: string[] }> };

const NAME = "sagebrush-my-files-record";
// (one for the page: other tabs hear of each write)
let channel: BroadcastChannel | null = null;
const others = () => (typeof BroadcastChannel === "undefined" ? null : (channel ??= new BroadcastChannel(NAME)));

const asked = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const rows = (key: string) => IDBKeyRange.bound([key], [key, []]);

export class RecordStore implements BaseRecord {
  readonly sure = true;
  private meta: Meta = { rev: 0, base: null, n: 0 };
  private files = new Map<string, string>();
  private texts: Record<What, string> = { ":pull": "", ":copies": "" };
  /** the texts of localStorage this is read from, while they aren't here yet */
  private from: string | null = null;
  private loaded = false;
  private todo: Todo | null = null;
  private writing: Promise<void> | null = null;
  private db: Promise<IDBDatabase> | null = null;
  private loading: Promise<void> | null = null;

  constructor(readonly key: string, private readonly old: BaseStore | null, private readonly idb: IDBFactory = indexedDB) {}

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
    const [names, shas, pieces, meta] = await Promise.all([asked(s("files").getAllKeys(rows(this.key))), asked(s("files").getAll(rows(this.key))), Promise.all(TEXTS.map((w) => asked(s("texts").getAll(rows(this.key + w))))), asked(s("meta").get(this.key))]);
    const files = new Map<string, string>();
    for (const [i, k] of names.entries()) files.set((k as string[])[1], shas[i]);
    return { meta: (meta as Meta | undefined) ?? null, files, texts: Object.fromEntries(TEXTS.map((w, i) => [w, pieces[i].join("")])) as Record<What, string> };
  }

  // ---- as the sync sees it (cloud-volume.ts BaseRecord)
  fresh(): Promise<void> {
    return (this.loading ??= this.load().finally(() => { this.loading = null; }));
  }
  private async load(): Promise<void> {
    // (what couldn't be written stands here all the same, unless another tab wrote)
    if (this.todo || this.writing) await this.kept().catch(() => {});
    if (this.todo) return;
    const was = this.old?.get(this.key) ?? null;
    if (this.old && was !== MARK) {
      // (not here yet, or not any more)
      const texts = Object.fromEntries(TEXTS.map((w) => [w, this.old!.get(this.key + w) ?? ""])) as Record<What, string>;
      // (a browser that doesn't open IndexedDB says so when something is to be written)
      const had = await this.tx("readonly", (s) => asked(s("meta").get(this.key) as IDBRequest<Meta | undefined>)).catch(() => undefined);
      // (moved by another tab, or by one that ended before it said so in localStorage: from these very texts. Said now)
      if (had?.of === this.texted(was ?? "", texts) && this.was() === (was ?? "")) {
        this.old.set(this.key, MARK);
        this.emptied();
        return this.load();
      }
      if (this.loaded && this.from === (was ?? "") && this.meta.rev === (had?.rev ?? 0) && TEXTS.every((w) => texts[w] === this.texts[w])) return;
      const b = readBase(was);
      this.from = was ?? "";
      this.texts = texts;
      this.files = new Map(Object.entries(b?.files ?? {}));
      this.meta = { rev: had?.rev ?? 0, base: b && rest(b), n: had?.n ?? 0 };
      this.loaded = true;
      return;
    }
    if (this.loaded && this.from === null && (await this.tx("readonly", (s) => asked(s("meta").get(this.key) as IDBRequest<Meta | undefined>)))?.rev === this.meta.rev) return;
    const got = await this.tx("readonly", (s) => this.read(s));
    this.from = null;
    this.meta = got.meta ?? { rev: 0, base: null, n: 0 };
    this.files = got.files;
    this.texts = got.texts;
    this.loaded = true;
  }
  /** the texts of before make room, once the record is said to be here */
  private emptied() { for (const w of TEXTS) if (this.old!.get(this.key + w)) this.old!.set(this.key + w, ""); }
  private was() { return this.old?.get(this.key) ?? ""; }
  private texted(was: string, texts: Record<What, string>) { return JSON.stringify([was, ...TEXTS.map((w) => texts[w])]); }
  mark() { return this.meta.base === null ? null : `${this.from === null} ${this.meta.rev} ${this.said}`; }
  private said = 0;
  base(): Base | null {
    const { base } = this.meta;
    if (!base) return null;
    const files: Record<string, string> = Object.create(null);
    for (const [p, sha] of this.files) files[p] = sha;
    return copyOf({ ...base, files });
  }
  keep(b: Base | null) {
    const t = this.next(), files = b?.files ?? {};
    for (const p of this.files.keys()) if (!Object.hasOwn(files, p)) { this.files.delete(p); t.files.set(p, null); }
    for (const p of Object.keys(files)) if (this.files.get(p) !== files[p]) { this.files.set(p, files[p]); t.files.set(p, files[p]); }
    t.base = this.meta.base = b && rest(b);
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
      this.todo = { files: new Map(), texts: new Map() };
      void Promise.resolve().then(() => { this.start(); });
    }
    return this.todo;
  }
  /** Everything said so far is written: or why not. (Tried once more, if it failed before.) */
  async kept(): Promise<void> {
    while (this.todo || this.writing) await this.start();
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
      if (this.from !== null) return await this.move();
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
      if (e instanceof Moved) { this.todo = null; this.loaded = false; throw e; } // (what is there is read by `fresh`)
      this.todo = joined(t, this.todo);
      throw e;
    }
  }
  private async put(s: (name: string) => IDBObjectStore, t: Todo, next: Meta) {
    let n = 0;
    for (const [p, sha] of t.files) {
      const r = sha === null ? s("files").delete([this.key, p]) : s("files").put(sha, [this.key, p]);
      if (++n % AT_ONCE === 0) await asked(r as IDBRequest<unknown>); // (all in one transaction, but the page isn't held up)
    }
    for (const [w, { all, more }] of t.texts) {
      if (all) s("texts").delete(rows(this.key + w));
      if (more.length) s("texts").put(more.join(""), [this.key + w, next.n++]);
    }
    s("meta").put(next, this.key);
  }
  /** All of it, from localStorage to here. */
  private async move(): Promise<void> {
    const old = this.old!, was = this.from!, is = () => this.was() === was;
    const of = this.texted(was, Object.fromEntries(TEXTS.map((w) => [w, old.get(this.key + w) ?? ""])) as Record<What, string>);
    if (!is()) throw new Moved(); // (another tab wrote it since)
    const all: Todo = { files: new Map(this.files), base: this.meta.base, texts: new Map(TEXTS.map((w) => [w, { all: true, more: this.texts[w] === "" ? [] : [this.texts[w]] }])) };
    const texts = { ...this.texts }, files = new Map(this.files), base = this.meta.base;
    const next = await this.tx("readwrite", async (s) => {
      const had = (await asked(s("meta").get(this.key))) as Meta | undefined, next: Meta = { rev: (had?.rev ?? 0) + 1, base, n: had?.n ?? 0, of };
      // (another tab moved it since this one read it: that one's stands)
      if ((had?.rev ?? 0) !== this.meta.rev || !is()) throw new Moved();
      s("files").delete(rows(this.key));
      await this.put(s, all, next);
      return next;
    });
    const got = await this.tx("readonly", (s) => this.read(s));
    if ((got.meta?.rev ?? 0) > next.rev) throw new Moved(); // (another tab went on from there)
    const same = got.meta?.rev === next.rev && JSON.stringify(got.meta.base) === JSON.stringify(base) && got.files.size === files.size && [...files].every(([p, sha]) => got.files.get(p) === sha) && TEXTS.every((w) => got.texts[w] === texts[w]);
    if (!same) {
      // (nobody goes by it)
      await this.tx("readwrite", async (s) => { s("files").delete(rows(this.key)); for (const w of TEXTS) s("texts").delete(rows(this.key + w)); await asked(s("meta").delete(this.key)); }).catch(() => {});
      throw new Error("this browser didn't keep the record of My files as it was given");
    }
    if (was !== "" && !is()) throw new Moved();
    old.set(this.key, MARK);
    this.emptied();
    this.from = null;
    this.meta = { ...this.meta, rev: next.rev, n: next.n };
    others()?.postMessage(this.key);
  }
  /** `f`, whenever another tab has written the record `key`. */
  static onOther(key: string, f: () => void): () => void {
    const ch = others(), on = (e: MessageEvent) => { if (e.data === key) f(); };
    ch?.addEventListener("message", on);
    return () => ch?.removeEventListener("message", on);
  }
}
const rest = (b: Base): Omit<Base, "files"> => { const { files: _, ...r } = b; return r; };
/** `a`, which failed, and then `b`. */
function joined(a: Todo, b: Todo | null): Todo {
  if (!b) return a;
  for (const [p, sha] of b.files) a.files.set(p, sha);
  if (b.base !== undefined) a.base = b.base;
  for (const [w, x] of b.texts) { const y = a.texts.get(w); a.texts.set(w, x.all || !y ? x : { all: y.all, more: [...y.more, ...x.more] }); }
  return a;
}
