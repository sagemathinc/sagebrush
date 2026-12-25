// A host's saved folder opened in the browser (in the Cloud chunk, sagebrush-cloud.js, with its core): the restic v2
// repository a host writes (host/src/drive/), read object by object as `object` gives them. Every byte is checked by
// the core against the password's keys and its own name, so whoever keeps the objects can withhold, never change one.
import { CoreError, type Node } from "./cloud-core";
import { wasmCore } from "./cloud-core-wasm";

/** the objects kept in memory for this copy: a folder's files are often in the same one */
const CACHE_MAX = 48 << 20;
export type SavedNode = Pick<Node, "name" | "type" | "size" | "mtime_ms">;
export type CopyReader = {
  /** a version of the copy (HEAD's): what follows reads that one. Its own time, written inside it by the host */
  at(v: { snapshot: string; index: string[] }): Promise<number>;
  /** (`of`: in this version instead, one that past() gave) */
  list(path: string, of?: string): Promise<SavedNode[]>;
  read(path: string, of?: string): Promise<Uint8Array>;
  /** what a version says of itself: its time, and the one it was made from. HEAD's index files list what the older ones
   *  need too: nothing that's stored is taken out of them */
  past(of: string): Promise<{ time_ms: number; parent?: string }>;
};

export async function openCopy(o: { password: string; keys(): Promise<string[]>; object(key: string): Promise<Uint8Array> }): Promise<CopyReader> {
  const kept = new Map<string, Uint8Array>();
  let held = 0;
  // (the core takes one call at a time, so one that's on its way is never asked for twice)
  const fetch = async (k: string) => {
    const had = kept.get(k);
    if (had) { kept.delete(k); kept.set(k, had); return had; }
    const b = await o.object(`repo/${k}`);
    kept.set(k, b); held += b.length;
    for (const [x, y] of kept) { if (held <= CACHE_MAX || x === k) break; kept.delete(x); held -= y.length; }
    return b;
  };
  const config = await o.object("repo/config");
  let repo: Awaited<ReturnType<typeof wasmCore.open>> | null = null, bad: unknown = null;
  for (const id of (await o.keys()).slice(0, 20)) {
    try { repo = await wasmCore.open(config, await o.object(`repo/keys/${id}`), o.password); break; }
    catch (e) { if (!(e instanceof CoreError) || e.kind !== "BadKey") throw e; bad = e; }
  }
  if (!repo) throw bad ?? new Error("the saved copy has no key file");
  type Snap = Awaited<ReturnType<typeof repo.snapshot>>;
  let snap: Snap | null = null;
  const past = new Map<string, Snap>(), at = (of?: string) => (of === undefined ? snap! : past.get(of)!);
  return {
    async at(v) { await repo.loadIndex(v.index, fetch); snap = await repo.snapshot(v.snapshot, fetch); return snap.time_ms; },
    list: (path, of) => repo.list(at(of), path, fetch),
    read: (path, of) => repo.read(at(of), path, fetch),
    async past(of) { const s = past.get(of) ?? (await repo.snapshot(of, fetch)); past.set(of, s); return s; },
  };
}
