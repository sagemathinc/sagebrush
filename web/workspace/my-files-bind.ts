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

/** The switch: what the notebook page's sync had here, as the account that is signed in here, is My files' from the moment
 *  this browser is its copy (my-files-other.ts bindHere). (Off, for the suites: those files stay held until the person moves them.) */
export const TAKE_OVER = { on: true };

/** (a copy made before the drive had keys was kept under another name: nothing reads it, and its files count as held) */
export const MY_FILES_KEY = "myfiles-keys";
/** "myfiles:made:<identity>": whose a file just made is (its account's hash), written with the file, in its transaction
 *  (api.ts), and taken into `owners` by the next look (takeMade): a page closed right after a save loses nothing. */
const MADE = "myfiles:made:";
/** The file `id`, made in the transaction `meta` is of, is `account`'s. */
export const noteMade = (meta: IDBObjectStore, id: string, account: string) => void meta.put(account, MADE + id);
/** What the Sync line says while My files owns this browser's files. */
export const MY_FILES_REASON = "My files keeps these files in Cloud, while it's open on the Agents page";

export type MyFilesBinding = { account: string; vid: string; at: number; held: string[]; owners?: Record<string, string[]>;
  /** those held that a first visit made (Welcome, or Sage) and nobody has changed: nobody's file yet (my-files.ts) */
  first?: string[];
  /** those made here before the first sign-in (my-files-first.ts): held until they are in the folder `into`, but for what is in one
   *  of `stay`, which stays there; then the account's. `was`: the names that folder had before, for another device took them */
  bring?: { ids: string[]; into: string; stay?: string[]; was?: string[] };
  /** …the account's now, till the person has said that they stay in Cloud, or took them back */
  brought?: { ids: string[]; into?: string };
  /** …taken back: held, and still to go from Cloud (cloud-volume.ts Files.list) */
  back?: string[] };

const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every((y) => typeof y === "string");
const valid = (v: unknown): v is MyFilesBinding => {
  const b = v as MyFilesBinding | null;
  return !!b && typeof b === "object" && typeof b.account === "string" && typeof b.vid === "string" && typeof b.at === "number" && strings(b.held) && (b.first === undefined || strings(b.first)) &&
    (b.bring === undefined || (strings(b.bring?.ids) && typeof b.bring.into === "string" && (b.bring.stay === undefined || strings(b.bring.stay)) && (b.bring.was === undefined || strings(b.bring.was)))) && (b.brought === undefined || strings(b.brought?.ids)) && (b.back === undefined || strings(b.back)) &&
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

/** …in the transaction `meta` is of. */
export async function myFilesIn(meta: IDBObjectStore): Promise<MyFilesBinding | "unreadable" | null> {
  const v = await req(meta.get(MY_FILES_KEY));
  return v === undefined ? null : valid(v) ? v : "unreadable";
}

/** Whose each file noted as made (noteMade) is, by identity, in the transaction `meta` is of. */
export async function madeIn(meta: IDBObjectStore): Promise<Map<string, unknown>> {
  const range = IDBKeyRange.bound(MADE, MADE + "\uffff"), [keys, who] = await Promise.all([req(meta.getAllKeys(range)), req(meta.getAll(range))]);
  return new Map(keys.map((k, i) => [String(k).slice(MADE.length), who[i]]));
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
 *  as it is). The binding after. */
export function updateMyFiles(w: Pick<Workspace, "ws">, f: (cur: MyFilesBinding | "unreadable" | null) => MyFilesBinding | undefined): Promise<MyFilesBinding | "unreadable" | null> {
  return new Promise((ok, no) => {
    const tx = w.ws.transaction("meta", "readwrite"), st = tx.objectStore("meta");
    let after: MyFilesBinding | "unreadable" | null = null;
    req(st.get(MY_FILES_KEY)).then((v) => {
      const cur = v === undefined ? null : valid(v) ? v : "unreadable";
      const next = f(cur);
      after = cur;
      if (next !== undefined) { st.put(next, MY_FILES_KEY); after = next; }
    }, no);
    tx.oncomplete = () => ok(after);
    tx.onerror = tx.onabort = () => no(tx.error);
  });
}

/** "myfiles-past:<vid>": other accounts' turns in this browser (signed-in.ts) that ended before all of this copy's changes
 *  were in `vid`: kept with the copy itself, so it says nothing about another copy in the same browser. */
const PAST = "myfiles-past:";
export function readPast(w: Pick<Workspace, "ws">, vid: string): Promise<string[]> {
  return new Promise((ok, no) => {
    const r = w.ws.transaction("meta", "readonly").objectStore("meta").get(PAST + vid);
    r.onsuccess = () => ok(strings(r.result) ? r.result : []);
    r.onerror = () => no(r.error);
  });
}
/** The note as `next` makes it of what it was; as it was, nothing is written. */
export function notePast(w: Pick<Workspace, "ws">, vid: string, next: (was: string[]) => string[]): Promise<void> {
  return new Promise((ok, no) => {
    const tx = w.ws.transaction("meta", "readwrite"), st = tx.objectStore("meta"), r = st.get(PAST + vid);
    r.onsuccess = () => {
      const was = strings(r.result) ? r.result : [], now = next(was);
      if (now.length !== was.length || now.some((x) => !was.includes(x))) st.put(now, PAST + vid);
    };
    tx.oncomplete = () => ok();
    tx.onerror = tx.onabort = () => no(tx.error);
  });
}
