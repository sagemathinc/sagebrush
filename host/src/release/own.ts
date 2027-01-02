// A host folder's own entries, told from anything else in it, so uninstall never names someone's own files for deleting,
// and install never makes a folder that holds other things a host's.
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { isAccountFolder } from "../agents/accounts.ts";
import { placeOf, TMP_FILES, TMP_RE } from "../kernels/copy.ts";
import { STARTER_RE } from "./starter.ts";
import { EXE, FORMAT, KEPT, MANIFEST_MAX, SIG_MAX, VERSION_RE, isLink, isSignature, keptFiles, layout, linkVersion } from "./upgrade.ts";

// (a file being written when its host was killed: state-file.ts, admin.ts, upgrade.ts, service.ts)
const TMP = /^\.[a-z-]+(\.json)?\.[0-9a-f]{12}\.tmp$|^[a-z-]+\.(json|sig)\.tmp-[0-9a-f]{8}$/;
const files = (...names: string[]) => { const s = new Set(names); return (n: string, p: string) => s.has(n) && isFile(p); };
/** Written by the host itself, at the top of its folder. */
const TOP_FILES = /^(config\.json|upgrade-note\.json|upgrade-pending\.json|upgrade-starts(\.back)?|host-keys\.json|sessions\.json|account-lists\.json|stop\.json(\.unread-\d+)?|keys-stopped|frozen\.json|accounts\.json|chat-accounts\.json|subscriptions\.json|open-models\.json|models\.json|kernels\.json|pool-[A-Za-z0-9_-]+\.json|week-usage\.json|paid-by\.json)$/;
/** In versions/<version>: the executable (also as it's being copied or downloaded, or put aside for the one replacing it)
 *  and its signed manifest. */
const VERSION_FILE = new RegExp(`^${EXE}(\\.part(-[0-9a-f]{8})?)?$|^manifest\\.(json|sig)(\\.tmp-[0-9a-f]{8})?$`);
/** In sensors/: an approved copy (<id>.<sha>.json), and what a sensor remembers (<id>.json), also half written. */
const SENSOR_FILE = /^\.?s[0-9a-f]{8}(\.[0-9a-f]{64})?\.json(\.[0-9a-f]{12}\.tmp)?$/;
/** In board/threads/ and board/old/: a thread, also half written. */
const THREAD_FILE = /^t[0-9a-f]{10}\.json$|^\.t[0-9a-f]{10}\.json\.[0-9a-f]{12}\.tmp$/;
/** In global/records/: a record, also half written. */
const RECORD_FILE = /^\.?[0-9a-f]{40}\.json(\.[0-9a-f]{12}\.tmp)?$/;
/** In messages/more/: a message that waits, also half written. */
const MORE_FILE = /^\.?\d{12}\.json(\.[0-9a-f]{12}\.tmp)?$/;
/** In jobs/queued/: a job that waits for its turn, also half written. */
const QUEUED_FILE = /^\.?j[0-9a-f]{8}-[a-z0-9]{1,40}\.json(\.[0-9a-f]{12}\.tmp)?$/;
/** In jobs/dropped/: the commands of some that didn't start, also half written. */
const DROPPED_FILE = /^\.?j[0-9a-f]{8}-[a-z0-9]{1,40}\.txt(\.[0-9a-f]{12}\.tmp)?$/;
/** Its folders, and what of theirs is the host's. */
const FOLDERS: Record<string, (name: string, path: string) => boolean> = {
  versions: (n, p) => VERSION_RE.test(n) && isFolder(p) && every(p, (c) => VERSION_FILE.test(c) && isFile(join(p, c))) && manifestIsOurs(p, n),
  bin: (n, p) => (/^(current|previous)(\.tmp-[0-9a-f]+)?$/.test(n) && linkVersion(p) !== null) || (/^start(\.tmp-[0-9a-f]{8})?$|^\.start\.tmp-[0-9a-f]{8}\.[0-9a-f]{12}\.tmp$/.test(n) && starterIsOurs(p)),
  // (running.json, stopped-without-warning.txt: what's known of a run that ended without warning, trace.ts)
  state: (n, p) => (LOCK.test(n) && lockIsOurs(p)) || (/^(running\.json|stopped-without-warning\.txt)(\.new)?$/.test(n) && isFile(p)) || files("admin.json", "page-writers.json", "loopback-port.json", "relay-token", "failed-versions.json", "board-seq.json", "release-keys.json", "release-keys.sig", KEPT)(n, p) || (/^admin-[0-9a-f]{8}\.sock$/.test(n) && isSocket(p)) || (n === "empty" && isRealFolder(p) && every(p, () => false)) || (/^(before|newer)-/.test(n) && isRealFolder(p) && allKept(dirname(dirname(p)), n)),
  chats: (n, p) => (/^[a-z2-7]{16}$/.test(n) && existsSync(join(p, "meta.json"))) || (n === ".removed" && isFolder(p)),
  global: (n, p) => files("clock.json", "gone.json", "ages.json")(n, p) || (n === "records" && isFolder(p) && every(p, (c) => RECORD_FILE.test(c) && isFile(join(p, c)))),
  memory: (n, p) => files("changes.json", "undone.json")(n, p) || (n === "notes" && isFolder(p)),
  // (more/: what waits past what agents.json lists, messages/more.ts)
  messages: (n, p) => files("agents.json", "names.json", "rates.json", "turns.json", "ends.json", "ends-2.json")(n, p) || (n === "more" && isFolder(p) && every(p, (c) => MORE_FILE.test(c) && isFile(join(p, c)))),
  board: (n, p) => files("told.json", "person.json", "reads.json")(n, p) || (/^(threads|old)$/.test(n) && isFolder(p) && every(p, (c) => THREAD_FILE.test(c) && isFile(join(p, c)))),
  xchat: files("settings.json"),
  search: files("index.db", "index.db-wal", "index.db-shm", "index.db-journal"),
  usage: files("usage.db", "usage.db-wal", "usage.db-shm", "usage.db-journal"),
  watches: files("watches.json", "budget.json"),
  // (what the agents' jobs are, and what each printed: jobs/jobs.ts)
  jobs: (n, p) => files("jobs.json")(n, p) || (/^j[0-9a-f]{8}\.log$/.test(n) && isFile(p)) || (/^(queued|dropped)$/.test(n) && isFolder(p) && every(p, (c) => (n === "queued" ? QUEUED_FILE : DROPPED_FILE).test(c) && isFile(join(p, c)))),
  sensors: (n, p) => files("sensors.json")(n, p) || (/^(approved|state)$/.test(n) && isFolder(p) && every(p, (c) => SENSOR_FILE.test(c) && isFile(join(p, c)))),
  agents: (n, p) => (TMP_RE.test(n) ? isRealFolder(p) && every(p, (c) => TMP_FILES.includes(c) && isFile(join(p, c))) : /^(claude|codex)-\d|^\.install-/.test(n) ? isFolder(p) : /^(claude|codex)\.yes$|^\.(claude|codex)-\d+\.\d+\.\d+\.tgz\.part$/.test(n) ? isFile(p) : /^sagebrush-\d+\.\d+\.\d+$/.test(n) && placeOf(p) === "own"),
  accounts: (_n, p) => !isLink(dirname(p)) && isAccountFolder(p),
  // (lists of what runs, and messages from the person's programs that wait: messages/program-queue.ts)
  programs: (n, p) => /^\d{1,10}-[0-9a-f]{8}\.json(\.part)?$|^\.?\d{12}\.json(\.[0-9a-f]{12}\.tmp)?$/.test(n) && isFile(p),
  logs: files("host.log"),
  // (a summary waiting for its clone's first turn, also half written)
  clones: (n, p) => (n === "clones.json" || /^\.?brief-[a-z2-7]{16}\.txt(\.[0-9a-f]{12}\.tmp)?$/.test(n)) && isFile(p),
  // (what agents asked of folders: drive/away-asks.ts)
  // (…and those that were closed, and what agents say of folders: drive/closed.ts)
  "folder-requests": files("requests.json", "closed.json", "room-told.json"),
  // (an agent's file being taken in, and what such an agent is told first: agentfile/take.ts INCOMING)
  incoming: (n, p) => (/^[a-z2-7]{16}$/.test(n) && isRealFolder(p)) || (/^\.?brief-[a-z2-7]{16}\.json(\.[0-9a-f]{12}\.tmp)?$|^(up|out)-[a-z2-7]{16}\.sbagent(\.part)?$/.test(n) && isFile(p)),
  // (its folder saved in the person's cloud: what's turned on, the list of what's saved, and the objects it keeps at hand; how fast that went, whether the disk is nearly full, what takes its room, what's kept back for a full disk, and the host's own room there)
  drive: (n, p) => (/^(drive\.json|room\.json|saved\.sqlite(-wal|-shm)?|(start|speeds|disk|disk-free)\.json(\.part)?|reserve(\.part|\.try)?|own-room)$/.test(n) && isFile(p)) || (n === "cache" && isFolder(p) && every(p, (c) => /^[0-9a-f]{64}(\.part)?$/.test(c) && isFile(join(p, c)))),
};
const list = (p: string) => { try { return readdirSync(p); } catch { return []; } };
/** Is it so for all that's in the folder `p`? Not when it can't be read: what's in there isn't known. (No folder: nothing in it) */
const every = (p: string, f: (name: string) => boolean) => { try { return readdirSync(p).every(f); } catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT"; } };
/** Is every file in state/<n> one the updater kept there (upgrade.ts), and wrote down? (A name alone may be a backup of the
 *  person's.) */
function allKept(dir: string, n: string): boolean {
  const kept = keptFiles(dir), all = (rel: string): boolean => every(join(dir, "state", rel), (c) => { const p = `${rel}/${c}`; return isRealFolder(join(dir, "state", p)) ? all(p) : kept.has(p) || TMP.test(c); });
  return all(n);
}
const readable = (p: string) => every(p, () => true);
/** The install lock, also before it's put in place, and the claim to remove one left over (service.ts locked): ours says
 *  so, with its process's number, or holds nothing (an older version's; another program's may well be a number alone). */
const LOCK = /^install\.lock(\.tmp-[0-9a-f]{8}|\.over)?$/;
export const LOCK_TEXT = /^(?:sagebrush-host (\d{1,10})\n)?$/;
export const lockText = (pid: number) => `sagebrush-host ${pid}\n`;
const lockIsOurs = (p: string) => { try { return LOCK_TEXT.test(readSmall(p, 100)); } catch { return false; } };
/** What the service runs (starter.ts), of any version, also half written. */
const starterIsOurs = (p: string) => { try { return STARTER_RE.test(readSmall(p, 1 << 16)); } catch { return false; } };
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
const isRealFolder = (p: string) => { try { return lstatSync(p).isDirectory(); } catch { return false; } };
const isFolder = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };
/** What in `dir` is the host's (paths; a folder of its own once, unless something else is in it), and what isn't. */
export function ownEntries(dir: string): { own: string[]; other: string[] } {
  const own: string[] = [], other: string[] = [];
  if (!readable(dir)) return { own, other: [dir] };
  for (const n of list(dir).sort()) {
    const p = join(dir, n), mine = Object.hasOwn(FOLDERS, n) && isFolder(p) ? FOLDERS[n] : null;
    if (!mine) { ((TOP_FILES.test(n) || TMP.test(n)) && isFile(p) ? own : other).push(p); continue; }
    if (!readable(p)) { other.push(p); continue; }
    const inside = list(p).sort().map((c) => join(p, c)), theirs = inside.filter((c) => !mine(basename(c), c) && !(TMP.test(basename(c)) && isFile(c)));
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
  const V = join(dir, "versions"), placed = list(V).some((v) => VERSION_RE.test(v) && isFile(join(V, v, EXE)));
  const may: Record<string, RegExp> = {
    state: placed ? /^relay-token$/ : /^$/,
    ...(placed ? { logs: /^$/, bin: /^(current|previous)\.tmp-[0-9a-f]+$|^\.?start\b/ } : {}),
  };
  return every(dir, (n) => {
    const p = join(dir, n);
    if (NOTHING.test(n)) return true;
    if (n === "versions" && isFolder(p)) return every(p, (v) => FOLDERS.versions(v, join(p, v)));
    if (Object.hasOwn(may, n) && isFolder(p)) return every(p, (c) => (LOCK.test(c) ? n === "state" && lockIsOurs(join(p, c)) : (may[n].test(c) && (n === "bin" ? linkVersion(join(p, c)) !== null || starterIsOurs(join(p, c)) : isFile(join(p, c)))) || (placed && TMP.test(c) && isFile(join(p, c)))));
    return placed && isFile(p) && (n === "config.json" || TMP.test(n));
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
    if (real === h || dir === h) return `${dir} can't be Sagebrush's folder: it holds ${h === from ? "your home folder's own files" : "more than Sagebrush"}. Give Sagebrush a folder of its own (--dir ${join(home, ".sagebrush-host")} is the usual one)`;
    if (dirname(h) === h) break;
  }
  // (its links to a version, which an install replaces: never something else that has the name)
  for (const l of [layout(dir).current, layout(dir).previous]) if (linkVersion(l) === null && (isLink(l) || existsSync(l))) return `${l} isn't sagebrush-host's (it isn't a link to one of its versions), and installing would replace it. Give Sagebrush a folder of its own (--dir), or move that file away`;
  // (a folder of its own that's a link, to another host's say, which may lie inside this one: this one's links, versions
  //  or lock would go in there. Its conversations or logs may well be on another disk)
  for (const n of ["bin", "versions", "state"]) {
    const p = join(dir, n);
    if (!isLink(p)) continue;
    let to = "nothing";
    try { to = realpathSync(p); } catch {}
    return `${p} is a link, and leads to ${to}: installing here would change what's there. Make it a folder of its own, or give Sagebrush another folder (--dir)`;
  }
  if (isHostFolder(dir) || onlyUnfinished(dir)) return null;
  const { own, other: theirs } = ownEntries(dir), other = [...theirs, ...own].map((p) => p.slice(dir.length + 1) || "files that can't be read").filter((n) => !NOTHING.test(n));
  return other.length ? `${dir} isn't empty, and isn't a sagebrush-host's folder (it has ${other.slice(0, 3).join(", ")}${other.length > 3 ? ", …" : ""}). Give Sagebrush a new or empty folder of its own (--dir)` : null;
}
