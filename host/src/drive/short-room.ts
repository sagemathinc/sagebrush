// The disk of the person's home folder gets full: which large folders lie there with nothing changed in them for WEEKS, so that the page can
// ask once whether one of them is to be put away (host/docs/drive.md, "Little room left"). It only looks: it saves, moves and removes
// nothing, reads no file's contents, and no agent is told of it.
//   - ShortRoom is the host's part. It asks the system for the free room now and then. Only while there's little does it have the folders
//     looked for, at most once a day, by a process of low priority that ends with it (saver.ts). It keeps what was found, and that the person was asked.
//   - quietFolders is that process's part: one walk through the home folder by names and stats, for the large folders whose every entry is old;
//     then the look that putting away begins with (away-look.ts), and one that it finds anything against isn't named.
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, writeSync, type Stats } from "node:fs";
import { statfs } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { under } from "../files/place.ts";
import { readState, writeState, type StateFormat } from "../state-file.ts";
import { extras } from "./away-extras.ts";
import { awayLook, type AwayLook, type AwayRules } from "./away-look.ts";
import { settings } from "./settings.ts";
import type { SpeedsNow } from "./speed.ts";
import { homeSynced, syncedBy } from "./synced.ts";
import { REMADE } from "./walk.ts";

const DAY = 86_400_000;
export const WEEKS = 4, NAMED = 5;
/** Little room: less than a tenth of the disk, and less than 20 GB; and until there's half as much again. */
const PART = 0.1, LITTLE = 20e9, ENOUGH = 1.5;
/** …of a disk of this size */
export const lineOf = (total: number) => Math.min(total * PART, LITTLE);
/** A folder smaller than this isn't worth a question. */
export const LEAST = 1e9;

export type Quiet = { path: string; bytes: number; unchanged_since: number };
/** Only while there's little room. In ms and bytes; `rate`: bytes a second for a folder that's put away, not there when it isn't known. */
export type Room = { free: number; total: number; asked: number | false; rate?: number; folders: Quiet[] };

// ---- the search
/** `own`: what is never named, nor anything it's in: the host's own folders, and the folder that is saved already */
export type Search = { home: string; homes: string[]; never: string[]; own: string[]; before: number; least?: number };
type Dir = { path: string; bytes: number; last: number; large: Dir[] };

/** The largest folders in the home folder that nothing has changed in since `before`, NAMED at most, none in another. */
export async function quietFolders(s: Search, o: { extras?: AwayRules["extras"]; platform?: string; step?: number } = {}): Promise<Quiet[]> {
  // (elsewhere it can't be told yet what a copy would lose, so nothing can be put away)
  if ((o.platform ?? process.platform) !== "linux") return [];
  const least = s.least ?? LEAST, step = o.step ?? 10, disk = lstatSync(s.home).dev;
  let since = performance.now();
  // (as long at rest as the last step took, however long that was: the disk is the person's)
  const breathe = async () => { const took = performance.now() - since; if (took > step) { await new Promise<void>((r) => setTimeout(r, took)); since = performance.now(); } };
  // (the look and what it asks of the system come back to the program now and then, and go on at once: so it's this process that sleeps, as long as it worked)
  const atRest = async <T>(f: () => Promise<T>): Promise<T> => {
    const cell = new Int32Array(new SharedArrayBuffer(4)); let on = true, at = performance.now();
    const turn = () => { if (!on) return; const took = performance.now() - at; if (took > step) { Atomics.wait(cell, 0, 0, took); at = performance.now(); } setImmediate(turn); };
    setImmediate(turn);
    try { return await f(); } finally { on = false; }
  };
  const when = (st: Stats) => Math.max(st.mtimeMs, st.ctimeMs);
  // (Infinity: something in it isn't old, or it isn't known. What's in it may be named all the same)
  const walk = async (path: string, st: Stats, named: boolean): Promise<Dir> => {
    const d: Dir = { path, bytes: 0, last: when(st), large: [] };
    let names: string[];
    try { names = readdirSync(path); } catch { d.last = Infinity; return d; }
    // (another program's, which has it on other devices too: neither it nor what it's in is named, nor anything in it)
    if (path === s.home ? homeSynced(names) : syncedBy(basename(path), names, dirname(path) === s.home)) { d.last = Infinity; return d; }
    for (const name of names) {
      await breathe();
      const at = join(path, name);
      if (s.own.some((n) => under(at, n)) || (path === s.home && settings(at, s.homes))) { d.last = Infinity; continue; }
      let e: Stats;
      try { e = lstatSync(at); } catch { d.last = Infinity; continue; }
      if (e.dev !== disk) { d.last = Infinity; continue; }
      if (!e.isDirectory()) { d.last = Math.max(d.last, when(e)); // (one with other names: its part of the room, since those may lie elsewhere)
        if (e.isFile()) d.bytes += Math.min(e.size, e.blocks * 512) / e.nlink; continue; }
      // (a program's own, or one it makes again: part of the folder it's in, and never named)
      const may = named && !name.startsWith(".") && !REMADE.has(name), sub = await walk(at, e, may);
      d.bytes += sub.bytes; d.last = Math.max(d.last, sub.last);
      if (may && sub.bytes >= least) d.large.push(sub);
    }
    return d;
  };
  const top = await walk(s.home, lstatSync(s.home), true), out: Quiet[] = [];
  const old = (l: Dir[]): Dir[] => l.flatMap((d) => (d.last <= s.before ? [d] : old(d.large)));
  const left = old(top.large);
  // (something was found against `d`, at these places: the large ones in it that have none of them, and those in the ones that do)
  const clear = (d: Dir, at: string[]): Dir[] => d.large.flatMap((k) => (at.some((p) => under(p, k.path)) ? clear(k, at) : [k]));
  while (left.length && out.length < NAMED) {
    left.sort((a, b) => a.bytes - b.bytes);
    const d = left.pop()!;
    let l: AwayLook;
    try { l = await atRest(() => awayLook(d.path, { never: s.never, homes: s.homes, extras: o.extras ?? extras })); } catch { continue; }
    const bytes = Math.floor(Math.min(l.bytes, d.bytes));
    if (l.stops.length) left.push(...clear(d, l.stops.flatMap((x) => x.paths).filter((p) => p !== ".").map((p) => join(d.path, p))));
    else if (bytes >= least) out.push({ path: d.path, bytes, unchanged_since: Math.floor(d.last) });
  }
  return out;
}

// ---- the host's part
type Kept = { short: boolean; asked: number | false; looked: number; folders: Quiet[] };
const FORMAT: StateFormat<Kept> = {
  name: "room", version: 1, initial: () => ({ short: false, asked: false, looked: 0, folders: [] }),
  check: (d) => {
    const k = d as Kept;
    if (!k || typeof k.short !== "boolean" || !(k.asked === false || typeof k.asked === "number") || typeof k.looked !== "number" || !Array.isArray(k.folders) || !k.folders.every((f) => f && typeof f.path === "string" && typeof f.bytes === "number" && typeof f.unchanged_since === "number")) throw new Error("not what is known of the room");
    return k;
  },
};
const TIMES = { start: 300_000, every: 600_000, look: DAY };
export type RoomOptions = {
  file: string; home: string; changed: () => void;
  /** the search, in a process of its own; null: it couldn't be done */
  find: (before: number) => Promise<Quiet[] | null>;
  halted?: () => boolean;
  /** how fast it went the last times (speed.ts) */
  speeds?: () => SpeedsNow;
  times?: Partial<typeof TIMES>;
  /** tests: the disk's room, the time, and how the file is written */
  write?: typeof writeState;
  space?: () => Promise<{ free: number; total: number }>; now?: () => number;
};

export class ShortRoom {
  private t: typeof TIMES; private kept: Kept; private file: string | null;
  private space: { free: number; total: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null; private closed = false;
  constructor(private o: RoomOptions) {
    this.t = { ...TIMES, ...o.times }; this.file = o.file;
    // (a file that isn't read isn't written over either; the host goes on without)
    try { this.kept = readState(o.file, FORMAT); } catch { this.kept = FORMAT.initial(); this.file = null; }
    this.after(this.t.start);
  }
  private now() { return this.o.now?.() ?? Date.now(); }
  private after(ms: number) { this.timer = setTimeout(() => void this.look().finally(() => { if (!this.closed) this.after(this.t.every); }), ms); this.timer.unref?.(); }
  /** (a full disk may have no room for a new file. Then what matters is written over the old one, which has its room: that the person was
   *  asked, and when it was looked) */
  private keep(k: Partial<Kept>) {
    this.kept = { ...this.kept, ...k };
    if (!this.file) return;
    try { mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 }); (this.o.write ?? writeState)(this.file, FORMAT, this.kept); } catch {
      try {
        const size = lstatSync(this.file).size, text = JSON.stringify({ v: FORMAT.version, data: { ...this.kept, folders: [] } });
        if (text.length > Math.max(size, 512)) return;
        const f = openSync(this.file, "r+"); try { writeSync(f, text.padEnd(size), 0); } finally { closeSync(f); }
      } catch {}
    }
  }
  /** What the page is told; null: there's room, or it hasn't been looked at since the start. */
  status(): Room | null {
    const { short, asked, folders } = this.kept;
    if (!short || !this.space) return null;
    // (a folder that's put away is sent and read back: where only a save was measured, half of its speed. One of long ago says nothing of today)
    const { put, up } = this.o.speeds?.() ?? {}, late = (s?: { at: number }) => !s || Math.abs(this.now() - s.at) >= WEEKS * 7 * DAY;
    const rate = !late(put) ? put!.usual : !late(up) ? Math.round(up!.usual / 2) : 0;
    return { ...this.space, asked, ...(rate ? { rate } : {}), folders };
  }
  /** The person had the question, and said "Not now": it isn't asked again until there has been room meanwhile. */
  asked() { if (this.kept.short) { this.keep({ asked: this.now() }); this.o.changed(); } }
  async look(): Promise<void> {
    if (this.closed || this.o.halted?.()) return;
    let s: { free: number; total: number };
    try { s = this.o.space ? await this.o.space() : await statfs(this.o.home).then((x) => ({ free: x.bavail * x.bsize, total: x.blocks * x.bsize })); } catch { return; }
    if (this.closed || !(s.total > 0)) return;
    // (made while there's room for it)
    if (this.file && !existsSync(this.file)) this.keep({});
    const was = JSON.stringify(this.status()), little = lineOf(s.total);
    this.space = s;
    if (s.free >= little * (this.kept.short ? ENOUGH : 1)) {
      if (this.kept.short) this.keep({ short: false, asked: false, folders: [], looked: 0 });
    } else {
      const there = this.kept.folders.filter((f) => existsSync(f.path));
      if (!this.kept.short || there.length < this.kept.folders.length) this.keep({ short: true, folders: there });
      const t = this.now();
      if (this.kept.asked === false && Math.abs(t - this.kept.looked) >= this.t.look) {
        // (noted first: a host that starts again and again doesn't look each time)
        this.keep({ looked: t });
        const found = await this.o.find(t - WEEKS * 7 * DAY).catch(() => null);
        if (this.closed) return;
        if (found) this.keep({ folders: found });
      }
    }
    if (JSON.stringify(this.status()) !== was) this.o.changed();
  }
  close() { this.closed = true; if (this.timer) clearTimeout(this.timer); }
}
