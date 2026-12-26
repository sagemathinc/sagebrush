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
import { done, objectId, openBranchStore, refOf, req, type BranchStore, type ObjType } from "./branch-store";
import type { Kind } from "./paths";

/** The lock one git_branch at a time holds, in this browser profile. */
export const BRANCH_LOCK = "sagebrush-git-branch";
/** The lock a commit on the branch whose root folder's fid is `fid` holds. */
export const commitLock = (fid: string) => "sagebrush-branch-commit:" + fid;

/** What of the history a branch uses: its ref, and the commits its review names; `whole`: it must have a ref. */
type InUse = { ref: string; commits: string[]; whole: boolean };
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
/** Tests' hook: the last act inside freeFrom's transaction, before it commits (a tab closed there keeps everything). */
export const FREE_TX: { last?: () => void } = {};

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
      const bytes = await freeFrom(await openBranchStore(host.dbName), living, async () => { await FREE_HOOK.step?.("collected"); });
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

/** Everything `living` doesn't use, deleted from `store` (freeUnused holds the locks that keep every commit out); the
 * blob bytes that went, and the count made anew from what is left.  Null, and nothing deleted, if anything in use
 * isn't there, isn't what its id says or can't be read.  `ready` is awaited once all in use is known. */
async function freeFrom(store: BranchStore, living: InUse[], ready: () => Promise<void>): Promise<number | null> {
  const all = (await req((await store.open()).transaction("objects", "readonly").objectStore("objects").getAllKeys())) as string[];
  const used = new Set<string>(), commits = new Set<string>(), heads = new Map<string, string | null>();
  const whole = async (oid: string, type: ObjType) => {
    const o = await store.object(oid);
    if (o.type !== type || !(o.bytes instanceof Uint8Array) || (await objectId(type, o.bytes)) !== oid) throw new Error(`the branch history's object ${oid} isn't whole`);
    used.add(oid);
  };
  const tree = async (oid: string): Promise<void> => {
    if (used.has(oid)) return;
    await whole(oid, "tree");
    for (const [mode, , id] of await store.entriesOf(oid)) { if (mode === "40000") await tree(id); else if (!used.has(id)) await whole(id, "blob"); }
  };
  try {
    for (const b of living) {
      const head = await store.head(b.ref);
      if (!head && b.whole) return null;
      heads.set(b.ref, head);
      const next = [...b.commits, ...(head ? [head] : [])];
      while (next.length) {
        const oid = next.pop();
        if (!oid) return null;
        if (commits.has(oid)) continue;
        await whole(oid, "commit");
        commits.add(oid);
        const c = await store.commitOf(oid);
        await tree(c.tree);
        for (const [, f] of (await store.get<[string, { oid: string }][]>("meta", "full:" + oid)) ?? []) if (!used.has(f.oid)) await whole(f.oid, "blob");
        next.push(...c.parent);
      }
    }
  } catch { return null; }
  await ready();
  // (only what was there before the reading began can go: anything newer is no one's to judge here)
  const gone = new Set(all.filter((k) => !used.has(k)));
  const tx = (await store.open()).transaction(["objects", "refs", "meta"], "readwrite"), finished = done(tx);
  const os = tx.objectStore("objects"), refs = tx.objectStore("refs"), meta = tx.objectStore("meta");
  for (const [ref, head] of heads)
    if ((((await req(refs.get(ref))) as string | undefined) ?? null) !== head) { tx.abort(); await finished.catch(() => {}); return null; }
  for (const k of (await req(refs.getAllKeys())) as string[]) if (!heads.has(k)) refs.delete(k);
  for (const k of gone) meta.delete("full:" + k);
  let freed = 0, left = 0;
  await Promise.race([finished, new Promise<void>((ok, no) => {
    const r = os.openCursor();
    r.onerror = () => no(r.error);
    r.onsuccess = () => {
      const c = r.result;
      if (!c) return ok();
      const n = c.value?.type === "blob" ? c.value.bytes?.length ?? 0 : 0;
      if (gone.has(c.key as string)) { freed += n; c.delete(); } else left += n;
      c.continue();
    };
  })]);
  meta.put(left, "usage");
  FREE_TX.last?.();
  await finished;
  return freed;
}
