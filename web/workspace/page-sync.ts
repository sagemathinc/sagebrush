// The account's sync on the Agents page: the page's sync owner started (sync-owner.ts), and the switch for notebooks' contents
// followed (doc-sync-switch.ts), as the board page (web/board/page.ts) does. The owner runs a client only while sync is on in
// this browser for the account signed in, with the account's keys, and in one tab at a time.
//
// What an earlier version synced as it is, before sync was encrypted, is left alone here: nothing of it is started, nor
// cleared (the notebook page's owner does that), and Files asks what is to become of it (my-files-other.ts).
import type { Workspace } from "./api";
import { SyncOwner } from "./sync-owner";
import { DocSync } from "./doc-sync";
import { pageDocKeys } from "./doc-keys";
import { docSyncAllowed, followDocSync, docSyncChannel } from "./doc-sync-switch";
import { detectOldSync } from "./sync-old";
import { docsSyncHere } from "./doc-tell";

/** Starts `w`'s sync owner, and follows the notebooks' switch: whether it did. */
export async function startPageSync(w: Workspace): Promise<boolean> {
  if ((await detectOldSync(w)).old) return false;
  const owner = SyncOwner.of(w).start();
  void docSyncHere(w, owner).catch((e) => console.warn("sync: notebooks on this page's connection:", e));
  return true;
}

async function docSyncHere(w: Workspace, owner: SyncOwner) {
  const allowed = await docSyncAllowed({ origin: location.origin, fetch: globalThis.fetch.bind(globalThis), clientRunning: () => owner.clientRunning() });
  if (!allowed) return;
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
