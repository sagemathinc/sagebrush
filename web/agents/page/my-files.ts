// The Agents page's My files (the next UI; web/workspace/my-files.ts): once the person is signed in
// and the workspace is open, My files starts from the Cloud chunk (sagebrush-cloud.js, so its core and sync load only
// here). Where the site has it, the Files tree's place for this browser's files becomes "☁ My files" with its status line
// (saved, waiting to sync, offline, a conflict); where it doesn't (no /api/cloud/v1, signed out), nothing changes.
// Also here: what the account control flushes before a sign-in or a sign-out (workspace/account.ts): the open files'
// edits, then My files' changes; and what it counts as not in Cloud yet.
// (first, as the modules that add to these may start before this one is through: told.ts)
import { myFilesSubs as subs } from "./told";
import type { Leaving, MyFiles, MyFilesView } from "../../workspace/my-files";
import type { Chats } from "../../workspace/my-files-first";
import type { KeysUI, Notice } from "../../workspace/my-files-keys-ui";
import type { TrashItem } from "../../workspace/files-tree";
import type { CloudPast } from "../notebook-past";
import { confirmedIndex } from "../../workspace/sync-confirmed";
import type { HistoryUI } from "../../workspace/files-history";
import { SyncOwner } from "../../workspace/sync-owner";
import { goingAlong } from "./files";
import { FILES } from "./home";
import { letFilesGo, openFiles } from "./pane";
import { foldersOf, folderMoved } from "../om/folder";
import { save, state } from "./session";
import { knowOwner } from "../../workspace/account";
import type { AccountHosts } from "../../workspace/hostlink/account-hosts";
import { accountChanged, setAccountHere } from "./account-here";
import { ownerNow } from "../../workspace/hostlink/sign-out";
import { follow, noAccountHosts } from "./host-follow";
import { hosts, workspace } from "./state";
import { toast } from "./dom";
import { uiNext } from "./ui-flag";
import { filesBound, filesLocked, lockedFor, signedInHere, unreadSince } from "../../workspace/signed-in";
import { endSignInAgain } from "../../workspace/sign-in-again";
import { accountHash } from "../../sync-protocol/protocol";

// (who was signed in here as this page loaded, and when: a file made on this page before its account was read (offline,
//  or the account's lookup failed) is that account's once it's read as the same one (signed-in.ts); so is one made on a
//  page loaded before that never had its account read, closed since)
const loadedAt = Math.min(Date.now(), unreadSince()), signedInAtLoad = signedInHere();

endSignInAgain();

let account: string | null = null, email = "";
let mf: MyFiles | null = null;
let ui: KeysUI | null = null;
let chunk: { showVersions(mf: MyFiles, path: string, ui: HistoryUI): Promise<void>; showDeleted(mf: MyFiles, box: HTMLElement, draw: (t: TrashItem, into: HTMLElement) => void): Promise<void> } | null = null;
let view: MyFilesView | null = null, told: MyFilesView | null = null; // (as My files says it; `told`: without `late`)
let starting: Promise<void> | null = null;
/** its code couldn't be loaded */
let failed = false;

/** My files' view while it's on here (null: not offered here, the tree shows This browser as before). */
export const myFilesView = (): MyFilesView | null => view;
/** The account's sync waits for the code that carries notebooks (workspace/page-sync.ts), or no longer: said in My files' line. */
let late = false;
export function notebooksLate(on: boolean) { if (late === on) return; late = on; seen(); for (const f of [...subs]) f(); }
const seen = () => {
  let line = told?.line ?? "";
  // (in Cloud, but nobody could open it once this browser is cleared: "saved" would be taken for safe)
  const unsafe = told?.state === "saved" && ui?.unsafe();
  if (unsafe) line = line.replace(/^saved/, `not safe yet: ${unsafe} your recovery code`);
  if (late) line += " · notebooks aren't syncing yet: trying again";
  view = told && { ...told, line };
};
/** The signed-in account's address, as Files says whose My files these are. */
export const accountEmail = () => email;
/** What Files calls this browser's files now. */
export const hereName = () => (view ? "My files" : "This browser");
/** Why this browser's file `name` can't be shown while its files are closed here. */
export const whyClosed = (name: string): string => !filesLocked() ? `This browser's storage couldn't be opened, so ${name} can't be shown.`
  : signedInHere() ? `${name} is in another account's My files. Sign in as that account to open it here. Nothing of it is lost.`
    : `You're signed out. Sign in to open ${name} from your My files. Nothing of it is lost.`;
/** My files itself, once started (the notice's actions). */
export const myFiles = (): MyFiles | null => mf;
/** What My files' keys wait for, said at the top of Files (null: nothing). */
export const myFilesKeys = (): Notice | null => (view ? ui?.notice() ?? null : null);
/** The list of the account's browsers, for the account's menu, once this one is among them (null: not). */
export const myBrowsers = (): (() => void) | null => (view && ui?.has ? () => void ui!.browsers() : null);
/** How much of My files this device holds, for its place's menu, where it holds the recent ones only (null: all). */
export const mySpace = (): (() => void) | null => (view?.recent && ui ? () => void ui!.space() : null);
/** Whether something in that list is worth a look: a dot in the account's menu, no more. */
export const browsersLook = (): boolean => !!view && !!ui?.has && ui.needsLook();
/** Shows the earlier versions of My files' file at `path`; null while My files isn't on here. */
export const earlierVersions = (path: string, ui: HistoryUI): (() => void) | null => {
  const m = mf, c = chunk;
  return m && c && view ? () => void flushOpen().then(() => c.showVersions(m, path, ui)) : null;
};
/** …and what they are, for a notebook's TimeTravel (../notebook-past.ts); null while My files isn't on here. */
export const cloudVersions = (path: string): CloudPast | null => {
  const m = mf;
  return m && view ? { versions: async () => (await m.history()).versions(path.slice(1).normalize("NFC")), read: async (v) => (await m.history()).read(v) } : null;
};
/** Shows My files' deleted files that only Cloud has, in the Trash's dialog; null while My files isn't on here. */
export const deletedFiles = (): ((box: HTMLElement, draw: (t: TrashItem, into: HTMLElement) => void) => void) | null => {
  const m = mf, c = chunk;
  return m && c && view ? (box, draw) => void c.showDeleted(m, box, draw) : null;
};
/** `f` whenever the view changes; returns the unsubscribe. */
export function onMyFiles(f: () => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}

/** The open files' edits written (every pane's, at most what each needs). */
const flushOpen = () => Promise.all([...hosts.values()].map((h) => Promise.resolve().then(() => h.flush?.()).catch(() => {})));

/** Once My files has opened here, or can't: whether it has. (It starts only once the account and the workspace are there.) */
async function opened(): Promise<boolean> {
  while (!mf && !failed) await (starting ?? new Promise((r) => setTimeout(r, 200)));
  return mf ? mf.opened() : false;
}

/** Whether My files is still opening here, and this browser's files are its copy. */
const yetToOpen = (): boolean => { const b = filesBound(); return !(mf?.sync || !uiNext() || b === null || lockedFor(b)); };

/** What Python changed in this browser's files and is still being saved (notebook/page-kernel.ts); undefined: no notebook ran here. */
const saving = () => (globalThis as { __sbFilesSaving?: { any(): boolean; settled(): Promise<void> } }).__sbFilesSaving;

// (the account control's hooks: before a sign-in or sign-out, the open files saved and My files' changes sent; then what
//  still isn't in Cloud, counted)
Object.assign(((globalThis as { __sbAccountHooks?: object }).__sbAccountHooks ??= {}), {
  flush: async () => { await flushOpen(); await saving()?.settled(); await starting; if (mf) await mf.flush(8000); },
  // (My files not here yet, and these files are its copy: not known, never "none")
  unsent: async () => { const b = filesBound(); return mf ? mf.pendingNow() : b !== null && !lockedFor(b) ? null : 0; },
  // (this browser holds My files' copies: the sign-out is asked in a dialog of its own, which deletes them)
  // (…once it can be: My files still opening, and this browser's files its copy)
  opening: () => (yetToOpen() ? opened() : null),
  asks: () => !!(mf?.sync && ui) || yetToOpen(),
  signOut: (unsent: number | null, leave?: () => Promise<boolean>, more?: string) => (mf?.sync && ui ? ui.signOut(unsent, leave, more) : null),
  begun: async () => (await ui?.begun()) ?? false,
  close: (why: string) => { mf?.stop(); workspace?.letGo(why); },
  others: () => !!workspace?.others,
  saving: () => saving()?.any() ?? false,
  unsaved: () => [...hosts.values()].filter((h) => { try { return !!h.unsaved?.(); } catch { return false; } }).length,
});

/** The signed-in account (its id), when the account control has read it. */
export function setAccount(id: string | null, mail = "") {
  account = id;
  email = mail;
  maybeStart();
  setAccountHere(id);
}
/** The workspace opened (page.ts). */
export function workspaceOpened() {
  // (this browser's files, for the tests: an address of this machine only)
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) (globalThis as { __pageFiles?: unknown }).__pageFiles = { w: workspace, moving: goingAlong };
  maybeStart();
}

// (a file changed here and on another of the person's browsers: said once, by name, where the page is seen: the tree's
//  line has room for a few words only)
let untold: string[] = [];
function copied(paths: string[]) {
  untold.push(...paths);
  if (document.hidden) return void document.addEventListener("visibilitychange", () => { if (untold.length) copied([]); }, { once: true });
  const all = [...new Set(untold)], name = (p: string) => p.slice(p.lastIndexOf("/") + 1);
  untold = [];
  if (all.length) toast(all.length === 1 ? `A file was changed here and on another device. Both versions are kept: the one from here is now ${name(all[0])}.`
    : `${all.length} files were changed here and on another device. Both versions of each are kept: the ones from here are now ${all.slice(0, 2).map(name).join(", ")}${all.length > 2 ? ` and ${all.length - 2} more` : ""}.`, 12_000);
}

// (the folders this browser's chats work in: they go on in them, wherever My files puts them)
const chats: Chats = {
  folders: () => state.threads.flatMap((t) => foldersOf(t)),
  moved(from, to) { if (state.threads.map((t) => folderMoved(t, from, to)).some(Boolean)) save(); },
  // (…and what is open beside them goes along)
  tabs: () => [FILES, ...state.threads].flatMap((t) => t.artifacts.flatMap((a) => (a.path && (a.location ?? "browser") === "browser" ? [a.path] : []))),
  moving: goingAlong,
};

function maybeStart() {
  if (mf || starting || !account || !workspace || !uiNext()) return;
  const ws = workspace, who = account;
  const at = accountHash(who).then((h) => (h === signedInAtLoad && signedInHere() === h ? loadedAt : Date.now()), () => Date.now());
  starting = Promise.all([import(/* @vite-ignore */ new URL("../sagebrush-cloud.js", import.meta.url).href), at]).then(([m, since]: [NonNullable<typeof chunk> & { bootMyFiles(ws: unknown, o: { account: string; email: string; since?: number; nudgeWorkspaceSync?: () => void; finishRead?: ReturnType<typeof confirmedIndex>; chats?: Chats; leave?: (over: Promise<void>) => Leaving; open?: () => string[]; ours?: () => Promise<boolean> }): { mf: MyFiles; ui: KeysUI; hosts: AccountHosts | null } }, number]) => {
    chunk = m;
    const r = m.bootMyFiles(ws, { account: who, email, since, nudgeWorkspaceSync: () => SyncOwner.of(ws).nudge("off"), finishRead: confirmedIndex(ws), chats, leave: letFilesGo, open: openFiles, ours: async () => (await knowOwner()) === "in" && ownerNow() === who });
    ({ mf, ui } = r);
    if (r.hosts) follow(r.hosts); else noAccountHosts();
    mf.onCopied = copied;
    let keyed = "";
    const tell = () => { for (const f of [...subs]) try { f(); } catch (e) { console.warn("my files:", e); } };
    // (whether this browser has the account's keys by now)
    mf.onChange((v) => { told = v.state === "unavailable" ? null : v; if (!told) noAccountHosts(); seen(); tell(); if (keyed !== (keyed = JSON.stringify([v.state, v.need]))) accountChanged(); });
    ui.onChange(() => { seen(); tell(); });
  }).catch((e) => { failed = !mf; if (failed) noAccountHosts(); console.warn("my files:", e); }).finally(() => { starting = null; });
}
