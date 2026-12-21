// Folder watches for the person's clients (fs.watch, verbs/fs.ts): the Files tree's open folders, so a change shows
// without asking again. One OS watch a folder however many connections have it open, never recursive; at most
// WATCH_MAX folders a connection and HOST_WATCH_MAX on this host, so what the tree costs is the folders open now,
// whatever the size of the home folder. A folder's watch ends with the last connection that had it. A connection's
// watches end when it closes. Each change is told as fs.changed {path}, at most once per DEBOUNCE_MS a folder.
// A folder removed and made again (or moved away and another put in its place) is another folder, though the disk may
// give it the old one's number: the OS tells it as a "rename" of the folder itself, and the watch is armed again on
// the folder now at the path, checked again as a new watch is (and told as a change). One removed, or replaced by
// something a new watch would refuse (a file, a link into the host's folder), ends its watch.
import { closeSync, constants, existsSync, fstatSync, openSync, readlinkSync, statSync, watch, type FSWatcher } from "node:fs";
import { basename } from "node:path";
import { absOf, FsError, fsError, type Race } from "./place.ts";

export const WATCH_MAX = 50, HOST_WATCH_MAX = 500, DEBOUNCE_MS = 150;
/** At most REARM_MAX re-arms of a folder's watch in REARM_WINDOW_MS; past that its watch ends (a client may watch it
 *  again), so a folder replaced without pause never keeps the host busy. */
export const REARM_MAX = 20, REARM_WINDOW_MS = 1000;
/** Attempts at arming a folder that's being replaced while it's armed, before giving up. */
const ARM_TRIES = 3;

type Check = (abs: string) => void;
type Sub = { f: (gone: boolean) => void; check: Check };
type Id = { dev: number; ino: number };
type Armed = { w: FSWatcher; id: Id; self: Set<string> };
type Shared = { w: FSWatcher | null; id: Id; self: Set<string>; subs: Set<Sub>; ended: boolean; rearms: number[]; same: () => boolean; rearm: () => void; end: () => void };

const procFd = existsSync("/proc/self/fd");

/** An OS watch of the folder at `abs`, after `check` (on the path, and on where the folder opened really is). The
 *  folder is opened first (never followed into anything but a folder), and on Linux it's that open folder that's
 *  watched, so what was checked is what's watched; the path is stat'ed again after, and a folder replaced meanwhile is
 *  armed again (at most ARM_TRIES times). */
function arm(abs: string, check: Check, listen: (w: () => Armed | null, type: string, name: string | null) => void, race: Race): Armed {
  for (let i = 0; ; i++) {
    check(abs);
    let fd: number;
    try { fd = openSync(abs, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NONBLOCK); } catch (x) { throw fsError(x); }
    let a: Armed | null = null;
    try {
      const st = fstatSync(fd);
      if (!st.isDirectory()) throw new FsError("not a folder", "not_a_folder");
      const id = { dev: st.dev, ino: st.ino };
      const self = new Set([basename(abs), String(fd)]);
      const at = procFd ? `/proc/self/fd/${fd}` : abs;
      if (procFd) { let real: string; try { real = readlinkSync(at); } catch (x) { throw fsError(x); } check(real); self.add(basename(real)); }
      race("watch:checked");
      let w: FSWatcher;
      try { w = watch(at, { persistent: false }, (type, name) => listen(() => a, type, name == null ? null : String(name))); } catch (x) { throw fsError(x); }
      a = { w, id, self };
    } finally { closeSync(fd); }
    let now: Id | null = null; try { const s = statSync(abs); if (s.isDirectory()) now = { dev: s.dev, ino: s.ino }; } catch {}
    if (now && now.dev === a.id.dev && now.ino === a.id.ino) return a;
    try { a.w.close(); } catch {}
    if (!now) throw new FsError("the folder is gone", "not_found");
    if (i + 1 >= ARM_TRIES) throw new FsError("the folder kept being replaced while it was watched", "refused");
  }
}

/** The host's OS watches, shared by every connection's FolderWatches. */
export class WatchHub {
  private shared = new Map<string, Shared>();
  /** `race` (tests only): called at the steps where another process could act. */
  constructor(private max = HOST_WATCH_MAX, private race: Race = () => {}) {}
  /** Folders watched now (every connection's). */
  get size() { return this.shared.size; }
  /** `f` told of each change (gone: the watch ended). `check` is the subscriber's rule, run again on a re-arm. */
  subscribe(abs: string, f: (gone: boolean) => void, check: Check = () => {}): () => void {
    let e = this.shared.get(abs);
    // (a folder found replaced (another number) before the OS told it: armed again now, or ended)
    if (e && !e.same()) { e.rearm(); e = this.shared.get(abs); }
    if (!e) {
      if (this.shared.size >= this.max) throw new FsError(`this host watches ${this.max} folders already; close some folders first`, "refused");
      const subs = new Set<Sub>([{ f, check }]);
      const checkAll: Check = (p) => { for (const s of [...subs]) s.check(p); };
      const tell = (gone: boolean) => { for (const s of [...subs]) s.f(gone); };
      let entry: Shared;
      // (an event of a watch that isn't the entry's own now (an old one's, after a re-arm) is dropped)
      const listen = (mine: () => Armed | null, type: string, name: string | null) => {
        const a = mine();
        if (!a || entry.ended || entry.w !== a.w) return;
        if ((type === "rename" && (name === null || a.self.has(name))) || !entry.same()) { entry.rearm(); return; }
        tell(false);
      };
      const install = (a: Armed) => { entry.w = a.w; entry.id = a.id; entry.self = a.self; a.w.on("error", () => { if (entry.w === a.w) entry.rearm(); }); };
      const close = () => { entry.ended = true; try { entry.w?.close(); } catch {} entry.w = null; if (this.shared.get(abs) === entry) this.shared.delete(abs); };
      const first = arm(abs, check, listen, this.race);
      entry = {
        w: null, id: first.id, self: first.self, subs, ended: false, rearms: [],
        same: () => { try { const st = statSync(abs); return st.isDirectory() && st.dev === entry.id.dev && st.ino === entry.id.ino; } catch { return false; } },
        // (the folder gone, replaced, or unreadable: each subscriber told, and the watch ended, so it never holds a place)
        end: () => { if (entry.ended) return; close(); tell(true); },
        rearm: () => {
          if (entry.ended) return;
          try { entry.w?.close(); } catch {}
          entry.w = null;
          const t = Date.now();
          entry.rearms = entry.rearms.filter((x) => t - x < REARM_WINDOW_MS);
          if (entry.rearms.push(t) > REARM_MAX) { entry.end(); return; }
          let a: Armed; try { a = arm(abs, checkAll, listen, this.race); } catch { entry.end(); return; }
          // (the watch closed while it was armed again (its last subscriber gone): the new OS watch closed too)
          if (entry.ended) { try { a.w.close(); } catch {} return; }
          install(a);
          tell(false);
        },
      };
      install(first);
      this.shared.set(abs, entry);
      return this.offer(abs, entry, [...subs][0]);
    }
    try { check(abs); } catch (x) { throw fsError(x); }
    const sub = { f, check };
    e.subs.add(sub);
    return this.offer(abs, e, sub);
  }
  private offer(abs: string, entry: Shared, sub: Sub) {
    return () => { entry.subs.delete(sub); if (!entry.subs.size) { entry.ended = true; try { entry.w?.close(); } catch {} entry.w = null; if (this.shared.get(abs) === entry) this.shared.delete(abs); } };
  }
  closeAll() { for (const [, e] of this.shared) { e.ended = true; try { e.w?.close(); } catch {} e.w = null; } this.shared.clear(); }
}

/** One connection's watched folders: `notify(path)` for each change, debounced. `check(abs)` refuses a folder the
 *  connection may not reach (Place's rule), when it's watched and whenever its watch is armed again. */
export class FolderWatches {
  private ws = new Map<string, { off: () => void; timer?: ReturnType<typeof setTimeout> }>();
  private closed = false;
  constructor(private hub: WatchHub, private notify: (path: string) => void, private check: Check = () => {}, private debounceMs = DEBOUNCE_MS) {}
  get size() { return this.ws.size; }
  add(p: unknown) {
    if (this.closed) throw new FsError("the connection closed", "refused");
    const abs = absOf(p);
    this.check(abs);
    if (this.ws.has(abs)) return { path: abs, watching: this.ws.size };
    // (a watch ended by its folder going away is gone from this.ws too, so watching it again starts a fresh one)
    if (this.ws.size >= WATCH_MAX) throw new FsError(`at most ${WATCH_MAX} folders are watched at once; unwatch one first`, "refused");
    let st; try { st = statSync(abs); } catch (e) { throw fsError(e); }
    if (!st.isDirectory()) throw new FsError("not a folder", "not_a_folder");
    const me: { off: () => void; timer?: ReturnType<typeof setTimeout> } = { off: () => {} };
    me.off = this.hub.subscribe(abs, (gone) => {
      if (this.closed || this.ws.get(abs) !== me) return;
      clearTimeout(me.timer);
      me.timer = setTimeout(() => { if (!this.closed) { try { this.notify(abs); } catch {} } }, this.debounceMs);
      if (gone) { me.off(); this.ws.delete(abs); }
    }, this.check);
    this.ws.set(abs, me);
    return { path: abs, watching: this.ws.size };
  }
  remove(p: unknown) {
    let abs: string; try { abs = absOf(p); } catch { return false; }
    const me = this.ws.get(abs);
    if (!me) return false;
    clearTimeout(me.timer);
    me.off();
    this.ws.delete(abs);
    return true;
  }
  closeAll() { this.closed = true; for (const [, me] of this.ws) { clearTimeout(me.timer); me.off(); } this.ws.clear(); }
}
