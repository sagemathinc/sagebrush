// A host folder's own entries, told from anything else in it, so uninstall never names someone's own files for deleting,
// and install never makes a folder that holds other things a host's.
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { EXE, FORMAT, MANIFEST_MAX, SIG_MAX, VERSION_RE, isLink, isSignature, layout, linkVersion } from "./upgrade.ts";

// (a file being written when its host was killed: state-file.ts, admin.ts, upgrade.ts, service.ts)
const TMP = /^\.[a-z-]+(\.json)?\.[0-9a-f]{12}\.tmp$|^[a-z-]+\.(json|sig)\.tmp-[0-9a-f]{8}$/;
const files = (...names: string[]) => { const s = new Set(names); return (n: string, p: string) => s.has(n) && isFile(p); };
/** Written by the host itself, at the top of its folder. */
const TOP_FILES = /^(config\.json|upgrade-note\.json|upgrade-pending\.json|host-keys\.json|sessions\.json|accounts\.json|open-models\.json|pool-[A-Za-z0-9_-]+\.json)$/;
/** In versions/<version>: the executable (also as it's being copied or downloaded, or put aside for the one replacing it)
 *  and its signed manifest. */
const VERSION_FILE = new RegExp(`^${EXE}(\\.part(-[0-9a-f]{8})?)?$|^manifest\\.(json|sig)(\\.tmp-[0-9a-f]{8})?$`);
/** In sensors/: an approved copy (<id>.<sha>.json), and what a sensor remembers (<id>.json), also half written. */
const SENSOR_FILE = /^\.?s[0-9a-f]{8}(\.[0-9a-f]{64})?\.json(\.[0-9a-f]{12}\.tmp)?$/;
/** Its folders, and what of theirs is the host's. */
const FOLDERS: Record<string, (name: string, path: string) => boolean> = {
  versions: (n, p) => VERSION_RE.test(n) && isFolder(p) && list(p).every((c) => VERSION_FILE.test(c) && (isFile(join(p, c)) || gone(join(p, c)))) && manifestIsOurs(p, n),
  bin: (n, p) => /^(current|previous)(\.tmp-[0-9a-f]+)?$/.test(n) && linkVersion(p) !== null,
  state: (n, p) => (LOCK.test(n) && lockIsOurs(p)) || files("admin.json", "loopback-port.json", "relay-token", "failed-versions.json", "release-keys.json", "release-keys.sig")(n, p) || (/^admin-[0-9a-f]{8}\.sock$/.test(n) && isSocket(p)),
  chats: (n, p) => (/^[a-z2-7]{16}$/.test(n) && existsSync(join(p, "meta.json"))) || (n === ".removed" && isFolder(p)),
  memory: (n, p) => files("changes.json", "undone.json")(n, p) || (n === "notes" && isFolder(p)),
  messages: files("agents.json", "rates.json"),
  xchat: files("settings.json"),
  watches: files("watches.json", "budget.json"),
  sensors: (n, p) => files("sensors.json")(n, p) || (/^(approved|state)$/.test(n) && isFolder(p) && list(p).every((c) => SENSOR_FILE.test(c) && isFile(join(p, c)))),
  agents: (n, p) => /^(claude|codex)-\d|^\.install-/.test(n) && isFolder(p),
  logs: files("host.log"),
};
const list = (p: string) => { try { return readdirSync(p); } catch { return []; } };
/** The install lock, also before it's put in place, and the claim to remove one left over (service.ts locked): ours says
 *  so, with its process's number, or holds nothing (an older version's; another program's may well be a number alone). */
const LOCK = /^install\.lock(\.tmp-[0-9a-f]{8}|\.over)?$/;
export const LOCK_TEXT = /^(?:sagebrush-host (\d{1,10})\n)?$/;
export const lockText = (pid: number) => `sagebrush-host ${pid}\n`;
const lockIsOurs = (p: string) => { try { return LOCK_TEXT.test(readSmall(p, 100)); } catch { return false; } };
/** A manifest is kept only beside the executable it came with, and names that version; its signature has a signature's form. */
function manifestIsOurs(dir: string, version: string): boolean {
  const there = list(dir).filter((c) => c.startsWith("manifest."));
  if (!there.length) return true;
  if (!isFile(join(dir, EXE))) return false;
  try {
    if (there.includes("manifest.sig") && !isSignature(readSmall(join(dir, "manifest.sig"), SIG_MAX))) return false;
    if (!there.includes("manifest.json")) return true;
    const m = JSON.parse(readSmall(join(dir, "manifest.json"), MANIFEST_MAX));
    return m?.format === FORMAT && m.version === version;
  } catch { return false; }
}
/** A plain file's text; throws for anything else (a pipe would never end) and for one over `max` bytes. */
function readSmall(p: string, max: number): string {
  const s = lstatSync(p);
  if (!s.isFile() || s.size > max) throw new Error(`${p} isn't a small file`);
  return readFileSync(p, "utf8");
}
const isSocket = (p: string) => { try { return lstatSync(p).isSocket(); } catch { return false; } };
const isFile = (p: string) => { try { return lstatSync(p).isFile(); } catch { return false; } };
/** Not there any more: listed, and removed or renamed since by another install at work in the folder. It's nobody's. */
const gone = (p: string) => { try { lstatSync(p); return false; } catch (e: any) { return e?.code === "ENOENT"; } };
const isFolder = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };
/** What in `dir` is the host's (paths; a folder of its own once, unless something else is in it), and what isn't. */
export function ownEntries(dir: string): { own: string[]; other: string[] } {
  const own: string[] = [], other: string[] = [];
  for (const n of list(dir).sort()) {
    const p = join(dir, n), mine = Object.hasOwn(FOLDERS, n) && isFolder(p) ? FOLDERS[n] : null;
    if (!mine) { if ((TOP_FILES.test(n) || TMP.test(n)) && isFile(p)) own.push(p); else if (!gone(p)) other.push(p); continue; }
    const inside = list(p).sort().map((c) => join(p, c)), theirs = inside.filter((c) => !mine(basename(c), c) && !(TMP.test(basename(c)) && isFile(c)) && !gone(c));
    if (!theirs.length) own.push(p); else { own.push(...inside.filter((c) => !theirs.includes(c))); other.push(...theirs); }
  }
  return { own, other };
}
/** Has a host run from `dir`, or been installed in it? */
export function isHostFolder(dir: string): boolean {
  if (linkVersion(layout(dir).current)) return true;
  // (its keys: made at its first start)
  try { const k = JSON.parse(readSmall(join(dir, "host-keys.json"), 1 << 20)); return !!k && typeof k === "object" && "v" in k; } catch { return false; }
}
/** Is all there is in `dir` what an install that didn't finish leaves (service.ts: its lock, the executable in versions/,
 *  and once that's there the files it writes after it)?  Names alone say nothing: an accounts.json, or a bin/current that's
 *  a file, may be anyone's. */
function onlyUnfinished(dir: string): boolean {
  // (asked for each name after it's listed: what's written after the executable may be in a listing another install, at
  //  work in the folder, has since added to. What's gone since it was listed is nobody's)
  const V = join(dir, "versions"), placed = () => list(V).some((v) => VERSION_RE.test(v) && isFile(join(V, v, EXE)));
  const inside: Record<string, (c: string, p: string) => boolean> = {
    versions: (c, p) => FOLDERS.versions(c, p),
    state: (c, p) => (LOCK.test(c) ? lockIsOurs(p) : c === "relay-token" && isFile(p) && placed()),
    logs: () => false,
    bin: (c) => /^(current|previous)\.tmp-[0-9a-f]+$/.test(c) && placed(),
  };
  return list(dir).every((n) => {
    const p = join(dir, n);
    if (NOTHING.test(n)) return true;
    if (Object.hasOwn(inside, n) && isFolder(p)) return (n === "versions" || n === "state" || placed()) && list(p).every((c) => { const q = join(p, c); return inside[n](c, q) || (n !== "versions" && TMP.test(c) && isFile(q) && placed()) || gone(q); });
    return (isFile(p) && (n === "config.json" || TMP.test(n)) && placed()) || gone(p);
  });
}
// (what a file system, or a file manager, puts in any folder)
const NOTHING = /^(lost\+found|\.DS_Store|\.directory)$/;
/** Why `dir` can't become a host's folder, or null: / and the home folder and what holds it never can, nor a folder with
 *  other things in it that isn't a host's already. (`real`: the folder with each symlink followed) */
export function folderProblem(dir: string, real: string, home = homedir()): string | null {
  let realHome = home;
  try { realHome = realpathSync(home); } catch {}
  for (const from of new Set([home, realHome])) for (let h = from; ; h = dirname(h)) {
    if (real === h || dir === h) return `${dir} can't be the host's folder: it holds ${h === from ? "your home folder's own files" : "more than the host"}. Give the host a folder of its own (--dir ${join(home, ".sagebrush-host")} is the usual one)`;
    if (dirname(h) === h) break;
  }
  // (its links to a version, which an install replaces: never something else that has the name. Asked in this order, as
  //  another install may be making one)
  for (const l of [layout(dir).current, layout(dir).previous]) if ((isLink(l) || existsSync(l)) && linkVersion(l) === null) return `${l} isn't sagebrush-host's (it isn't a link to one of its versions), and installing would replace it. Give the host a folder of its own (--dir), or move that file away`;
  // (a folder of its own that's a link, to another host's say, which may lie inside this one: this one's links, versions
  //  or lock would go in there. Its conversations or logs may well be on another disk)
  for (const n of ["bin", "versions", "state"]) {
    const p = join(dir, n);
    if (!isLink(p)) continue;
    let to = "nothing";
    try { to = realpathSync(p); } catch {}
    return `${p} is a link, and leads to ${to}: installing here would change what's there. Make it a folder of its own, or give the host another folder (--dir)`;
  }
  // (asked again after it: an install that ended meanwhile made it a host's)
  if (isHostFolder(dir) || onlyUnfinished(dir) || isHostFolder(dir)) return null;
  const { own, other: theirs } = ownEntries(dir), other = [...theirs, ...own].map((p) => p.slice(dir.length + 1)).filter((n) => !NOTHING.test(n));
  return other.length ? `${dir} isn't empty, and isn't a sagebrush-host's folder (it has ${other.slice(0, 3).join(", ")}${other.length > 3 ? ", …" : ""}). Give the host a new or empty folder of its own (--dir)` : null;
}
