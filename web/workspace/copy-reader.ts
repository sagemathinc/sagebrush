// A host's saved folder opened in the browser (in the Cloud chunk, sagebrush-cloud.js, with its core): the restic v2
// repository a host writes (host/src/drive/), read object by object as `object` gives them. Every byte is checked by
// the core against the password's keys and its own name, so whoever keeps the objects can withhold, never change one.
import { CoreError, partsOf, type Node } from "./cloud-core";
import { wasmCore } from "./cloud-core-wasm";

/** the objects kept in memory for this copy: a folder's files are often in the same one */
const CACHE_MAX = 48 << 20;
export type SavedNode = Pick<Node, "name" | "type" | "size" | "mtime_ms">;
export type CopyReader = {
  /** a version of the copy (HEAD's): what follows reads that one */
  at(v: { snapshot: string; index: string[] }): Promise<void>;
  list(path: string): Promise<SavedNode[]>;
  read(path: string): Promise<Uint8Array>;
};

export async function openCopy(o: { password: string; keys(): Promise<string[]>; object(key: string): Promise<Uint8Array> }): Promise<CopyReader> {
  const kept = new Map<string, Uint8Array>();
  let held = 0;
  // (the core takes one call at a time, so one that's on its way is never asked for twice)
  const fetch = partsOf(async (k: string) => {
    const had = kept.get(k);
    if (had) { kept.delete(k); kept.set(k, had); return had; }
    const b = await o.object(`repo/${k}`);
    kept.set(k, b); held += b.length;
    for (const [x, y] of kept) { if (held <= CACHE_MAX || x === k) break; kept.delete(x); held -= y.length; }
    return b;
  });
  const config = await o.object("repo/config");
  let repo: Awaited<ReturnType<typeof wasmCore.open>> | null = null, bad: unknown = null;
  for (const id of (await o.keys()).slice(0, 20)) {
    try { repo = await wasmCore.open(config, await o.object(`repo/keys/${id}`), o.password); break; }
    catch (e) { if (!(e instanceof CoreError) || e.kind !== "BadKey") throw e; bad = e; }
  }
  if (!repo) throw bad ?? new Error("the saved copy has no key file");
  let snap: Awaited<ReturnType<typeof repo.snapshot>> | null = null;
  return {
    async at(v) { await repo.loadIndex(v.index, fetch); snap = await repo.snapshot(v.snapshot, fetch); },
    list: (path) => repo.list(snap!, path, fetch),
    read: (path) => repo.read(snap!, path, fetch),
  };
}
