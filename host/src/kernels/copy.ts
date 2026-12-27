// The sagebrush program a host installed for itself (program.ts), told from anything else by what it is: a regular file
// with the size and SHA-256 its pin names for the unpacked program, never by its name alone. So a file of the person's
// that has the same name is never run, replaced or named for deleting. And as only a program that ran here as `--version`
// is put in place, one that's still those bytes is one that runs.
import { createHash } from "node:crypto";
import { accessSync, closeSync, constants, lstatSync, openSync, readdirSync, readSync } from "node:fs";
import { join } from "node:path";
import { compareVersions, platformKey, type FileEntry } from "../release/upgrade.ts";
import PINNED from "./program.json";

export type Bytes = { sha256: string; size: number };
/** `exe`: the program as it is once unpacked. `earlier`: those of versions this host's older releases installed, each with
 *  its platform (the key it had in `files`). */
export type Pinned = { version: string; files: Record<string, FileEntry & { exe: Bytes }>; earlier?: (Bytes & { version: string; platform: string })[] };
export const EXE = "sagebrush";
const DIR_RE = /^sagebrush-(\d+\.\d+\.\d+)$/;
/** A folder being filled (program.ts): what it's named, and what's in it. */
export const TMP_RE = /^\.install-sagebrush-(\d+)-\d+$/, TMP_FILES = ["by", "sagebrush.xz", "sagebrush.xz.part", EXE];

const known = new Map<string, (Bytes & { platform: string })[]>();
/** The programs of this pin are the host's (also a test's own pin). */
export function know(p: Pinned) {
  for (const f of [...Object.entries(p.files).map(([platform, x]) => ({ version: p.version, platform, ...x.exe })), ...(p.earlier ?? [])]) known.set(f.version, [...(known.get(f.version) ?? []), f]);
}
know(PINNED as Pinned);

// (145 MB take about half a second to read, so once for a file that hasn't changed: a write changes its ctime)
const read = new Map<string, string>();
const asOf = (p: string) => { const s = lstatSync(p, { bigint: true }); return `${s.dev} ${s.ino} ${s.size} ${s.mtimeNs} ${s.ctimeNs}`; };
export function sha256Of(p: string): string {
  const as = asOf(p), had = read.get(as);
  if (had) return had;
  const h = createHash("sha256"), b = Buffer.allocUnsafe(1 << 22), fd = openSync(p, constants.O_RDONLY | constants.O_NOFOLLOW);
  try { for (let n; (n = readSync(fd, b)); ) h.update(b.subarray(0, n)); } finally { closeSync(fd); }
  const sha256 = h.digest("hex");
  if (asOf(p) === as) read.set(as, sha256);
  return sha256;
}
/** Is the file `p` the program of `version`, as it was installed (`platform`: the one for that, else for any)? */
function isProgram(p: string, version: string, platform?: string): boolean {
  try {
    const s = lstatSync(p), of = s.isFile() ? (known.get(version) ?? []).filter((k) => k.size === s.size && (!platform || k.platform === platform)) : [];
    return of.length > 0 && of.some((k) => k.sha256 === sha256Of(p));
  } catch { return false; }
}
/** What's at `p`, a place for the program: nothing, the host's own (its program and nothing else, or an empty folder), or
 *  something else, also when it can't be read. */
export function placeOf(p: string): "none" | "own" | "other" {
  const version = DIR_RE.exec(p.slice(p.lastIndexOf("/") + 1))?.[1];
  try {
    if (!lstatSync(p).isDirectory()) return "other";
    return version && readdirSync(p).every((n) => n === EXE && isProgram(join(p, n), version)) ? "own" : "other";
  } catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" ? "none" : "other"; }
}
/** Is the program in the folder `p` the host's own, and this user may run it? One for another platform (the folder came
 *  from another computer) isn't: it can't run here. */
export function runsIn(p: string, platform = platformKey()): boolean {
  const version = DIR_RE.exec(p.slice(p.lastIndexOf("/") + 1))?.[1], exe = join(p, EXE);
  try { accessSync(exe, constants.X_OK); return !!version && lstatSync(p).isDirectory() && isProgram(exe, version, platform); } catch { return false; }
}
/** The host's own copy of the program, the newest if there are several; null: none. */
export function ownCopy(dir: string): string | null {
  let names: string[] = [];
  try { names = readdirSync(join(dir, "agents")).filter((n) => DIR_RE.test(n)); } catch {}
  const n = names.sort((a, b) => compareVersions(DIR_RE.exec(b)![1], DIR_RE.exec(a)![1])).find((x) => runsIn(join(dir, "agents", x)));
  return n ? join(dir, "agents", n, EXE) : null;
}
