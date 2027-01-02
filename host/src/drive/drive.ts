// The host's folder saved to the person's cloud (host/docs/drive.md): what's turned on, when a save runs, and what the
// person is told of it. A save itself is a process of its own (saver.ts, save.ts). Off until the person turns it on.
//   - A save starts QUIET after the last change, at least GAP after the one before; while changes don't stop, at most
//     LONGEST after the first of them; and once every EVERY in any case. A failure waits longer each time.
//   - A copy put back into a folder (restore.ts) is such a process too, one at a time, beside the saving. While this
//     host's own copy isn't whole yet in the folder that's saved, nothing is saved from there: what isn't back isn't gone.
//     That begins as it's asked for, and ends only when all of it is there, or the person says the rest isn't wanted.
//   - The grant (which gets write credentials from the site) and the volume's password are in drive.json, 0600, in the
//     host's own folder. No log line, status or error has either, or a credential.
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, realpathSync, rmdirSync, rmSync, statSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join, relative } from "node:path";
import { absOf, FsError, realish, settleFolder, under } from "../files/place.ts";
import { readState, writeState, type StateFormat } from "../state-file.ts";
import { FolderWatch } from "./folder-watch.ts";
import type { Creds } from "./s3.ts";
import { CACHED } from "./cached.ts";
import type { Restored } from "./restore.ts";
import type { Half } from "./large.ts";
import { ShortRoom, type Quiet, type Room, type RoomOptions } from "./short-room.ts";
import { Speeds, type Speed, type SpeedKind, type SpeedsNow } from "./speed.ts";
import type { Trimmed, TrimJob } from "./trim.ts";
import { AWAY_MS, type Apart, type Away, type AwayAnswer, type Full, type SaveCode, type Saved } from "./save.ts";
import type { Looked } from "./look.ts";
import type { Order, Refusal } from "./saver.ts";
import { nothingIn, settings } from "./settings.ts";
import { accessLine, CHALLENGE_RE, keyed, type HostKey } from "./signed.ts";
import { isLocal, siteOrigin } from "./site.ts";
import { skipRule, SKIP_MAX, type Left, type Made, type Rules } from "./walk.ts";
import { roomOf } from "../../../web/workspace/cloud-room.ts";

/** Whether the core that goes with this program takes old versions out of a copy (Repo.trim). */
const OLD_VERSIONS: boolean = false;
export const VOLUME_RE = /^[A-Za-z0-9_-]{1,64}$/, GRANT_RE = /^hd_[A-Za-z0-9_-]{43}$/, READ_GRANT_RE = /^hr_[A-Za-z0-9_-]{43}$/;
/** The rate that stands for none of the person's own: as fast as the line allows (line.ts). (The number is what a host from
 *  before that goes by, should it read this one's file.) */
export const RATE_DEFAULT = 1_000_000, RATE_MIN = 50_000, RATE_MAX = 1_000_000_000;
/** …and for a copy that's put back: it stands for no brake at all, since the person waits for it. One of their own is slower. */
export const RESTORE_RATE = 5_000_000;
const TIMES = { quiet: 60_000, gap: 300_000, longest: 600_000, every: 6 * 3600_000, unwatched: 900_000, retry: 30_000, retryMost: 1800_000, full: 6 * 3600_000, start: 60_000, away: AWAY_MS, goes: 600_000, site: 20_000, reach: 5_000, look: 20_000 };
export type Times = typeof TIMES;

/** What stops saving until something changes: the save's own reasons, the site's (the grant has ended; the account has no
 *  plan now, so its copy is only read; it doesn't take this computer's signature), a full place */
export type Stop = SaveCode | "ended" | "reading" | "key" | "full";
/** Those a later try may find gone by itself (a disk mounted again, room made, a plan again). */
const LATER: Stop[] = ["gone", "empty", "full", "many", "room", "reading", "key"];

type Kept = {
  on: boolean; paused: boolean;
  folder: string; site: string; volume: string; grant: string | null; password: string;
  git: boolean; skip: string[]; rate: number;
  saved: { time: number; files: number; bytes: number; left: Left; generation?: number; at?: number; /** its name */ snapshot?: string; /** large files that are only partly there yet, so not in the copy */ half?: Half[] } | null;
  /** folders this same copy was being put back into, and isn't whole in yet */
  back?: string[];
  /** nothing is saved till a browser says that what opens the copy is kept for the person's account (sealed()). Its grant is here till
   *  then, and `grant` is null: nothing that reads this file, and doesn't know of the wait, has one to save with. (`true`: as an earlier version wrote it, with the grant in its place) */
  waits?: { grant: string | null } | true;
  /** the copy has a version that isn't finished: some of what changed is in it, the rest isn't yet */
  mixed?: true;
  /** what's gone from the folder and still in the copy, by the last look; and the person's word on it, until a save has done it */
  away?: Away; answer?: AwayAnswer;
  /** the person's word on folders in it that look like something a program makes again: saved too, or left out */
  made?: MadeSaid[];
};
const FORMAT: StateFormat<{ drive: Kept | null }> = {
  name: "drive", version: 1, initial: () => ({ drive: null }),
  check: (d) => {
    const k = (d as { drive?: Kept | null })?.drive;
    if (k === undefined || (k !== null && !(typeof k.folder === "string" && typeof k.site === "string" && VOLUME_RE.test(k.volume) && typeof k.password === "string" && k.password.length >= 40 && Array.isArray(k.skip)))) throw new Error("not a drive");
    return { drive: k };
  },
};

export type MadeSaid = { path: string; keep: boolean };
export const MADE_SAID = 200;

export type Status = {
  on: boolean;
  /** off; paused; saving; saved (nothing to do); changed (a save is on its way); offline (it'll be tried again); stopped */
  state: "off" | "paused" | "saving" | "saved" | "changed" | "offline" | "stopped";
  /** ("restore": this copy isn't back whole in the folder yet, so nothing is saved from there; "seal": it waits for `drive.sealed`) */
  why?: Stop | "error" | "restore" | "seal";
  /** this host can wait for that (drive.on's `seal`) */
  seals: true;
  /** ("many": the folders in it that have too many files, where these are why) */
  full?: Full[];
  /** ("full", where the site says it: the account's room, or the person's own limit for this computer) */
  whose?: "account" | "computer";
  /** ("key", where the site says it: its own address, if that's another than the one saved to) */
  address?: string;
  /** the copy isn't finished: some files in it are new, and others still from before */
  mixed?: true;
  /** gone from the folder, and still in the copy (`answered`: the person has said what's to be done, and the next save does it) */
  away?: Away & { answered?: true };
  folder?: string; site?: string; volume?: string;
  saved?: Kept["saved"]; progress?: { files: number; bytes: number; ofFiles: number; ofBytes: number; /** a large file on its way, and how much of it is there */ large?: { path: string; size: number; done: number } };
  /** folders in it that look like something a program makes again, and the person has said nothing of (walk.ts, Made); and what they have said (drive.made) */
  made?: Made & { said?: MadeSaid[] };
  git?: boolean; skip?: string[]; rate?: number;
  /** a copy being put back into a folder here, or the last one that was, since the host started */
  /** only while the disk of the home folder has little room left (short-room.ts) */
  room?: Room;
  restore?: Restoring;
};
export type Restoring = { folder: string; state: "running" | "done" | "stopped"; why?: SaveCode | "ended" | "offline" | "error"; /** ("older": which copy it is that isn't the newest known, by its name and its own time, and whose) */ asks?: { snapshot: string; time?: number; volume: string }; progress?: Status["progress"]; /** whether it gives way to others on the line, as the person asked; not there: it has a rate of its own */ gentle?: boolean; done?: Restored };
export type DriveOptions = {
  /** the host's own folder, and its id */
  dir: string; host: string;
  /** the key that its id is made of, which signs for its access (without it, as an older host does: the grant alone) */
  key?: HostKey;
  /** its name, which the saved copy says, sealed */
  name?: string;
  /** the folders in this one that were closed (closed.ts), by their real paths: their files go from its copy without a question */
  apart?: (folder: string) => Apart[];
  home?: string;
  log: (s: string) => void;
  changed?: (s: Status) => void;
  /** everything on this computer is stopped: nothing is saved, looked at or put back till it goes on (goOn) */
  halted?: () => boolean;
  times?: Partial<Times>;
  /** the most a copy is put back at, bytes a second (default RESTORE_RATE) */
  restoreRate?: number;
  /** tests only: before the host's own folder is flushed; it may throw, as the disk would */
  disk?: (dir: string) => void;
  /** whether old versions are taken out of a copy here (OLD_VERSIONS); tests have it on */
  oldVersions?: boolean;
  /** tests: the disk's room, and when it's looked at */
  room?: Pick<RoomOptions, "times" | "space" | "now">;
  /** the saving process's command (default: this program's own) */
  saver?: { command: string; args: string[] };
};

/** This program, started as another process of its own (the saving one, the look at the whole disk): itself when it's the packaged executable, else Bun with the source. */
export function ownProgram(command: string, source: string) {
  const packaged = Bun.main.startsWith("/$bunfs/") || /^[A-Za-z]:\\~BUN\\/.test(Bun.main);
  return { command: process.execPath, args: packaged ? [command] : [join(import.meta.dir, source)] };
}
export { siteOrigin };

/** It ends now, also one that stands still (agents/freeze.ts): that takes nothing in before it's woken. */
const quit = (c: ChildProcess | null) => { if (c?.kill("SIGTERM")) c.kill("SIGCONT"); };

export class Drive {
  private t: Times;
  private kept: Kept | null;
  private file: string;
  private watch: FolderWatch;
  private watching = false;
  /** the disk's room; and the process that looks for large folders */
  private short: ShortRoom; private finder: ChildProcess | null = null;
  private speed: Speeds;
  private child: ChildProcess | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private firstChange = 0; private lastChange = 0; private lastEnd = 0;
  private stop: Stop | "error" | null = null;
  /** the folders for which the last save ended ("many") */
  private full: Full[] = [];
  private whose: Status["whose"]; private address: string | undefined; private needs: number | undefined;
  private offline = false; private failures = 0; private tryAt = 0;
  private progress: Status["progress"];
  /** the next save may take an empty folder as it is */
  private emptied = false;
  /** …and takes out of the copy at once what's gone: when the person said so. It ends with the first look, which notes the files;
   *  and by itself, as one much later (no network) would find other files gone than they meant */
  private goes = 0;
  /** the person waits for the next save, or this one: it needn't be quiet */
  private waits = false;
  private closed = false;
  private putter: ChildProcess | null = null; /** it goes with no brake, or gently: not at a rate of the person's own */ private freely = false; private putting: Restoring | undefined;
  /** look once more, soon: a folder has been watched only since the last save walked it */
  private lookAgain = false;
  /** what was asked for last (on, off, pause): an answer that comes late turns nothing on over it */
  private asked = 0;
  private looker: ChildProcess | null = null;
  private toldAt = 0; private toldSoon: ReturnType<typeof setTimeout> | null = null;

  constructor(private o: DriveOptions) {
    this.t = { ...TIMES, ...o.times };
    this.file = join(this.state, "drive.json");
    this.speed = new Speeds(join(this.state, "speeds.json"));
    this.short = new ShortRoom({ file: join(this.state, "room.json"), home: this.homes()[0], changed: () => this.tell(), halted: o.halted, find: (before) => this.quiet(before), speeds: () => this.speeds(), ...o.room });
    this.kept = readState(this.file, FORMAT).drive;
    this.watch = new FolderWatch(() => this.heard());
    // (what changed while the host was off isn't known: a save looks, soon after the start and not in the midst of it)
    if (this.active) { this.tryAt = Date.now() + this.t.start; this.firstChange = this.lastChange = Date.now(); this.plan(); }
  }
  private get state() { return join(this.o.dir, "drive"); }
  private get active() { return !!this.kept?.on && !this.kept.paused && !this.kept.waits && !!this.kept.grant; }
  /** This copy isn't whole yet in the folder that's saved, or in one that has it or is in it. */
  private get held() { const k = this.kept, at = k?.back?.length ? realpathSafe(k.folder) : ""; return !!at && k!.back!.some((b) => { const r = realpathSafe(b); return under(r, at) || under(at, r); }); }
  /** (written once it's on the disk for certain. Else it throws, and which of the two is there then isn't known) */
  private write(k: Kept | null) { mkdirSync(this.state, { recursive: true, mode: 0o700 }); writeState(this.file, FORMAT, { drive: k }, (dir) => settleFolder(dir, this.o.disk)); this.kept = k; }

  // ---- what the person sees
  status(): Status {
    const k = this.kept;
    const room = this.short.status(), restore = { ...(this.putting ? { restore: this.putting } : {}), ...(room ? { room } : {}) };
    if (!k) return { on: false, state: "off", seals: true, ...restore };
    const held = this.held, waits = !!k.waits;
    const state: Status["state"] = !k.on ? "off" : k.paused ? "paused" : waits ? "stopped" : this.child ? "saving" : held || this.stop ? "stopped" : this.offline ? "offline" : this.firstChange || !k.saved ? "changed" : "saved";
    return {
      on: k.on, state, seals: true, ...(state === "stopped" ? { why: waits ? "seal" as const : held ? "restore" as const : this.stop!, ...(!waits && !held && this.stop === "key" && this.address ? { address: this.address } : {}), ...(!waits && !held && this.stop === "many" && this.full.length ? { full: this.full } : {}), ...(!waits && !held && this.stop === "full" && this.whose ? { whose: this.whose } : {}) } : {}), ...(k.mixed ? { mixed: true as const } : {}), ...(k.away ? { away: { ...k.away, ...(k.answer ? { answered: true as const } : {}) } } : {}), folder: k.folder, site: k.site, volume: k.volume, saved: k.saved,
      ...(state === "saving" && this.progress ? { progress: this.progress } : {}), git: k.git, skip: k.skip, rate: k.rate, ...this.madeNow(k), ...restore,
    };
  }
  private madeNow(k: Kept): Pick<Status, "made"> {
    const m = k.saved?.left.made, said = k.made ?? [], list = (m?.list ?? []).filter((x) => !said.some((s) => s.path === x.path));
    return m || said.length ? { made: { n: m ? m.n - (m.list.length - list.length) : 0, list, ...(said.length ? { said } : {}) } } : {};
  }
  /** Tell the clients, at most twice a second. */
  private tell() {
    if (this.toldSoon || this.closed) return;
    this.toldSoon = setTimeout(() => { this.toldSoon = null; this.toldAt = Date.now(); if (!this.closed) this.o.changed?.(this.status()); }, Math.max(0, this.toldAt + 500 - Date.now()));
    this.toldSoon.unref?.();
  }

  // ---- the verbs
  /** The folder the person named, as it's kept; an FsError when it can't be saved. */
  private folderOf(p: string): string {
    const abs = absOf(p), real = realish(abs);
    if (real === "/") throw new FsError("the whole disk can't be saved: choose a folder");
    if (this.never().some((n) => under(real, n))) throw new FsError("that's Sagebrush's own folder: it's never saved", "denied");
    if (settings(real, this.homes())) throw new FsError("that's among a home folder's settings, where sign-ins and keys are: choose another folder", "denied");
    let dir = false;
    try { dir = statSync(abs).isDirectory(); if (dir) readdirSync(abs); } catch (e) { throw new FsError((e as NodeJS.ErrnoException).code === "ENOENT" ? "no such folder" : "that folder can't be read", (e as NodeJS.ErrnoException).code === "ENOENT" ? "not_found" : "denied"); }
    if (!dir) throw new FsError("not a folder", "not_a_folder");
    return abs;
  }
  private never(): string[] {
    // (its state, and what it hands its agents)
    return [...new Set([this.o.dir, ...this.homes().map((h) => join(h, ".sagebrush-host-private"))].flatMap((d) => [d, realpathSafe(d)]))];
  }
  /** The person's home folder; the system's own word for it too, which is what other programs go by. */
  private homes(): string[] {
    const out = [realpathSafe(this.o.home ?? homedir())];
    try { out.push(realpathSafe(userInfo().homedir)); } catch {}
    return [...new Set(out)];
  }
  /** (`folder`: the one it's for, as the person's word on what looks made is about the one that's saved) */
  private rules(git: boolean, skip: string[], folder: string): Rules {
    const said = (this.kept?.folder === folder && this.kept.made) || [], of = (keep: boolean) => said.filter((s) => s.keep === keep).map((s) => s.path);
    return { git, skip, never: this.never(), homes: this.homes(), ...(said.length ? { keep: of(true), drop: of(false) } : {}) };
  }
  static skipList(v: unknown): string[] | null {
    if (!Array.isArray(v) || v.length > SKIP_MAX) return null;
    const r = v.map(skipRule);
    return r.includes(null) ? null : [...new Set(r as string[])];
  }

  /** Whether this host reaches that site, and a site that takes hosts' folders is what answers there: "localhost" is
   *  another machine to a host than to the person's browser. Asked as a host without a grant, whose refusal it knows. */
  async reach(site: string): Promise<boolean> {
    try {
      const r = await fetch(`${site}/api/drive/v1/token`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}", redirect: "error", signal: AbortSignal.timeout(this.t.reach) });
      return r.status === 401 ? await noGrant(r) : (void r.body?.cancel().catch(() => {}), false);
    } catch { return false; }
  }
  /** on(), once the site has taken the grant from here: until then nothing is kept, and what was on goes on. A copy that is to
   *  wait for sealed(): the site is only reached, and no access to write is asked for. */
  async turnOn(o: Parameters<Drive["on"]>[0]): Promise<Status> {
    this.folderOf(o.folder);
    const mine = ++this.asked, k = this.kept, waits = o.seal || (!!k?.waits && k.volume === o.volume && k.site === o.site);
    const r = waits ? ((await this.reach(o.site)) ? null : "away") : await this.credsFrom(o.site, o.grant, o.volume), no = r === "away" ? r : r && "refused" in r ? r.refused.code : null;
    if (no) throw new FsError(no === "ended" ? `${o.site} refused: nothing is saved` : no === "reading" ? "your account has no plan now, so nothing new is saved in Cloud" : no === "key" ? keyWords(o.site, (r as { refused: Refusal }).refused.address) : no === "busy" ? `${o.site} was asked too often just now: try again in a minute` : r !== "away" && r && "refused" in r && r.refused.unset ? `${o.site} doesn't know its own address, and this computer signs for it: whoever runs that site has to set SITE_ORIGIN. Nothing is saved` : `Sagebrush can't reach ${o.site}, so nothing is saved`);
    if (this.asked !== mine) throw new FsError("something else was asked for since, so this wasn't turned on", "conflict");
    return this.on(o);
  }
  private notNow() { if (this.o.halted?.()) throw new FsError("everything on this computer is stopped: Start again comes first"); }
  /** How much there is to save, before anything is turned on. */
  async look(o: { folder: string; git: boolean; skip: string[] }): Promise<Looked & { folder: string }> {
    this.notNow();
    const folder = this.folderOf(o.folder);
    // (one at a time, and the last asked for is the one that's wanted)
    quit(this.looker);
    let mine: ChildProcess | null = null;
    try {
      const r = await this.run({ look: { folder, rules: this.rules(o.git, o.skip, folder), ms: this.t.look, ...(this.kept?.folder === folder ? { state: this.state } : {}), ...(this.kept?.folder === folder && this.stop === "many" && this.full.length ? { stopped: this.full } : {}) } }, { started: (c) => { mine = this.looker = c; } });
      if (this.looker !== mine) throw new FsError("another folder was asked for since", "conflict");
      if ("failed" in r) throw new FsError("that folder can't be read");
      return { ...(r.done as Looked), folder };
    } finally { if (this.looker === mine) this.looker = null; }
  }
  /** Turn it on. The same volume goes on with its password; another starts afresh. `seal`: nothing is saved before sealed();
   *  a copy that waits for that goes on waiting, however it's turned on again. */
  on(o: { folder: string; site: string; volume: string; grant: string; git: boolean; skip: string[]; rate: number; seal?: boolean }): Status {
    const folder = this.folderOf(o.folder), was = this.kept, same = !!was && was.volume === o.volume && was.site === o.site;
    this.endSave();
    if (!same) this.forgetLists();
    this.write({ on: true, paused: false, folder, site: o.site, volume: o.volume, grant: o.seal || (same && was.waits) ? null : o.grant, password: same ? was.password : randomBytes(32).toString("base64url"), git: o.git, skip: o.skip, rate: o.rate, saved: same ? was.saved : null, ...(o.seal || (same && was.waits) ? { waits: { grant: o.grant } } : {}), ...(same && was.mixed ? { mixed: true as const } : {}), ...(same && was.back ? { back: was.back } : {}), ...(same && was.folder === folder && was.made ? { made: was.made } : {}), ...(same && was.away ? { away: was.away } : {}), ...(same && was.answer ? { answer: was.answer } : {}) });
    // (another folder may well be empty: that's the person's choice, not a lost disk)
    this.emptied = !!was && was.folder !== folder; this.goes = 0; this.waits = true;
    this.o.log(`[drive] on: Sagebrush's folder is saved to the person's cloud${this.kept!.waits ? ", once what opens the copy is kept for their account" : ""}`);
    this.now();
    this.tell();
    return this.status();
  }
  /** What opens the copy `volume` is kept for the person's account now, as their browser says: saving begins, if it waited for that. `grant`:
   *  a newer one, as the site forgets one that isn't used for a while: taken also once the first save ended for that. */
  sealed(volume: string, grant?: string): Status {
    const { waits, ...k } = this.need();
    if (k.volume !== volume) throw new FsError("another copy is saved here now", "conflict");
    if (waits) {
      this.write({ ...k, grant: grant ?? (waits === true ? k.grant : waits.grant) });
      this.o.log("[drive] what opens the copy is kept for the person's account: saving begins");
      this.now();
      this.tell();
    } else if (grant && !k.saved && this.stop === "ended") {
      this.write({ ...k, grant });
      this.now();
      this.tell();
    }
    return this.status();
  }
  set(o: { paused?: boolean; git?: boolean; skip?: string[]; rate?: number }): Status {
    const k = this.need();
    if (o.paused !== undefined) this.asked++;
    this.write({ ...k, ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) });
    if (this.kept!.paused || o.git !== undefined || o.skip !== undefined || o.rate !== undefined) this.endSave();
    if (this.kept!.paused) { this.watch.close(); this.watching = false; } else this.now();
    this.tell();
    return this.status();
  }
  /** Save now, whatever it waited for. `emptied`: the folder is empty on purpose, or not to have the rest of its copy back. */
  saveNow(emptied: boolean): Status {
    const k = this.need();
    if (k.paused) throw new FsError("saving is paused");
    if (k.waits) throw new FsError("what opens the copy isn't kept for your account yet: finish that in the browser first", "conflict");
    if (this.held) {
      if (!emptied) throw new FsError("the saved copy isn't back whole in this folder: restore the rest, or say that what isn't there isn't wanted", "conflict");
      if (this.putter) throw new FsError("a copy is being put back: wait for it, or stop it", "conflict");
      const { back: _b, ...rest } = k;
      this.write(rest);
    }
    this.emptied ||= emptied; if (emptied) this.goes = Date.now(); this.waits = true;
    if (this.child?.stdin?.writable) this.child.stdin.write('{"hurry":true}\n');
    this.now();
    return this.status();
  }
  /** The person's word on what's gone from the folder and still in the copy: it stays there, or goes. (`n`: the question they were
   *  shown, as another may have come since) */
  answer(a: AwayAnswer): Status {
    const k = this.need();
    if (a.kept ? a.keep || !k.away?.kept : a.n === undefined || !k.away?.asks || k.away.n !== a.n) throw new FsError("what's gone has changed since: look again", "conflict");
    this.write({ ...k, answer: a.kept ? { keep: false, kept: true } : { keep: a.keep, n: a.n } });
    if (!k.paused) this.now();
    this.tell();
    return this.status();
  }
  /** The person's word on a folder that looks like something a program makes again: it's saved like any other, or left out for
   *  as long as it looks like that;
   *  null: they take it back. Only on one that the status names. */
  made(path: string, keep: boolean | null): Status {
    const k = this.need(), said = (k.made ?? []).filter((s) => s.path !== path);
    if (said.length === (k.made ?? []).length && (keep === null || !k.saved?.left.made?.list.some((x) => x.path === path))) throw new FsError("that folder isn't among these any more: look again", "conflict");
    if (keep !== null) { if (said.length >= MADE_SAID) throw new FsError(`at most ${MADE_SAID} of these can be kept: take one back first`); said.push({ path, keep }); }
    const { made: _m, ...rest } = k;
    this.write({ ...rest, ...(said.length ? { made: said } : {}) });
    this.endSave();
    if (!k.paused) this.now();
    this.tell();
    return this.status();
  }
  /** For a browser of the person's: where the copy is, what opens it, and which version this host saved last, by its
   *  number and by the time inside it (an older one that the site gives is no news to it). */
  access(): { site: string; volume: string; password: string; folder: string; home: string; generation: number; at?: number; snapshot?: string } {
    const k = this.kept;
    if (!k) throw new FsError("the folder isn't saved", "not_found");
    return { site: k.site, volume: k.volume, password: k.password, folder: k.folder, home: this.o.home ?? homedir(), generation: k.saved?.generation ?? 0, ...(k.saved?.at === undefined ? {} : { at: k.saved.at, ...(k.saved.snapshot ? { snapshot: k.saved.snapshot } : {}) }) };
  }
  /** What the site may be asked by about this folder's copy, while nothing is saved or put back: null where there's none at that site. For this host alone */
  atRest(site: string): { volume: string; grant: string } | null {
    const k = this.kept;
    return k?.on && !k.waits && k.grant && k.saved && k.site === site && !this.child && !this.putter ? { volume: k.volume, grant: k.grant } : null;
  }
  off(): Status {
    this.asked++;
    this.endSave(); this.watch.close(); this.watching = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null; this.stop = null; this.offline = false; this.firstChange = 0; this.lookAgain = false;
    if (this.kept) { this.write({ ...this.kept, on: false, grant: null, ...(this.kept.waits ? { waits: { grant: null } } : {}) }); this.o.log("[drive] off"); }
    this.tell();
    return this.status();
  }
  /** Put a copy (this host's or another's, as the person's browser gives it) back into a folder here. Nothing that's
   *  there is replaced. */
  restore(o: { folder: string; site: string; volume: string; grant: string; password: string; generation: number; at?: number; /** the name of the version of that time, where the browser had it */ snapshot?: string; /** put back this very version though it's older: the person says so */ older?: string; rate: number }): Status {
    this.notNow();
    if (this.putter) throw new FsError("a copy is being put back already: wait for it, or stop it", "conflict");
    const abs = absOf(o.folder), real = realish(abs);
    if (real === "/") throw new FsError("choose a folder");
    if (this.never().some((n) => under(real, n))) throw new FsError("that's Sagebrush's own folder", "denied");
    const homes = this.homes();
    if (settings(real, homes)) throw new FsError("nothing is restored into a home folder's settings: choose another folder", "denied");
    try { if (!statSync(abs).isDirectory()) throw new FsError("not a folder", "not_a_folder"); } catch (e) { if (e instanceof FsError) throw e; if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw new FsError("that folder can't be used", "denied"); }
    if (o.older !== undefined && !nothingIn(abs)) throw new FsError("an older copy is put back only into a new or an empty folder: choose another", "conflict");
    // (this host's own copy, by whatever address its site is reached: until it's whole there, that folder isn't saved.
    //  Kept, so also after a restart)
    const k = this.kept, own = !!k && k.volume === o.volume;
    // (written again also when it's known here: the end of the wait before may have got to the disk, and failed after that)
    if (own) this.write({ ...k, back: [...new Set([...(k.back ?? []), abs])] });
    if (this.held) this.endSave();
    this.freely = o.rate === RESTORE_RATE && (this.o.restoreRate ?? RESTORE_RATE) === RESTORE_RATE;
    this.putting = { folder: abs, state: "running", ...(this.freely ? { gentle: false } : {}) };
    let mine: ChildProcess | null = null;
    // (…and this host knows itself which version it saved last)
    const last = own ? k.saved : null, at = Math.max(o.at ?? -Infinity, last?.at ?? -Infinity), most = this.o.restoreRate ?? RESTORE_RATE;
    // (a number counts only where its version's time isn't known, and a name for the newest time)
    const bare = Math.max(o.at === undefined ? o.generation : 0, last && last.at === undefined ? last.generation ?? 0 : 0), names = [o.at === at ? o.snapshot : undefined, last?.at === at ? last.snapshot : undefined].filter((x) => x !== undefined);
    const job = { folder: abs, password: o.password, never: this.never(), homes, generation: bare, ...(at === -Infinity ? {} : { at }), ...(names.length ? { names } : {}), ...(o.older === undefined ? {} : { older: o.older }) };
    void this.run({ restore: job, volume: o.volume, rate: o.rate > 0 ? Math.min(o.rate, most) : most, ...(this.freely ? { way: "all" as const } : {}) }, {
      started: (c) => { mine = this.putter = c; }, creds: () => this.credsFrom(o.site, o.grant, o.volume),
      progress: (p) => { if (this.putter === mine && this.putting) { this.putting = { ...this.putting, progress: p }; this.tell(); } },
    }).then((r) => {
      if (this.closed) return;
      const last = this.putter === mine;
      if (last) this.putter = null;
      // (nothing else ends the wait, however it ended: also one that never began, for what's missing is why it was asked for)
      const whole = "done" in r && !(r.done as Restored).missing;
      // (it's back, but that can't be written down: it isn't said to be, and saving waits as before)
      if (own && whole && (last || !this.putter || this.putting?.folder !== abs)) try { this.isBack(abs); } catch (e) { r = wrong(e); }
      if (!last) return;
      if ("done" in r) this.putting = { folder: abs, state: "done", done: r.done as Restored };
      else {
        const known = ["gone", "many", "password", "broken", "room", "ended", "older", "moved"].includes(r.failed.code);
        this.putting = { folder: abs, state: "stopped", why: known ? (r.failed.code as Restoring["why"]) : r.failed.status !== undefined ? "offline" : "error", ...(r.failed.asks ? { asks: { ...r.failed.asks, volume: o.volume } } : {}) };
        this.o.log(`[drive] a copy not put back whole: ${r.failed.message}`);
      }
      this.tell();
    }).catch((e) => this.o.log(`[drive] Sagebrush's own folder: ${(e as { code?: string })?.code ?? "it failed"}`));
    this.o.log("[drive] a saved copy is put back here");
    this.tell();
    return this.status();
  }
  /** The copy that's being put back gives way to others on the line from now on, till its end. (One with a rate of its own keeps that.) */
  restoreGently(): Status {
    if (!this.putter?.stdin?.writable || this.putting?.state !== "running") throw new FsError("no copy is being put back", "conflict");
    if (!this.freely) return this.status();
    this.putter.stdin.write('{"gently":true}\n');
    this.putting = { ...this.putting, gentle: true };
    this.tell();
    return this.status();
  }
  /** The large folders that nothing changed in since: not the one that's saved, nor one it's in, nor the host's own. */
  private async quiet(before: number): Promise<Quiet[] | null> {
    const saved = this.kept?.on ? [this.kept.folder, realpathSafe(this.kept.folder)] : [], [home] = this.homes();
    try {
      const r = await this.run({ quiet: { home, homes: this.homes(), never: this.never(), own: [...this.never(), ...saved], before } }, { started: (c) => { this.finder = c; } });
      return "done" in r ? r.done as Quiet[] : null;
    } finally { this.finder = null; }
  }
  /** The person was asked about the folders in `room`, and said "Not now". */
  roomAsked(): Status { this.short.asked(); return this.status(); }
  /** How fast it went the last times, each kind of which something is known (speed.ts). */
  speeds(): SpeedsNow { return this.speed.now(); }
  /** …and one more: also for what's put away and brought back, which has a process of its own. */
  measured(kind: SpeedKind, s: Speed): void { this.speed.add(kind, s); }
  /** Stop putting a copy back; what's written stays, and another time goes on from there. */
  restoreStop(): Status {
    const c = this.putter;
    this.putter = null; this.putting = undefined;
    quit(c);
    this.tell();
    return this.status();
  }
  /** The copy is whole in this folder: saving goes on, if it waited for that. */
  private isBack(folder: string) {
    const { back, ...rest } = this.kept!, others = (back ?? []).filter((b) => b !== folder), waited = this.held;
    this.write({ ...rest, ...(others.length ? { back: others } : {}) });
    if (waited && !this.held && this.active) this.now();
    this.tell();
  }
  close() { this.closed = true; this.asked++; quit(this.putter); quit(this.looker); quit(this.finder); for (const c of this.asides) quit(c); this.short.close(); this.endSave(); this.watch.close(); if (this.timer) clearTimeout(this.timer); if (this.toldSoon) clearTimeout(this.toldSoon); }
  private need(): Kept { if (!this.kept?.on) throw new FsError("the folder isn't saved: turn it on first", "not_found"); return this.kept; }
  /** What was kept of another volume (its list, its cache): it's of no use for this one. */
  private forgetLists() {
    // (its own files, by their names: anything else that's there isn't its to remove)
    for (const n of ["saved.sqlite", "saved.sqlite-wal", "saved.sqlite-shm", "start.json", "start.json.part"]) rmSync(join(this.state, n), { force: true });
    const cache = join(this.state, "cache");
    if (!existsSync(cache)) return;
    for (const n of readdirSync(cache)) if (CACHED.test(n)) rmSync(join(cache, n), { force: true });
    try { rmdirSync(cache); } catch {}
  }

  // ---- when
  private heard() {
    const t = Date.now();
    if (!this.firstChange) { this.firstChange = t; this.tell(); }
    this.lastChange = t;
    if (!this.child) this.plan();
  }
  private now() { this.stop = null; this.needs = undefined; this.offline = false; this.failures = 0; this.tryAt = 0; this.lastEnd = 0; this.firstChange = this.lastChange = 1; if (this.child) this.rerun = true; else this.plan(); }
  private rerun = false;
  private plan() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.active || this.child || this.closed || this.held || this.o.halted?.()) return;
    if (this.stop && this.stop !== "error" && !LATER.includes(this.stop)) return;
    const due = this.firstChange ? Math.max(Math.min(this.lastChange + this.t.quiet, this.firstChange + this.t.longest), this.lastEnd + this.t.gap) : this.lastEnd + (this.lookAgain ? this.t.gap : this.watching ? this.t.every : this.t.unwatched);
    // (now() asks for at once: a change at 1, long ago, and no save before it)
    const at = Math.max(this.stop || this.offline || this.tryAt ? this.tryAt : 0, this.firstChange === 1 ? 0 : due);
    this.timer = setTimeout(() => { this.timer = null; void this.save(); }, Math.max(0, Math.min(at - Date.now(), 2 ** 31 - 1)));
    this.timer.unref?.();
  }

  /** Everything goes on after a stop: what was to be saved meanwhile is. */
  goOn() { this.plan(); }

  // ---- a save
  private endSave() { const c = this.child; this.child = null; this.progress = undefined; this.rerun = false; quit(c); }
  private async save(): Promise<void> {
    const k = this.kept!;
    if (!this.active || this.child || this.held || this.o.halted?.()) return;
    const since = Date.now();
    this.firstChange = 0; this.progress = undefined;
    const emptied = this.emptied, said = this.goes, goes = said > 0 && Math.abs(Date.now() - said) < this.t.goes, answer = k.answer;
    const asked = !!(k.away?.asks || k.away?.kept), heard = () => { if (this.goes === said) this.goes = 0; };
    let apart: Apart[] = [], unsure = false; try { apart = (this.o.apart?.(k.folder) ?? []).map((d) => ({ ...d, path: relative(k.folder, d.path) })); } catch (e) { unsure = true; this.o.log?.(`[drive] which folders in it were closed can't be told now, so what's gone stays in the copy: ${(e as Error).message}`); }
    if (!goes) heard();
    this.tell();
    let mine: ChildProcess | null = null;
    // (whatever goes wrong here is said, and tried again: nothing waits for this)
    let r: { done: unknown } | { failed: Refusal };
    try { r = await this.run({ job: { host: this.o.host, folder: k.folder, password: k.password, rules: this.rules(k.git, k.skip, k.folder), state: this.state, emptied, ...(k.saved?.at === undefined ? {} : { last: k.saved.at }), goes, asked, ...(apart.length ? { apart } : {}), ...(unsure ? { unsure } : {}), away: this.t.away, ...(answer ? { answer } : {}), about: { name: (this.o.name ?? "").slice(0, 80).toWellFormed(), folder: k.folder, home: this.o.home ?? homedir() } }, volume: k.volume, rate: k.rate, ...(k.rate === RATE_DEFAULT ? { way: this.waits ? "wait" as const : "quiet" as const } : {}), ...(this.needs === undefined ? {} : { needs: this.needs }) }, { started: (c) => { mine = this.child = c; }, progress: (p) => { if (this.child === mine) { this.progress = p; this.tell(); } }, mixed: () => { if (this.child === mine && this.kept && !this.kept.mixed) { this.write({ ...this.kept, mixed: true }); this.tell(); } }, away: (a) => { if (this.child !== mine || !this.kept) return; heard(); if (JSON.stringify(a ?? undefined) === JSON.stringify(this.kept.away)) return; const { away: _a, ...rest } = this.kept; this.write({ ...rest, ...(a ? { away: a } : {}) }); this.tell(); } }); } catch (e) { r = wrong(e); }
    // (it was ended for another: what it says is of no use)
    if (this.child !== mine || this.closed) return;
    this.child = null; this.progress = undefined; this.lastEnd = Date.now();
    const again = this.rerun; this.rerun = false;
    // (failed: what's tried again goes by itself)
    this.waits = again;
    if ("done" in r) try {
      const d = r.done as Saved;
      const { mixed: _m, answer: _w, made: words, ...rest } = this.kept!, made = words?.filter((s) => s.keep || !d.plain?.includes(s.path));
      this.write({ ...rest, ...(made?.length ? { made } : {}), ...(this.kept!.answer && this.kept!.answer !== answer ? { answer: this.kept!.answer } : {}), saved: { time: d.time, files: d.files, bytes: d.bytes, left: d.left, generation: d.generation, at: d.at, ...(d.snapshot ? { snapshot: d.snapshot } : {}), ...(d.half ? { half: d.half.slice(0, 20) } : {}) } });
      this.stop = null; this.offline = false; this.failures = 0; this.tryAt = 0; this.needs = undefined;
      // (asked for while this one ran: the next one's)
      if (emptied) this.emptied = false;
      heard();
      this.watching = this.watch.set(realpathSafe(k.folder), d.folders);
      // (changed between the walk and the watch: nobody heard it)
      this.lookAgain = this.watching && this.watch.fresh;
      // (changed while it was read)
      if (d.again && !this.firstChange) this.firstChange = this.lastChange = since;
      // (more of a large file: at once, after what's small and new by now)
      if (d.more) this.firstChange = this.lastChange = 1;
    } catch (e) { r = wrong(e); }
    if ("failed" in r) this.failed(r.failed);
    if (again) this.now(); else this.plan();
    this.tell();
  }
  // ---- old versions (trim.ts)
  /** Old versions taken out of the copy, by the choice that the site has; or, with a list's `id`, the last look at what's to be deleted.
   *  It has the saving's place: neither runs beside the other, and what stops a save stops it. Null: not now. Nothing is while the
   *  folder isn't saved, for whatever reason: what opens the copy isn't kept for the account yet, this copy isn't whole again in the
   *  folder, it's paused, all is stopped; or the last save didn't end well. `lists`: the site's, asked once HEAD was read. */
  async oldVersions(o: Pick<TrimJob, "keep" | "n" | "why"> | { id: string }, lists: () => Promise<unknown>): Promise<{ done: unknown } | { failed: Refusal } | null> {
    const k = this.kept;
    if (!(this.o.oldVersions ?? OLD_VERSIONS) || this.closed || !k || !this.active || this.child || this.held || this.stop || this.offline || k.mixed || !k.saved || this.o.halted?.()) return null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    let mine: ChildProcess | null = null;
    const both = { volume: k.volume, host: this.o.host, password: k.password };
    const r = await this.run({ trim: "id" in o ? { ...both, id: o.id } : { ...both, state: this.state, ...o }, volume: k.volume, rate: k.rate }, { started: (c) => { mine = this.child = c; }, lists });
    // (it was ended for another: HEAD says what came of it)
    if (this.child !== mine || this.closed) return null;
    this.child = null;
    const again = this.rerun, head = "done" in r ? (r.done as Trimmed).head : undefined;
    this.rerun = false;
    if (head && this.kept?.saved) try { this.write({ ...this.kept, saved: { ...this.kept.saved, ...head } }); } catch {}
    if (again) this.now(); else this.plan();
    this.tell();
    return r;
  }
  private failed(f: Refusal) {
    this.failures++;
    // (still to be saved)
    if (!this.firstChange) this.firstChange = this.lastChange = Date.now() - this.t.quiet;
    const stops: Stop[] = ["gone", "empty", "many", "other-host", "password", "broken", "ended", "reading", "key", "room", "costly"];
    this.stop = null; this.offline = false;
    let wait = Math.min(this.t.retry * 2 ** Math.min(this.failures - 1, 10), this.t.retryMost);
    this.whose = f.whose; this.needs = f.needs; this.address = f.address;
    // (room that's given in parts is asked about at each try, which sends nothing while there's none)
    if (f.code === "QuotaExceeded") { this.stop = "full"; wait = f.whose ? this.t.retryMost : this.t.full; }
    else if (f.code === "moved") { /* (once more: it reads HEAD anew) */ }
    else if (stops.includes(f.code as Stop)) { this.stop = f.code as Stop; wait = Math.max(wait, Math.min(600_000, this.t.retryMost)); }
    else if (f.status !== undefined) this.offline = true;
    else this.stop = "error";
    // (asked too often: as long as the site says)
    if (f.wait) wait = Math.max(wait, Math.min(f.wait * 1000, 3600_000));
    this.tryAt = Date.now() + wait; this.full = f.full ?? [];
    this.o.log(`[drive] not saved: ${f.message}${this.stop && this.stop !== "error" && !LATER.includes(this.stop) ? "" : `; again in ${Math.max(1, Math.round(wait / 60_000))} min`}`);
  }

  /** A process for a folder that's put away or brought back (away-work.ts), beside the saving of the person's own: its orders, with access by that
   *  folder's own grant. `signal` ends it at once. It's no part of what status() says */
  async aside(order: Order, o: { site?: string; volume?: string; grant?: string; signal?: AbortSignal; started?: (c: ChildProcess) => void; progress?: (p: { bytes: number; ofBytes: number }) => void; seen?: (files: number, bytes: number) => void; speed?: SpeedKind }): Promise<{ done: unknown } | { failed: Refusal }> {
    o.signal?.throwIfAborted();
    let c: ChildProcess | null = null, hard: ReturnType<typeof setTimeout> | null = null;
    // (it ends between two files where it can: for a few seconds)
    const stop = () => { quit(c); hard = setTimeout(() => c?.kill("SIGKILL"), 5_000); };
    o.signal?.addEventListener("abort", stop, { once: true });
    try {
      const r = await this.run(order, { started: (x) => { c = x; this.asides.add(x); o.started?.(x); }, progress: (p) => { if (p) o.progress?.(p); }, seen: o.seen, speed: o.speed,
        creds: async () => (o.site && o.grant ? this.credsFrom(o.site, o.grant, o.volume) : { refused: { code: "ended", message: "there's no access to it" } }) });
      o.signal?.throwIfAborted();
      return r;
    } finally { if (hard) clearTimeout(hard); if (c) this.asides.delete(c); o.signal?.removeEventListener("abort", stop); }
  }
  private asides = new Set<ChildProcess>();
  /** What a look at such a folder goes by. Never the folder that's saved all the time, one in it, or one that it's in: that one has its copy already */
  asideRules(): { never: string[]; homes: string[]; /** that folder, if there's one */ own: string | null } {
    const own = this.kept?.on ? [this.kept.folder, realpathSafe(this.kept.folder)] : [];
    return { never: [...new Set([...this.never(), ...own])], homes: this.homes(), own: this.kept?.on ? this.kept.folder : null };
  }

  /** Run the saving process to its end. */
  private run(order: Order, o: { started?: (c: ChildProcess) => void; creds?: () => ReturnType<Drive["creds"]>; lists?: () => Promise<unknown>; progress?: (p: Status["progress"]) => void; mixed?: () => void; away?: (a: Away | null) => void; seen?: (files: number, bytes: number) => void; speed?: SpeedKind } = {}): Promise<{ done: unknown } | { failed: Refusal }> {
    if (this.o.halted?.()) return Promise.resolve({ failed: { code: "error", message: "everything on this computer is stopped" } });
    return new Promise((resolve) => {
      const s = this.o.saver ?? ownProgram("drive-saver", "saver.ts"), e = process.env;
      // (only what a program needs to run: nothing of the host's own environment)
      const env = Object.fromEntries(["PATH", "HOME", "TMPDIR", "LANG", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS"].flatMap((n) => (e[n] ? [[n, e[n]!]] : [])));
      const c = spawn(s.command, s.args, { stdio: ["pipe", "pipe", "ignore"], env, cwd: "/" });
      let last: { done: unknown } | { failed: Refusal } | null = null, buf = "";
      o.started?.(c);
      const send = (m: unknown) => { if (c.stdin!.writable) c.stdin!.write(JSON.stringify(m) + "\n"); };
      c.stdin!.on("error", () => {});
      c.stdout!.setEncoding("utf8");
      c.stdout!.on("data", (d: string) => {
        buf += d;
        for (let i; (i = buf.indexOf("\n")) >= 0; ) {
          let m: { want?: string; fresh?: boolean; progress?: Status["progress"]; mixed?: true; away?: Away | null; seen?: [number, number]; speed?: Speed; done?: unknown; failed?: Refusal };
          try { m = JSON.parse(buf.slice(0, i)); } catch { m = {}; }
          buf = buf.slice(i + 1);
          if (m.want === "creds") void (o.creds ? o.creds() : this.creds()).catch(() => ({ refused: { code: "site", message: "the site can't be reached", status: 0 } })).then(send);
          else if (m.want === "lists") void (o.lists ? o.lists().then((lists) => ({ lists })) : Promise.reject()).catch(() => ({ refused: { code: "site", message: "the site can't be reached", status: 0 } })).then(send);
          else if (m.progress) o.progress?.(m.progress);
          // (this host's own disk may have no room to note it: the save goes on, and that is said with the next one's end)
          else if (m.away !== undefined) { try { o.away?.(m.away); } catch {} }
          else if (m.seen) o.seen?.(m.seen[0], m.seen[1]);
          else if (m.speed) this.measured(o.speed ?? ("restore" in order ? "down" : "up"), m.speed);
          else if (m.mixed) { try { o.mixed?.(); } catch {} }
          else if ("done" in m) last = { done: m.done };
          else if (m.failed) last = { failed: m.failed };
        }
      });
      const gone = (why: string) => resolve(last ?? { failed: { code: "error", message: why } });
      c.on("error", () => gone("the saving process didn't start"));
      c.on("close", (code, signal) => gone(`the saving process ended (${signal ?? code})`));
      send(order);
    });
  }

  /** Short-lived write credentials, from the site, for the grant. */
  private async creds() {
    const k = this.kept;
    return k?.grant ? this.credsFrom(k.site, k.grant, k.volume) : { refused: { code: "ended", message: "it was turned off" } };
  }
  /** For the grant to save into `volume` this computer signs, where it has its key: the site is shown the grant's other form,
   *  gives a challenge, and is asked again with the signature. A site from before that knows no such grant, and only
   *  then, and only before it gave a challenge, is it asked with the grant alone. */
  private async credsFrom(site: string, grant: string, volume?: string): Promise<{ creds: Creds } | { refused: Refusal }> {
    const no = (code: string, message: string, status?: number, more: Partial<Refusal> = {}) => ({ refused: { code, message, ...(status === undefined ? {} : { status }), ...more } });
    const ask = (bearer: string, proof = {}) => fetch(`${site}/api/drive/v1/token`, { method: "POST", headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" }, body: JSON.stringify({ parts: true, ...proof }), redirect: "error", signal: AbortSignal.timeout(this.t.site) });
    const key = volume !== undefined && GRANT_RE.test(grant) ? this.o.key : undefined;
    let r: Response, v: Partial<Creds>;
    try {
      r = await ask(key ? keyed(grant) : grant);
      for (let signed = 0; r.status === 401; signed++) {
        // (the site's own word only: a sign-in page or a proxy in front of it ends nothing)
        const a = await said(r);
        if (a?.error === "no such grant") {
          if (key && !signed) { r = await ask(grant); if (r.status !== 401) break; if ((await said(r))?.error !== "no such grant") return no("site", "the site answered 401", 401); }
          return no("ended", "the site ended Sagebrush's access");
        }
        if (!key || a?.code !== "sign" || typeof a.challenge !== "string" || !CHALLENGE_RE.test(a.challenge)) return no("site", "the site answered 401", 401);
        // (another challenge: this one came late, or was used. At once a few times, then as for any trouble)
        if (signed === 3) return no("site", "the site took none of this computer's signatures in time", 401);
        r = await ask(keyed(grant), { pub: key.pub, challenge: a.challenge, sig: key.sign(accessLine({ site, host: this.o.host, volume: volume!, grant }, a.challenge)) });
      }
      if (r.status === 429) { const s = Number(r.headers.get("retry-after")); await r.body?.cancel().catch(() => {}); return no("busy", "the site was asked too often", 429, { wait: Number.isFinite(s) && s > 0 ? s : 60 }); }
      if (r.status === 403 && key) {
        const a = await said(r), address = siteOrigin(a?.site);
        if (a?.code === "key") return no("key", "the site doesn't take this computer's signature", 403, address && address !== site ? { address } : {});
        return no("site", "the site answered 403", 403);
      }
      // (the grant stays: once there's a plan again, a later try saves what has changed)
      if (r.status === 503) {
        const a = await said(r);
        if (readingOnly(a)) return no("reading", "the account has no plan now: its copy is only read", 503);
        return a?.code === "unset" ? no("site", "the site's own address isn't set", 503, { unset: true }) : no("site", "the site answered 503", 503);
      }
      if (!r.ok) { await r.body?.cancel().catch(() => {}); return no("site", `the site answered ${r.status}`, r.status); }
      v = ((await r.json()) ?? {}) as Partial<Creds>;
    } catch { return no("site", "the site can't be reached", 0); }
    const text = (s: unknown): s is string => typeof s === "string" && s.length > 0 && s.length < 4000 && !/[\u0000-\u0020\u007f]/.test(s);
    if (![v.accessKeyId, v.secretAccessKey, v.sessionToken ?? "-", v.bucket, v.region].every(text) || !Number.isFinite(v.expires) || !siteOrigin(v.endpoint)) return no("site", "the site's answer isn't one Sagebrush understands", 502);
    // (a site elsewhere never has this host send to its own computer's ports)
    if (isLocal(new URL(v.endpoint!).hostname) && !isLocal(new URL(site).hostname)) return no("site", "the site's answer isn't one Sagebrush understands", 502);
    return { creds: { accessKeyId: v.accessKeyId!, secretAccessKey: v.secretAccessKey!, ...(v.sessionToken ? { sessionToken: v.sessionToken } : {}), endpoint: v.endpoint!.replace(/\/+$/, ""), bucket: v.bucket!, region: v.region!, expires: v.expires!, ...(Number.isSafeInteger(v.may_add) && v.may_add! >= 0 ? { may_add: v.may_add!, ...(Number.isSafeInteger(v.left) && v.left! >= 0 ? { left: v.left! } : {}), ...(v.full === "account" || v.full === "computer" ? { full: v.full } : {}) } : {}) } };
  }
}
/** What a refusal says, in the site's own form: an object. A page or anything else says nothing. */
async function said(r: Response): Promise<Record<string, unknown> | null> {
  try { const a: unknown = await r.json(); return a && typeof a === "object" && !Array.isArray(a) ? (a as Record<string, unknown>) : null; } catch { return null; }
}
const keyWords = (site: string, address?: string) => address ? `${site} is another address of ${address}: open Sagebrush there and turn saving on, as this computer signs for the site's own address. Nothing is saved` : `${site} doesn't take this computer's signature: nothing is saved`;
/** Whether a refusal is the site's own that it has no such grant, in its own form: a page that has the words isn't. */
async function noGrant(r: Response): Promise<boolean> {
  try { return ((await r.json()) as { error?: unknown } | null)?.error === "no such grant"; } catch { return false; }
}
/** Whether a refusal says, in the site's own form, that the account's copies are only read now. */
const readingOnly = (a: Record<string, unknown> | null): boolean => { try { return roomOf(a?.room)?.reading_only === true; } catch { return false; } };
/** The host's own folder couldn't be written, as what a process answers. */
const wrong = (e: unknown): { failed: Refusal } => { const code = (e as { code?: string })?.code ?? "it failed"; return { failed: { code: ["ENOSPC", "EDQUOT"].includes(code) ? "room" : "error", message: `Sagebrush's own folder: ${code}` } }; };
const realpathSafe = (p: string) => { try { return realpathSync(p); } catch { return p; } };
