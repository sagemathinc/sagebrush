// A data file that the notebook page's sync listed anew for a newer version, which hasn't come (sync-view.ts `had`): the
// version this browser had is in its place still, and nothing shows it. As My files takes that sync's place
// (my-files-other.ts), nothing brings the newer one any more: the older one is a file again.
import type { Entry, Workspace } from "./api";
import { sha256 } from "./cloud-volume";
import { identOf } from "./my-files-ws";

export type Older = { sha256: string; size: number; rev: number };
/** Those of these entries, by identity, whose own bytes are here though the entry stands for others. */
export async function olderHere(w: Workspace, entries: Entry[]): Promise<Map<string, Older>> {
  const out = new Map<string, Older>();
  for (const e of entries) {
    if (e.kind !== "file" || !e.remote || e.cloud || !e.fid) continue;
    const bytes: Uint8Array | undefined = await w.contents({ ...e, remote: undefined });
    if (bytes) out.set(identOf(e), { sha256: await sha256(bytes), size: bytes.length, rev: e.rev ?? 0 });
  }
  return out;
}
/** `e` as the file those bytes are. */
export function asOlder(e: Entry, o: Older): Entry {
  const { remote: _r, fetch: _f, fetchFailed: _x, had: _h, ...rest } = e;
  return { ...rest, sha256: o.sha256, size: o.size, rev: o.rev + 1 };
}
