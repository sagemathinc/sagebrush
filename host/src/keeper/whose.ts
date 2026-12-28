// What in <dir>/run is the host's own, and of which host's folder: a folder can be moved, or copied while its agents run, and
// the copy's words about them are of the other's. (No imports of the host's here: release/own.ts and upgrade.ts need it)
//   - `about` in an agent's folder says of which folder it is (`of`): by its device and number, which stay when it's moved on
//     its disk, or by its real path, which stays when it's put back from elsewhere. One that says neither is nobody's here.
//   - What's directly in run/, and in calls/ (tools/calls.ts), is the host's only where that folder has the host's mark,
//     which is there before anything else of the host's: a folder of that name that somebody else has here is theirs,
//     whatever is in it. And there too a file is the host's only by what it says itself, never by its name.
import { closeSync, fsyncSync, lstatSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmdirSync, statSync, unlinkSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";

export type Of = { /** its real path */ dir: string; dev: string; ino: string };
export function folderOf(dir: string): Of { const s = statSync(dir, { bigint: true }); return { dir: realpathSync(dir), dev: String(s.dev), ino: String(s.ino) }; }
export function isOf(of: unknown, dir: string): boolean {
  const o = of as Partial<Of> | null | undefined;
  if (!o || typeof o !== "object" || typeof o.dir !== "string" || typeof o.dev !== "string" || typeof o.ino !== "string") return false;
  try { const now = folderOf(dir); return (o.dev === now.dev && o.ino === now.ino) || o.dir === now.dir; } catch { return false; }
}

/** An agent's folder: <conversation>-<which run>.<which start of it> */
export const AGENT_FOLDER = /^([A-Za-z0-9_]{1,80}-\d{1,15})\.\d{1,15}$/;
/** What its keeper and the host write there (host/keeper/README.md). */
const AGENT_FILE = /^(about|began|void|ended|agent|start)(\.tmp)?$|^s$|^in\.part$|^err(\.1)?$|^(out|in)\.\d{1,15}(\.tmp)?$/;
const JOURNAL = /^([A-Za-z0-9_]{1,80}-\d{1,15})\.log(\.part)?$/, HEAD = '{"t":"head","head":{';
/** What an agent's journal and folder are called: its conversation's name in plain letters, and which of its programs it is. */
export const nameFor = (key: string, n: number) => `${key.replace(/[^A-Za-z0-9]/g, "_")}-${n}`;
/** The mark, and what's in it. */
const MARK = ".sagebrush-keepers", MARKED = "sagebrush-host: its running agents\n";
export const isFile = (p: string) => { try { return lstatSync(p).isFile(); } catch { return false; } };
export const isRealFolder = (p: string) => { try { return lstatSync(p).isDirectory(); } catch { return false; } };
export const begins = (p: string, n: number) => { try { const fd = openSync(p, "r"); try { const b = Buffer.alloc(n); return b.toString("latin1", 0, readSync(fd, b, 0, n, 0)); } finally { closeSync(fd); } } catch { return ""; } };
/** One of an agent's folder's files. */
export const isAgentFile = (name: string, path: string) => AGENT_FILE.test(name) && (isFile(path) || (name === "s" && (() => { try { return lstatSync(path).isSocket(); } catch { return false; } })()));
export const isMarked = (run: string) => isRealFolder(run) && isFile(join(run, MARK)) && begins(join(run, MARK), 80) === MARKED;
/** `folder` is this host's from now on. Synced: what comes after it is only known as the host's by it. */
export function mark(folder: string) {
  const put = (path: string, how: string, text?: string) => { const fd = openSync(path, how, 0o600); try { if (text) writeSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); } };
  put(join(folder, `${MARK}.tmp`), "w", MARKED); renameSync(join(folder, `${MARK}.tmp`), join(folder, MARK)); put(folder, "r");
}
/** run/ is this host's from now on. It isn't where somebody has files there already whose names the host would use: then
 *  that's said, and nothing is touched. */
export function markRun(run: string) {
  if (isMarked(run)) return;
  const theirs = readdirSync(run).filter((n) => /^epoch(\.tmp)?$/.test(n) || JOURNAL.test(n) || AGENT_FOLDER.test(n) && !aboutOf(join(run, n)) || n === MARK);
  if (theirs.length) throw new Error(`${run} has files that aren't this host's (${theirs.slice(0, 3).join(", ")}): move them elsewhere`);
  mark(run);
}
/** The mark itself, also half written. */
export const isMark = (name: string, path: string) => (name === MARK || name === `${MARK}.tmp`) && isFile(path) && ((b) => b !== "" && MARKED.startsWith(b))(begins(path, 80));
/** A conversation of this host's: it has its folder beside run/. */
const isOurs = (name: string, run: string) => ((m) => !!m && isRealFolder(join(dirname(run), "chats", m[1])))(/^([a-z2-7]{16})(?:_fresh)?-\d+$/.exec(name));
/** A journal, by its first line: it's the one it's called after. One that was cut off before that line's end, or is empty yet
 *  (nothing was started then), says no name: it's the host's if it's called after a conversation that this host has. */
function isJournal(name: string, path: string): boolean {
  if (!HEAD.startsWith(begins(path, HEAD.length))) return false;
  try { const t = readFileSync(path, "utf8"), i = t.indexOf("\n"); if (i < 0) return isOurs(JOURNAL.exec(name)![1], dirname(path)); const h = JSON.parse(t.slice(0, i)).head; return typeof h?.key === "string" && nameFor(h.key, h.n) === JOURNAL.exec(name)![1]; } catch { return false; }
}
/** Directly in run/: the mark, this start's number, or a journal. */
export const isRunFile = (name: string, path: string) => isMark(name, path) || isFile(path) && isMarked(dirname(path)) && (/^epoch(\.tmp)?$/.test(name) ? /^\d{1,15}\n?$/.test(begins(path, 20)) : JOURNAL.test(name) && isJournal(name, path));

/** What an agent's folder says of it. undefined: nothing (it was just being made, or taken away); null: it can't be read. */
export type About = { host: string; mark: string; cgroup: string | null; of: unknown };
export function aboutOf(folder: string): About | null | undefined {
  let text: string;
  try { text = readFileSync(join(folder, "about"), "utf8"); } catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" ? undefined : null; }
  try {
    const a = JSON.parse(text);
    return typeof a?.host === "string" && /^[0-9a-f]{24}$/.test(a.mark) ? { host: a.host, mark: a.mark, cgroup: typeof a.cgroup === "string" && isAgentsCgroup(a.cgroup) ? a.cgroup : null, of: a.of } : null;
  } catch { return null; }
}
/** An agent's own cgroup, and no other: only one like that is ever ended whole (sb-keeper end says the same). */
export const isAgentsCgroup = (g: string) => /^\/sys\/fs\/cgroup\/(?:[^/]+\/)*sagebrush-agents\.slice\/sagebrush-agent-[^/]+\.scope$/.test(g) && !g.split("/").includes("..");
/** An agent's folder with nothing in it but what's known: one that says what it is, or, in a marked run/, has nothing yet. */
export function isAgentFolder(name: string, path: string): boolean {
  if (!AGENT_FOLDER.test(name) || !isRealFolder(path)) return false;
  let its: string[]; try { its = readdirSync(path); } catch { return false; }
  return its.every((f) => isAgentFile(f, join(path, f))) && (aboutOf(path) ? true : isMarked(dirname(path)) && its.every((f) => f === "about.tmp"));
}

const LAST = new Set(["about", MARK]);
/** Of what's in a folder, only the files that are `known` go, one by one; and the folder, once that has left nothing in it.
 *  Never what a link leads to, and nothing that's in a folder of its own there. */
export function takeAway(folder: string, known: (name: string, path: string) => boolean, log: (s: string) => void = () => {}) {
  if (!isRealFolder(folder)) return;
  try {
    let gone = 0;
    // (what says whose the others are goes last: one that's stopped in between goes on at the next)
    for (const n of readdirSync(folder).filter((n) => known(n, join(folder, n))).sort((a, b) => Number(LAST.has(a)) - Number(LAST.has(b)))) { unlinkSync(join(folder, n)); gone++; }
    if (gone) dropEmpty(folder);
  } catch (e) { log((e as Error).message); }
}
/** The folder, if nothing's in it. */
export function dropEmpty(folder: string) { try { rmdirSync(folder); } catch {} }
