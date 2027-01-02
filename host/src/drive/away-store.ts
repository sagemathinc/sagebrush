// All that lies in the store of a folder that's put away, as one list (host/docs/drive.md, "Put away"): the second copy makes the same one
// of what it read, and signs its sum (away-word.ts). So its word is about these very files, or it isn't believed.
//   One line for each file, needed or not: "<sha256> <length> <name>\n", by name as bytes, the names from the volume's own prefix on.
// What a file is called by its contents says its sum: that is what the second copy compared it with. Of any other (HEAD, the
// configuration) the sum is worked out here from the bytes.
import { createHash } from "node:crypto";
import { SaveError } from "./save.ts";
import type { VolumeStore } from "./s3.ts";

export type StoreList = { sum: string; files: number; bytes: number; /** the length of each, by its name */ sizes: Map<string, number>; /** HEAD's own sum and version */ head: { sum: string; etag: string }; /** the sums of its key files */ keys: string[] };
const NAMED = /^repo\/(?:data\/([0-9a-f]{2})|index|snapshots|keys)\/([0-9a-f]{64})$/, NAME = /^[\x21-\x7e]{1,300}$/;
export const sha256 = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

export async function storeList(store: Pick<VolumeStore, "all" | "get">): Promise<StoreList> {
  const there = await store.all(), sizes = new Map<string, number>(), hash = createHash("sha256"), names = [...there.keys()].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  let bytes = 0, head: StoreList["head"] | null = null; const keys: string[] = [];
  for (const name of names) {
    if (!NAME.test(name)) throw new SaveError("broken", "the store has a file of another kind of name");
    const n = there.get(name)!.bytes, m = NAMED.exec(name);
    let sum = m && (!m[1] || m[2].startsWith(m[1])) && !name.startsWith("repo/keys/") ? m[2] : null;
    if (sum === null) {
      const r = await store.get(name);
      if (!r || r.body.length !== n) throw new SaveError("moved", "the saved copy changed while it was looked through");
      sum = sha256(r.body);
      if (name.startsWith("repo/keys/")) keys.push(sum);
      if (name === "HEAD") head = { sum, etag: r.etag };
    }
    sizes.set(name, n); bytes += n;
    hash.update(`${sum} ${n} ${name}\n`);
  }
  if (!head) throw new SaveError("broken", "there's no saved copy there");
  return { sum: hash.digest("hex"), files: names.length, bytes, sizes, head, keys };
}
