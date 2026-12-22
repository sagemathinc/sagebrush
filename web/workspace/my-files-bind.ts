// Which account's My files this browser's workspace is the local copy of (my-files.ts), kept in the workspace's own
// meta, so every tab and page of this browser reads the same answer:
//   - account: the account's hash (accountHash); vid: its own volume; at: when this browser became its copy;
//   - held: the identities of the files that were here before and that the person hasn't moved into My files yet
//     (my-files-ws.ts leaves them out of the sync; nothing is uploaded without the person's word).
// Bound, the workspace's own account sync (sync-owner.ts, /api/sync/v1) runs no client here, in any tab: one sync owns
// these files, never two. A workspace reset (a new identity) clears it with the rest of its meta.
import type { Workspace } from "./api";
import { req } from "./db";

export const MY_FILES_KEY = "myfiles";
/** What the Sync line says while My files owns this browser's files. */
export const MY_FILES_REASON = "My files (Cloud) syncs this browser's files";

export type MyFilesBinding = { account: string; vid: string; at: number; held: string[] };

const valid = (v: unknown): v is MyFilesBinding => {
  const b = v as MyFilesBinding | null;
  return !!b && typeof b === "object" && typeof b.account === "string" && typeof b.vid === "string" && typeof b.at === "number" && Array.isArray(b.held) && b.held.every((x) => typeof x === "string");
};

/** The binding, or null if this workspace is no account's My files copy. A record that isn't one reads as bound to no
 *  one we know: refused by `bindMyFiles` (never written over) and taken as bound by the workspace sync (it stays off). */
export function readMyFiles(w: Pick<Workspace, "ws">): Promise<MyFilesBinding | "unreadable" | null> {
  return new Promise((ok, no) => {
    const r = w.ws.transaction("meta", "readonly").objectStore("meta").get(MY_FILES_KEY);
    r.onsuccess = () => ok(r.result === undefined ? null : valid(r.result) ? r.result : "unreadable");
    r.onerror = () => no(r.error);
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
