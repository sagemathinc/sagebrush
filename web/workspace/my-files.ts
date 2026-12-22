// My files (William, Dec 21 2026): a signed-in person's files are Cloud ▸ My files everywhere, and this browser's storage
// is a cache of them, never a place of its own; Sagebrush keeps working without the network, and what was made or changed
// meanwhile is saved to Cloud when it's back ("local first").
//
// - My files is the account's own volume on /api/cloud/v1 (GET/POST own), made by the first browser that opens it,
//   unlocked with the account's passphrase (the interim, DEV-only path until the keychain; cloud-mount.ts PASSPHRASE_COPY).
// - Its local copy is this browser's workspace (every file, notebook and board; my-files-ws.ts), so everything that
//   reads and writes the workspace (the Files tree, the editors, agents, history) works on My files, offline too.
// - One sync owns those files: VolumeSync (cloud-volume.ts). Once this workspace is the account's copy (my-files-bind.ts)
//   the workspace's own account sync (/api/sync/v1, sync-owner.ts) runs no client here, in any tab.
// - One tab per browser syncs, under a Web Lock; the others show its state (a BroadcastChannel) and their own count of
//   changes waiting. The holder syncs on every change (a moment after), when the browser is back online, every
//   PULL_MS while the page is visible, and when it's shown again.
// - The files that were here before this browser became the account's copy are held back (by identity) until the
//   person moves them into My files ("Move them to Cloud"): nothing goes up without their word, nothing is dropped.
// - Bound to one account: another account signed in here gets no sync (said), and this account's files stay as they are.
//
// Never lost, on any path: every change is in this browser's storage first; a sync that fails, or a reload in the middle
// of one, moves no base and removes nothing (VolumeSync's rules); changed on two devices, both are kept (a conflict copy)
// and said; a write the browser's storage refuses (full) is said, and nothing of the volume's is taken as removed.
import type { Workspace } from "./api";
import { CloudClient, CloudError } from "./cloud-client";
import type { Core, Repo } from "./cloud-core";
import { VolumeSync, type BaseStore, type SyncState } from "./cloud-volume";
import { passphraseProblem } from "./cloud-mount";
import { myFilesFiles, identOf, DRIVE_FOLDER } from "./my-files-ws";
import { readMyFiles, updateMyFiles, type MyFilesBinding } from "./my-files-bind";
import { accountHash } from "../sync-protocol/protocol";

export const MY_FILES = {
  /** others' changes looked for this often while the page is visible */
  pullMs: 5000,
  /** a local change is synced this long after it (a burst of saves goes up as one) */
  settleMs: 800,
  /** the pending count read again at most this often */
  countMs: 250,
  /** one request to Cloud at most (its body read included): a connection that hangs fails the sync, which is tried
   *  again, never one that waits for good */
  requestMs: 120_000,
};

/** fetch, each request given up after MY_FILES.requestMs (its body too: the abort reaches a body still being read). */
const timedFetch = (input: string, init: RequestInit = {}): Promise<Response> => {
  const c = new AbortController();
  setTimeout(() => c.abort(new Error("Cloud didn't answer in time")), MY_FILES.requestMs);
  return fetch(input, { ...init, signal: c.signal });
};

export type MyFilesState =
  | "starting"
  /** no /api/cloud/v1 here (another site, or not allowed): My files isn't offered; the page keeps This browser */
  | "unavailable"
  /** this browser's files are another account's My files copy: nothing synced for this one */
  | "other-account"
  /** the passphrase not given yet: changes are kept here and wait */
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
  core: Core;
  /** this browser's name in conflict copies */
  device: string;
  client?: CloudClient;
  /** asks for the passphrase (null: the person cancelled); `again` names the last problem */
  askPassphrase(o: { creating: boolean; again?: string }): Promise<string | null>;
  /** the workspace sync's owners told to look again (this page's, and every tab's through its channel) */
  nudgeWorkspaceSync?(): void;
  /** where the sync's base, aliases and conflicts are kept (localStorage) */
  store?: BaseStore;
  /** where the passphrase is kept for this tab's life and its reloads (sessionStorage; interim, until the keychain) */
  session?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  locks?: LockManager | null;
  online?: () => boolean;
  /** tests: VolumeSync's hooks */
  hooks?: ConstructorParameters<typeof VolumeSync>[1]["hooks"];
};

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** The status line: saved, waiting to sync, offline, a conflict; and why it can't sync, when it can't. */
export function lineOf(v: Pick<MyFilesView, "state" | "pending" | "conflicts" | "message" | "quota" | "tooLarge">): string {
  const waiting = v.pending > 0 ? `${plural(v.pending, "change")} waiting to sync` : "";
  let s: string;
  switch (v.state) {
    case "starting": s = "opening…"; break;
    case "unavailable": s = "on this device"; break;
    case "other-account": s = "this browser holds another account's My files: nothing is synced for you here"; break;
    case "locked": s = `not syncing yet: unlock My files with your passphrase${waiting ? ` · ${waiting}` : ""}`; break;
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
  return s;
}

type Msg = { t: "view"; view: MyFilesView } | { t: "view?" } | { t: "flush"; id: string } | { t: "flushed"; id: string; pending: number };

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
  private syncState: SyncState | null = null;
  private heldSet = new Set<string>();
  private tooLarge = new Set<string>();
  private unlocking: Promise<boolean> | null = null;

  constructor(h: MyFilesHost) {
    this.h = h;
    this.client = h.client ?? new CloudClient("", { fetch: timedFetch });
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
    for (const f of this.subs) try { f(next); } catch (e) { console.warn("my files:", e); }
    if (next.holder) this.post({ t: "view", view: next });
  }
  private online() { return this.h.online ? this.h.online() : typeof navigator === "undefined" || navigator.onLine !== false; }
  private post(m: Msg) { try { this.ch?.postMessage(m); } catch {} }

  /** Opens My files for the account: unavailable, another account's, locked, or syncing (this tab or another). */
  async start(): Promise<MyFilesView> {
    const { ws } = this.h;
    const me = await accountHash(this.h.account);
    let bound = await readMyFiles(ws);
    if (bound === "unreadable") { this.set({ state: "error", message: "this browser's My files record can't be read; nothing is synced (reload, or see Storage)" }); return this.view; }
    if (bound && bound.account !== me) { this.set({ state: "other-account" }); return this.view; }
    // (the account's own volume, asked once: no route here (404) is "unavailable", unless this browser is its copy
    //  already, which stays My files offline too; any other failure (offline) is retried as the browser comes back)
    let own: string | null | undefined;
    try { own = await this.client.ownVolume(); }
    catch (e) {
      if (e instanceof CloudError && (e.status === 404 || e.status === 401 || e.status === 403) && !bound) { this.set({ state: "unavailable" }); return this.view; }
      if (!bound) { this.set({ state: "offline", message: e instanceof Error ? e.message : String(e) }); this.retryStart(); return this.view; }
    }
    let repo: Repo | null = null;
    let vid = bound?.vid ?? own ?? null;
    if (!bound) {
      // (not this account's copy yet: it becomes one only once its volume is open here, so a passphrase never given
      //  leaves this browser as it was, its workspace sync too)
      const opened = await this.openOrCreate(own ?? null);
      if (!opened) { this.set({ state: "locked" }); return this.view; }
      ({ vid, repo } = opened);
      bound = await this.bindNow(me, vid);
      if (bound === "unreadable" || !bound || bound.account !== me) { this.set({ state: bound && bound !== "unreadable" ? "other-account" : "error" }); return this.view; }
    } else if (own && own !== bound.vid) {
      // (the account's own volume isn't the one this copy was made with: kept as it was, said; nothing synced)
      this.set({ state: "error", message: "this browser's copy belongs to another My files volume of your account; nothing is synced" });
      return this.view;
    }
    this.binding = bound;
    this.heldSet = new Set(bound.held);
    this.attach(vid!, repo);
    return this.view;
  }

  /** The volume opened (made if the account has none), with the passphrase; null if the person cancels. */
  private async openOrCreate(own: string | null): Promise<{ vid: string; repo: Repo } | null> {
    const { core } = this.h;
    let again: string | undefined;
    for (let tries = 0; tries < 3; tries++) {
      const creating = own === null;
      const kept = !creating ? this.keptPass(own!) : null;
      const pass = kept ?? (await this.h.askPassphrase({ creating, ...(again ? { again } : {}) }));
      if (pass === null) return null;
      if (creating) {
        const weak = passphraseProblem(pass);
        if (weak) { again = weak; continue; }
        const made = await VolumeSync.create(this.client, core, pass);
        own = await this.client.claimOwnVolume(made);
        // (another browser made the account's My files a moment before: that one is opened, with its passphrase)
        if (own !== made) { again = "My files was just made from another browser: enter the passphrase chosen there."; tries--; continue; }
      }
      try {
        const repo = await VolumeSync.open(this.client, core, own!, pass);
        this.keepPass(own!, pass);
        return { vid: own!, repo };
      } catch (e) {
        if ((e as { kind?: string })?.kind !== "BadKey") throw e;
        this.forgetPass(own!);
        again = "That passphrase doesn't open your My files.";
      }
    }
    return null;
  }
  private passKey = (vid: string) => "sagebrush-myfiles-pass:" + vid;
  private keptPass(vid: string): string | null { try { return this.h.session?.getItem(this.passKey(vid)) ?? null; } catch { return null; } }
  private keepPass(vid: string, p: string) { try { this.h.session?.setItem(this.passKey(vid), p); } catch {} }
  private forgetPass(vid: string) { try { this.h.session?.removeItem(this.passKey(vid)); } catch {} }

  /** This workspace made the account's copy of `vid`, in one transaction: the files here now held back. */
  private async bindNow(account: string, vid: string): Promise<MyFilesBinding | "unreadable" | null> {
    const { ws } = this.h;
    const here = (await ws.list("/", { recursive: true })).filter((e) => e.kind !== "folder" && !e.trashed && !DRIVE_FOLDER.test(e.path.slice(1))).map((e) => identOf(e));
    const after = await updateMyFiles(ws, (cur) => (cur === null ? { account, vid, at: Date.now(), held: here } : undefined));
    // (the workspace sync's owners, in every tab, look again: bound now, they stop)
    this.h.nudgeWorkspaceSync?.();
    return after;
  }

  private retryStart() {
    const again = () => { if (!this.stopped) void this.start(); };
    if (typeof addEventListener === "function") {
      addEventListener("online", again, { once: true });
      this.timers.push(() => removeEventListener("online", again));
    }
  }

  /** Asks for the passphrase again (the notice's Unlock): whether My files opened. */
  unlock(): Promise<boolean> {
    return (this.unlocking ??= (async () => {
      try {
        if (!this.sync) { this.stop(); this.stopped = false; await this.start(); return !!this.sync?.unlocked; }
        const opened = await this.openOrCreate(this.sync.vid);
        if (!opened) return false;
        this.sync.setRepo(opened.repo);
        this.kick(0);
        return true;
      } finally { this.unlocking = null; }
    })());
  }

  // ---- the sync, this tab's or another's
  private attach(vid: string, repo: Repo | null) {
    const { ws } = this.h;
    const files = myFilesFiles(ws, { scope: vid, held: () => this.heldSet, ...(this.store ? { store: this.store } : {}) });
    const sync = new VolumeSync(files, { vid, client: this.client, device: this.h.device, ...(repo ? { repo } : {}), ...(this.store ? { store: this.store } : {}), ...(this.h.hooks ? { hooks: this.h.hooks } : {}) });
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
    this.set({ holder: true, state: this.online() ? "syncing" : "offline" });
    const kick = () => this.kick(0);
    const offline = () => this.onSyncState(this.syncState);
    const visible = () => { if (document.visibilityState === "visible") kick(); };
    addEventListener("online", kick);
    addEventListener("offline", offline);
    document.addEventListener("visibilitychange", visible);
    const t = setInterval(() => { if (document.visibilityState === "visible") kick(); }, MY_FILES.pullMs);
    this.timers.push(() => { removeEventListener("online", kick); removeEventListener("offline", offline); document.removeEventListener("visibilitychange", visible); clearInterval(t); });
    kick();
  }

  /** The volume unlocked here: already, or with the passphrase this tab kept (opened again once the network is back);
   *  never asked for here (the notice's Unlock asks). */
  private async ensureRepo(): Promise<boolean> {
    const sync = this.sync;
    if (!sync) return false;
    if (sync.unlocked) return true;
    const pass = this.keptPass(sync.vid);
    if (!pass) return false;
    try { sync.setRepo(await VolumeSync.open(this.client, this.h.core, sync.vid, pass)); return true; }
    catch (e) { if ((e as { kind?: string })?.kind === "BadKey") this.forgetPass(sync.vid); return false; }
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
  async flush(ms = 8000): Promise<number> {
    if (!this.sync) return 0;
    const deadline = new Promise<void>((r) => setTimeout(r, ms));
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

  /** This browser's changes My files doesn't have yet (none when this browser isn't a copy). */
  async pendingNow(): Promise<number> {
    if (!this.sync) return 0;
    try { const p = await this.sync.pending(); return p.paths.filter((x) => !this.tooLarge.has(x)).length; } catch { return this.view.pending; }
  }

  private async heard(m: Msg) {
    if (!m || typeof m !== "object") return;
    if (m.t === "view?" && this.view.holder) this.post({ t: "view", view: this.view });
    else if (m.t === "view" && !this.view.holder) { this.holderView = m.view; this.onSyncState(this.syncState); }
    else if (m.t === "flush" && this.view.holder) { const pending = await this.flush(); this.post({ t: "flushed", id: m.id, pending }); }
  }

  // ---- the view
  private onSyncState(s: SyncState | null) {
    if (!this.sync) return;
    if (!this.view.holder) {
      // (another tab syncs: its state, this tab's own count)
      const hv = this.holderView;
      this.set({ state: hv && hv.state !== "starting" ? hv.state : this.online() ? "waiting" : "offline", ...(hv?.message ? { message: hv.message } : {}), ...(hv?.quota ? { quota: true } : { quota: undefined }) });
      return;
    }
    if (!this.sync.unlocked) return this.set({ state: "locked" });
    if (!this.online()) return this.set({ state: "offline" });
    if (!s) return;
    switch (s.state) {
      case "pulling": case "pushing": this.set({ state: "syncing", message: undefined, quota: undefined }); break;
      case "idle":
        if (s.conflicts.length) this.addConflicts(s.conflicts);
        this.tooLarge = new Set(s.too_large ?? []);
        this.set({ state: "saved", message: undefined, quota: undefined });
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
    if (this.counting) return;
    this.counting = setTimeout(async () => {
      try {
        if (!this.sync) return;
        const { ws } = this.h;
        const [p, entries] = await Promise.all([this.sync.pending(), ws.list("/", { recursive: true })]);
        const paths = new Set(entries.map((e) => e.path.slice(1)));
        const conflicts = this.keptConflicts().filter((c) => paths.has(c));
        if (conflicts.length !== this.keptConflicts().length) try { this.store?.set(this.conflictKey(), JSON.stringify(conflicts)); } catch {}
        const held = entries.filter((e) => e.kind !== "folder" && this.heldSet.has(identOf(e)) && !DRIVE_FOLDER.test(e.path.slice(1))).length;
        // (a file too large for Cloud is kept here and named, never counted as waiting: it never goes)
        const tooLarge = p.paths.filter((x) => this.tooLarge.has(x));
        const pending = p.count - tooLarge.length;
        const state = this.view.state === "saved" && pending > 0 ? "waiting" : this.view.state === "waiting" && pending === 0 ? "saved" : this.view.state;
        this.set({ pending, conflicts, held, state, tooLarge });
      } catch (e) {
        console.warn("my files: count", e);
      } finally {
        this.counting = null;
      }
    }, MY_FILES.countMs);
  }

  /** The files from before, still held back: their paths. */
  async heldFiles(): Promise<string[]> {
    const entries = await this.h.ws.list("/", { recursive: true });
    return entries.filter((e) => e.kind !== "folder" && this.heldSet.has(identOf(e)) && !DRIVE_FOLDER.test(e.path.slice(1))).map((e) => e.path).sort();
  }
  /** "Move them to Cloud": the files from before go into My files (uploaded by the next sync; where the volume has a
   *  file at the same path, both are kept). Returns how many. */
  async moveHeld(): Promise<number> {
    const n = (await this.heldFiles()).length;
    const after = await updateMyFiles(this.h.ws, (cur) => (cur && cur !== "unreadable" ? { ...cur, held: [] } : undefined));
    if (after && after !== "unreadable") { this.binding = after; this.heldSet = new Set(after.held); }
    this.recount();
    this.kick(0);
    return n;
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
