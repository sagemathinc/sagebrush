// A pinned file already in WebLLM's cache, checked before it counts as there (the worker, before a download and before
// each load): its size always, and its sha256 too when it's small (the configs, the tokenizer, tensor-cache.json: what
// WebLLM reads to find the rest). The shards were sha256-checked before they were cached, and the origin's cache is
// the trust boundary, so a shard's size is what's checked; its bytes are never read here. Files are checked one at a
// time, so at most one small file is ever in memory. A file that fails is deleted, to be fetched again.
import type { Item, Pin } from "./pins";
import { items } from "./pins";

/** The largest file whose sha256 is checked again in the cache (the shards are bigger, and size-checked). */
export const HASHED_MAX = 2 << 20;
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

export async function cachedOk(it: Item, cs: CacheStorage = caches): Promise<boolean> {
  const c = await cs.open(it.scope), r = await c.match(it.url);
  if (!r) return false;
  let ok: boolean;
  if (it.bytes > HASHED_MAX) {
    // (a shard: its size, from the header we wrote when it was cached, else its blob's size; its bytes never read)
    const n = Number(r.headers.get("content-length") ?? NaN);
    ok = (Number.isFinite(n) ? n : (await r.blob()).size) === it.bytes;
  } else {
    const b = await r.arrayBuffer();
    ok = b.byteLength === it.bytes && hex(await crypto.subtle.digest("SHA-256", b)) === it.sha;
  }
  if (!ok) await c.delete(it.url);
  return ok;
}
/** Every file of `m` cached and checked, one at a time. */
export async function allCached(m: Pin, cs: CacheStorage = caches): Promise<boolean> {
  let all = true;
  for (const it of items(m)) if (!(await cachedOk(it, cs))) all = false;
  return all;
}
