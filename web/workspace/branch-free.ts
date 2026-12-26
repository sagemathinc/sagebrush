// Room made in a workspace's branch history (branch-store.ts) when, and only when, some is needed: git_branch before it
// refuses for lack of room, and a git_commit refused for it, once that commit has ended.  Removing a branch deletes its
// record and its review, so nothing on any page reaches its history again; what only such branches used goes.  Nothing is
// deleted because a branch was removed, only because the room is needed.
//
// It deletes, so in doubt it keeps, all of it: a folder in /Branches without a record (made elsewhere, or its record
// damaged), a branch whose history isn't whole, or a branch being committed to right now.
//
// It runs holding the creation lock and the commit lock of every branch there is: the locks git_branch and git_commit
// have always taken, so a tab still open with an older version is kept out too.  A lock someone holds is never waited
// for.  What is deleted, and the new count, are one transaction: a tab closed at any moment leaves all of it or none.

import { BRANCHES, type BranchRecord, type BranchReview } from "./branch-rules";
import { openBranchStore, refOf, type InUse } from "./branch-store";
import type { Kind } from "./paths";

/** The lock one git_branch at a time holds, in this browser profile. */
export const BRANCH_LOCK = "sagebrush-git-branch";
/** The lock a commit on the branch whose root folder's fid is `fid` holds. */
export const commitLock = (fid: string) => "sagebrush-branch-commit:" + fid;

/** What this needs of the workspace (Workspace.branchHost has it). */
export type FreeHost = {
  dbName: string;
  list(folder: string): Promise<{ path: string; kind: Kind; fid?: string }[]>;
  stat(p: string): Promise<unknown>;
  records(): Promise<Map<string, BranchRecord>>;
  branchReview(fid: string, name: string): Promise<{ record: BranchRecord; review: BranchReview | null } | null>;
};
/** How many bytes went; `why`, if nothing was tried: a branch in use right now ("busy"), or something not understood. */
export type Freed = { bytes: number; why?: "busy" | "doubt" };
/** Tests' hook: every lock held; everything in use known, nothing deleted yet. */
export const FREE_HOOK: { step?: (s: "locked" | "collected") => void | Promise<void> } = {};

/** What only removed branches used, deleted.  `held`: the caller has the creation lock (git_branch). */
export async function freeUnused(host: FreeHost, { held = false } = {}): Promise<Freed> {
  const locks = (globalThis.navigator as any)?.locks;
  if (!locks || typeof locks.request !== "function") return { bytes: 0, why: "doubt" };
  const busy: Freed = { bytes: 0, why: "busy" };
  const holding = (names: string[], f: () => Promise<Freed>): Promise<Freed> =>
    names.length ? locks.request(names[0], { ifAvailable: true }, (l: unknown) => (l ? holding(names.slice(1), f) : busy)) : f();
  return holding(held ? [] : [BRANCH_LOCK], async () => {
    // (under the creation lock no branch is added: the ones there now are all there can be)
    const fids = [...(await host.records()).keys()].sort();
    return holding(fids.map(commitLock), async () => {
      await FREE_HOOK.step?.("locked");
      const living = await inUse(host);
      if (!living) return { bytes: 0, why: "doubt" };
      const bytes = await (await openBranchStore(host.dbName)).free(living, async () => { await FREE_HOOK.step?.("collected"); });
      return bytes === null ? { bytes: 0, why: "doubt" } : { bytes };
    });
  });
}

/** Each branch's ref and the commits its review names; null: something here isn't understood. */
async function inUse(host: FreeHost): Promise<InUse[] | null> {
  const records = await host.records(), out: InUse[] = [];
  if (await host.stat(BRANCHES))
    for (const e of await host.list(BRANCHES))
      if (e.kind === "folder" && !e.path.slice(BRANCHES.length + 1).includes("/") && !(e.fid && records.has(e.fid))) return null;
  for (const [fid, rec] of records) {
    const got = await host.branchReview(fid, rec.name);
    if (!got) return null;
    const r = got.review;
    // (a ready branch with a canon has a history: git_branch wrote both; the first ones, without a canon, have none)
    out.push({ ref: await refOf(fid), commits: r ? [r.base, r.head, ...(r.pending ? [r.pending.head] : []), ...(r.accepting ? [r.accepting.head] : [])] : [], whole: !!r || (rec.status === "ready" && !!rec.canon) });
  }
  return out;
}
