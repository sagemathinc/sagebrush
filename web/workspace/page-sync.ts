// This browser's account sync on a page that isn't the notebook page (the Agents page, both its UIs): the page's sync
// owner started (sync-owner.ts), and the switch for notebooks' contents followed (doc-sync-switch.ts), exactly as the
// notebook and board page (web/board/page.ts) starts them. The owner runs a client only while sync is on in this browser
// for the account signed in (nothing at all otherwise), keeps its outbox and timers across reloads, and holds the
// account's sender lock in one tab at a time, so a page that starts it too never makes a second sender.
//
// Before this, the Agents page never started it: its classic file browser read the owner's line (browser.ts) and the
// next UI's Files tree (page/files.ts) didn't touch it, so changes made from that page went up only once a notebook page
// was opened, and nothing it held was sent while it was the only tab.
import type { Workspace } from "./api";
import { SyncOwner } from "./sync-owner";
import { DocSync } from "./doc-sync";
import { pageDocKeys } from "./doc-keys";
import { docSyncAllowed, followDocSync, docSyncChannel } from "./doc-sync-switch";

const started = new WeakSet<Workspace>();

/** Starts `w`'s sync owner and follows the notebooks' switch, once per workspace; returns the owner. */
export function startPageSync(w: Workspace): SyncOwner {
  const owner = SyncOwner.of(w);
  if (started.has(w)) return owner;
  started.add(w);
  owner.start();
  void docSyncHere(w, owner).catch((e) => console.warn("sync: notebooks on this page's connection:", e));
  // (localhost only, for the page's tests: the owner this page started)
  if (typeof location !== "undefined" && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) (globalThis as { __pageSync?: unknown }).__pageSync = { owner };
  return owner;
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
}
