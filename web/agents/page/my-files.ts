// The Agents page's My files (the next UI; web/workspace/my-files.ts, William, Dec 21 2026): once the person is signed in
// and the workspace is open, My files starts from the Cloud chunk (sagebrush-cloud.js, so its core and sync load only
// here). Where the site has it, the Files tree's place for this browser's files becomes "☁ My files" with its status line
// (saved, waiting to sync, offline, a conflict); where it doesn't (no /api/cloud/v1, signed out), nothing changes.
// Also here: what the account control flushes before a sign-in or a sign-out (workspace/account.ts): the open files'
// edits, then My files' changes; and what it counts as not in Cloud yet.
import type { MyFiles, MyFilesView } from "../../workspace/my-files";
import { SyncOwner } from "../../workspace/sync-owner";
import { hosts, workspace } from "./state";
import { uiNext } from "./ui-flag";

let account: string | null = null;
let mf: MyFiles | null = null;
let view: MyFilesView | null = null;
let starting = false;
const subs = new Set<() => void>();

/** My files' view while it's on here (null: not offered here, the tree shows This browser as before). */
export const myFilesView = (): MyFilesView | null => view;
/** My files itself, once started (the notice's actions). */
export const myFiles = (): MyFiles | null => mf;
/** `f` whenever the view changes; returns the unsubscribe. */
export function onMyFiles(f: () => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}

/** The open files' edits written (every pane's, at most what each needs). */
const flushOpen = () => Promise.all([...hosts.values()].map((h) => Promise.resolve().then(() => h.flush?.()).catch(() => {})));

// (the account control's hooks: before a sign-in or sign-out, the open files saved and My files' changes sent; then what
//  still isn't in Cloud, counted)
(globalThis as { __sbAccountHooks?: unknown }).__sbAccountHooks = {
  flush: async () => { await flushOpen(); if (mf) await mf.flush(8000); },
  unsent: async () => (mf ? mf.pendingNow() : 0),
};

/** The signed-in account (its id), when the account control has read it. */
export function setAccount(id: string | null) {
  account = id;
  maybeStart();
}
/** The workspace opened (page.ts). */
export function workspaceOpened() {
  maybeStart();
}

function maybeStart() {
  if (mf || starting || !account || !workspace || !uiNext()) return;
  const ws = workspace, who = account;
  starting = true;
  import(/* @vite-ignore */ new URL("../sagebrush-cloud.js", import.meta.url).href).then((m: { bootMyFiles(ws: unknown, o: { account: string; nudgeWorkspaceSync?: () => void }): MyFiles }) => {
    mf = m.bootMyFiles(ws, { account: who, nudgeWorkspaceSync: () => SyncOwner.of(ws).nudge("off") });
    mf.onChange((v) => {
      view = v.state === "unavailable" ? null : v;
      for (const f of [...subs]) try { f(); } catch (e) { console.warn("my files:", e); }
    });
  }).catch((e) => console.warn("my files:", e)).finally(() => { starting = false; });
}
