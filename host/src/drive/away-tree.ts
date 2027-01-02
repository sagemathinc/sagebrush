// A git worktree that's put away while its repository stays (away-run.ts). What isn't in its folder, its index and which commit it's at, lies in the
// repository, under .git/worktrees/<name>, and git forgets that one day once the folder is gone (git worktree prune, also by gc). So it's
// locked there before the folder may go, as `git worktree lock` does it, and that's the only thing written outside of the folder. The lock says
// whose it is, and only our own is ever taken away. It opens only at its own place: there alone the repository looks for it.
//   Those few files go into the copy too, in a version of their own beside the folder's (about.ts `trees`): if the repository forgot it all the same, they
// are put back there when the folder is, and only where nothing lies.
import { execFile } from "node:child_process";
import { chmodSync, closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import type { Fetch, Repo } from "../../../web/workspace/cloud-core.ts";
import type { About } from "./about.ts";
import { FILE_MAX } from "./walk.ts";

const text = (p: string): string | null => { try { return lstatSync(p).size < 5000 ? readFileSync(p, "utf8") : null; } catch { return null; } };
const real = (p: string) => { try { return realpathSync(p); } catch { return null; } };
/** The repository's folder for the worktree whose `.git` file is in `dir`; null: it isn't one, or the two don't name each other */
export function treeOf(dir: string): string | null {
  const to = /^gitdir: (.+?)\r?\n?$/.exec(text(join(dir, ".git")) ?? "")?.[1], at = to === undefined ? null : real(isAbsolute(to) ? to : resolve(dir, to));
  if (!at || text(join(at, "commondir")) === null || text(join(at, "HEAD")) === null) return null;
  const back = text(join(at, "gitdir"))?.replace(/\r?\n$/, "");
  if (!back) return null;
  const its = isAbsolute(back) ? back : resolve(at, back), here = real(dir);
  return here !== null && real(dirname(its)) === here && its.endsWith("/.git") ? at : null;
}
const mark = (run: string) => `(Sagebrush ${run})`;
/** Locked for this run. One that somebody else has locked is safe already, and stays theirs */
export function lockTree(at: string, run: string): void {
  let fd: number;
  try { fd = openSync(join(at, "locked"), "wx", 0o644); } catch (e) { if ((e as NodeJS.ErrnoException).code === "EEXIST") return; throw e; }
  let whole = false;
  try { writeSync(fd, `Its folder is saved in the person's cloud and may be gone from this computer. Bring it back with Sagebrush, or let git forget it: git worktree unlock ${mark(run)}\n`); whole = true; }
  // (one without its words would be nobody's, and stay for good)
  finally { closeSync(fd); if (!whole) rmSync(join(at, "locked"), { force: true }); }
}
/** Whether it's locked, by whomever, and still there */
export const treeLocked = (at: string): boolean => text(join(at, "HEAD")) !== null && text(join(at, "locked")) !== null;
export function unlockTree(at: string, run: string): void {
  if (text(join(at, "locked"))?.includes(mark(run))) try { rmSync(join(at, "locked")); } catch {}
}

export type TreeFile = { name: string; bytes: Uint8Array; mode: number; mtime: number };
/** What `git fetch` leaves there at any time, somebody's work that's under way, and our own lock aren't the worktree's state */
const PASSING = (n: string) => n === "locked" || n === "FETCH_HEAD" || n.endsWith(".lock");
/** The repository's files for it, by their names there ("logs/HEAD"). A folder with nothing in it says nothing to git */
export function treeFiles(at: string): TreeFile[] {
  const out: TreeFile[] = [], dirs = [""];
  while (dirs.length) {
    const d = dirs.pop()!;
    for (const n of readdirSync(join(at, d)).sort()) {
      const name = d ? `${d}/${n}` : n, s = lstatSync(join(at, name));
      if (s.isDirectory()) { dirs.push(name); continue; }
      // (a socket of git's own watcher, and the like)
      if (PASSING(name) || !s.isFile()) continue;
      if (s.size > FILE_MAX) throw new Error("what a git repository keeps of a worktree is too large");
      out.push({ name, bytes: readFileSync(join(at, name)), mode: s.mode & 0o777, mtime: Math.floor(s.mtimeMs) });
    }
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : 1));
}
const sha = (b: Uint8Array | string) => new Bun.CryptoHasher("sha256").update(b).digest("hex");
export const treeSum = (l: Pick<TreeFile, "name" | "bytes">[]): string => sha(JSON.stringify(l.map((f) => [f.name, sha(f.bytes)])));
/** …as the copy has them: the `i`th worktree's */
export async function treeSaved(repo: Repo, snapshot: string, i: number, fetch: Fetch): Promise<TreeFile[]> {
  const snap = await repo.snapshot(snapshot, fetch), out: TreeFile[] = [], dirs = [""];
  while (dirs.length) {
    const d = dirs.pop()!;
    for (const n of await repo.list(snap, d ? `${i}/${d}` : String(i), fetch)) {
      if (!n.name || n.name === "." || n.name === ".." || n.name.includes("/") || n.name.includes("\0")) throw new Error("the saved copy has a name that can't be a file's");
      const name = d ? `${d}/${n.name}` : n.name;
      if (n.type === "dir") { if (name.split("/").length > 50) throw new Error("the saved copy is too deep"); dirs.push(name); }
      else out.push({ name, bytes: await repo.read(snap, `${i}/${name}`, fetch), mode: n.mode & 0o777, mtime: n.mtime_ms });
    }
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : 1));
}
/** Whether the repository `git` still has all that these files name, in `tmp`: the commit it's at with what that needs, what's staged, a merge under way.
 *  Git goes through them for every fetch and every cleaning, also in the person's main clone, and stops at the first that's missing. So git is asked,
 *  before they're where it looks: by its own check of what a fetch brought, with `tmp` for the worktree's place. No answer is a no. (Old lines of a log
 *  and ORIG_HEAD may name what was cleaned away long ago: git takes that) */
async function stillHas(git: string, tmp: string): Promise<boolean> {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, LC_ALL: "C", GIT_DIR: tmp, GIT_COMMON_DIR: git, GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0" };
  const refs = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "REBASE_HEAD", "BISECT_HEAD"].flatMap((n) => text(join(tmp, n))?.match(/^[0-9a-f]{40,64}$/gm) ?? []), dirs = ["refs"];
  while (dirs.length) { const d = dirs.pop()!; let l: string[] = []; try { l = readdirSync(join(tmp, d)); } catch {} for (const n of l) { const p = `${d}/${n}`; if (lstatSync(join(tmp, p)).isDirectory()) dirs.push(p); else refs.push(...(text(join(tmp, p))?.match(/^[0-9a-f]{40,64}$/gm) ?? [])); } }
  const ask = (...a: string[]) => new Promise<boolean>((done) => { execFile("git", ["-c", "core.fsmonitor=false", ...a], { env, cwd: tmp, maxBuffer: 1 << 20 }, (e) => done(!e)); });
  return (await ask("rev-parse", "--verify", "--quiet", "HEAD^{commit}")) && (await ask("rev-list", "--objects", "--quiet", "--exclude-promisor-objects", "--indexed-objects", "HEAD", ...refs, "--not", "--branches", "--tags", "--remotes"));
}
/** The branch it's on is open in the main clone or in another worktree by now: git lets one be open in one place only */
function openElsewhere(git: string, tmp: string): boolean {
  const on = text(join(tmp, "HEAD")); if (!on?.startsWith("ref: ")) return false;
  let l: string[] = []; try { l = readdirSync(join(git, "worktrees")); } catch {}
  return [git, ...l.map((n) => join(git, "worktrees", n))].some((d) => text(join(d, "HEAD"))?.trim() === on.trim());
}
/** The folder is back at its own place, `root`. there: its repository knows it. made: it had forgotten it, and has it again. without: there's no such
 *  repository, something else lies there, which stays as it is, or it doesn't have any more what these files name: then nothing is written */
export async function treeBack(root: string, t: NonNullable<About["trees"]>, i: number, repo: Repo, fetch: Fetch): Promise<"there" | "made" | "without"> {
  const { path, at } = t.of[i], dir = join(root, path), all = dirname(at), git = dirname(all);
  if (treeOf(dir) === at) return "there";
  if (basename(all) !== "worktrees" || existsSync(at) || text(join(git, "HEAD")) === null || !existsSync(join(git, "objects"))) return "without";
  const l = await treeSaved(repo, t.snapshot, i, fetch);
  if (treeSum(l) !== t.of[i].sum) return "without";
  mkdirSync(all, { recursive: true });
  // (whole, or not there: git takes half of one for a broken one)
  const tmp = mkdtempSync(join(git, "sagebrush-"));
  try {
    for (const f of l) { mkdirSync(dirname(join(tmp, f.name)), { recursive: true }); writeFileSync(join(tmp, f.name), f.bytes, { flag: "wx", mode: f.mode, flush: true }); }
    chmodSync(tmp, 0o755);
    if (openElsewhere(git, tmp) || !(await stillHas(git, tmp)) || existsSync(at)) return "without";
    renameSync(tmp, at);
    // (the two don't name each other: git would have half of one)
    if (treeOf(dir) !== at) { renameSync(at, tmp); return "without"; }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  return "made";
}
