// What a conversation's watches may read: what its agent itself may, now. Claude Code and Codex have the host's folders
// and its GitHub sign-in. An open model (agents/openmodel/) has what the person turned on for it, and a file only where
// its own read tool could read it: the same rule, asked of the same function (openmodel/tools.ts pathFor), on top of
// the host's own bounds for every watch (the agents' folder, never the host's own), never instead of them.
//   - It's asked each time: as a watch is set, as its file is read (of what was opened, too), and as a wake goes. A
//     conversation may have another model by then, or its model other choices.
//   - A conversation with a turn under way on one model and another chosen for the next: both must have it.
import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { absOf, pathFor } from "../agents/openmodel/tools.ts";
import type { WatchKind } from "./watches.ts";

export type WatchReach = {
  /** why a conversation's watches may not say anything of this now (a file: its path as a watch keeps it), or null */
  why(chat: string, kind: WatchKind, path?: string): string | null;
  /** whether a file that was opened (its real path) is one the conversation's agent may read now */
  opened(chat: string, real: string): boolean;
  /** a file as the conversation's agent names it, as a watch keeps it (from the agents' folder); throws why it can't be */
  path(chat: string, given: string): string;
  /** how the conversation's agent names a file to watch: "host" (from the agents' folder), "read" (as its read tool
   *  takes it), or null: it can't watch files */
  files(chat: string): "host" | "read" | null;
  /** whether the conversation's agent may watch pull requests and repositories */
  github(chat: string): boolean;
};
/** An open model's folder and reaches, as its tools have them. */
export type OpenReach = { cwd: string; strict: boolean; hostDir: string; allow: ReadonlySet<string>;
  /** this host lets no open model have more, whatever is chosen for it (--open-models-strict) */
  locked?: boolean };
export type WatchReachOptions = {
  /** the conversation's open models now (openmodel ids: the running turn's first, then the one chosen); null: it isn't
   *  on an open model */
  models: (chat: string) => string[] | null;
  /** an open model's reach now; null: it isn't on this host any more */
  reach: (model: string) => OpenReach | null;
  /** the agents' folder (its real path), and a watch's path in it as a real path, or null (watches.ts) */
  work: string;
  hostPath: (p: string) => string | null;
};

const GONE = "the open model this conversation uses isn't on this host any more";
const OFF = 'watching pull requests and repositories needs "Read GitHub", which is off for the model this conversation uses now: the person can turn it on in this chat\'s "Agent and model…"';
const LOCKED = "this host lets no open model read GitHub, so none can watch pull requests or repositories";
const NOT_ITS = "the model this conversation uses now can't read that file";
const inWork = (work: string, p: string) => p === work || p.startsWith(work.endsWith(sep) ? work : work + sep);

export function watchReach(o: WatchReachOptions): WatchReach {
  const each = (chat: string) => o.models(chat)?.map((id) => o.reach(id)) ?? null;
  /** Why a model may not read GitHub now, or null. */
  const noGithub = (r: OpenReach) => (r.allow.has("gh") ? null : r.locked ? LOCKED : OFF);
  /** Whether its read tool could read this file (a real or absolute path) now: null, or why not. */
  const unread = (r: OpenReach, abs: string): string | null => {
    try { pathFor(abs, r.cwd, r.strict, r.hostDir); return null; } catch (e) { return `${NOT_ITS} (${(e as Error).message.slice(0, 200)})`; }
  };
  return {
    why(chat, kind, path) {
      if (kind === "time") return null;
      for (const r of each(chat) ?? []) {
        if (!r) return GONE;
        // (any kind but a file is GitHub's: one added later has no more than that, until it's said here)
        if (kind !== "file") { const off = noGithub(r); if (off) return off; continue; }
        const abs = path === undefined ? null : o.hostPath(path);
        const no = abs === null ? NOT_ITS : unread(r, abs);
        if (no) return no;
      }
      return null;
    },
    opened(chat, real) {
      const rs = each(chat);
      if (!rs) return true;
      // (the name the file was opened by must still be its real one: a link put on the way since names another file)
      try { if (realpathSync(real) !== real) return false; } catch { return false; }
      return rs.every((r) => r !== null && unread(r, real) === null);
    },
    path(chat, given) {
      const r = each(chat)?.[0];
      if (!r || !r.strict) return given;
      const real = pathFor(given, r.cwd, true, r.hostDir);
      if (!inWork(o.work, real)) throw new Error("path is a file in this host's folders");
      // (kept by the name it's asked for, not the file it is now: a link (current.log) pointed at another file since is
      //  followed there. Each read asks again what the name is then, and whether this model may read that: why, opened.
      //  A name that isn't in the agents' folder, or that this folder reads another way, is kept as the file itself)
      const abs = absOf(given, r.cwd), under = relative(r.cwd, abs), root = realpathSync(r.cwd);
      const name = under.startsWith("..") || isAbsolute(under) ? abs : resolve(root, under);
      const kept = (p: string) => `/${relative(o.work, p)}`;
      return inWork(o.work, name) && o.hostPath(kept(name)) === real ? kept(name) : kept(real);
    },
    files(chat) {
      const r = each(chat);
      if (!r) return "host";
      if (!r[0] || r.some((x) => !x)) return null;
      if (!r[0].strict) return "host";
      try { return inWork(o.work, realpathSync(r[0].cwd)) ? "read" : null; } catch { return null; }
    },
    github: (chat) => (each(chat) ?? []).every((r) => r !== null && noGithub(r) === null),
  };
}
