// The histories' folder of a drive (tt-logs.ts HISTORY_FOLDER) is no folder of files: what lists, compares or reads a
// drive's files gets a repository without it (`withoutHistories`), so it is in no list, search, count, export or agent's
// tool, and is never pulled, nor taken for removed. Only tt-drive.ts reads and writes it, by `whole`.
import { CoreError, type Change, type Fetch, type Repo, type Snapshot } from "./cloud-core.ts";
import { HISTORY_FOLDER } from "./tt-logs.ts";

const TOP = HISTORY_FOLDER.slice(0, HISTORY_FOLDER.indexOf("/"));
/** Whether a drive's path is the histories' folder or in it. */
export const inHistories = (p: string) => p === HISTORY_FOLDER || p.startsWith(HISTORY_FOLDER + "/");
/** …or a file by that name, or by that of the folder it is in: it stays on the device that has it, for in the drive it would
 *  take their place. */
export const takesHistories = (p: string) => p === TOP || inHistories(p);

/** What goes along with a push of files made on `base` (tt-drive.ts): more changes, in the histories' folder. */
export type Along = (base: Snapshot | null, changes: readonly Change[], fetch: Fetch, o: { time_ms: number; generation?: number }) => Promise<Change[]>;

const WHOLE = Symbol("whole");
type Hidden = Repo & { [WHOLE]?: Repo };
/** The repository with the histories in it. */
export const whole = (repo: Repo): Repo => (repo as Hidden)[WHOLE] ?? repo;

/** `repo`, its histories left out. */
export function withoutHistories(repo: Repo, along?: Along): Repo {
  if ((repo as Hidden)[WHOLE]) return repo;
  const none = (c: Change) => { if (takesHistories(c.path)) throw new CoreError("Unsupported", `${c.path} is where the drive keeps its histories`); };
  const out: Hidden = {
    loadIndex: (ids, f) => repo.loadIndex(ids, f),
    mergeIndex: (ids, f) => repo.mergeIndex(ids, f),
    snapshot: (id, f) => repo.snapshot(id, f),
    async list(snap, dir, fetch) {
      const d = dir.replace(/\/$/, "");
      if (inHistories(d)) return [];
      const l = await repo.list(snap, dir, fetch);
      if (d === TOP) return l.filter((n) => `${TOP}/${n.name}` !== HISTORY_FOLDER);
      // (the folder it is in isn't shown for its sake alone)
      if (d === "" && l.some((n) => n.name === TOP && n.type === "dir") && !(await out.list(snap, TOP, fetch)).length) return l.filter((n) => n.name !== TOP);
      return l;
    },
    async read(snap, p, fetch) { if (inHistories(p)) throw new CoreError("MissingBlob", p); return repo.read(snap, p, fetch); },
    async holds(snap, p, b, fetch) { return !inHistories(p) && repo.holds(snap, p, b, fetch); },
    async diff(base, head, fetch) { return (await repo.diff(base, head, fetch)).filter((d) => !inHistories(d.path)); },
    async edit(base, changes, fetch, { generation, ...o }) {
      changes.forEach(none);
      // (the files go up whatever becomes of their histories, which stay here for the next push)
      const more = along ? await along(base, changes, fetch, { time_ms: o.time_ms, generation }).catch((e) => { console.warn("history:", e); return []; }) : [];
      if (more.length) try { return await repo.edit(base, [...changes, ...more], fetch, o); } catch (e) { console.warn("history:", e); }
      return repo.edit(base, changes, fetch, o);
    },
  };
  out[WHOLE] = repo;
  return out;
}
