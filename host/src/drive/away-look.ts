// The look at a folder before it's put away (host/docs/drive.md, "Put away"): everything in it, no rule applied, by names and stats
// alone. It changes nothing. A saved copy may leave something out and say so; a folder that then goes from this disk may not. So what
// the copy can't hold is found here, by name, and stops it (`stops`); what comes back otherwise than it was needs the person's word
// (`asks`). What it says has a number of its own (`id`), made of every entry: a yes to it is a yes to exactly that.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, type BigIntStats } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { under } from "../files/place.ts";
import { settings } from "./settings.ts";
import { network } from "./away-extras.ts";
import { inSynced, syncedBy } from "./synced.ts";
import { treeOf } from "./away-tree.ts";
import { fileEntry, folderEntry, LIST_MAX, REMADE, WHOLE_MAX } from "./walk.ts";

/** place: the folder itself can't go (a home folder, a disk's top, one of Sagebrush's own, a Mac's program). link: there's a link in its path. synced: iCloud's, Dropbox's or another such
 *  program's: moving it out deletes it elsewhere. unsaid: it can't be told whether it's one of those: such a program's settings are here, and don't say. fixed: this user can't move it. unreadable; owner: another user's. rights: setuid, setgid, sticky. special: a socket, a
 *  pipe, a device. name: not UTF-8. disk: another disk in it. network: it lies on one. kind: it can't be told what disk it lies on. tied: a git repository that shares its parts with a folder elsewhere. tracked: a git
 *  repository in a folder above has files of this one (or it as a submodule), or can't say: once it's gone from here, "git add -A" there would delete them for everybody. deep, many, list:
 *  more than a copy can have. changing: gone while it was looked at. extras: access lists, tags and the like, or it can't be told whether there are any. */
export type StopWhy = "place" | "link" | "synced" | "unsaid" | "fixed" | "unreadable" | "owner" | "rights" | "special" | "name" | "disk" | "network" | "kind" | "tied" | "tracked" | "deep" | "many" | "list" | "changing" | "extras";
/** hard: a file with a second name (a hard link): it comes back as a file of its own. group: it belongs to another group than what this user
 *  makes: it comes back with the user's own. worktree: a git worktree whose repository is elsewhere: it's locked there meanwhile, and comes back only
 *  at its own place */
export type AskWhy = "hard" | "group" | "worktree";
export type Named<W> = { why: W; n: number; paths: string[] };
export type AwayLook = {
  /** of all that the person is shown, and of `sum`: a yes names it. Nothing that's only so right now (the room left, who works in it) */
  id: string;
  /** of every entry: its name, kind, size, times, rights and where a link leads. The same wherever the folder lies */
  sum: string;
  folder: string; files: number; folders: number; links: number; bytes: number;
  stops: Named<StopWhy>[]; asks: Named<AskWhy>[];
  /** folders that a tool may make again: saved too, unless the person says otherwise */
  again: { path: string; files: number; bytes: number }[]; againMore: number;
  /** links that lead out of the folder, or say its full path: they come back as they are, and may lead nowhere then */
  out: { n: number; paths: string[] };
};
export type AwayRules = { never: string[]; homes: string[]; platform?: string; uid?: number; gid?: number; max?: number; list?: number; signal?: AbortSignal;
  /** now and then, how much was seen so far */
  seen?: (files: number, bytes: number) => void;
  /** tests only: whether it lies on a network's disk, as a Mac says it */
  drive?: (path: string) => boolean | null;
  /** tests only: where disks are mounted; null: it can't be told */
  mounts?: () => { at: string; kind: string }[] | null;
  /** what of an entry a copy can't hold and a stat doesn't say (access lists, tags): their paths, or null where it can't be told */
  extras: (root: string) => Promise<string[] | null> };

const EACH = 50, DEPTH_MAX = 200;
/** Folders in a home folder that are a place themselves: what's in them may go, they may not. */
const PLACES = ["Desktop", "Documents", "Downloads", "Library", "Movies", "Music", "Pictures", "Public", "Applications"];
/** Where anything is mounted, and what kind it is, as Linux says it. (On a Mac a disk in it has another number) */
type Mount = { at: string; kind: string };
const mounts = (): Mount[] | null => {
  if (process.platform !== "linux") return [];
  try { return readFileSync("/proc/self/mountinfo", "utf8").split("\n").filter(Boolean).map((l) => { const x = l.split(" "); return { at: x[4].replace(/\\([0-7]{3})/g, (_, n) => String.fromCharCode(parseInt(n, 8))), kind: x[x.indexOf("-", 6) + 1] ?? "" }; }); } catch { return null; }
};
/** Disks of the computer's own, by Linux's names for their kinds; and those on a network. Of any other it isn't known. */
const LOCAL = /^(ext[234]|xfs|btrfs|zfs|bcachefs|f2fs|jfs|reiserfs|tmpfs|overlay|vfat|exfat|msdos|hfsplus|apfs|ntfs3?|fuseblk)$/, NETWORK = /^(nfs4?|cifs|smb3?|smbfs|afs|ceph|glusterfs|lustre|ncpfs|davfs2?|fuse\.(sshfs|rclone|s3fs|gcsfuse|davfs2?|glusterfs|cephfs))$/;
/** Whether it lies on a network; null: it can't be told */
const onNetwork = (path: string, l: Mount[] | null): boolean | null => {
  // (the last of those on the way to it: a later one may lie over an earlier one)
  const m = l?.filter((x) => under(path, x.at)).reduce<Mount | null>((a, b) => (a && a.at.length > b.at.length ? a : b), null);
  return !m ? null : NETWORK.test(m.kind) ? true : LOCAL.test(m.kind) ? false : null;
};
/** Which folder it is, wherever it lies: its number on the disk, with the time that was given (the top of every disk may have the same one); by the
 *  disk's number where no such time is kept, though that may be another once the computer was started again. "": there's no folder */
export const diskOf = (path: string): string => { try { const s = lstatSync(realpathSync(path), { bigint: true }); return s.isDirectory() ? (s.birthtimeNs ? `${s.ino}:${s.birthtimeNs}` : `${s.dev}:${s.ino}`) : ""; } catch { return ""; } };
const code = (e: unknown) => (e as NodeJS.ErrnoException).code;
const gone = (e: unknown) => code(e) === "ENOENT" || code(e) === "ENOTDIR";
const same = (a: string, b: string) => under(a, b) && under(b, a);

const present = (p: string) => { try { lstatSync(p); return true; } catch (e) { return !gone(e); } };
/** Whether the git repository at `up` has nothing of `folder` in its index. False too where git doesn't say. (No program that its settings name is run) */
const untracked = (up: string, folder: string, platform: string) => new Promise<boolean>((done) => {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, LC_ALL: "C", GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0" };
  const git = (a: string[], then: (code: unknown, out: string) => void) => execFile("git", ["-c", "core.fsmonitor=false", "-C", up, ...a], { env, maxBuffer: 1 << 16, timeout: 60_000 }, (e, out) => then(e ? e.code ?? "failed" : 0, out));
  // (one name is enough: more than fits ends it with an error, and that's a no too)
  const has = (magic: string, then: (none: boolean) => void) => git(["ls-files", "-z", "--cached", "--", `:(${magic})${relative(up, folder)}`], (code, out) => then(code === 0 && out === ""));
  // (where capitals make no other name, as on a Mac, git may know it by another writing: it knows that of A to Z alone, so any other sign counts as a no. 1: that isn't set.
  // On a Mac it's asked both ways whatever the repository says of itself: one brought from Linux says what was true there)
  const other = () => (/^[\0-\x7f]*$/.test(relative(up, folder)) ? has("icase,literal", done) : done(false));
  has("literal", (none) => (!none ? done(false) : platform !== "linux" ? other() : git(["config", "--type=bool", "core.ignorecase"], (code, out) => (code === 1 || (code === 0 && out.trim() === "false") ? done(true) : code === 0 ? other() : done(false)))));
});

export async function awayLook(folder: string, o: AwayRules): Promise<AwayLook> {
  const platform = o.platform ?? process.platform, uid = o.uid ?? process.getuid?.(), gid = o.gid ?? process.getgid?.(), max = o.max ?? WHOLE_MAX, most = o.list ?? LIST_MAX;
  const root = realpathSync(folder), h = createHash("sha256"), top = lstatSync(root, { bigint: true });
  const out: AwayLook = { id: "", sum: "", folder: root, files: 0, folders: 0, links: 0, bytes: 0, stops: [], asks: [], again: [], againMore: 0, out: { n: 0, paths: [] } };
  if (!top.isDirectory()) throw new Error("that isn't a folder");
  const add = <W>(l: Named<W>[], why: W, path: string) => { let x = l.find((y) => y.why === why); if (!x) l.push((x = { why, n: 0, paths: [] })); x.n++; if (x.paths.length < EACH) x.paths.push(path); };
  const stop = (why: StopWhy, path: string) => add(out.stops, why, path);

  // ---- the folder itself
  if (dirname(root) === root || o.homes.some((x) => under(x, root) || settings(root, [x], platform) || PLACES.some((p) => same(root, join(x, p)))) || o.never.some((n) => under(n, root) || under(root, n))) stop("place", ".");
  // (a program, a Mac's, that is a folder)
  if (platform === "darwin" && root.split("/").some((n) => /\.app$/i.test(n))) stop("place", ".");
  // (what's saved and compared is where the link leads; what would go is the link)
  if (resolve(folder) !== root) stop("link", ".");
  { const s = inSynced(root, o.homes); if (s) stop(s, "."); }
  // (a rename takes the right to write in both; and in a folder like /tmp, to own it)
  if (dirname(root) !== root) {
    const up = lstatSync(dirname(root), { bigint: true });
    if (up.dev !== top.dev) stop("disk", ".");
    try { accessSync(dirname(root), constants.W_OK | constants.X_OK); accessSync(root, constants.W_OK | constants.X_OK); } catch { stop("fixed", "."); }
  }

  // (what a repository elsewhere keeps of these folders, one with its work tree set by hand, isn't seen)
  for (let up = dirname(root), was = root; up !== was; was = up, up = dirname(up)) if (present(join(up, ".git")) && !(await untracked(up, root, platform))) { stop("tracked", "."); break; }

  // (a folder of this very disk put there a second time has the same number of the disk)
  const disks = (o.mounts ?? mounts)();
  if (!disks) stop("disk", ".");
  for (const { at: m } of disks ?? []) if (under(m, root)) stop("disk", m === root ? "." : m.slice(root.length + 1));
  // (there what a folder has may not all be told, and others may write in it)
  { const n = platform === "linux" ? onNetwork(root, disks) : (o.drive ?? network)(root); if (n !== false) stop(n ? "network" : "kind", "."); }

  // ---- what's in it
  let since = Date.now();
  type Again = { path: string; files: number; bytes: number };
  const say = (kind: string, path: string, st: BigIntStats, to = "") => {
    // (the time a folder's entry was changed says nothing that its own entries don't; its change time moves with its name)
    const d = kind === "d";
    h.update(`${JSON.stringify([kind, path, d ? "" : String(st.size), d ? "" : String(st.mtimeNs), d ? "" : String(st.ctimeNs), String(st.mode), String(st.nlink > 1n && !d), to])}\n`);
  };
  const common = (path: string, st: BigIntStats) => {
    if (uid !== undefined && Number(st.uid) !== uid) stop("owner", path || ".");
    if (gid !== undefined && Number(st.gid) !== gid) add(out.asks, "group", path || ".");
    if (st.mode & 0o7000n) stop("rights", path || ".");
  };
  /** `.git` that is a file: where the repository is */
  const gitFile = (dir: string, rel: string) => {
    const at = join(dir, ".git"), said = rel ? `${rel}/.git` : ".git";
    let to: string | undefined;
    try { to = /^gitdir: (.+?)\r?\n?$/.exec(readFileSync(at, "utf8"))?.[1]; } catch { stop("unreadable", said); return; }
    // (a part of a repository that lies in this folder goes with it, where it says so by the way to it)
    if (to !== undefined && (isAbsolute(to) || !under(resolve(dir, to), root))) {
      // (what git keeps of it there has to be known by name, all of them)
      if (treeOf(dir) && (out.asks.find((a) => a.why === "worktree")?.n ?? 0) < EACH) add(out.asks, "worktree", rel || "."); else stop("tied", said);
    }
  };
  /** a repository's own folder, whatever it's called: .git, a bare one, a submodule's in .git/modules */
  const repository = (at: string, rel: string) => {
    const has = (p: string) => { try { return readdirSync(join(at, p)).length > 0; } catch { return false; } };
    let shares = false; try { shares = readFileSync(join(at, "objects/info/alternates"), "utf8").trim() !== ""; } catch {}
    if (shares || has("worktrees")) stop("tied", rel || ".");
  };
  common("", top); say("d", "", top);
  const stack: { rel: string; depth: number; again: Again | null }[] = [{ rel: "", depth: 0, again: null }];
  walk: while (stack.length) {
    const { rel, depth, again } = stack.pop()!, abs = rel ? join(root, rel) : root;
    let names: string[];
    try { names = readdirSync(abs).sort(); } catch (e) { stop(gone(e) ? "changing" : "unreadable", rel || "."); continue; }
    if (names.includes("commondir")) stop("tied", rel || ".");
    else if (rel === ".git" || rel.endsWith("/.git") || names.includes("HEAD") && names.includes("objects") && names.includes("refs")) repository(abs, rel);
    // (a name alone says nothing among what a program makes again: a package may be called so)
    if (rel && syncedBy(again ? "" : rel.slice(rel.lastIndexOf("/") + 1), names)) stop("synced", rel);
    let list = 0;
    const below: typeof stack = [];
    for (const name of names) {
      if (Date.now() - since > 20) { await new Promise<void>((r) => setImmediate(r)); since = Date.now(); o.seen?.(out.files, out.bytes); if (o.signal?.aborted) throw new Error("stopped"); }
      const path = rel ? `${rel}/${name}` : name, at = join(root, path);
      // (it reads back with the replacement character: it can't be told from another, nor be asked for)
      if (name.includes("\ufffd")) { stop("name", path); continue; }
      let st: BigIntStats;
      try { st = lstatSync(at, { bigint: true }); } catch (e) { stop(gone(e) ? "changing" : "unreadable", path); continue; }
      if (st.dev !== top.dev) { stop("disk", path); continue; }
      common(path, st);
      if (st.isDirectory()) {
        out.folders++; list += folderEntry(name); say("d", path, st);
        if (depth + 1 > DEPTH_MAX) { stop("deep", path); continue; }
        let mine = again;
        if (!mine && REMADE.has(name)) { mine = { path, files: 0, bytes: 0 }; if (out.again.length < EACH) out.again.push(mine); else out.againMore++; }
        below.push({ rel: path, depth: depth + 1, again: mine });
      } else if (st.isSymbolicLink()) {
        let to: string;
        try { to = readlinkSync(at); } catch (e) { stop(gone(e) ? "changing" : "unreadable", path); continue; }
        if (to.includes("\ufffd")) { stop("name", path); continue; }
        out.links++; list += fileEntry(name, 0) + Buffer.byteLength(JSON.stringify(to)); say("l", path, st, to);
        if (isAbsolute(to) || !under(resolve(abs, to), root)) { out.out.n++; if (out.out.paths.length < EACH) out.out.paths.push(path); }
      } else if (st.isFile()) {
        const size = Number(st.size);
        out.files++; out.bytes += size; list += fileEntry(name, size); say("f", path, st);
        if (again) { again.files++; again.bytes += size; }
        if (st.nlink > 1n) add(out.asks, "hard", path);
        try { accessSync(at, constants.R_OK); } catch (e) { stop(gone(e) ? "changing" : "unreadable", path); }
        if (name === ".git") gitFile(abs, rel);
      } else stop("special", path);
      if (out.files + out.links > max) { stop("many", rel || "."); break walk; }
    }
    if (list > most) stop("list", rel || ".");
    stack.push(...below.reverse());
  }
  const extras = out.stops.some((s) => s.why === "many") ? [] : await o.extras(root);
  if (!extras) stop("extras", "."); else for (const p of extras) stop("extras", p);
  out.sum = h.digest("hex");
  // (and of this very folder: another one, put in its place by a name, has the times of its files too)
  const { id: _, ...told } = out;
  out.id = createHash("sha256").update(JSON.stringify([told, diskOf(root)])).digest("hex");
  return out;
}
/** What the person said yes to is what's there now: the same number, nothing that stops it, and a yes to each thing that asks. */
export const mayGo = (l: AwayLook, id: string, agreed: AskWhy[]): "yes" | "changed" | "stops" | "asks" =>
  l.stops.length ? "stops" : l.id !== id ? "changed" : l.asks.some((a) => !agreed.includes(a.why)) ? "asks" : "yes";
