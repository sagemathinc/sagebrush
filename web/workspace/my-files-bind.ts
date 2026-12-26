// Which account's My files this browser's workspace is the local copy of (my-files.ts), kept in the workspace's own
// meta, so every tab and page of this browser reads the same answer:
//   - account: the account's hash (accountHash); vid: its own volume; at: when this browser became its copy;
//   - held: the identities of the files that were here before and that the person hasn't moved into My files yet
//     (my-files-ws.ts leaves them out of the sync; nothing is uploaded without the person's word);
//   - owners: whose each file is, by identity, keyed by account (its hash): a file is sent to the bound account's My files
//     only when it is that account's (made while that account was signed in here and My files was looking, pulled from
//     its My files, or moved into it by the person's word), never because nobody said otherwise. A file made under
//     another account, or while nobody was known to be signed in here, is never sent: another account's stays out of
//     this one's Cloud for good; one nobody owns is listed as held, and goes up only with "Move them to Cloud".
// Bound, the workspace's own account sync (sync-owner.ts, /api/sync/v1) runs no client here, in any tab: one sync owns
// these files, never two. A workspace reset (a new identity) clears it with the rest of its meta.
import type { Workspace } from "./api";
import { req } from "./db";

/** (a copy made before the drive had keys was kept under another name: nothing reads it, and its files count as held) */
export const MY_FILES_KEY = "myfiles-keys";
/** "myfiles:made:<identity>": whose a file just made is (its account's hash), written with the file, in its transaction
 *  (api.ts), and taken into `owners` by the next look (takeMade): a page closed right after a save loses nothing. */
const MADE = "myfiles:made:";
/** The file `id`, made in the transaction `meta` is of, is `account`'s. */
export const noteMade = (meta: IDBObjectStore, id: string, account: string) => void meta.put(account, MADE + id);
/** What the Sync line says while My files owns this browser's files. */
export const MY_FILES_REASON = "My files (Cloud) syncs this browser's files";

export type MyFilesBinding = { account: string; vid: string; at: number; held: string[]; owners?: Record<string, string[]> };

const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every((y) => typeof y === "string");
const valid = (v: unknown): v is MyFilesBinding => {
  const b = v as MyFilesBinding | null;
  return !!b && typeof b === "object" && typeof b.account === "string" && typeof b.vid === "string" && typeof b.at === "number" && strings(b.held) &&
    (b.owners === undefined || (!!b.owners && typeof b.owners === "object" && Object.values(b.owners).every(strings)));
};

/** Whose each identity is, as the binding says (an identity nobody owns isn't in it). */
export function ownersOf(b: MyFilesBinding): Map<string, string> {
  const m = new Map<string, string>();
  for (const [account, ids] of Object.entries(b.owners ?? {})) for (const id of ids) if (!m.has(id)) m.set(id, account);
  return m;
}
/** `ids` given to `account` in the binding (each only if nobody owns it yet, and it isn't held back: a file is never taken
 *  from its owner here, and a held one is moved by the person alone, who takes it off `held` first). */
export function claimFor(b: MyFilesBinding, account: string, ids: Iterable<string>): MyFilesBinding | undefined {
  const known = ownersOf(b), held = new Set(b.held), add = [...new Set(ids)].filter((id) => !known.has(id) && !held.has(id));
  if (!add.length) return undefined;
  const owners = { ...(b.owners ?? {}) };
  owners[account] = [...(owners[account] ?? []), ...add];
  return { ...b, owners };
}

/** The binding, or null if this workspace is no account's My files copy. A record that isn't one reads as bound to no
 *  one we know: refused by `bindMyFiles` (never written over) and taken as bound by the workspace sync (it stays off). */
export function readMyFiles(w: Pick<Workspace, "ws">): Promise<MyFilesBinding | "unreadable" | null> {
  return new Promise((ok, no) => {
    const r = w.ws.transaction("meta", "readonly").objectStore("meta").get(MY_FILES_KEY);
    r.onsuccess = () => ok(r.result === undefined ? null : valid(r.result) ? r.result : "unreadable");
    r.onerror = () => no(r.error);
  });
}

/** The files noted as made (noteMade) given to their accounts in the binding, and the notes dropped, in one transaction. */
export function takeMade(w: Pick<Workspace, "ws">): Promise<void> {
  const range = IDBKeyRange.bound(MADE, MADE + "\uffff");
  return new Promise((ok, no) => {
    // (usually none: looked for without holding up the workspace's own changes)
    const any = w.ws.transaction("meta", "readonly").objectStore("meta").count(range);
    any.onerror = () => no(any.error);
    any.onsuccess = () => {
      if (!any.result) return ok();
      const tx = w.ws.transaction("meta", "readwrite"), st = tx.objectStore("meta");
      Promise.all([req(st.get(MY_FILES_KEY)), req(st.getAllKeys(range)), req(st.getAll(range))]).then(([v, keys, who]) => {
        if (v !== undefined && !valid(v)) return; // (a binding that can't be read is never written over)
        const by = new Map<string, string[]>();
        keys.forEach((k, i) => by.set(who[i] as string, [...(by.get(who[i] as string) ?? []), String(k).slice(MADE.length)]));
        let b = v as MyFilesBinding | undefined;
        if (b) for (const [account, ids] of by) b = claimFor(b, account, ids) ?? b;
        if (b !== v) st.put(b, MY_FILES_KEY);
        st.delete(range);
      }, no);
      tx.oncomplete = () => ok();
      tx.onerror = tx.onabort = () => no(tx.error);
    };
  });
}

/** The binding changed by `f` in one transaction: `f` gets what's there now and returns what to keep (undefined: leave it
 *  as it is). The binding after. `may`: asked first, in the same transaction (the entries can be read there too); false:
 *  it stays as it is. */
export function updateMyFiles(w: Pick<Workspace, "ws">, f: (cur: MyFilesBinding | "unreadable" | null) => MyFilesBinding | undefined, may?: (tx: IDBTransaction) => Promise<boolean>): Promise<MyFilesBinding | "unreadable" | null> {
  return new Promise((ok, no) => {
    const tx = may ? w.ws.transaction(["meta", "entries"], "readwrite") : w.ws.transaction("meta", "readwrite"), st = tx.objectStore("meta");
    let after: MyFilesBinding | "unreadable" | null = null;
    req(st.get(MY_FILES_KEY)).then(async (v) => {
      const cur = v === undefined ? null : valid(v) ? v : "unreadable";
      const next = !may || (await may(tx)) ? f(cur) : undefined;
      after = cur;
      if (next !== undefined) { st.put(next, MY_FILES_KEY); after = next; }
    }).catch((e) => { no(e); try { tx.abort(); } catch {} });
    tx.oncomplete = () => ok(after);
    tx.onerror = tx.onabort = () => no(tx.error);
  });
}
