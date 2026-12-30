// This device's records of first uploads whose share request it sent (the old notebook page's shareSent, web/index.html, on
// the same rows), by account and notebook: one row each in IndexedDB's "sagebrush-share-sent". A record goes once its
// outcome is durably the notebook's; those of notebooks no longer here, or durably shared, are dropped. A live record is
// never let go for another: with SENT_MAX of them, a new first upload is refused before its request. Every change is one
// strict readwrite transaction, under one lock of the whole origin's, read back before the lock goes.
import type { LinkKind } from "./upload";
export const SENT_MAX = 100;
const LOCK = "sagebrush-share-sent";
/** `asked` false: its files are on their way, and the request that makes the share hasn't gone. */
type Row = { key: string; account: string; notebook: string; attempt: string; at?: number; asked?: false; /** of a private link (absent: a public one) */ kind?: "private" };
export type Sent = { tag: "none" } | { tag: "attempt"; attempt: string; asked: boolean; kind: LinkKind } | { tag: "unreadable" };
type Op = { del: string } | { put: Row };

export class ShareSent {
  /** `open`: the records' database (null: not to be had here); `main`: the workspace's, with its notebooks. */
  constructor(private readonly open: () => Promise<IDBDatabase | null>, private readonly main: () => IDBDatabase | null) {}

  private key(account: string, notebook: string) { return account + "|" + notebook; }
  /** A row that can be trusted: its own key, made of its account and notebook, and a 32-hex attempt. Anything else is
   *  unknown, never absent: it refuses an upload of its notebook, counts towards SENT_MAX, and is never dropped here. */
  private sound(row: any, key: unknown): row is Row {
    return !!row && typeof row === "object" && row.key === key && typeof row.account === "string" && typeof row.notebook === "string"
      && this.key(row.account, row.notebook) === key && typeof row.attempt === "string" && /^[0-9a-f]{32}$/.test(row.attempt) && (row.kind === undefined || row.kind === "private");
  }
  private async db(): Promise<IDBDatabase> {
    const d = await this.open();
    if (!d) throw new Error("this browser's upload records couldn't be opened");
    return d;
  }
  /** One readonly read, settled once, by its transaction's completion, error or abort: never left pending, so no read
   *  can keep the lock. */
  private read<T>(d: IDBDatabase, store: string, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      let tx: IDBTransaction, r: IDBRequest<T>;
      try { tx = d.transaction(store, "readonly"); r = f(tx.objectStore(store)); } catch (e) { return reject(e); }
      tx.oncomplete = () => resolve(r.result);
      tx.onerror = () => reject(tx.error ?? new Error(`${store}: the read failed`));
      tx.onabort = () => reject(tx.error ?? new Error(`${store}: the read was aborted`));
    });
  }
  /** This device's attempt for it; rejects if it can't be read. */
  async get(account: string, notebook: string): Promise<Sent> {
    const k = this.key(account, notebook), row = await this.read<any>(await this.db(), "records", (s) => s.get(k));
    return row === undefined ? { tag: "none" } : this.sound(row, k) ? { tag: "attempt", attempt: row.attempt, asked: row.asked !== false, kind: row.kind ?? "public" } : { tag: "unreadable" };
  }
  /** One change, under the lock: `before` read first (another database's), then one strict transaction whose rows go to
   *  `plan`, synchronously; then `after`. Resolves to the plan's outcome; rejects if it can't be done so. */
  private async change<I>(plan: (rows: any[], before: I) => { outcome: string; ops: Op[] }, before: (d: IDBDatabase) => Promise<I>, after?: (outcome: string, d: IDBDatabase) => Promise<void>): Promise<string> {
    if (typeof navigator.locks?.request !== "function") throw new Error("this browser can't lock its records (no Web Locks)");
    return navigator.locks.request(LOCK, { mode: "exclusive" }, async () => {
      const d = await this.db(), got = await before(d), outcome = await this.transact(d, (rows) => plan(rows, got));
      await after?.(outcome, d);
      return outcome;
    }) as Promise<string>;
  }
  /** Strict, or not at all; no wait inside it; the first of complete, abort or an exception settles it. */
  private transact(d: IDBDatabase, plan: (rows: any[]) => { outcome: string; ops: Op[] }): Promise<string> {
    return new Promise((resolve, reject) => {
      let outcome = "", tx: IDBTransaction;
      try { tx = d.transaction("records", "readwrite", { durability: "strict" }); } catch (e) { return reject(e); }
      const abort = (e: unknown) => { try { tx.abort(); } catch {} reject(e); };
      tx.oncomplete = () => resolve(outcome);
      // (a failed request isn't stopped, so it aborts the whole transaction)
      tx.onabort = () => reject(tx.error ?? new Error("the records' transaction was aborted"));
      if (tx.durability !== "strict") return abort(new Error(`the records' transaction isn't strict (${tx.durability})`));
      try {
        const st = tx.objectStore("records"), all = st.getAll();
        all.onsuccess = () => {
          try {
            const p = plan(all.result ?? []);
            outcome = p.outcome;
            for (const op of p.ops) "del" in op ? st.delete(op.del) : st.put(op.put);
          } catch (e) { abort(e); }
        };
      } catch (e) { abort(e); }
    });
  }
  /** Before the first byte goes (`asked` false: its place is taken), and again just before the share request.
   *  "recorded" (then read back, under the lock), "other" (another live attempt of it, or this one asked for as the other kind: never replaced, as it may have made
   *  a share), "full" (SENT_MAX others) or "unreadable" (its row can't be trusted); rejects if it couldn't be recorded: then
   *  the share request isn't sent. */
  put(account: string, notebook: string, attempt: string, asked: boolean, kind: LinkKind = "public"): Promise<string> {
    const k = this.key(account, notebook);
    return this.change((rows, seen: { ids: Set<string>; shared: Set<string> } | null) => {
      // (those of notebooks no longer here, or durably shared there, which never send a first upload again; a workspace's
      //  folders' and documents' are kept, and what isn't known)
      const del = new Set(seen ? rows.filter((r) => this.sound(r, r?.key) && !/^[a-z]+:/.test(r.notebook) && (!seen.ids.has(r.notebook) || seen.shared.has(r.notebook))).map((r) => r.key) : []);
      const live = rows.filter((r) => !del.has(r?.key)), mine = live.find((r) => r?.key === k);
      // (a refusal changes nothing)
      if (mine !== undefined && !this.sound(mine, k)) return { outcome: "unreadable", ops: [] };
      if (mine !== undefined && (mine.attempt !== attempt || (mine.asked !== false && (mine.kind ?? "public") !== kind))) return { outcome: "other", ops: [] };
      if (mine === undefined && live.length >= SENT_MAX) return { outcome: "full", ops: [] };
      return { outcome: "recorded", ops: [...[...del].map((key) => ({ del: key as string })), { put: { key: k, account, notebook, attempt, at: Date.now(), ...(kind === "private" ? { kind } : {}), ...(asked || (mine !== undefined && mine.asked !== false) ? {} : { asked: false as const }) } }] };
    }, (d) => this.known(d), async (outcome, d) => {
      if (outcome !== "recorded") return;
      const row = await this.read<any>(d, "records", (s) => s.get(k)).catch(() => null);
      if (!this.sound(row, k) || row.attempt !== attempt) throw new Error("not recorded");
    });
  }
  /** The browser's notebooks, and which of the recorded ones are durably shared (not those whose next link, in place of the one
   *  they have, is this very attempt's): read raw, so no notebook is made by
   *  reading it; null (nothing dropped) if they can't be read. */
  private async known(d: IDBDatabase): Promise<{ ids: Set<string>; shared: Set<string> } | null> {
    const main = this.main();
    if (!main) return null;
    const keys = await this.read(main, "notebooks", (s) => s.getAllKeys()).catch(() => null), rows = await this.read<any[]>(d, "records", (s) => s.getAll()).catch(() => null);
    if (!keys || !rows) return null;
    const ids = new Set<string>(keys.map(String)), shared = new Set<string>();
    for (const r of rows) {
      if (!this.sound(r, r?.key) || !ids.has(r.notebook)) continue;
      const doc = await this.read<any>(main, "notebooks", (s) => s.get(r.notebook)).catch(() => undefined);
      if (doc?.share_id && doc.share_attempt !== r.attempt) shared.add(r.notebook);
    }
    return { ids, shared };
  }
  /** Settled: the record of `attempt` goes, and only that one (`unasked`: only if its request never went); a change that fails keeps it (one kept too long costs a
   *  place, one dropped could cost a share). */
  drop(account: string, notebook: string, attempt: string, unasked = false): Promise<string> {
    const k = this.key(account, notebook);
    return this.change((rows) => {
      const row = rows.find((r) => r?.key === k);
      return this.sound(row, k) && row.attempt === attempt && !(unasked && row.asked !== false) ? { outcome: "dropped", ops: [{ del: k }] } : { outcome: "kept", ops: [] };
    }, async () => null).catch(() => "failed");
  }
}
