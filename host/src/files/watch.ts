// Folder watches for the person's clients (fs.watch, verbs/fs.ts): the Files tree's open folders, so a change shows
// without asking again. One OS watch a folder however many connections have it open, never recursive; at most
// WATCH_MAX folders a connection and HOST_WATCH_MAX on this host, so what the tree costs is the folders open now,
// whatever the size of the home folder. A folder's watch ends with the last connection that had it. A connection's
// watches end when it closes. Each change is told as fs.changed {path}, at most once per DEBOUNCE_MS a folder.
import { statSync, watch, type FSWatcher } from "node:fs";
import { absOf, FsError, fsError } from "./place.ts";

export const WATCH_MAX = 50, HOST_WATCH_MAX = 500, DEBOUNCE_MS = 150;

type Shared = { w: FSWatcher; subs: Set<(gone: boolean) => void>; same: () => boolean; end: () => void };

/** The host's OS watches, shared by every connection's FolderWatches. */
export class WatchHub {
  private shared = new Map<string, Shared>();
  constructor(private max = HOST_WATCH_MAX) {}
  /** Folders watched now (every connection's). */
  get size() { return this.shared.size; }
  subscribe(abs: string, f: (gone: boolean) => void): () => void {
    let e = this.shared.get(abs);
    // (a folder removed and made again, or moved away and another put in its place, is another folder: its old watch
    //  (on the old one) ends, and a fresh one starts)
    if (e && !e.same()) { e.end(); e = undefined; }
    if (!e) {
      if (this.shared.size >= this.max) throw new FsError(`this host watches ${this.max} folders already; close some folders first`, "refused");
      let id: { dev: number; ino: number }; try { const st = statSync(abs); id = { dev: st.dev, ino: st.ino }; } catch (x) { throw fsError(x); }
      const subs = new Set<(gone: boolean) => void>();
      const same = () => { try { const st = statSync(abs); return st.isDirectory() && st.dev === id.dev && st.ino === id.ino; } catch { return false; } };
      let entry: Shared;
      // (the folder gone, replaced, or unreadable: each subscriber told, and the watch ended, so it never holds a place)
      const end = () => { try { entry.w.close(); } catch {} if (this.shared.get(abs) === entry) this.shared.delete(abs); };
      const gone = () => { for (const s of [...subs]) s(true); end(); };
      let w: FSWatcher;
      try { w = watch(abs, { persistent: false }, () => { if (!same()) { gone(); return; } for (const s of [...subs]) s(false); }); } catch (x) { throw fsError(x); }
      entry = { w, subs, same, end: () => { for (const s of [...subs]) s(true); end(); } };
      w.on("error", gone);
      this.shared.set(abs, (e = entry));
    }
    const entry = e;
    entry.subs.add(f);
    return () => { entry.subs.delete(f); if (!entry.subs.size && this.shared.get(abs) === entry) { try { entry.w.close(); } catch {} this.shared.delete(abs); } };
  }
  closeAll() { for (const [, e] of this.shared) { try { e.w.close(); } catch {} } this.shared.clear(); }
}

/** One connection's watched folders: `notify(path)` for each change, debounced. `check(abs)` refuses a folder the
 *  connection may not reach (Place's rule). */
export class FolderWatches {
  private ws = new Map<string, { off: () => void; timer?: ReturnType<typeof setTimeout> }>();
  private closed = false;
  constructor(private hub: WatchHub, private notify: (path: string) => void, private check: (abs: string) => void = () => {}, private debounceMs = DEBOUNCE_MS) {}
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
    });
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
