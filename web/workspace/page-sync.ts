// The account's sync on the Agents page: the page's sync owner started (sync-owner.ts), and the switch for notebooks' contents
// followed (doc-sync-switch.ts), as the board page (web/board/page.ts) does. The owner runs a client only while sync is on in
// this browser for the account signed in, with the account's keys, and in one tab at a time.
//
// What an earlier version synced as it is, before sync was encrypted, is left alone here: nothing of it is started, nor
// cleared (the notebook page's owner does that), and Files asks what is to become of it (my-files-other.ts).
import type { Workspace } from "./api";
import { SyncOwner } from "./sync-owner";
import { docSyncAllowed, followDocSync, docSyncChannel } from "./doc-sync-switch";
import { detectOldSync } from "./sync-old";
import { docsSyncHere } from "./doc-tell";
import { MY_FILES_REASON } from "./my-files-bind";

declare const __SB_NOTEBOOK_SYNC__: string | undefined;
/** What carries notebooks' contents: a file of its own, fetched only by a page whose sync runs (signed in, and on here), and
 *  this page's own build of it (it's among those the service worker keeps). A fetch that fails is tried again, after a while
 *  and once the browser is online again; `late` is told. What is changed meanwhile is in the journal, and goes up then. */
async function notebookSync(late: (on: boolean) => void): Promise<typeof import("./notebook-sync")> {
  const at = `./${typeof __SB_NOTEBOOK_SYNC__ === "string" ? __SB_NOTEBOOK_SYNC__ : "notebook-sync.js"}`;
  for (let i = 0; ; i++) {
    try {
      // (asked for by another address each time: a browser may keep a module's failure)
      const m = await import(/* @vite-ignore */ new URL(at + (i ? `?again=${i}` : ""), import.meta.url).href);
      late(false);
      return m;
    } catch (e) {
      console.warn("sync: notebooks on this page:", e);
      late(true);
      await new Promise<void>((r) => {
        const go = () => { clearTimeout(t); removeEventListener("online", go); r(); }, t = setTimeout(go, Math.min(60_000, 2000 * 2 ** i));
        addEventListener("online", go);
      });
    }
  }
}

/** Whether `w` has something of that sync here, now or left from before (its controls are the notebook page's), other than that
 *  My files has these files. */
export function olderSync(w: Workspace): boolean {
  const s = SyncOwner.of(w).view().s;
  return s.state !== "off" || (!!s.used && s.reason !== MY_FILES_REASON);
}

/** Starts `w`'s sync owner, and follows the notebooks' switch: whether it did. `late`: whether notebooks wait for the code
 *  that carries them, a fetch of it having failed. */
export async function startPageSync(w: Workspace, late: (on: boolean) => void = () => {}): Promise<boolean> {
  if ((await detectOldSync(w)).old) return false;
  const owner = SyncOwner.of(w).start();
  void docSyncHere(w, owner, late).catch((e) => console.warn("sync: notebooks on this page's connection:", e));
  return true;
}

async function docSyncHere(w: Workspace, owner: SyncOwner, late: (on: boolean) => void) {
  const allowed = await docSyncAllowed({ origin: location.origin, fetch: globalThis.fetch.bind(globalThis), clientRunning: () => owner.clientRunning() });
  if (!allowed) return;
  const { DocSync, pageDocKeys } = await notebookSync(late);
  await followDocSync({
    // (a document's changes stored from another device: its Files entry's last-modified time, here too; and the
    // account's end-to-end keys, read now, from the client the owner started (doc-keys.ts))
    makeDocs: () => new DocSync({ onPage: (p) => void w.touch(p.doc, p.at).catch(() => {}), keys: pageDocKeys(owner) }),
    makeChannel: () => (typeof BroadcastChannel === "function" ? new BroadcastChannel(docSyncChannel(w.ws.name)) : null),
    journalActive: () => w.journalActive(),
    setDocs: (docs) => owner.setDocs(docs),
    warn: (...a) => console.warn(...a),
  });
  // (a notebook in this page's pane: said to whichever page has the connection, this one too)
  if (typeof BroadcastChannel !== "function") return;
  const ch = new BroadcastChannel(docSyncChannel(w.ws.name));
  docsSyncHere({ saved: (id) => ch.postMessage({ kick: id }), pull: (id) => ch.postMessage({ pull: id }) });
}
