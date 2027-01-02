// The disk is full, and then nothing works: no agent's shell, no program that writes. So the host keeps a file that it can give up at that
// moment (host/docs/drive.md, "The reserve"). It's the host's own, in its own folder: no part of what's saved, closed or counted as the person's.
//   - Size: 2 GB, or 2 % of the disk if that's less. Bytes that can't be pressed together, really written: some disks keep nothing for zeros, and some say
//     yes to an allocation and hold nothing. Written slowly, so that nobody waits for it.
//   - Really full: less than a tenth of that size is free, asked of the system every 5 seconds, and each second while little is
//     free. A fast program can fill the rest between two looks: then its write fails first, and the room comes right after.
//   - Or a write of the host's own on this disk failed for want of room, though the disk says there's some (failed()). A person's limit (EDQUOT): the file
//     counts in it, so it's given up, and none is made for a week, as a new one would take from what they have left. Else (ENOSPC) the disk may have been full
//     for a moment: it's given up, may come back, and after a second time not until the host starts anew. Not for any other error, nor on another disk, nor where
//     no more files can be made, nor for the system's limit of watched folders, which has the same name. In the minutes after the disk was full it says nothing new.
//   - A person's limit shows only in a write, and agents meet it before the host does. So while there's a reserve, a megabyte is written beside it and cut
//     away again: once a minute at most, and only if what's free on the disk changed by as much since. Where nobody writes, nothing is tried, and a disk can sleep. In a file that's there already: a limit on how many files there may be isn't one on room.
//   - Given up by cutting it to nothing where it lies: that needs no new name and no room, on any disk. Only then is something noted or told. The empty
//     file is the note that it was used, also for a host that starts again.
//   - What came free is measured, not taken for granted: where the disk's snapshots hold what was removed (btrfs, ZFS, a Mac with Time Machine), cutting the
//     file gives nothing. Then that's said, and none is made there for a week: each would hold its size once more.
//   - Some disks (ext4) keep a part for the administrator alone. Where that was used up too, what comes free fills it first, and nobody else gets any: then
//     nothing came free for them, and that's no snapshot (`rose`, by what's free for the administrator).
//   - Made, and made again, only while three times its size is free, and was for ten minutes without a break. If the room goes while it's
//     written, it isn't made.
//   - One, on the disk of the host's folder. Another disk that agents work on has none (sameDisk tells).
import { chmodSync, closeSync, constants, fstatSync, ftruncateSync, lstatSync, mkdirSync, openSync, rmSync, statfsSync, statSync, utimesSync, write, writeFileSync, writeSync } from "node:fs";
import { mkdir, open, rename, statfs } from "node:fs/promises";
import { randomFillSync } from "node:crypto";
import { dirname } from "node:path";
import type { Ask } from "../state-file.ts";

export const RESERVE = { most: 2e9, part: 0.02, full: 0.1, back: 3, still: 1.5, near: 1.5, limitMs: 3_600_000, tryMs: 60_000, try: 1 << 20, lateMs: 120_000, heldMs: 7 * 86_400_000, everyMs: 5000, nearMs: 1000, came: 0.5, settleMs: 1000, settles: 35, steadyMs: 600_000, chunk: 8 << 20 };
export type Space = { at: number; free: number; total: number };
/** Of a disk of this size */
export const reserveSize = (total: number) => Math.floor(Math.min(RESERVE.most, total * RESERVE.part));
/** The disk is full, or was a moment ago: what's free now, and what really came free with the reserve (0: there was none, or nothing did; null: not known,
 *  the host was started since). held: it was given up, but its room is still held, by a snapshot of the disk most likely. limit: the disk has room
 *  (`free`), but the host couldn't write: a limit for each person most likely */
export type Full = { free: number; gave: number | null; held?: true; limit?: true };
/** Why there's none: not looked yet, no room for it, room but not for long enough yet, being written, this disk can't, its snapshots would hold it, a limit was met (failed()), the person doesn't want it */
export type None = "unknown" | "room" | "waits" | "making" | "disk" | "snapshots" | "limit" | "off";
export type State = { held: number; free: number | null; /** it was given up then, and isn't back */ used?: number; none?: None };
/** Do both lie on one disk? null: one of them can't be asked. (On btrfs each part of a disk has a number of its own, and all share its room) */
export const sameDisk = (a: string, b: string): boolean | null => {
  try { if (statSync(a).dev === statSync(b).dev) return true; const x = statfsSync(a), y = statfsSync(b); return x.type === 0x9123683e && y.type === x.type && x.bsize === y.bsize && x.blocks === y.blocks; } catch { return null; }
};
/** Does `path` lie on the disk of `dir`? By the nearest folder of it that's there */
const onDiskOf = (path: string, dir: string): boolean => { for (let p = path; ; p = dirname(p)) { const same = sameDisk(p, dir); if (same !== null) return same; if (dirname(p) === p) return false; } };
// Both files here are filled with random bytes and cut to nothing. So only ever a plain file of the host's own: a person may have moved one elsewhere and left a link, or
// a program that copies may have given it a second name, and then that would spoil what lies behind it.
/** Why the file at that path isn't touched, and no room is kept; null: there's none yet, or a plain one */
export function strange(file: string): string | null {
  try { if (lstatSync(dirname(file)).isSymbolicLink()) return "its folder is a link"; } catch {}
  try { const s = lstatSync(file); return s.isSymbolicLink() ? "it's a link" : !s.isFile() ? "it's no plain file" : s.nlink > 1 ? "it has a second name" : null; } catch { return null; }
}
const STRANGE = "ESTRANGE", refuse = (file: string, why: string) => { throw Object.assign(new Error(`${file} isn't touched: ${why}`), { code: STRANGE }); };
/** Opened for writing at its end, never through a link, and looked at again on the open file before anything is done with it. make: it isn't there yet */
function openPlain(file: string, make: boolean): number {
  const was = strange(file); if (was) refuse(file, was);
  const fd = openSync(file, constants.O_WRONLY | constants.O_APPEND | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0) | (make ? constants.O_CREAT | constants.O_EXCL : 0), 0o600);
  try {
    const s = fstatSync(fd), at = lstatSync(file), is = strange(file) ?? (!s.isFile() || s.nlink > 1 || s.ino !== at.ino || s.dev !== at.dev ? "another one is there now" : null);
    if (is) refuse(file, is);
    return fd;
  } catch (e) { closeSync(fd); throw e; }
}
/** …or made, where there's none */
const openOrMake = (file: string) => { try { return openPlain(file, false); } catch (e) { if ((e as { code?: unknown }).code !== "ENOENT") throw e; return openPlain(file, true); } };
const cutPlain = (file: string, to: number) => { const fd = openPlain(file, false); try { ftruncateSync(fd, to); } finally { closeSync(fd); } };
/** A plain file goes; a link, a folder or anything else stays. (One with a second name loses only this one) */
export const removePlain = (file: string) => { let plain = false; try { plain = lstatSync(file).isFile() && !lstatSync(dirname(file)).isSymbolicLink(); } catch {} if (plain) rmSync(file, { force: true }); };
type ReserveOptions = {
  /** its path, in the host's own folder */
  file: string;
  /** it was just given up, or the disk is full and there's none */
  full?: () => void;
  /** the person doesn't want it: then it's removed */
  off?: () => boolean; log?: (s: string) => void;
  /** tests: the disk, the time, and how long it rests after each piece (null: as long as the piece took) */
  space?: () => Promise<{ free: number; total: number; filesFree?: number; /** …with what's kept for the administrator */ all?: number }>; now?: () => number; everyMs?: number; steadyMs?: number; restMs?: number; settleMs?: number; tryMs?: number; /** …and the write that shows a limit */ tries?: () => Promise<void>; /** …and the cut */ cut?: (file: string) => void;
};
export type Reserve = ReturnType<typeof openReserve>;

/** A small second piece, only for what the host itself has to write on a full disk: the person's message, the log of a turn, the Trash's record. The big
 *  one is for everybody, so whatever fills the disk can have it first. This one is never given up because the disk is full, only in parts, each
 *  by a write of the host's that had just failed and is done again in the same step (state-file.ts inOwnRoom). It can still run out, if what fills
 *  the disk is quicker each time, or if the host writes for long: then such a write fails as before. An agent's own program writes too, and has none of this.
 *  The last `person` of it is for the person alone (state-file.ts forThePerson): their message, its receipts, what they put in the Trash. However many agents are at
 *  work, and however long a chat is, that stays. Nothing is given for a write on another disk, for one that's longer than what it may have, nor while this disk has room.
 *  Some disks give what was cut back only after a while (ZFS, btrfs, a Mac's with snapshots): there all of it can be cut before the first of it is free.
 *  Made at once as the host starts, and filled up again as soon as `back` times its size is free. */
export const OWN_ROOM = { size: 16 << 20, person: 4 << 20, /** …and of it, for a turn that their message starts */ turn: 1 << 20, first: 64 << 10, /** the longest of an agent's records that is copied in it */ copy: 1 << 20, back: 2, everyMs: 5000 };
export type OwnRoom = ReturnType<typeof openOwnRoom>;
export function openOwnRoom(o: { /** its path, in the host's own folder */ file: string; log?: (s: string) => void; everyMs?: number; /** tests: the disk, and whether a path is on it */ space?: () => { free: number; filesFree?: number }; cut?: (path: string, to: number) => void; here?: (path: string) => boolean }) {
  const size = OWN_ROOM.size, log = o.log ?? (() => {});
  const ask = o.space ?? (() => { const s = statfsSync(dirname(o.file)); return { free: s.bavail * s.bsize, ...(s.files > 0 ? { filesFree: s.ffree } : {}) }; });
  const held = () => { try { return strange(o.file) ? 0 : lstatSync(o.file).size; } catch { return 0; } };
  let odd = "", said = false, cant = false, restTill = 0;
  /** Filled up, where there's room: all at once, as it's small */
  function fill(): void {
    const why = strange(o.file); if (why) { if (why !== odd) log(`[reserve] no room is kept for Sagebrush's own writes: ${o.file} isn't touched, as ${why}`); odd = why; return; }
    const have = held(); odd = "";
    try {
      if (cant || have >= size || Date.now() < restTill) return;
      mkdirSync(dirname(o.file), { recursive: true, mode: 0o700 });
      if (ask().free < size * OWN_ROOM.back) return;
      const fd = openOrMake(o.file), piece = Buffer.allocUnsafe(1 << 20);
      try {
        const from = fstatSync(fd).size;
        // (a person's limit: what is left of it is theirs, so back to what it was)
        try { for (let at = from; at < size; ) { randomFillSync(piece); at += writeSync(fd, piece, 0, Math.min(piece.length, size - at)); } } catch (e) { if ((e as { code?: unknown }).code === "EDQUOT") try { ftruncateSync(fd, from); } catch {} throw e; }
      } finally { closeSync(fd); }
      said = false;
    } catch (e) {
      const code = (e as { code?: unknown }).code;
      // (…and not again for an hour)
      if (code === "EDQUOT") restTill = Date.now() + RESERVE.limitMs;
      // (exchanged at that very moment: the next look says why)
      else if (code === STRANGE) return;
      // (no room: what was written of it stays, and is as good. A file that can't be made at all is said once)
      else if (code !== "ENOSPC") { cant = true; log(`[reserve] no room can be kept for Sagebrush's own writes: ${(e as Error).message}`); }
    }
  }
  fill();
  const timer = setInterval(fill, o.everyMs ?? OWN_ROOM.everyMs); timer.unref?.();
  return {
    /** For the n-th try of one write: 64 KB, then twice as much each time, and as much as it's long where that's known; says how much. 0: nothing is left for it, or
     *  it wouldn't help: another disk is full, or this one has room and something else is at its end, such as how many files there may be */
    give({ n, path, person, limit, bytes = 0, most = Infinity }: Ask): number {
      const have = held(), left = Math.min(most, person ? have : have - OWN_ROOM.person); let cut = Math.min(left, Math.max(bytes, OWN_ROOM.first * 2 ** Math.min(n, 20)));
      if (left <= 0 || bytes > left || !(o.here ?? ((p: string) => onDiskOf(p, dirname(o.file))))(path)) return 0;
      try {
        const s = ask(); if (!limit && (s.filesFree === 0 || s.free >= size)) return 0;
        (o.cut ?? cutPlain)(o.file, have - cut);
        // (a disk that can't even cut it: all of it goes, the person's part too, so for their write alone)
      } catch (e) { if (!person || strange(o.file) || (e as { code?: unknown }).code === STRANGE) return 0; try { rmSync(o.file); cut = have; } catch { return 0; } }
      if (!said) { said = true; log("[reserve] the disk is full: Sagebrush writes in the room that it keeps for itself"); }
      return cut;
    },
    held, fill,
    /** The host ends. The file stays. */
    end() { clearInterval(timer); },
  };
}

export function openReserve(o: ReserveOptions) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), part = `${o.file}.part`, trial = `${o.file}.try`;
  const ask: NonNullable<ReserveOptions["space"]> = o.space ?? (() => statfs(dirname(o.file)).then((s) => ({ free: s.bavail * s.bsize, total: s.blocks * s.bsize, all: s.bfree * s.bsize, ...(s.files > 0 ? { filesFree: s.ffree } : {}) })));
  let last: Space | null = null, since: number | null = null, making: Promise<void> | null = null, written = 0, ended = false, busy = false, told = false, dumb = false, gave: number | null = null;
  let cant: "disk" | "limit" | null = null, hit: false | "limit" | "room" = false, quit = false, triedAt: number | null = null, triedFree = 0, limitAt: number | null = null, noRoomAt: number | null = null;
  /** What there is: its bytes on the disk; 0: it was given up; null: none was made */
  const there = (): number | null => { try { const s = lstatSync(o.file); return !strange(o.file) ? Math.min(s.size, s.blocks * 512) : null; } catch { return null; } };
  /** Why none is made for a week: its room didn't come free, or it met a person's limit. (Said by the empty file's mode: that needs no room, and outlasts a restart) */
  const NOTE = { snapshots: 0o400, limit: 0o000 };
  const noted = (): "snapshots" | "limit" | null => { try { const s = lstatSync(o.file), m = s.mode & 0o600; return strange(o.file) || s.size || Math.abs(now() - s.mtimeMs) >= RESERVE.heldMs ? null : m === NOTE.snapshots ? "snapshots" : m === NOTE.limit ? "limit" : null; } catch { return null; } };
  const isHeld = () => noted() === "snapshots";
  const noteLimit = () => { try { if (there() === null) writeFileSync(o.file, "", { flag: "wx", mode: 0o600 }); if (there() === 0) { const t = new Date(now()); utimesSync(o.file, t, t); chmodSync(o.file, NOTE.limit); } } catch {} };
  const gone = (p: string) => { try { removePlain(p); } catch {} };
  let odd = "";
  /** Something else than a plain file is there, or its folder is a link: it's said once, and no reserve is kept */
  const isOdd = () => { let why = ""; for (const f of [o.file, part, trial]) { const w = strange(f); if (w) { why = `${f} isn't touched, as ${w}`; break; } } if (why && why !== odd) log(`[reserve] none is kept: ${why}`); odd = why; return !!why; };
  const noRoom = (e: unknown) => ["ENOSPC", "EDQUOT"].includes(String((e as { code?: unknown } | null)?.code));
  const quota = (e: unknown) => (e as { code?: unknown } | null)?.code === "EDQUOT";
  /** Does it lie on the reserve's disk? By the nearest folder that's there */
  const here = (path: string) => onDiskOf(path, dirname(o.file));
  /** Can the person still write? It fails as a write does; where it can't be tried, it says nothing */
  const tries = o.tries ?? (async () => {
    let fd: number; try { fd = openOrMake(trial); } catch { return; }
    try { await new Promise<void>((done, no) => write(fd, Buffer.alloc(RESERVE.try, 1), (e) => (e ? no(e) : done()))); } finally { try { ftruncateSync(fd, 0); } catch {} closeSync(fd); }
  });
  const limited = () => limitAt !== null && Math.abs(now() - limitAt) < RESERVE.limitMs;
  // (the disk is asked by this folder; half written when a host ended)
  try { mkdirSync(dirname(o.file), { recursive: true, mode: 0o700 }); } catch {}
  gone(part);

  /** false: it couldn't be */
  async function giveUp(had: number, before: number, all: number, note: boolean): Promise<boolean> {
    try { (o.cut ?? ((f: string) => cutPlain(f, 0)))(o.file); } catch (e) {
      if (isOdd() || (e as { code?: unknown }).code === STRANGE) return false;
      try { rmSync(o.file); } catch { if (!told) log(`[reserve] there's no room, and the reserve can't be given up: ${(e as Error).message}`); return false; }
    }
    // (some disks give the room back only after a while. Others write meanwhile: so the most that was seen)
    let most = 0, rose = 0;
    for (let n = 0; n <= RESERVE.settles && !ended; n++) {
      if (n) await new Promise<void>((r) => setTimeout(r, o.settleMs ?? RESERVE.settleMs).unref?.());
      try { const s = await ask(); last = { at: now(), free: s.free, total: s.total }; most = Math.max(most, s.free - before); rose = Math.max(rose, most, (s.all ?? s.free) - all); } catch {}
      if (rose >= had * RESERVE.came) break;
    }
    gave = Math.max(0, Math.min(most, had));
    // (ZFS can't cut a file when it's full, only remove it: the note is made now)
    if (there() === null && !ended) try { writeFileSync(o.file, "", { flag: "wx", mode: 0o600 }); } catch {}
    if (note && rose < had * RESERVE.came && !ended) try { chmodSync(o.file, NOTE.snapshots); } catch {}
    log(`[reserve] there was no room (${before} bytes free on the disk): given up, ${gave} of its ${had} bytes came free${isHeld() ? "; a snapshot of the disk may hold the rest, so none is made here for a week" : rose >= had * RESERVE.came && gave < had * RESERVE.came ? "; the rest went to what this disk keeps for the administrator" : ""}`);
    return true;
  }
  async function make(size: number) {
    let mark = false;
    const rest = async (took: number) => new Promise<void>((r) => setTimeout(r, o.restMs ?? took).unref?.());
    try {
      await mkdir(dirname(o.file), { recursive: true, mode: 0o700 });
      // (there before the reserve is: at the limit xfs makes no new file)
      try { closeSync(openOrMake(trial)); } catch {}
      const f = await open(part, "wx", 0o600), piece = Buffer.allocUnsafe(Math.min(RESERVE.chunk, size));
      try {
        for (let n = 0; written < size; n++) {
          const t = performance.now(), s = await ask();
          // (others need the room now)
          if (ended || quit || o.off?.() || s.free < size) { if (!ended && !o.off?.()) log("[reserve] not made: the room is needed"); since = null; return; }
          randomFillSync(piece);
          const { bytesWritten } = await f.write(piece, 0, Math.min(piece.length, size - written));
          written += bytesWritten;
          if (n % 8 === 7) await f.datasync();
          await rest(performance.now() - t);
        }
        await f.sync();
        // (ZFS says only some seconds later what a file takes)
        const takes = async () => (await f.stat()).blocks * 512 >= size * 0.9;
        for (let n = 0; n < RESERVE.settles && !ended && !quit && !(await takes()); n++) await new Promise<void>((r) => setTimeout(r, o.settleMs ?? RESERVE.settleMs).unref?.());
        if (ended || quit) { since = null; return; }
        if (!(await takes())) { cant = "disk"; log("[reserve] none here: this disk doesn't keep a file's room"); return; }
      } finally { await f.close(); }
      if (!ended && !o.off?.() && !isOdd()) { await rename(part, o.file); told = false; gave = null; }
    } catch (e) { since = null; if (noRoom(e)) { cant = "limit"; mark = quota(e); } log(`[reserve] not made: ${(e as Error).message}`); }
    finally { gone(part); written = 0; if (mark) noteLimit(); }
  }
  /** One look at the disk. */
  async function look(): Promise<void> {
    if (busy || ended) return;
    busy = true;
    try {
      let s = await ask();
      const t = now();
      if (ended || !(s.total > 0)) return;
      last = { at: t, free: s.free, total: s.total }; dumb = false;
      if (o.off?.()) { since = null; if (there() !== null) gone(o.file); gone(trial); return; }
      const size = reserveSize(s.total);
      // (what's being written stops at its next piece, and gives back what it took)
      // (after a limit too: so it's known when it's over)
      const after = noted() === "limit";
      if ((there() || after) && (triedAt === null || (Math.abs(t - triedAt) >= (o.tryMs ?? RESERVE.tryMs) && Math.abs(s.free - triedFree) >= RESERVE.try) || (after && Math.abs(t - triedAt) >= RESERVE.limitMs / 2))) {
        triedAt = t; triedFree = s.free; try { await tries(); if (after) limitAt = null; } catch (e) { if (quota(e)) hit = "limit"; }
        if (ended) return;
      }
      const strangers = isOdd(), own = (hit as unknown) === "limit", met = !!hit && s.filesFree !== 0 && (own || !(noRoomAt !== null && Math.abs(t - noRoomAt) < RESERVE.lateMs)); hit = false;
      if (met && (own || s.free >= size * RESERVE.full)) { if (own || limitAt !== null) cant = "limit"; limitAt = t; }
      if (making && (met || s.free < size)) { quit = true; await making; quit = false; s = await ask(); last = { at: now(), free: s.free, total: s.total }; }
      const have = there();
      if (met || s.free < size * RESERVE.full) {
        since = null;
        const did = !!have && await giveUp(have, s.free, s.all ?? s.free, !met);
        if (own) noteLimit();
        if (ended) return;
        noRoomAt = now();
        // (a person's limit that was met meanwhile counts at the next look)
        if ((hit as unknown) !== "limit") hit = false;
        // (once each time: also where there's none, or it can't be given up)
        if (!did && !told) gave = 0;
        if (did || !told) { told = true; try { o.full?.(); } catch (e) { log(`[reserve] ${(e as Error).message}`); } }
        return;
      }
      if (s.free >= size * RESERVE.still && !limited()) told = false;
      if (have || making || cant || strangers || noted()) return;
      if (s.free < size * RESERVE.back) { since = null; return; }
      since ??= t;
      if (t - since >= (o.steadyMs ?? RESERVE.steadyMs)) making = make(size).finally(() => { making = null; });
    } catch (e) { if (!dumb) log(`[reserve] the disk couldn't be asked: ${(e as Error).message}`); dumb = true; }
    finally { busy = false; }
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const again = () => {
    const near = !!last && last.free < reserveSize(last.total) * RESERVE.near, every = o.everyMs ?? RESERVE.everyMs;
    timer = setTimeout(() => void look().finally(() => { if (!ended) again(); }), near ? Math.min(every, RESERVE.nearMs) : every); timer.unref?.();
  };
  again();
  return {
    look,
    /** A write of the host's to `path` failed. If for want of room on this disk, the reserve is given up whatever the disk says */
    failed(e: unknown, path: string): Promise<void> {
      if (!noRoom(e) || /watch/.test(String((e as { syscall?: unknown }).syscall ?? "")) || !here(path)) return Promise.resolve();
      // (no new file: that may be a limit on how many there are. What's written beside the reserve tells)
      if (quota(e) && /^(open|mkdir)/.test(String((e as { syscall?: unknown }).syscall ?? ""))) { triedAt = null; return look(); }
      hit = quota(e) || hit === "limit" ? "limit" : "room"; return look();
    },
    /** The disk as it was last seen; null: not yet */
    space: (): Space | null => last,
    /** Its bytes on the disk now, also while it's written: they're free for whoever needs them */
    held: () => (there() ?? 0) + written,
    /** The disk is full, or the reserve was given up and little more than that is free since; null: neither */
    full(): Full | null {
      if (!last || o.off?.()) return null;
      const size = reserveSize(last.total), used = there() === 0 && noted() !== "limit";
      return limited() || last.free < size * RESERVE.full || (used && last.free < size * RESERVE.still) ? { free: last.free, gave: used ? gave : gave ?? 0, ...(isHeld() ? { held: true as const } : {}), ...(limited() && last.free >= size * RESERVE.full ? { limit: true as const } : {}) } : null;
    },
    /** For the page and for disk_room. */
    state(): State {
      const have = there(), free = last?.free ?? null;
      if (o.off?.()) return { held: have ?? 0, free, none: "off" };
      if (have) return { held: have, free };
      let used: number | undefined; if (have === 0) try { used = Math.floor(lstatSync(o.file).mtimeMs); } catch {}
      return { held: written, free, ...(used === undefined ? {} : { used }), none: cant ?? (odd ? "disk" : null) ?? noted() ?? (making ? "making" : !last ? "unknown" : last.free < reserveSize(last.total) * RESERVE.back ? "room" : "waits") };
    },
    /** Tests: until what is written now is done */
    made: () => making ?? Promise.resolve(),
    /** The host ends. The file stays. */
    end() { ended = true; clearTimeout(timer); },
  };
}
