// The folder an agent held to a mode works in (modes.ts): "only in its folder" says something only if that folder isn't
// the whole home folder, nor one this host or an agent's program keeps its own files in. So such an agent works in the one
// the person chose for the conversation, else the host's working folder if that will do, else a folder of its own.
// Looked at anew before each start of the agent's program, links followed; one that won't do starts nothing.
import { existsSync, mkdirSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

/** The own folder's name, in the home folder. */
export const OWN_FOLDER = "sagebrush-agents";
// (Claude Code names a folder's sessions by its path, and cuts a longer one: they'd be lost on a change of folder)
const PATH_MAX = 200;

const within = (root: string, p: string) => p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);
const real = (p: string) => { try { return realpathSync(p); } catch { return resolve(p); } };

export type Folders = {
  /** the folder a conversation's agent works in while it's held to a mode, with what the person chose for it: its real path; throws, in plain words, when there is none that will do */
  at(chosen?: string): string;
  /** why a folder won't do for that, by its real path, or null */
  why(real: string): string | null;
  /** a folder the person names ("~/proj", or its whole path), as it's kept; throws why it won't do */
  check(path: string): string;
  /** where one works with nothing chosen (made when it's first needed), or null if nowhere will do */
  none(): string | null;
  /** the temporary folders that hold the home folder or the host's: a sandbox mustn't open those by itself */
  temps(): { slashTmp: boolean; tmpdir: boolean };
};
/** `hidden`: the host's own folders, and the ones the agents' programs keep their settings in. */
export function agentFolders(o: { work: string; home: string; hidden: () => string[] }): Folders {
  const no = (p: string): string | null => {
    const home = real(o.home);
    if (within(p, home)) return "it is the home folder, or holds it: choose a folder in it";
    if (o.hidden().some((h) => within(p, real(h)) || within(real(h), p))) return "Sagebrush, or an agent's program, keeps its own files there";
    // (other programs' settings, and what they start)
    if (within(home, p) && relative(home, p).startsWith(".")) return "it is a hidden folder of the home folder";
    if (p.length > PATH_MAX) return "its path is too long";
    return null;
  };
  const check = (path: string): string => {
    const abs = path === "~" ? o.home : /^~[\\/]/.test(path) ? join(o.home, path.slice(2)) : path;
    if (!isAbsolute(abs)) throw new Error("folder: a path from the home folder (~/proj), or a whole one");
    let p: string;
    try { p = realpathSync(abs); if (!statSync(p).isDirectory()) throw new Error(); } catch { throw new Error(`folder: there is no folder ${path}`); }
    const why = no(p);
    if (why) throw new Error(`folder: not ${path}: ${why}`);
    return p;
  };
  const usual = (make: boolean): string => {
    if (make) mkdirSync(o.work, { recursive: true });
    const work = real(o.work), own = join(real(o.home), OWN_FOLDER);
    if (!no(work)) return work;
    if (make) mkdirSync(own, { recursive: true });
    else if (!existsSync(own)) { if (no(own)) throw new Error(); return own; }
    return check(own);
  };
  return {
    why: no,
    check,
    at: (chosen) => (chosen === undefined ? usual(true) : check(chosen)),
    none: () => { try { return usual(false); } catch { return null; } },
    temps: () => { const holds = (t: string | undefined) => !!t && [o.home, ...o.hidden()].some((h) => within(real(t), real(h))); return { slashTmp: holds("/tmp"), tmpdir: holds(process.env.TMPDIR) }; },
  };
}
/** A driver's: where a conversation held to a mode runs. */
export function heldFolder(at: ((chat: string) => string) | undefined, chat: string): string {
  if (!at) throw new Error("there's no folder here for a conversation that may not do everything");
  return at(chat);
}
