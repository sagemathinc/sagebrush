// The Files tree's order (Dec 19 2026, folders of 100,000 entries): folders first, then names, case aside (A-Z as a-z),
// digit runs compared as numbers (leading zeros aside), punctuation before digits before letters; names equal so are
// ordered by their code units. A host sorts its paged listings with the same function (autohost src/fslist.ts natCmp),
// so its pages and Cloud's listings are in one order; Intl.Collator's numeric compare took 0.55 s for 100,000 names,
// this about a tenth of that.
// natCmp is self-contained (no names from outside it): the cloud core's worker (cloud-core-wasm.ts) runs its source.

export function natCmp(a: string, b: string): number {
  const n = a.length, m = b.length;
  let i = 0, j = 0;
  while (i < n && j < m) {
    let x = a.charCodeAt(i), y = b.charCodeAt(j);
    if (x >= 48 && x <= 57 && y >= 48 && y <= 57) {
      while (i < n && a.charCodeAt(i) === 48) i++;
      while (j < m && b.charCodeAt(j) === 48) j++;
      const si = i, sj = j;
      while (i < n && a.charCodeAt(i) >= 48 && a.charCodeAt(i) <= 57) i++;
      while (j < m && b.charCodeAt(j) >= 48 && b.charCodeAt(j) <= 57) j++;
      if (i - si !== j - sj) return i - si - (j - sj);
      for (let t = 0; t < i - si; t++) { const d = a.charCodeAt(si + t) - b.charCodeAt(sj + t); if (d) return d; }
      continue;
    }
    if (x >= 65 && x <= 90) x += 32; else if (x < 128 && !(x >= 48 && x <= 57) && !(x >= 97 && x <= 122)) x -= 128;
    if (y >= 65 && y <= 90) y += 32; else if (y < 128 && !(y >= 48 && y <= 57) && !(y >= 97 && y <= 122)) y -= 128;
    if (x !== y) return x - y;
    i++; j++;
  }
  if (n - i !== m - j) return n - i - (m - j);
  return a < b ? -1 : a > b ? 1 : 0;
}

type Named = { name: string; kind: string; target?: string };
/** A folder, or a link to one (a host says a link's target's kind), as a host's listing puts it with the folders. */
const isDir = (e: Named) => e.kind === "dir" || (e.kind === "link" && e.target === "dir");
/** The tree's order of two entries: folders first, then natCmp. */
export const byTree = (a: Named, b: Named) => Number(isDir(b)) - Number(isDir(a)) || natCmp(a.name, b.name);

/** Sorted in the tree's order (in place): checked first, in one pass, so a listing already in it (a host's, or Cloud's
 *  sorted in the core's worker) costs no sort on this thread. */
export function sortTree<T extends Named>(es: T[]): T[] {
  for (let i = 1; i < es.length; i++) if (byTree(es[i - 1], es[i]) > 0) return es.sort(byTree);
  return es;
}
