// A file of the volume that is listed in this browser without its contents: its mark (Entry.cloud), kept on the entry
// itself, so that where its contents are and what they are can't part, and a rename or Trash takes the mark along.
//
// A mark says which contents the file has: those `at` has in the snapshot `v` of the volume. While the volume still has
// them at `at`, the mark also stands for that path there: the entry at another path means the file was moved here, the
// entry in Trash that it was deleted. `out`: the volume has it there no more (moved, removed, or changed since), so the
// mark says nothing of that path any more; its contents are still those of that snapshot.
//
// To the sync such a file is one like any other, whose SHA-256 is a word (`tokenOf`) that no contents have. What the
// record in page storage doesn't say (a list of every file of a volume may be larger than it holds) it says as a sum of all
// the marks it follows (`sumOf`): should an entry be lost, or be older than the record, the sums differ, and the volume is
// listed again. So a file that is just gone from here is never taken for one the person deleted.

/** `sha`: its contents have been fetched since, and had this SHA-256: the entry has them (as they are now), and the next
 *  sync takes it into its record like any file that is here, and the mark off. `as`: a document's, whose text as this
 *  browser writes it has another SHA-256: with that text it is still the contents fetched, not a change made here. `had`:
 *  the SHA-256 of what this browser let go of as it was given this mark: the very same fetched again is no change to anyone
 *  who read it before. */
export type Mark = { vid: string; at: string; v: string; size: number; mtime?: number; out?: true; sha?: string; as?: string; had?: string };

/** An entry with a mark, by its identity; `path` where it is, or was before it was put in Trash. `gone`: it was deleted
 *  from Trash too (EMPTIED). */
export type Marked = { id: string; path: string; trashed: boolean; mark: Mark; gone?: true };

/** What is left of such an entry deleted from Trash too, until the volume has it no more: its mark, in the workspace's meta
 *  under this and its identity. Without it nothing would say that it was deleted, and it would be listed again. */
export const EMPTIED = "myfiles:emptied:";

/** What a file whose contents aren't here has for a SHA-256. */
export const tokenOf = (m: Pick<Mark, "at" | "v">) => `@${m.v}:${m.at}`;
export const isToken = (sha: string | null | undefined): sha is string => typeof sha === "string" && sha.startsWith("@");
export const ofToken = (t: string) => { const i = t.indexOf(":"); return { v: t.slice(1, i), at: t.slice(i + 1) }; };

/** Which entry stands for each path of the volume: one at that very path before one moved, one moved before one in Trash. */
export function trackers(marks: Iterable<Marked>): Map<string, Marked> {
  const by = new Map<string, Marked>(), rank = (m: Marked) => (m.trashed ? 0 : m.path === m.mark.at ? 2 : 1);
  for (const m of marks) {
    if (m.mark.out) continue;
    const was = by.get(m.mark.at);
    if (!was || rank(m) > rank(was)) by.set(m.mark.at, m);
  }
  return by;
}

/** The sum of a set of tokens, whatever their order; "" of none. */
export function sumOf(tokens: Iterable<string>): string {
  let n = 0, a = 0, b = 0;
  for (const t of tokens) {
    let x = 0x811c9dc5, y = 0x9747b28c;
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      x = Math.imul(x ^ c, 0x01000193);
      y = Math.imul(y ^ c, 0x5bd1e995);
      y ^= y >>> 13;
    }
    n++;
    a = (a + (x ^ (x >>> 15))) >>> 0;
    b = (b + (y ^ (y >>> 15))) >>> 0;
  }
  return n ? [n, a, b].map((x) => x.toString(36)).join(".") : "";
}
