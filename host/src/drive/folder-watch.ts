// Hears that something in the saved folder changed (never what). The folders are those the last save walked, so what's
// left out isn't watched. On Linux one watch is one folder, and the system's number of them is shared by all of the
// person's programs: at most a quarter of it, and at most WATCH_MOST. More folders than that, or a system that has none
// left: not watched, and the caller looks at times instead. On macOS one watch hears the whole tree.
import { readFileSync, statSync, watch, type FSWatcher } from "node:fs";
import { basename, sep } from "node:path";
import { REMADE } from "./walk.ts";

export const WATCH_MOST = 25_000;
export function watchBudget(): number {
  const set = process.env.SB_DRIVE_WATCH_BUDGET;
  if (set !== undefined && /^\d{1,7}$/.test(set)) return Number(set);
  if (process.platform !== "linux") return WATCH_MOST;
  let max = 8192;
  try { max = Number(readFileSync("/proc/sys/fs/inotify/max_user_watches", "utf8")) || max; } catch {}
  return Math.min(WATCH_MOST, Math.floor(max / 4));
}

export class FolderWatch {
  /** (its number too: a folder removed and made again is another one, which the old watch doesn't hear) */
  private each = new Map<string, { w: FSWatcher; ino: number }>();
  private whole: { root: string; w: FSWatcher } | null = null;
  constructor(private changed: () => void, private budget = watchBudget()) {}
  /** The last set() began to watch a folder: what changed in it just before, after it was walked, wasn't heard. */
  fresh = false;
  get size() { return this.each.size + (this.whole ? 1 : 0); }

  /** Watch exactly these folders (`root` first among them); false: too many, nothing is watched. */
  set(root: string, folders: string[] | null): boolean {
    this.fresh = false;
    if (process.platform === "darwin") {
      if (this.whole?.root === root) return true;
      this.close();
      try {
        const w = watch(root, { recursive: true, persistent: false }, (_t, name) => { if (!String(name ?? "").split(sep).some((s) => REMADE.has(s) || s === ".git")) this.changed(); });
        w.on("error", () => { this.close(); this.changed(); });
        this.whole = { root, w }; this.fresh = true;
        return true;
      } catch { return false; }
    }
    if (!folders || folders.length > this.budget) { this.close(); return false; }
    const want = new Set(folders);
    for (const [d, x] of this.each) if (!want.has(d)) { x.w.close(); this.each.delete(d); }
    for (const d of folders) {
      const had = this.each.get(d);
      try {
        const { ino } = statSync(d);
        if (had?.ino === ino) continue;
        had?.w.close(); this.each.delete(d);
        const w = watch(d, { persistent: false }, (_t, name) => { if (!REMADE.has(basename(String(name ?? "")))) this.changed(); });
        w.on("error", () => { w.close(); if (this.each.get(d)?.w === w) this.each.delete(d); this.changed(); });
        this.each.set(d, { w, ino }); this.fresh = true;
      } catch (e) {
        const c = (e as NodeJS.ErrnoException).code;
        if (c === "ENOSPC" || c === "EMFILE") { this.close(); return false; }
        // (gone since the walk: the folder above it says so)
      }
    }
    return true;
  }
  close() { for (const x of this.each.values()) x.w.close(); this.each.clear(); this.whole?.w.close(); this.whole = null; }
}
