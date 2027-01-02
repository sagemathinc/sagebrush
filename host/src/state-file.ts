// The host's state files, each with its format's version, so a host can be upgraded (and rolled back) under real data.
// A file is JSON: {"v": N, "data": ...}. Reading one:
//   - absent: the format's initial value (a fresh host). Only when the system says there's no such file: one that can't be
//     looked at now (a disk that fails or isn't mounted, a right taken away) is refused, or a host would start with new
//     keys and no devices, and write that over what it had;
//   - older (v < N): brought up to N by the format's migrations, one version at a time, and written back at N before
//     it's used, so a crash mid-way leaves the old file or the new one, never a mix (a new version still on trial keeps
//     a copy of the old one first: beforeMigration);
//   - newer (v > N): refused with a plain reason, never read as if it were this version (a rolled-back host must not
//     quietly drop what a newer one wrote); the file is left as it is;
//   - not a state file (bad JSON, no "v"): refused the same way; never overwritten.
// Writing one: to a temporary file beside it (mode 0600), flushed to disk, then renamed over it, then the folder flushed.
// The prototype's files had no version; a format names its unversioned form as version 0 with a migration from it.
import { AsyncLocalStorage } from "node:async_hooks";
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { randomBytes } from "node:crypto";

export class StateFileError extends Error {
  // (no parameter property: plain Node, which runs release/publish.mjs, only strips types)
  readonly path: string;
  constructor(path: string, message: string) { super(`${path}: ${message}`); this.path = path; }
}

export type StateFormat<T> = {
  /** the format's name, said in errors */
  name: string;
  /** its current version, at least 1 */
  version: number;
  /** a fresh host's value */
  initial: () => T;
  /** migrations[k] takes version k's data to version k+1's; version 0 is a prototype file's bare JSON (no {v, data}) */
  migrations?: Record<number, (data: unknown) => unknown>;
  /** checks the current version's data (throw to refuse); runs after migrating too */
  check?: (data: unknown) => T;
};

/** Whether there's a file at `path`; throws if the system can't say (a link that leads nowhere is there: what it leads
 *  to is away). */
export function isThere(path: string): boolean {
  try { lstatSync(path); return true; }
  catch (e) { const code = (e as NodeJS.ErrnoException).code; if (code === "ENOENT") return false; throw new StateFileError(path, `couldn't be read (${code ?? "error"}); left as it is`); }
}

/** Told of a file just before it's brought up to a newer version: its path, and the version it has (a new version of the
 *  host on trial keeps a copy: release/upgrade.ts keepOlder). If it throws, the file stays as it is. */
let before: ((path: string, v: number) => void) | null = null;
export const beforeMigration = (f: typeof before) => { before = f; };

/** Read a state file at the format's current version (see the top of this file). */
export function readState<T>(path: string, f: StateFormat<T>): T {
  if (!Number.isSafeInteger(f.version) || f.version < 1) throw new Error(`${f.name}: version must be an integer >= 1`);
  if (!isThere(path)) return f.initial();
  let raw: unknown, text: string;
  try { text = readFileSync(path, "utf8"); } catch (e) { throw new StateFileError(path, `couldn't be read (${(e as NodeJS.ErrnoException).code ?? "error"}); left as it is`); }
  try { raw = JSON.parse(text); } catch { throw new StateFileError(path, `not a ${f.name} file (not JSON); left as it is`); }
  // (an object with "v" is a versioned file: exactly {v, data}, or refused; only one without "v" can be version 0)
  const isObj = !!raw && typeof raw === "object" && !Array.isArray(raw);
  const wrapped = isObj && Object.hasOwn(raw as object, "v");
  if (wrapped && (!Object.hasOwn(raw as object, "data") || Object.keys(raw as object).length !== 2)) throw new StateFileError(path, `not a ${f.name} file (a version with fields other than data); left as it is`);
  let v: number, data: unknown;
  if (wrapped) {
    v = (raw as { v: unknown }).v as number;
    if (!Number.isSafeInteger(v) || v < 1) throw new StateFileError(path, `not a ${f.name} file (version ${JSON.stringify(v)}); left as it is`);
    data = (raw as { data: unknown }).data;
  } else if (f.migrations?.[0]) { v = 0; data = raw; }
  else throw new StateFileError(path, `not a ${f.name} file (no version); left as it is`);
  if (v > f.version) throw new StateFileError(path, `written by a newer Sagebrush (${f.name} version ${v}; this one reads up to ${f.version}): upgrade Sagebrush, or restore an older copy; left as it is`);
  const from = v;
  for (; v < f.version; v++) {
    const m = f.migrations?.[v];
    if (!m) throw new StateFileError(path, `${f.name} version ${v} has no migration to ${v + 1}; left as it is`);
    try { data = m(data); } catch (e) { throw new StateFileError(path, `${f.name} version ${v} couldn't be migrated: ${(e as Error).message}; left as it is`); }
  }
  let value: T;
  try { value = f.check ? f.check(data) : (data as T); } catch (e) { throw new StateFileError(path, `not a valid ${f.name} (version ${f.version}): ${(e as Error).message}; left as it is`); }
  if (from < f.version) { before?.(path, from); writeState(path, f, value); }
  return value;
}

/** Write a state file at the format's current version, atomically (see the top of this file; `settle`: writeFileAtomic's). */
export function writeState<T>(path: string, f: StateFormat<T>, data: T, settle?: (dir: string) => void): void {
  writeFileAtomic(path, JSON.stringify({ v: f.version, data }), settle);
}

/** The folders that weren't there and couldn't be made as the host started: only these are made later. One that was there
 *  and is gone (its disk is away) stays an error, or the host would go on in an empty one. */
const unmade = new Set<string>();
/** A folder the host keeps something in, made as it starts if there's none. A disk with no room for one (full, or not to be
 *  written) doesn't stop the host: there's nothing in it to read, and the first file written there makes it. */
export function openFolder(dir: string, log: (s: string) => void = () => {}): void {
  try { mkdirSync(dir, { recursive: true, mode: 0o700 }); }
  catch (e) {
    if (!["ENOSPC", "EDQUOT", "EROFS", "EACCES", "EPERM"].includes(String((e as { code?: string }).code)) || isThere(dir)) throw e;
    for (let d = dir; !isThere(d); d = dirname(d)) unmade.add(d);
    log(`[host] ${dir} can't be made (${(e as Error).message}): made when there's something to write in it, if it can be by then`);
  }
}
/** The files in it: none where it couldn't be made. */
export const filesIn = (dir: string): string[] => (unmade.has(dir) && !isThere(dir) ? [] : readdirSync(dir));

/** Write a text file atomically, as a state file is written (mode 0600, every byte, flushed, renamed in, the folder
 *  flushed): a crash leaves the old file or the new one, never a part. `settle` flushes the folder for a caller that has to
 *  know: what it throws is thrown, and the new file is there by then, but not for certain after a power cut. */
export function writeFileAtomic(path: string, text: string, settle?: (dir: string) => void): void {
  try { inOwnRoom(path, () => writeWhole(path, text, settle), Buffer.byteLength(text)); } catch (e) { try { failed?.(e, path); } catch {} throw e; }
}
/** Told of each such write that failed, and where (drive/reserve.ts gives up its room if there was none) */
let failed: ((e: unknown, path: string) => void) | null = null;
export const whenWriteFails = (f: typeof failed) => { failed = f; };
/** A write of the host's own, to `path`, which leaves nothing behind where it fails. If it failed for want of room, a part of what's kept for exactly
 *  this is cut off (drive/reserve.ts openOwnRoom) and it's done again at once, in the same step: so that it's there before whatever fills the
 *  disk has taken that too. Each time more, till it's written or no more is given. `bytes`: how long it is, where that's known. */
export function inOwnRoom<T>(path: string, write: () => T, bytes?: number): T {
  for (let n = 0, m = 0; ; n++) try { return write(); } catch (e) {
    const code = (e as { code?: string } | null)?.code; if (code !== "ENOSPC" && code !== "EDQUOT") throw e;
    const of = person ?? personsTurn.getStore(), ask = { path, limit: code === "EDQUOT", ...(bytes === undefined ? {} : { bytes }) };
    if (gives?.({ ...ask, n, person: false })) continue;
    // (nothing is left for the agents, and it's the person's: from their part, as much as it may)
    const got = of && of.left > 0 ? gives?.({ ...ask, n: m++, person: true, most: of.left }) ?? 0 : 0;
    if (!got) throw e;
    of!.left -= got;
  }
}
/** What's written in `f`, at once, is the person's: their message, what became of it, what they put in the Trash. The last part of that room is for these alone */
export function forThePerson<T>(f: () => T, may: Share = { left: Infinity }): T { const was = person; person = may; try { return f(); } finally { person = was; } }
let person: Share | null = null;
/** How much of it that may still take, in bytes */
export type Share = { left: number };
/** …and what `f` goes on to write later too: the beginning of the turn that their message starts, or the message is kept and nothing comes of it. So long as `may` has some left */
export const forTheirTurn = <T>(may: Share, f: () => T): T => personsTurn.run(may, f);
const personsTurn = new AsyncLocalStorage<Share>();
export type Ask = { /** the n-th try of one write */ n: number; path: string; person: boolean; /** no more than that */ most?: number; /** it met a limit for this user: the disk may have room */ limit: boolean; bytes?: number };
/** Cuts off the next part, and says how much; 0: nothing is left for it, or it wouldn't help */
let gives: ((a: Ask) => number) | null = null;
export const ownRoomGives = (f: typeof gives) => { gives = f; };
function writeWhole(path: string, text: string, settle?: (dir: string) => void): void {
  const tmp = join(dirname(path), `.${basename(path)}.${randomBytes(6).toString("hex")}.tmp`);
  let fd: number;
  // (its folder couldn't be made as the host started, for want of room: now, maybe)
  const dir = dirname(path);
  try { fd = openSync(tmp, "wx", 0o600); } catch (e) { if ((e as { code?: string }).code !== "ENOENT" || !unmade.has(dir)) throw e; mkdirSync(dir, { recursive: true, mode: 0o700 }); fd = openSync(tmp, "wx", 0o600); }
  unmade.delete(dir);
  // (every byte written before the rename: a short write (a full disk, a file-size limit) fails, never installs a part)
  const bytes = Buffer.from(text, "utf8");
  try {
    for (let at = 0; at < bytes.length; ) {
      const n = writeSync(fd, bytes, at, bytes.length - at);
      if (!(n > 0)) throw new Error(`${path}: the write stopped after ${at} of ${bytes.length} bytes`);
      at += n;
    }
    fsyncSync(fd);
  } catch (e) { closeSync(fd); rmSync(tmp, { force: true }); throw e; }
  closeSync(fd);
  try { renameSync(tmp, path); } catch (e) { rmSync(tmp, { force: true }); throw e; }
  if (settle) return settle(dir);
  // (the folder's entry too, so the rename survives a power cut; some file systems refuse fsync on a folder)
  try { const d = openSync(dirname(path), "r"); try { fsyncSync(d); } finally { closeSync(d); } } catch {}
}
