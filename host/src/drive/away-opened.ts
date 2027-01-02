// What a step of a save is about to send, opened again before it's sent (host/docs/drive.md, "Put away"): for a folder that will go from its disk.
//   - Each piece that the step's own new list names is opened out of the very bytes that go, found through that list alone, in a
//     repository that has nothing else in memory: the one that made them knows the contents' sums already and would compare those.
//   - What comes out has to have the sum that it's named by. That those are the sums of what's on the disk is compared later, by
//     away-compare.ts, with everything fetched anew.
//   - The sum that a file is sent and named by is worked out last, from the same bytes in memory.
// Nothing of an earlier step is looked at: that was opened when it was sent, and HEAD says so (save.ts Head.opened).
import { zstdDecompressSync } from "node:zlib";
import type { Repo, StagedObject } from "../../../web/workspace/cloud-core.ts";
import { sha256 } from "./away-store.ts";
import type { RepoKey } from "./repo-key.ts";
import { SaveError } from "./save.ts";

type Blob = { id: string; type: string; offset: number; length: number; uncompressed_length?: number };
const PART = 16, PART_BYTES = 16 << 20, bad = (what: string) => new SaveError("broken", `what was to be sent can't be opened again: ${what}`);

/** `fresh`: a second repository, opened for this alone. `l`: all of the step: nothing of it is sent when this throws */
export async function openAgain(l: Pick<StagedObject, "key" | "bytes" | "role">[], fresh: Repo, key: RepoKey): Promise<void> {
  const by = new Map(l.map((x) => [x.key, x.bytes])), lists = l.filter((x) => x.role === "index"), named = new Set<string>();
  const from = async (k: string, r?: { start: number; end: number }) => { const b = by.get(k); if (!b) throw bad("it names a piece that isn't in this step"); return r ? b.slice(r.start, r.end + 1) : b.slice(); };
  if (lists.length) await fresh.loadIndex(lists.map((x) => x.key.slice(x.key.indexOf("/") + 1)), from);
  for (const x of lists) {
    const plain = key.unseal(x.bytes), packs = (JSON.parse((plain[0] === 2 ? zstdDecompressSync(plain.subarray(1)) : plain).toString("utf8")) as { packs: { id: string; blobs: Blob[] }[] }).packs;
    for (const p of packs) {
      const at = `data/${p.id.slice(0, 2)}/${p.id}`, pack = await from(at), data: Blob[] = [];
      named.add(at);
      for (const b of p.blobs) {
        if (b.type === "data") { data.push(b); continue; }
        const box = key.unseal(pack.subarray(b.offset, b.offset + b.length));
        if (sha256(b.uncompressed_length === undefined ? box : zstdDecompressSync(box)) !== b.id) throw bad("a folder's list");
      }
      const size = (b: Blob) => b.uncompressed_length ?? b.length - 32;
      for (let i = 0; i < data.length; ) {
        let k = 0, n = 0;
        while (k < PART && i + k < data.length && (!k || n + size(data[i + k]) <= PART_BYTES)) n += size(data[i + k++]);
        const some = data.slice(i, i + k), out = await fresh.parts!.part(some.map((b) => b.id), from);
        let o = 0;
        for (const b of some) { if (sha256(out.subarray(o, o + size(b))) !== b.id) throw bad("a piece of a file"); o += size(b); }
        if (o !== out.length) throw bad("a piece of a file");
        i += k;
      }
    }
  }
  for (const x of l) {
    if (x.role === "data" && !named.has(x.key)) throw bad("a piece that no list names");
    if (sha256(x.bytes) !== x.key.slice(x.key.lastIndexOf("/") + 1)) throw bad("it isn't what it's named by");
  }
}
