// The keys of the private links made in this browser, by account: nobody else has them, our servers least of all, so this is
// the only place a link can be shown again, or get a new version. One row each in IndexedDB's "sagebrush-link-keys", written
// before the request that makes the link (by its attempt), so a link the server made always has its key here. They go at a
// sign-out (which says so first: linksHere; hostlink/sign-out.ts), and none is written after it for who was signed in before. As
// another account signs in they stay till the person says that they may go (othersKeys in ../workspace/account.ts).
import { LINK_KEYS_DB as NAME, linkEpoch, signOutsHere, undoOnForget } from "../workspace/hostlink/sign-out";
export type LinkRow = Readonly<{
  /** the account, and the attempt that made it */
  account: string; attempt: string;
  key: string; title: string; at: number;
  /** the share it became; none yet: its request hasn't been answered */
  id?: string;
}>;
const STORE = "links";
const open = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: ["account", "attempt"] }); };
  r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); };
  r.onerror = () => no(r.error);
});
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await open();
  try {
    return await new Promise<T>((ok, no) => {
      const t = d.transaction(STORE, mode, { durability: "strict" }), r = f(t.objectStore(STORE));
      t.oncomplete = () => ok(r.result);
      t.onabort = t.onerror = () => no(t.error ?? new Error("this browser couldn't keep the link's key"));
    });
  } finally { d.close(); }
}
/** Every key here, for a sign-out to say so before they go; one without an id is of a try whose answer never came, which the server
 *  may have made a link of: only this key opens that. Nothing is made by asking, and nobody waits
 *  long: null, that can't be told, as the browser doesn't answer in 3 s or can't read what it has. */
export const linksHere = (ms = 3000): Promise<LinkRow[] | null> => new Promise((done) => {
  const timer = setTimeout(() => done(null), ms), end = (x: LinkRow[] | null) => { clearTimeout(timer); done(x); };
  try {
    // (a browser that has no such storage at all: no key was ever kept in it. In here, as one may throw at the mere name)
    if (typeof indexedDB === "undefined") return end([]);
    const r = indexedDB.open(NAME);
    let none = false;
    r.onupgradeneeded = () => { none = true; r.transaction!.abort(); };
    r.onerror = () => end(none ? [] : null);
    r.onsuccess = () => {
      const d = r.result;
      d.onversionchange = () => d.close();
      try {
        const q = d.transaction(STORE).objectStore(STORE).getAll() as IDBRequest<LinkRow[]>;
        q.onsuccess = () => { d.close(); end(q.result); };
        q.onerror = () => { d.close(); end(null); };
      } catch { d.close(); end(null); }
    };
  } catch { end(null); }
});
const rowsOf = (account: string) => IDBKeyRange.bound([account], [account, []]);

export const linkKeys = {
  /** Kept, and read back: rejects if it isn't there to stay. `since`: linkEpoch() as what it's for began. */
  async put(row: LinkRow, since = linkEpoch()): Promise<void> {
    const ends = signOutsHere(), out = () => { if (linkEpoch() !== since) throw new Error("you were signed out meanwhile"); };
    out();
    // (before it's written: another tab's sign-out may be heard only later, its deletion done before this was written)
    undoOnForget((over) => over && linkKeys.drop(row.account, row.attempt));
    await run("readwrite", (s) => s.put(row));
    if (signOutsHere() !== ends) await linkKeys.drop(row.account, row.attempt);
    out();
    const got = await linkKeys.byAttempt(row.account, row.attempt);
    if (got?.key !== row.key || got.id !== row.id) throw new Error("this browser couldn't keep the link's key");
  },
  byAttempt: (account: string, attempt: string) => run<LinkRow | undefined>("readonly", (s) => s.get([account, attempt])),
  all: (account: string) => run<LinkRow[]>("readonly", (s) => s.getAll(rowsOf(account))),
  /** The link that share is, if its key is here. */
  byId: async (account: string, id: string) => (await linkKeys.all(account)).find((r) => r.id === id),
  /** Every key but this account's: true once they're known to be gone. */
  dropOthers: (account: string) => run("readwrite", (s) => { s.delete(IDBKeyRange.upperBound([account], true)); return s.delete(IDBKeyRange.lowerBound([account, []], true)); })
    .then(() => linksHere()).then((x) => !!x && x.every((r) => r.account === account)),
  /** This account's keys, and no other's: its links are over (the account was deleted). */
  dropOf: (account: string) => run("readwrite", (s) => s.delete(rowsOf(account))).then(() => {}),
  drop: (account: string, attempt: string) => run("readwrite", (s) => s.delete([account, attempt])).then(() => {}),
};
