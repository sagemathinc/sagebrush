// My files: a signed-in person's files are Cloud ▸ My files everywhere, and this browser's storage
// is a cache of them, never a place of its own; Sagebrush keeps working without the network, and what was made or changed
// meanwhile is saved to Cloud when it's back ("local first").
//
// - My files is the account's own volume on /api/cloud/v1 (GET/POST own), made by the first browser that opens it, and
//   opened with this browser's keys (MyFilesKeys; my-files-keys.ts), which no storage or message of this file's holds.
// - Its local copy is this browser's workspace (every file, notebook and board; my-files-ws.ts), so everything that
//   reads and writes the workspace (the Files tree, the editors, agents, history) works on My files, offline too.
// - One sync owns those files: VolumeSync (cloud-volume.ts). Once this workspace is the account's copy (my-files-bind.ts)
//   the workspace's own account sync (/api/sync/v1, sync-owner.ts) runs no client here, in any tab.
// - One tab per browser syncs, under a Web Lock; the others show its state (a BroadcastChannel) and their own count of
//   changes waiting. The holder syncs on every change (a moment after), when the browser is back online, and when Cloud
//   says the volume moved (my-files-feed.ts: a change from elsewhere). While that feed is up, it looks by itself only
//   every pullUpMs, for a message that got lost; while it isn't, every pullMs and when the page is shown again.
// - A look that finds nothing says nothing: the view is given out only when something in it changed.
// - A file goes up only when it is the account's (my-files-bind.ts owners, by identity): made here while this account
//   was signed in (said with the file, in its own save, or seen by My files in any tab), pulled from its My files, or moved into it by the person. The files
//   that were here before this browser became the account's copy, and any made while nobody (or another account) was
//   signed in here, are held back until the person moves them into My files ("Move them to Cloud"): nothing goes up
//   without their word, nothing is dropped. Where the volume has a file at a held file's path, the held one is moved
//   aside (a conflict copy, still held, still only here) and the volume's written at its name.
// - Bound to one account: another account signed in here gets no sync (said), and this account's files stay as they are;
//   the files made meanwhile are that other account's, kept here and never sent to this one's Cloud.
//
// Never lost, on any path: every change is in this browser's storage first; a sync that fails, or a reload in the middle
// of one, moves no base and removes nothing (VolumeSync's rules); changed on two devices, both are kept (a conflict copy)
// and said; a write the browser's storage refuses (full) is said, and nothing of the volume's is taken as removed.
import type { Workspace, Entry } from "./api";
import { CloudClient, CloudError } from "./cloud-client";
import { pageDevice } from "./cloud-device";
import type { Repo } from "./cloud-core";
import { VolumeSync, type BaseStore, type SyncState } from "./cloud-volume";
import { Feed } from "./my-files-feed";
import { myFilesFiles, identOf, DRIVE_FOLDER } from "./my-files-ws";
import { readMyFiles, takeMade, updateMyFiles, ownersOf, claimFor, type MyFilesBinding } from "./my-files-bind";
import { accountStill, awayFrom, forgetAway, setFilesBound, signedInHere, signedInSince, unreadSince, SIGNED_IN_EVENT, SIGNED_IN_KEY, UNREAD_KEY } from "./signed-in";
import { WS_DB } from "./db";
import { TRASH } from "./paths";
import { syncOffIf } from "./sync-pins";
import { accountHash } from "../sync-protocol/protocol";

export const MY_FILES = {
  /** others' changes looked for this often while the page is visible and the feed isn't up; what failed, or waits, tried
   *  again this often in any case */
  pullMs: 30_000,
  /** …and this often while the feed is up, which tells of each */
  pullUpMs: 5 * 60_000,
  /** a local change is synced this long after it (a burst of saves goes up as one) */
  settleMs: 800,
  /** the pending count read again at most this often */
  countMs: 250,
  /** one request to Cloud at most (its body read included): a connection that hangs fails the sync, which is tried
   *  again, never one that waits for good */
  requestMs: 120_000,
  /** …and this much longer for its body, sent or read: at this many bytes a ms (a slow connection, not a dead one) */
  minRate: 16,
  /** a start that failed (Cloud didn't answer, or answered an error) tried again this long after, as well as when the
   *  browser is back online */
  retryMs: 15_000,
  /** keys that weren't there looked for again this long after */
  keysMs: 10_000,
};

/** What opens the drive: this browser's keys (my-files-keys.ts). */
export interface MyFilesKeys {
  /** The account's volume `own` opened; null: it has none, and one is made, and claimed. NeedsKeys while something has to
   *  happen first. */
  open(own: string | null): Promise<{ vid: string; repo: Repo }>;
  /** What is kept in memory, forgotten: another account, or nobody, is signed in here now. */
  close(): void;
}
/** My files can't be opened in this browser yet, for want of its keys (`need`: what for). */
export class NeedsKeys extends Error {
  constructor(readonly need: string) { super("My files can't be opened here yet: " + need); this.name = "NeedsKeys"; }
}

/** fetch, each request given up after MY_FILES.requestMs, and longer by its body's size (a file going up or coming down
 *  on a slow connection gets there); its body too: the abort reaches a body still being read. */
export const timedFetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
  const c = new AbortController();
  const giveUp = (bytes: number) => setTimeout(() => c.abort(new Error("Cloud didn't answer in time")), MY_FILES.requestMs + bytes / MY_FILES.minRate);
  const t = giveUp(init.body instanceof Uint8Array ? init.body.byteLength : 0);
  try {
    const r = await fetch(input, { ...init, signal: c.signal });
    const part = /^bytes=(\d+)-(\d+)$/.exec((init.headers as Record<string, string> | undefined)?.range ?? "");
    giveUp(Number(r.headers.get("content-length")) || (part ? Number(part[2]) - Number(part[1]) : 0));
    return r;
  } finally { clearTimeout(t); }
};

export type MyFilesState =
  | "starting"
  /** no /api/cloud/v1 here (another site, or not allowed): My files isn't offered; the page keeps This browser */
  | "unavailable"
  /** this browser's files are another account's My files copy: nothing synced for this one */
  | "other-account"
  /** not opened here yet, for want of keys: changes are kept here and wait */
  | "locked"
  | "saved" | "waiting" | "syncing" | "offline" | "error" | "missing" | "compaction";

export type MyFilesView = {
  state: MyFilesState;
  /** changes here the volume doesn't have yet */
  pending: number;
  /** conflict copies made by a sync, still there: both versions kept */
  conflicts: string[];
  /** files from before, not moved into My files yet */
  held: number;
  /** files over the volume's per-file limit: kept here, never sent (not counted as waiting) */
  tooLarge?: string[];
  /** files in Cloud this browser can't take (a document of a later version, a name not allowed here): only there */
  unread?: string[];
  /** names Cloud and this browser can't both have (a file where the other has a folder, say): each stays where it is */
  nameTaken?: string[];
  /** …those of which both versions can't be kept side by side, for the path leaves no room for a copy's name */
  tooLong?: string[];
  /** whether this tab is the one that syncs */
  holder: boolean;
  /** the status line's words */
  line: string;
  message?: string;
  quota?: boolean;
  vid?: string;
};

export type MyFilesHost = {
  ws: Workspace;
  /** the signed-in account's id */
  account: string;
  keys: MyFilesKeys;
  /** this browser's name in conflict copies */
  device: string;
  client?: CloudClient;
  /** the workspace sync's owners told to look again (this page's, and every tab's through its channel) */
  nudgeWorkspaceSync?(): void;
  /** where the sync's base, aliases and conflicts are kept (localStorage) */
  store?: BaseStore;
  locks?: LockManager | null;
  online?: () => boolean;
  /** tests: VolumeSync's hooks */
  hooks?: ConstructorParameters<typeof VolumeSync>[1]["hooks"];
  /** the account signed in here now (its hash; "" none; null not known): signed-in.ts by default */
  signedIn?: () => string | null;
  /** files made here from this time on are the account's, while it stays signed in here (the page's load, when the
   *  account it read is the one that was signed in before it loaded); the start by default */
  since?: number;
};

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
/** `all` without `those` and what is in a folder at one of their names (undefined when none is left). */
const apartFrom = (all: string[] | undefined, those: string[] | undefined) => { const left = all?.filter((p) => !those?.some((q) => p === q || p.startsWith(q + "/"))); return left?.length ? left : undefined; };
const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** The status line: saved, waiting to sync, offline, a conflict; and why it can't sync, when it can't. */
export function lineOf(v: Pick<MyFilesView, "state" | "pending" | "conflicts" | "message" | "quota" | "tooLarge" | "unread" | "nameTaken" | "tooLong">): string {
  const waiting = v.pending > 0 ? `${plural(v.pending, "change")} waiting to sync` : "";
  let s: string;
  switch (v.state) {
    case "starting": s = "opening…"; break;
    case "unavailable": s = "on this device"; break;
    case "other-account": s = "this browser holds another account's My files: nothing is synced for you here"; break;
    case "locked": s = `not syncing yet${waiting ? ` · ${waiting}` : ""}`; break;
    case "offline": s = `offline · ${waiting || "everything is saved in this browser"}`; break;
    case "syncing": s = v.pending > 0 ? `saving ${plural(v.pending, "change")} to Cloud…` : "checking Cloud…"; break;
    case "waiting": s = waiting; break;
    case "saved": s = "saved"; break;
    case "error": s = v.quota ? `this browser's storage is full: nothing was lost; free some space${waiting ? ` · ${waiting}` : ""}` : `couldn't sync: ${v.message ?? "unknown error"}${waiting ? ` · ${waiting}` : ""}`; break;
    case "missing": s = "My files is missing in Cloud: every file is kept here, nothing is synced"; break;
    case "compaction": s = `Cloud needs tidying before more changes go up: your files are kept here${waiting ? ` · ${waiting}` : ""}`; break;
  }
  if (v.conflicts.length) s += ` · conflict: both versions kept (${v.conflicts.length === 1 ? nameOf(v.conflicts[0]) : plural(v.conflicts.length, "copy", "copies")})`;
  if (v.tooLarge?.length) s += ` · kept only here, too large for Cloud (over 64 MiB): ${v.tooLarge.length === 1 ? nameOf(v.tooLarge[0]) : plural(v.tooLarge.length, "file")}`;
  if (v.unread?.length) s += ` · only in Cloud, can't be opened here: ${v.unread.length === 1 ? nameOf(v.unread[0]) : plural(v.unread.length, "file")}`;
  if (v.nameTaken?.length) s += ` · not synced, something else has the name (rename one): ${v.nameTaken.length === 1 ? nameOf(v.nameTaken[0]) : plural(v.nameTaken.length, "file")}`;
  if (v.tooLong?.length) s += ` · not synced, Cloud has another version and the path is too long to keep both (rename or move it): ${v.tooLong.length === 1 ? nameOf(v.tooLong[0]) : plural(v.tooLong.length, "file")}`;
  return s;
}

type Msg =
  | { t: "view"; view: MyFilesView; tooLargeAt?: Record<string, string> }
  | { t: "view?" }
  | { t: "flush"; id: string }
  | { t: "flushed"; id: string; pending: number | null }
  /** a tab that doesn't sync is visible: others' changes are looked for, also while the one that does is hidden */
  | { t: "look" }
  /** the binding changed in another tab (files moved into My files): counted again, synced by the holder */
  | { t: "changed" }
  /** this browser's keys changed in another tab: each opens the volume again */
  | { t: "keys" };

/** Whether the last to make a conflict copy of the file at `path` was `device` (conflictName, cloud-volume.ts). */
const copyBy = (path: string, device: string) => /.* \(conflict, ([^()]*?)(?: \d+)?\)[^/]*$/.exec(path)?.[1] === device;

export class MyFiles {
  view: MyFilesView = { state: "starting", pending: 0, conflicts: [], held: 0, holder: false, line: "opening…" };
  sync: VolumeSync | null = null;
  binding: MyFilesBinding | null = null;
  private readonly h: MyFilesHost;
  private readonly client: CloudClient;
  private readonly store: BaseStore | null;
  private subs = new Set<(v: MyFilesView) => void>();
  private ch: BroadcastChannel | null = null;
  private holderView: MyFilesView | null = null;
  private stopped = false;
  private releaseLock: (() => void) | null = null;
  private timers: (() => void)[] = [];
  private settle: ReturnType<typeof setTimeout> | null = null;
  private counting: ReturnType<typeof setTimeout> | null = null;
  /** something changed while the count was read: read again */
  private countAgain = false;
  /** when the sync now running started */
  private askedAt = 0;
  /** when a sync last ended well, and the volume's generation then */
  private lookedAt = 0;
  private at = 0;
  /** Cloud's word that volumes move (the tab that syncs) */
  private feed: Feed | null = null;
  /** the newest generation it told of, not seen here yet, and when */
  private told: { generation: number; at: number } | null = null;
  /** the view as it was last given out */
  private given = "";
  private syncState: SyncState | null = null;
  /** files too large for Cloud, by path, at the SHA-256 they were too large at (a file changed since is waiting again) */
  private tooLarge = new Map<string, string>();
  private unlocking: Promise<boolean> | null = null;
  private opening: Promise<boolean> | null = null;
  /** keys that weren't there aren't looked for before this time */
  private keysAt = 0;
  /** this account's hash */
  private me = "";
  /** files made here from this time are this account's, while it is the one signed in here */
  private since: number | null = null;
  private observing = false;
  private claiming: ReturnType<typeof setTimeout> | null = null;
  private retrying = false;
  /** the start now running */
  private startRun: Promise<unknown> | null = null;
  /** another tab asks for a look at Cloud (the tab that syncs) */
  private lookNow: (() => void) | null = null;

  constructor(h: MyFilesHost) {
    this.h = h;
    this.client = h.client ?? new CloudClient("", { fetch: timedFetch, device: pageDevice });
    this.store = h.store ?? (typeof localStorage === "undefined" ? null : { get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v) });
  }

  onChange(f: (v: MyFilesView) => void): () => void {
    this.subs.add(f);
    f(this.view);
    return () => this.subs.delete(f);
  }
  private set(v: Partial<MyFilesView>) {
    const next = { ...this.view, ...v };
    next.line = lineOf(next);
    this.view = next;
    // (as it was: nobody is told, and nothing is drawn again)
    const tooLargeAt = Object.fromEntries(this.tooLarge), given = JSON.stringify([next, tooLargeAt]);
    if (given === this.given) return;
    this.given = given;
    for (const f of this.subs) try { f(next); } catch (e) { console.warn("my files:", e); }
    if (next.holder) this.post({ t: "view", view: next, tooLargeAt });
  }
  private online() { return this.h.online ? this.h.online() : typeof navigator === "undefined" || navigator.onLine !== false; }
  private post(m: Msg) { try { this.ch?.postMessage(m); } catch {} }

  /** Opens My files for the account: unavailable, another account's, locked, or syncing (this tab or another). A start
   *  that fails (Cloud's error, no answer) says so and is tried again (MY_FILES.retryMs, and when back online). */
  start(): Promise<MyFilesView> {
    const run = this.startIt();
    this.startRun = run;
    return run;
  }
  private async startIt(): Promise<MyFilesView> {
    try { return await this.startOnce(); }
    catch (e) {
      if (this.stopped) return this.view;
      const message = e instanceof Error ? e.message : String(e);
      this.set(this.online() && !/fetch|network|NetworkError|Load failed|in time/i.test(message) ? { state: "error", message } : { state: "offline", message });
      this.retryStart();
      return this.view;
    }
  }
  private async startOnce(): Promise<MyFilesView> {
    const { ws } = this.h;
    // (every request says this account: Cloud refuses it once another's session is the one signed in here)
    const me = (this.me = this.client.account = await accountHash(this.h.account));
    this.since ??= this.h.since ?? Date.now();
    let bound = await readMyFiles(ws);
    if (bound === "unreadable") { this.set({ state: "error", message: "this browser's My files record can't be read; nothing is synced (reload, or see Storage)" }); return this.view; }
    // (another account's copy: nothing synced; the files made here meanwhile are this account's, never the other's)
    if (bound && bound.account !== me) { this.observe(); this.set({ state: "other-account" }); return this.view; }
    // (the account's own volume, asked once: no route here (404) is "unavailable", unless this browser is its copy
    //  already, which stays My files offline too; any other failure (offline) is retried as the browser comes back)
    let own: string | null | undefined;
    try { own = await this.client.ownVolume(); }
    catch (e) {
      // (an account with a key chain, in a browser that isn't one of its devices: said, with what to do, and tried again)
      if (e instanceof CloudError && (e.code === "device" || e.code === "removed") && !bound) { this.set({ state: "error", message: e.message }); this.retryStart(); return this.view; }
      if (e instanceof CloudError && (e.status === 404 || e.status === 401 || (e.status === 403 && e.code !== "account")) && !bound) { this.set({ state: "unavailable" }); return this.view; }
      if (!bound) { this.set({ state: "offline", message: e instanceof Error ? e.message : String(e) }); this.retryStart(); return this.view; }
    }
    let repo: Repo | null = null;
    let vid = bound?.vid ?? own ?? null;
    if (!bound) {
      // (not this account's copy yet: it becomes one only once its volume is open here, so a browser without keys stays as it
      //  was, its workspace sync too)
      const opened = await this.opened(own ?? null);
      if (!opened) { this.set({ state: "locked" }); this.retryStart(); return this.view; }
      ({ vid, repo } = opened);
      bound = await this.bindNow(me, vid);
      // (signed out while it was becoming one: it isn't one)
      if (!bound) { this.set({ state: "locked" }); this.retryStart(); return this.view; }
      if (bound === "unreadable" || bound.account !== me) { this.set({ state: bound !== "unreadable" ? "other-account" : "error" }); return this.view; }
    } else if (own && own !== bound.vid) {
      // (the account's own volume isn't the one this copy was made with: kept as it was, said; nothing synced)
      this.set({ state: "error", message: "this browser's copy belongs to another My files volume of your account; nothing is synced" });
      return this.view;
    }
    this.binding = bound;
    if (ws.ws.name === WS_DB) setFilesBound(me);
    ws.filesOf = me;
    await this.endOldSync();
    this.observe();
    this.attach(vid!, this.away() ? null : repo);
    return this.view;
  }

  // ---- whose files are whose (my-files-bind.ts owners)
  private signedIn(): string | null { return this.h.signedIn ? this.h.signedIn() : signedInHere(); }
  /** Whether files made now are this account's: it is the one signed in here (never one this tab only remembers). */
  private following(): boolean { return !!this.me && this.signedIn() === this.me; }
  /** Made while this account was signed in here: since it was read as the one (moved on whenever another account, or
   *  nobody, was in between). */
  private madeHere(e: Entry): boolean {
    return e.kind !== "folder" && !e.trashed && !DRIVE_FOLDER.test(e.path.slice(1)) && this.following() && e.created >= Math.max(this.since ?? Infinity, signedInSince());
  }
  private claimable(e: Entry): boolean { return this.madeHere(e) && e.created < unreadSince(); }
  /** Made while a page here has asked who is signed in and has no answer yet: this account's once it's read as the same
   *  one, another's if not. Counted as waiting until then, and not sent. */
  private undecided(e: Entry): boolean { return this.madeHere(e) && e.created >= unreadSince(); }
  /** The files made here while this account is signed in, given to it (those nobody owns, not held): the binding after. */
  private async claim(entries: Entry[]): Promise<MyFilesBinding | null> {
    const { ws } = this.h;
    await takeMade(ws);
    const b = await readMyFiles(ws);
    if (!b || b === "unreadable") return null;
    if (!this.following()) return b;
    const held = new Set(b.held), known = ownersOf(b);
    const ids = entries.filter((e) => this.claimable(e)).map((e) => identOf(e)).filter((id) => !held.has(id) && !known.has(id));
    if (!ids.length) return b;
    const after = await updateMyFiles(ws, (cur) => {
      if (!cur || cur === "unreadable" || !this.following()) return undefined;
      const h = new Set(cur.held);
      return claimFor(cur, this.me, ids.filter((id) => !h.has(id)));
    });
    return after && after !== "unreadable" ? after : b;
  }
  /** Which files are this account's, to send (the sync asks at each listing, and before any file is read or written). */
  private async owned(entries: Entry[]): Promise<(e: Entry) => boolean> {
    const b = await this.claim(entries);
    if (!b || b.account !== this.me) return () => false;
    const held = new Set(b.held), owners = ownersOf(b), me = this.me;
    return (e) => { const id = identOf(e); return !held.has(id) && owners.get(id) === me; };
  }
  /** A file pulled from this account's My files, new here: its. */
  private async adopt(e: Entry) {
    await updateMyFiles(this.h.ws, (cur) => (cur && cur !== "unreadable" && cur.account === this.me ? claimFor(cur, this.me, [identOf(e)]) : undefined));
  }
  /** A file of this account's changed while another was signed in here: held back, until the person moves it. */
  private async disown(e: Entry) {
    const id = identOf(e);
    await updateMyFiles(this.h.ws, (cur) => {
      if (!cur || cur === "unreadable") return undefined;
      const owners = Object.fromEntries(Object.entries(cur.owners ?? {}).map(([a, ids]) => [a, ids.filter((x) => x !== id)]));
      return { ...cur, owners, held: [...cur.held.filter((x) => x !== id), id] };
    });
  }
  /** Files made in any tab, given to the account signed in here as they're made; who is signed in followed as it changes. */
  private observe() {
    if (this.observing) return;
    this.observing = true;
    const { ws } = this.h;
    const soon = () => {
      if (this.claiming || this.stopped) return;
      this.claiming = setTimeout(() => {
        this.claiming = null;
        if (this.stopped) return;
        void ws.list("/", { recursive: true }).then((entries) => this.claim(entries)).catch((e) => console.warn("my files: owners", e));
      }, Math.min(MY_FILES.countMs, 100));
    };
    this.timers.push(ws.watch(soon));
    if (typeof addEventListener === "function") {
      const changed = () => { this.lockIfAway(); soon(); this.recount(); this.kick(MY_FILES.settleMs); };
      const storage = (ev: StorageEvent) => { if (ev.key === SIGNED_IN_KEY || ev.key === UNREAD_KEY || ev.key === null) changed(); };
      // (another tab says it by its storage, this one by an event)
      addEventListener("storage", storage);
      addEventListener(SIGNED_IN_EVENT, changed);
      this.timers.push(() => { removeEventListener("storage", storage); removeEventListener(SIGNED_IN_EVENT, changed); });
    }
    this.timers.push(() => { if (this.claiming) clearTimeout(this.claiming); this.claiming = null; });
  }

  private away(): boolean { const who = this.signedIn(); return who !== null && who !== this.me; }
  /** The volume opened (made if the account has none); null while its keys aren't here, or when the account isn't the one
   *  signed in here by then. */
  private async opened(own: string | null): Promise<{ vid: string; repo: Repo } | null> {
    if (this.away()) return null;
    try {
      const o = await this.h.keys.open(own);
      return this.away() ? null : o;
    } catch (e) {
      if (e instanceof NeedsKeys) return null;
      throw e;
    }
  }
  /** Another account, or nobody, is signed in here now: the volume closed and its keys forgotten, in every tab; this
   *  account signed in again, it's opened again. */
  private lockIfAway() {
    if (!this.sync || !this.away()) return;
    this.h.keys.close();
    this.keysAt = 0;
    this.sync.setRepo(null);
    this.feed?.stop();
    this.onSyncState(this.syncState);
  }

  /** Every file here given the id it is known by from now on, before whose it is is written down: a file from before files
   *  had ids is known by its path only until it's moved to the new store. */
  private async withIds() {
    const { ws } = this.h;
    for (const e of await this.everything()) if (e.kind === "file" && !e.fid) await ws.locked(() => ws.migrateOne(e));
  }
  /** Every entry here, Trash's too. */
  private async everything(): Promise<Entry[]> {
    const { ws } = this.h;
    return [...(await ws.list("/", { recursive: true })), ...(await ws.list(TRASH, { recursive: true }))];
  }
  /** This workspace made the account's copy of `vid`, in one transaction: the files here now held back, those in Trash too
   *  (one restored later is held, like any other from before). Null: another account, or nobody, is signed in by then. */
  private async bindNow(account: string, vid: string): Promise<MyFilesBinding | "unreadable" | null> {
    const { ws } = this.h;
    await this.withIds();
    const here = (await this.everything()).filter((e) => e.kind !== "folder" && !DRIVE_FOLDER.test(e.path.slice(1))).map((e) => identOf(e));
    const after = await updateMyFiles(ws, (cur) => (cur === null && !this.away() ? { account, vid, at: Date.now(), held: here } : undefined));
    return after;
  }
  /** The workspace's own sync ended here: its lease turned off, so that no save is noted or kept for it any more, what it
   *  kept let go, and its owners, in every tab, told to look again (bound, they stop). At each start: one cut off between
   *  the binding and this is made good by the next. */
  private async endOldSync() {
    await syncOffIf(this.h.ws, undefined, "myfiles");
    this.h.nudgeWorkspaceSync?.();
  }

  /** The start tried again: when the browser is back online, or after MY_FILES.retryMs (a Cloud that answered an error
   *  and a browser that never went offline), once at a time. */
  private retryStart() {
    if (this.retrying || this.stopped) return;
    this.retrying = true;
    let t: ReturnType<typeof setTimeout> | null = null;
    const off = () => { if (t) clearTimeout(t); t = null; if (typeof removeEventListener === "function") removeEventListener("online", again); };
    const again = () => { off(); this.retrying = false; if (!this.stopped && !this.sync) void this.start(); };
    if (typeof addEventListener === "function") addEventListener("online", again);
    t = setTimeout(again, MY_FILES.retryMs);
    this.timers.push(() => { off(); this.retrying = false; });
  }

  /** This browser's keys changed: opened again now, in every tab. Whether My files opened. */
  unlock(told = false): Promise<boolean> {
    return (this.unlocking ??= (async () => {
      try {
        this.keysAt = 0;
        if (!this.sync) { this.stop(); this.stopped = false; this.observing = false; await this.start(); }
        else if (await this.ensureRepo()) this.kick(0);
        const open = !!this.sync?.unlocked;
        if (open && !told) this.post({ t: "keys" });
        return open;
      } finally { this.unlocking = null; }
    })());
  }

  // ---- the sync, this tab's or another's
  private volume(vid: string, repo: Repo | null): VolumeSync {
    const { ws } = this.h;
    const files = myFilesFiles(ws, { scope: vid, owned: (entries) => this.owned(entries), adopt: (e) => this.adopt(e), away: (at) => awayFrom(this.me, at), disown: (e) => this.disown(e), ...(this.store ? { store: this.store } : {}) });
    // (without a store of its own given, VolumeSync's: the page's, and what it agreed in memory where storage is denied)
    return new VolumeSync(files, { vid, client: this.client, device: this.h.device, ...(repo ? { repo } : {}), ...(this.h.store ? { store: this.h.store } : {}), ...(this.h.hooks ? { hooks: this.h.hooks } : {}) });
  }
  private attach(vid: string, repo: Repo | null) {
    const { ws } = this.h, sync = this.volume(vid, repo);
    this.sync = sync;
    this.set({ vid, state: repo ? "syncing" : "locked" });
    sync.onState((s) => { this.syncState = s; this.onSyncState(s); });
    const unwatch = ws.watch(() => { this.recount(); if (this.view.holder) this.kick(MY_FILES.settleMs); });
    this.timers.push(unwatch);
    // (other tabs: the holder's state, and flush requests)
    if (typeof BroadcastChannel === "function") {
      this.ch = new BroadcastChannel("sagebrush-myfiles:" + ws.ws.name);
      this.ch.onmessage = (ev) => void this.heard(ev.data as Msg);
      this.post({ t: "view?" });
    }
    // (a tab that doesn't sync, visible: the one that does looks for others' changes, though it may be hidden itself)
    if (typeof document !== "undefined") {
      const ask = () => { if (!this.view.holder && document.visibilityState === "visible") this.post({ t: "look" }); };
      const every = setInterval(ask, MY_FILES.pullMs);
      document.addEventListener("visibilitychange", ask);
      this.timers.push(() => { clearInterval(every); document.removeEventListener("visibilitychange", ask); });
    }
    // (the holder: one tab per browser, until it goes)
    const locks = this.h.locks === undefined ? (typeof navigator !== "undefined" ? navigator.locks : null) : this.h.locks;
    if (locks) {
      void locks.request("sagebrush-myfiles:" + ws.ws.name, () => new Promise<void>((release) => {
        if (this.stopped) return release();
        this.releaseLock = release;
        void this.becomeHolder();
      })).catch((e) => console.warn("my files: lock", e));
    } else void this.becomeHolder();
    this.recount();
    // (this browser's storage asked to be kept: My files' copy is in it)
    void navigator.storage?.persist?.().catch(() => {});
  }

  private async becomeHolder() {
    if (this.stopped) return;
    // (taken over from another tab: what that one last said stands until this one finds otherwise)
    const said = this.view.state === "saved" || this.view.state === "waiting";
    this.set({ holder: true, ...(this.online() ? (said ? {} : { state: "syncing" as const }) : { state: "offline" as const }) });
    const feed = (this.feed = new Feed({
      where: (fresh) => this.client.feed(fresh),
      hello: (at) => { const vid = this.sync?.vid ?? "", g = at.get(vid); if (g === undefined) this.kick(0); else this.moved(vid, g); },
      moved: (vid, generation) => this.moved(vid, generation),
    }));
    // (nothing to do but wait for the feed's word)
    const quiet = () => feed.up && this.view.state === "saved" && this.view.pending === 0 && Math.abs(Date.now() - this.lookedAt) < MY_FILES.pullUpMs;
    const kick = () => { if (!quiet()) this.kick(0); };
    const online = () => { feed.check(true); kick(); };
    const offline = () => this.onSyncState(this.syncState);
    const visible = () => { if (document.visibilityState === "visible") { feed.check(); kick(); } };
    this.lookNow = () => { feed.check(); if (!this.sync?.busy) kick(); };
    addEventListener("online", online);
    addEventListener("offline", offline);
    document.addEventListener("visibilitychange", visible);
    // (never asked again of a sync still running: on a connection slower than pullMs a sync, it would run on for good,
    //  never saying saved. This page hidden, the person may be working in another tab: its changes still go up, and it
    //  asks for others' itself ("look"))
    const t = setInterval(() => {
      const seen = document.visibilityState === "visible";
      if (!seen) this.recount();
      if ((seen || this.view.pending > 0 || this.told) && !this.sync?.busy && !quiet()) this.kick(0);
    }, MY_FILES.pullMs);
    this.timers.push(() => { feed.stop(); removeEventListener("online", online); removeEventListener("offline", offline); document.removeEventListener("visibilitychange", visible); clearInterval(t); });
    this.kick(0);
  }

  /** Cloud says the volume is at `generation`: looked at now, unless this browser is there already (its own push), or once
   *  the sync now running ends, if it isn't there then. */
  private moved(vid: string, generation: number) {
    if (vid !== this.sync?.vid || generation <= this.at) return;
    this.told = { generation, at: Date.now() };
    if (!this.sync.busy) this.kick(0);
  }

  /** The volume open here: already, or with this browser's keys (again once the network is back). */
  private ensureRepo(): Promise<boolean> {
    const sync = this.sync;
    if (!sync || this.away()) return Promise.resolve(false);
    if (sync.unlocked) return Promise.resolve(true);
    if (Date.now() < this.keysAt) return Promise.resolve(false);
    return (this.opening ??= (async () => {
      try {
        const o = await this.opened(sync.vid);
        if (o && this.sync === sync) { sync.setRepo(o.repo); return true; }
        if (!o && !this.away()) this.keysAt = Date.now() + MY_FILES.keysMs;
      } catch (e) { console.warn("my files: keys", e); } finally { this.opening = null; }
      return false;
    })());
  }

  /** A sync soon (after `ms`), if this tab holds the sync, it's unlocked and the browser is online. */
  private kick(ms: number) {
    if (!this.view.holder || !this.sync) return;
    if (this.settle) clearTimeout(this.settle);
    this.settle = setTimeout(async () => {
      this.settle = null;
      if (this.stopped || !this.sync) return;
      if (!this.online()) return this.onSyncState(this.syncState);
      if (!(await this.ensureRepo())) return this.onSyncState(this.syncState);
      void this.sync.sync();
    }, ms);
  }

  /** Syncs now and waits for it, up to `ms`: the changes still waiting after (before a sign-out, a sign-in). */
  async flush(ms = 8000): Promise<number | null> {
    const deadline = new Promise<void>((r) => setTimeout(r, ms));
    // (still opening: waited for)
    if (!this.sync) await Promise.race([this.startRun, deadline]);
    if (!this.sync) return this.pendingNow();
    this.sync.files.fresh?.();
    if (this.view.holder) {
      if (this.online() && (await this.ensureRepo())) await Promise.race([this.sync.sync(), deadline]);
    } else if (this.ch) {
      const id = Math.random().toString(36).slice(2);
      await Promise.race([deadline, new Promise<void>((done) => {
        const on = (ev: MessageEvent) => { if ((ev.data as Msg)?.t === "flushed" && (ev.data as { id: string }).id === id) { this.ch?.removeEventListener("message", on); done(); } };
        this.ch!.addEventListener("message", on);
        this.post({ t: "flush", id });
      })]);
    }
    return this.pendingNow();
  }

  /** This browser's changes My files doesn't have yet (none when this browser isn't a copy; null: not known). Counted also
   *  before My files is open, or while it can't be: from what this browser and Cloud last agreed on, kept here. */
  async pendingNow(): Promise<number | null> {
    try {
      let { sync } = this;
      if (!sync) {
        this.me ||= await accountHash(this.h.account);
        const b = await readMyFiles(this.h.ws);
        if (b === "unreadable") return null;
        if (!b || b.account !== this.me) return 0;
        sync = this.sync ?? this.volume(b.vid, null);
      }
      sync.files.fresh?.();
      const p = await sync.pending(), { undecided } = await this.unowned(await this.h.ws.list("/", { recursive: true }));
      return p.paths.filter((x) => !this.isTooLarge(x, p.shas[x])).length + undecided.length;
    } catch { return this.view.pending || null; }
  }
  /** Too large for Cloud as it is now (the version the sync found too large; a file changed since is waiting again). */
  private isTooLarge(path: string, sha: string | null | undefined) {
    const at = this.tooLarge.get(path);
    return at !== undefined && sha !== null && sha !== undefined && at === sha;
  }

  private async heard(m: Msg) {
    if (!m || typeof m !== "object") return;
    if (m.t === "view?" && this.view.holder) this.post({ t: "view", view: this.view, tooLargeAt: Object.fromEntries(this.tooLarge) });
    else if (m.t === "view" && !this.view.holder) {
      this.holderView = m.view;
      // (the holder's files too large for Cloud: named here too, and not counted as waiting)
      this.tooLarge = new Map(Object.entries(m.tooLargeAt ?? {}));
      this.onSyncState(this.syncState);
      this.recount();
    }
    else if (m.t === "flush" && this.view.holder) { const pending = await this.flush(); this.post({ t: "flushed", id: m.id, pending }); }
    else if (m.t === "look") { if (this.view.holder) this.lookNow?.(); }
    else if (m.t === "changed") { this.recount(); this.kick(0); }
    else if (m.t === "keys" && (!this.sync || (this.view.holder && !this.sync.unlocked))) await this.unlock(true);
  }

  // ---- the view
  private onSyncState(s: SyncState | null) {
    if (!this.sync) return;
    if (!this.view.holder) {
      // (another tab syncs: its state, this tab's own count)
      const hv = this.holderView;
      // (none has said anything yet, nor may there be one: "saved" is only ever said once Cloud was asked)
      const alone = this.view.state === "locked" ? "locked" : "syncing";
      this.set({ state: hv && hv.state !== "starting" ? hv.state : this.online() ? alone : "offline", ...(hv?.message ? { message: hv.message } : {}), unread: hv?.unread, nameTaken: hv?.nameTaken, tooLong: hv?.tooLong, ...(hv?.quota ? { quota: true } : { quota: undefined }) });
      return;
    }
    if (!this.sync.unlocked) return this.set({ state: "locked" });
    if (!this.online()) return this.set({ state: "offline" });
    if (!s) return;
    const now = this.view.state;
    switch (s.state) {
      // (a look isn't said by itself, only the first one, and a change being sent: a line that came and went would move the
      //  list each time. What was wrong stays said until a sync gets through)
      case "pulling": this.askedAt = Date.now(); // (and on, as pushing)
      case "pushing":
        if (now === "starting" || now === "locked" || now === "syncing" || (this.view.pending > 0 && (s.state === "pushing" || now === "saved" || now === "waiting"))) this.set({ state: "syncing", message: undefined, quota: undefined });
        break;
      case "idle":
        this.at = s.generation;
        this.lookedAt = Date.now();
        if (!this.stopped) this.feed?.start();
        // (told of a newer one after this look began)
        if (this.told && this.told.generation > this.at && this.askedAt <= this.told.at) this.kick(0);
        else this.told = null;
        if (s.conflicts.length) this.addConflicts(s.conflicts);
        this.tooLarge = new Map(Object.entries(s.too_large_at ?? {}));
        this.set({ state: "saved", message: undefined, quota: undefined, unread: s.unread, nameTaken: apartFrom(s.name_taken, s.too_long), tooLong: s.too_long });
        // (Cloud answered as this account: it is the one signed in here, and everything it changed is sent)
        forgetAway(this.me, this.askedAt);
        if (accountStill(this.me, this.askedAt)) this.kick(0);
        this.recount();
        break;
      case "error": {
        const offline = !this.online() || /fetch|network|Failed to fetch|NetworkError|Load failed/i.test(s.message);
        this.set(offline ? { state: "offline" } : { state: "error", message: s.message, ...(s.quota ? { quota: true } : { quota: undefined }) });
        break;
      }
      case "volume-missing": this.set({ state: "missing" }); break;
      case "needs-compaction": this.set({ state: "compaction" }); break;
    }
  }

  private conflictKey() { return `sagebrush-myfiles-conflicts:${this.sync?.vid ?? ""}`; }
  private keptConflicts(): string[] {
    try { const v = JSON.parse(this.store?.get(this.conflictKey()) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; }
  }
  private addConflicts(paths: string[]) {
    const all = [...new Set([...this.keptConflicts(), ...paths])];
    try { this.store?.set(this.conflictKey(), JSON.stringify(all)); } catch {}
  }

  /** The count of changes waiting, conflict copies still there and files held, read again (at most every countMs). */
  private recount() {
    if (this.counting) { this.countAgain = true; return; }
    this.counting = setTimeout(async () => {
      this.countAgain = false;
      try {
        if (!this.sync) return;
        const { ws } = this.h;
        // (only a copy named before the files are listed can be missing from the list: one made and named meanwhile stays)
        // (…and none while a sync runs: it may just be moving one aside for the volume's, written at its name next; so
        //  it's counted again after)
        const named = this.keptConflicts(), rest = !this.sync.busy, asked = this.askedAt;
        const [p, entries] = await Promise.all([this.sync.pending(), ws.list("/", { recursive: true })]);
        const paths = new Set(entries.map((e) => e.path.slice(1).normalize("NFC")));
        const missing = named.filter((c) => !paths.has(c)), atRest = rest && !this.sync?.busy && this.askedAt === asked;
        if (missing.length && !atRest) this.countAgain = true;
        const { held, undecided } = await this.unowned(entries);
        // (and every one of this account's here with this browser's name in it, listed or not: a tab that takes over from one
        //  just killed may write its own list, a moment old, over the newest names; and one dealt with may be back, changed
        //  on another device)
        const others = new Set([...held, ...undecided]), byName = entries.filter((e) => !e.trashed && !others.has(e) && copyBy(e.path, this.h.device)).map((e) => e.path.slice(1).normalize("NFC"));
        const gone = new Set(atRest ? missing : []), all = this.keptConflicts(), conflicts = [...new Set([...all.filter((c) => !gone.has(c)), ...byName])];
        // (by the tab that syncs only, which adds them: another's list may be a moment old, without the newest)
        if (this.view.holder && JSON.stringify(conflicts) !== JSON.stringify(all)) try { this.store?.set(this.conflictKey(), JSON.stringify(conflicts)); } catch {}
        // (a file too large for Cloud is kept here and named, never counted as waiting: it never goes, as it is)
        const tooLarge = p.paths.filter((x) => this.isTooLarge(x, p.shas[x]));
        const pending = p.count - tooLarge.length + undecided.length;
        const state = this.view.state === "saved" && pending > 0 ? "waiting" : this.view.state === "waiting" && pending === 0 ? "saved" : this.view.state;
        this.set({ pending, conflicts, held: held.length, state, tooLarge });
      } catch (e) {
        console.warn("my files: count", e);
      } finally {
        this.counting = null;
        if (this.countAgain && !this.stopped) this.recount();
      }
    }, MY_FILES.countMs);
  }

  /** The files held back here (from before, or made while this account wasn't the one signed in here), never another
   *  account's: as the binding says now (any tab may have moved them); and those undecided yet. */
  private async unowned(entries: Entry[]): Promise<{ held: Entry[]; undecided: Entry[] }> {
    const held: Entry[] = [], undecided: Entry[] = [];
    await takeMade(this.h.ws);
    const b = await readMyFiles(this.h.ws);
    if (!b || b === "unreadable" || b.account !== this.me) return { held, undecided };
    const kept = new Set(b.held), owners = ownersOf(b);
    for (const e of entries) {
      if (e.kind === "folder" || e.trashed || DRIVE_FOLDER.test(e.path.slice(1))) continue;
      const id = identOf(e);
      if (kept.has(id)) held.push(e);
      else if (owners.has(id) || this.claimable(e)) continue;
      else (this.undecided(e) ? undecided : held).push(e);
    }
    return { held, undecided };
  }
  private async heldOf(entries: Entry[]): Promise<Entry[]> { return (await this.unowned(entries)).held; }
  /** The files held back: their paths. */
  async heldFiles(): Promise<string[]> {
    return (await this.heldOf(await this.h.ws.list("/", { recursive: true }))).map((e) => e.path).sort();
  }
  /** "Move them to Cloud": the files held back go into My files (uploaded by the next sync, from whichever tab syncs;
   *  where the volume has a file at the same path, both are kept). Never another account's. Returns how many. */
  async moveHeld(): Promise<number> {
    await this.withIds();
    // (one whose contents aren't in this browser can't go up from here: it stays held, said)
    const ids = (await this.heldOf(await this.h.ws.list("/", { recursive: true }))).filter((e) => !e.remote && !e.missing).map((e) => identOf(e));
    const move = new Set(ids);
    const after = await updateMyFiles(this.h.ws, (cur) => {
      if (!cur || cur === "unreadable" || cur.account !== this.me) return undefined;
      const next = { ...cur, held: cur.held.filter((id) => !move.has(id)) };
      return claimFor(next, this.me, ids) ?? next;
    });
    if (after && after !== "unreadable") this.binding = after;
    this.post({ t: "changed" });
    this.recount();
    this.kick(0);
    return ids.length;
  }

  stop() {
    this.stopped = true;
    for (const f of this.timers.splice(0)) try { f(); } catch {}
    if (this.settle) clearTimeout(this.settle);
    this.releaseLock?.();
    this.releaseLock = null;
    try { this.ch?.close(); } catch {}
    this.ch = null;
    this.sync?.stop();
  }
}
