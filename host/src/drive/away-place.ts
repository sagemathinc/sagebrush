// What lies where a folder was that has been put away (host/docs/drive.md, "Put away"): one small text file by the folder's name. A program that
// looks for the folder is told "Not a directory" then, and begins no second one there; and who reads it learns that nothing was deleted.
//   - It's put only where nothing lies, whole or not at all, and never over anything.
//   - What says that a folder is put away is this host's record. The file is ours only while each byte of it is as it was written.
//   - It gives way to the folder that comes back, and only then, and only if it's ours: it's moved aside first, looked at once more there, and
//     put back if it isn't.
//   - Others' words in it (a folder's name, what an agent said) are quoted, short, on one line, and what doesn't show is shown.
import { randomBytes } from "node:crypto";
import { chmodSync, closeSync, constants, copyFileSync, fstatSync, fsyncSync, linkSync, lstatSync, openSync, readdirSync, readSync, renameSync, rmSync, unlinkSync, utimesSync, writeSync } from "node:fs";
import { chmod, readdir, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { sizeText } from "../../../web/workspace/size-text.ts";
import { INVISIBLE_SRC } from "../checks/checks.ts";

const NAME_MAX = 400, WORDS_MAX = 160, SHOWN = new RegExp(`[${INVISIBLE_SRC}\\t\\n\\p{Cc}\\p{Cs}\\p{Co}\\p{Zl}\\p{Zp}]`, "gu");
/** Others' words on one line, in quotes, what doesn't show by its number. (An at-sign is set apart: some programs open the file that's named after one) */
export function theirs(s: string, most = WORDS_MAX): string {
  const l = [...s.trim()], cut = l.length > most ? [...l.slice(0, most - 1), "…"] : l;
  return `"${cut.join("").replace(SHOWN, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`).replace(/"/g, "'").replace(/@(?=\S)/g, "@ ")}"`;
}
/** `address`: the computer and the folder, as the tools take them; `by`, `why`: the agent that asked and what it said, none for the person; `minutes`: what opening takes, where that's known */
export type PlaceWords = { address: string; at: number; bytes: number; files: number; minutes?: number; by?: string; why?: string };
export function placeText(w: PlaceWords): string {
  const time = new Date(w.at).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "short" });
  const plain = /^[\w.:~/+-]+$/.test(w.address) ? w.address : theirs(w.address, NAME_MAX), n = w.minutes === undefined ? undefined : Math.max(1, Math.ceil(w.minutes));
  return `CLOSED, not deleted: ${time}. ${sizeText(w.bytes)}, ${w.files.toLocaleString("en")} ${w.files === 1 ? "file" : "files"}.${n === undefined ? "" : ` Opening takes about ${n} ${n === 1 ? "minute" : "minutes"}.`}`
    + `${w.by === undefined ? "" : ` The agent ${theirs(w.by, 60)} asked for it${w.why?.trim() ? ` and says: ${theirs(w.why)}` : ""}.`}\nOpen it: folder_open ${plain}. One file: closed_file. By hand: Sagebrush's file tree, Open.\n`;
}

/** ours: the file with just this text. other: anything else, also what can't be read */
export function atPlace(path: string, text: string | Buffer): "ours" | "nothing" | "other" {
  const want = Buffer.from(text);
  try { const s = lstatSync(path); if (!s.isFile() || s.size !== want.length) return "other"; }
  catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" ? "nothing" : "other"; }
  let fd: number; try { fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); } catch { return "other"; }
  try {
    if (!fstatSync(fd).isFile()) return "other";
    const b = Buffer.alloc(want.length + 1); let n = 0;
    while (n < b.length) { const k = readSync(fd, b, n, b.length - n, n); if (k <= 0) break; n += k; }
    return b.subarray(0, n).equals(want) ? "ours" : "other";
  } catch { return "other"; } finally { closeSync(fd); }
}
/** where it is while it's written, or gives way: beside its place, by the run's name */
export const besideText = (path: string, run: string) => join(dirname(path), `.sagebrush-closed-${run}`);
/** What a stop left there of ours is gone: the whole text, or as much of it as was written. false: it's somebody else's */
function swept(at: string, text: string): boolean {
  const is = halfOurs(at, text); if (is) unlinkSync(at);
  return is !== false;
}
/** …null: nothing is there */
function halfOurs(at: string, text: string): boolean | null {
  let n: number; try { const s = lstatSync(at); if (!s.isFile()) return false; n = s.size; } catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" ? null : false; }
  const b = Buffer.from(text); return n <= b.length && atPlace(at, b.subarray(0, n)) === "ours";
}
/** Somebody's own lies where ours would be moved aside: ours can't give way then */
export const inTheWay = (path: string, text: string, run: string): boolean => halfOurs(besideText(path, run), text) === false;
/** Somebody's own, that was moved aside because it lay at the place: there again, and never over anything. false: it stays where it is */
function backAgain(at: string, path: string): boolean {
  try { linkSync(at, path); unlinkSync(at); return true; } catch (e) { if ((e as NodeJS.ErrnoException).code === "EEXIST") return false; }
  // (a folder has no second name, and some disks know none)
  try { lstatSync(path); return false; } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") return false; }
  renameSync(at, path); return true;
}
/** Once at the start: nothing of a run that was cut off is left beside the place */
export function tidyPlace(path: string, text: string, run: string): void {
  try { const at = besideText(path, run); if (!swept(at, text) && atPlace(path, text) === "nothing") backAgain(at, path); } catch {}
}

/** taken: something lies there, and stays as it is. It throws where the disk says no: then nothing is there of ours */
export function putPlace(path: string, text: string, run: string): "put" | "taken" {
  const there = atPlace(path, text), at = besideText(path, run);
  if (there !== "nothing") { if (there === "ours") swept(at, text); return there === "ours" ? "put" : "taken"; }
  if (!swept(at, text)) { backAgain(at, path); return "taken"; }
  const fd = openSync(at, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o444);
  try {
    try { const b = Buffer.from(text); for (let n = 0; n < b.length; ) n += writeSync(fd, b, n); fsyncSync(fd); } finally { closeSync(fd); }
    // (a second name is never given over what's there. On a disk that knows none, no text is put)
    try { linkSync(at, path); } catch (e) { if ((e as NodeJS.ErrnoException).code === "EEXIST") return "taken"; throw e; }
    return "put";
  } finally { try { unlinkSync(at); } catch {} }
}
/** The folder comes back: ours gives way. nothing: none was there. other: something else lies there, and stays. aside: somebody put something there in
 *  between, and then something else: the first lies beside it now (besideText) */
export function clearPlace(path: string, text: string, run: string): "cleared" | "nothing" | "other" | "aside" {
  const at = besideText(path, run), there = atPlace(path, text);
  if (!swept(at, text)) return there === "nothing" && backAgain(at, path) ? "other" : "aside";
  if (there !== "ours") return there;
  renameSync(path, at);
  if (atPlace(at, text) === "ours") { unlinkSync(at); return "cleared"; }
  // (somebody wrote there in between: it's theirs)
  return backAgain(at, path) ? "other" : "aside";
}

/** Away with a folder that this program made for itself and filled from a copy: folders come back with the rights they had, and one that takes no
 *  change can't be emptied. Never through a link */
export function ownGone(dir: string): void {
  const open = (d: string) => { chmodSync(d, 0o700); for (const n of readdirSync(d, { withFileTypes: true })) if (n.isDirectory()) open(join(d, n.name)); };
  try { open(dir); } catch {}
  rmSync(dir, { recursive: true, force: true });
}

/** …the same for one that may be large, without holding up the host */
export async function ownGoes(dir: string): Promise<void> {
  const open = async (d: string) => { await chmod(d, 0o700); for (const n of await readdir(d, { withFileTypes: true })) if (n.isDirectory()) await open(join(d, n.name)); };
  try { await open(dir); } catch {}
  await rm(dir, { recursive: true, force: true });
}

export const TAKEN = "Something lies there already.";
/** One file of a copy that was brought into `it`, now at `to`: never over anything. `beside` is told first where a half one may lie after a stop (halfGone) */
export function putFile(it: string, file: string, to: string, beside: (at: string) => void = () => {}): void {
  const way = file.split("/"), from = join(it, file);
  if (way.some((n) => !n || n === "." || n === "..")) throw new Error("not a file's path in a folder");
  // (folders come back with the rights they had, and what's here is removed after this)
  // (and a link among them isn't gone through: it may lead out of the copy)
  for (let i = 0; i < way.length; i++) { const d = join(it, ...way.slice(0, i)); if (!lstatSync(d).isDirectory()) throw new Error("That isn't a file."); chmodSync(d, 0o700); }
  const s = lstatSync(from); if (!s.isFile()) throw new Error("That isn't a file.");
  try { linkSync(from, to); return; } catch (e) { if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new Error(TAKEN); }
  // (another disk: copied beside its place first, so a stop leaves no half file under its name. One that knows no second names takes it straight. Never over anything)
  const copy = (at: string) => { copyFileSync(from, at, constants.COPYFILE_EXCL); try { chmodSync(at, s.mode & 0o777); } catch {} try { utimesSync(at, s.atimeMs / 1000, s.mtimeMs / 1000); } catch {} };
  const at = join(dirname(to), `.sagebrush-file-${randomBytes(6).toString("hex")}`);
  beside(at);
  try {
    copy(at);
    try { linkSync(at, to); } catch (e) { if ((e as NodeJS.ErrnoException).code === "EEXIST") throw e; copy(to); }
  } catch (e) { if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new Error(TAKEN); throw e; } finally { rmSync(at, { force: true }); }
}
/** What a stop left of that, by the path that was written down before it was made. Only a file by such a name */
export function halfGone(at: string): void {
  if (/^\.sagebrush-file-[0-9a-f]{12}$/.test(basename(at)) && lstatSync(at, { throwIfNoEntry: false })?.isFile()) unlinkSync(at);
}
