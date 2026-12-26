// Room made in a workspace's branch history (branch-store.ts) when, and only when, some is needed: git_branch before it
// refuses for lack of room, and a git_commit refused for it, once that commit has ended.  Removing a branch deletes its
// record and its review, so nothing on any page reaches its history again; what no branch uses goes: what only removed ones
// used, and the commits that came to nothing.  Nothing is deleted because a branch was removed, only because the room is
// needed.
//
// It deletes, so in doubt it keeps, all of it: a folder in /Branches without a record (made elsewhere, or its record
// damaged), a branch whose history isn't whole (each commit's list of whole documents too), or a branch being committed
// to right now, even one removed meanwhile.
//
// It runs holding the creation lock and the commit lock of every branch there is: the locks git_branch and git_commit
// have always taken, so a tab still open with an older version is kept out too.  A lock someone holds is never waited
// for.  What is deleted, and the new count, are one transaction: a tab closed at any moment leaves all of it or none.

import { BRANCHES, type BranchRecord, type BranchReview } from "./branch-rules";
import { canonBytes, type Canon } from "./branch-canon";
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
/** How many bytes went, and by how many the count fell (`less`: more, where it was too high); `why`, if nothing was tried:
 * a branch in use right now ("busy"), or something not understood. */
export type Freed = { bytes: number; less?: number; why?: "busy" | "doubt" };
/** Tests' hook: every lock held; everything in use known, nothing deleted yet. */
export const FREE_HOOK: { step?: (s: "locked" | "collected") => void | Promise<void> } = {};
/** Tests' hook: the last act inside freeFrom's transaction, before it commits (a tab closed there keeps everything). */
export const FREE_TX: { last?: () => void } = {};

/** What no branch uses, deleted.  `held`: the caller has the creation lock (git_branch). */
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
      const store = await openBranchStore(host.dbName);
      if (await othersCommit(locks, store, fids)) return busy;
      await FREE_HOOK.step?.("locked");
      const living = await inUse(host);
      if (!living) return { bytes: 0, why: "doubt" };
      return (await freeFrom(store, living, async () => { await FREE_HOOK.step?.("collected"); })) ?? { bytes: 0, why: "doubt" };
    });
  });
}

/** Whether a commit is under way on a branch of this store that isn't among `fids`: one removed since the commit began.
 * (None can begin on such a branch: a commit looks for the branch again once it has the lock.) */
async function othersCommit(locks: any, store: BranchStore, fids: string[]): Promise<boolean> {
  const own = new Set(fids.map(commitLock)), all = commitLock("");
  for (const { name } of ((await locks.query()).held ?? []) as { name: string }[])
    if (name.startsWith(all) && !own.has(name) && (await store.head(await refOf(name.slice(all.length))))) return true;
  return false;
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

/** Everything `living` doesn't use, deleted from `store` (freeUnused holds the locks that keep every commit out), and the
 * count made anew from what is left; what went.  Null, and nothing deleted, if anything in use isn't there, isn't what
 * its id says or can't be read, or a commit's list of whole documents isn't of its files.  `ready` is awaited once all in use is known. */
async function freeFrom(store: BranchStore, living: InUse[], ready: () => Promise<void>): Promise<Freed | null> {
  const all = (await req((await store.open()).transaction("objects", "readonly").objectStore("objects").getAllKeys())) as string[];
  const used = new Map<string, ObjType>(), commits = new Set<string>(), heads = new Map<string, string | null>();
  const whole = async (oid: string, type: ObjType) => {
    if (used.has(oid)) { if (used.get(oid) !== type) throw new Error(`the branch history's object ${oid} isn't a ${type}`); return; }
    const o = await store.object(oid);
    if (o.type !== type || !(o.bytes instanceof Uint8Array) || (await objectId(type, o.bytes)) !== oid) throw new Error(`the branch history's object ${oid} isn't whole`);
    used.set(oid, type);
  };
  // (each folder once: its files, by path from there, and their blobs)
  const trees = new Map<string, [string, string][]>();
  const tree = async (oid: string): Promise<[string, string][]> => {
    const had = trees.get(oid);
    if (had) return had;
    await whole(oid, "tree");
    const files: [string, string][] = [];
    for (const [mode, name, id] of await store.entriesOf(oid)) {
      if (mode === "40000") for (const [p, b] of await tree(id)) files.push([`${name}/${p}`, b]);
      else { await whole(id, "blob"); files.push([name, id]); }
    }
    trees.set(oid, files);
    return files;
  };
  // (a commit's list of whole documents: one for each of its files, and the one that file was made from)
  const from = new Set<string>();
  const documents = async (oid: string, files: Map<string, string>, canon: Canon) => {
    const index = await store.get<[string, { oid: string; kind: Exclude<Kind, "folder"> }][]>("meta", "full:" + oid);
    if (!Array.isArray(index) || index.length !== files.size || new Set(index.map(([p]) => p)).size !== files.size) throw new Error(`the commit ${oid}'s documents aren't those of its files`);
    for (const [p, f] of index) {
      await whole(f.oid, "blob");
      const file = files.get(p), key = `${f.kind} ${canon} ${f.oid} ${file}`;
      if (from.has(key)) continue;
      const { bytes } = await store.object(f.oid), content = f.kind === "file" ? bytes : JSON.parse(new TextDecoder().decode(bytes));
      if ((await objectId("blob", canonBytes(f.kind, content, canon))) !== file) throw new Error(`the commit ${oid}'s document of ${p} isn't that file's`);
      from.add(key);
    }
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
        const canon = /\nSagebrush-Canon: ([12])\n$/.exec("\n" + c.message)?.[1];
        if (!canon) return null;
        await documents(oid, new Map(await tree(c.tree)), Number(canon) as Canon);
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
  const less = (((await req(meta.get("usage"))) as number | undefined) ?? 0) - left;
  meta.put(left, "usage");
  FREE_TX.last?.();
  await finished;
  return { bytes: freed, less };
}
