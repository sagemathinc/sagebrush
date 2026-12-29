// A text changed on two sides since both had it alike: the two put together by its lines, or null where that isn't plain.
//
// Where a change stands isn't always known from the texts: of eight equal lines one gone could be any of them. So a change
// counts with every place it can have: all that differs in any of the shortest ways from the common text to that side's (an
// edit graph's shortest paths, by lines put in and taken out). Where a place of one side's and a place of the other's touch
// or overlap, it is null; the same change on both sides too, for it may have been meant twice. Elsewhere at least one line
// both sides left as it was stands between them, and which of the shortest ways is taken makes no difference.
// Pure: no page, no store.

/** Not put together by lines: they can be other data then than either side meant. */
export const isJson = (t: string) => { try { JSON.parse(t.replace(/^\ufeff/, "")); return true; } catch { return false; } };

/** The largest table kept while two texts are compared (its bytes are twice this): beyond it, null. */
const CELLS = 2 ** 24;
const FAR = 0xffff;

type Side = {
  /** the places between lines, 0 (before the first) to the count: 1 where a change of this side's may be, or end */
  at: Uint8Array;
  /** one of the shortest ways: the lines taken out, and those put in at each place */
  out: Uint8Array;
  put: Map<number, string[]>;
};

/** `x` against the common lines `b`; null: too much of it is different. `first`: how far off the shortest way there can be it may lead, at the first try. */
function side(b: string[], x: string[], first: number): Side | null {
  const n = b.length, m = x.length, ids = new Map<string, number>();
  const num = (l: string[]) => Int32Array.from(l, (s) => { let i = ids.get(s); if (i === undefined) ids.set(s, (i = ids.size)); return i; });
  const B = num(b), X = num(x);
  // (dist(i, j): the fewest lines out and in from the first i of b to the first j of x, for |j - i| up to `band`: right wherever
  //  it is no more than `band`, for a way that leaves the band has more)
  const far = Math.min(n + m, FAR - 1); // (the longest way the table can tell)
  if (Math.abs(n - m) > far) return null;
  for (let band = Math.abs(n - m) + first; ; band = band * 4 + 1) {
    band = Math.min(band, far); // (never less than |n - m|: the last cell is in it)
    const wide = 2 * band + 1;
    if ((n + 1) * wide > CELLS) return null;
    const to = new Uint16Array((n + 1) * wide).fill(FAR);
    for (let i = 0; i <= n; i++) {
      const row = i * wide + band - i; // (row + j: the cell of i, j)
      for (let j = Math.max(0, i - band); j <= Math.min(m, i + band); j++) {
        let v = i === 0 && j === 0 ? 0 : FAR;
        if (i > 0 && j > 0 && B[i - 1] === X[j - 1]) v = to[row - wide + j]; // (row of i - 1 is row - wide + 1; its j - 1)
        if (i > 0 && j < i + band) v = Math.min(v, to[row - wide + 1 + j] + 1);
        if (j > 0 && j > i - band) v = Math.min(v, to[row + j - 1] + 1);
        to[row + j] = Math.min(v, FAR);
      }
    }
    const all = to[n * wide + band - n + m];
    if (all > band) {
      if (band >= far) return null;
      continue;
    }
    // (from the end back, a row at a time: a step is on a shortest way when what leads to it, itself and what is left add up)
    const at = new Uint8Array(n + 1), out = new Uint8Array(n), put = new Map<number, string[]>();
    let next = new Uint16Array(wide + 2).fill(FAR), left = new Uint16Array(wide + 2).fill(FAR); // (left[j - i + band + 1])
    const loose = (i: number) => { at[i] = at[i + 1] = 1; };
    for (let i = n; i >= 0; i--) {
      const row = i * wide + band - i, off = band + 1 - i;
      left.fill(FAR);
      let pairs = 0;
      for (let j = Math.min(m, i + band); j >= Math.max(0, i - band); j--) {
        const here = to[row + j];
        const same = i < n && j < m && B[i] === X[j] ? next[j + off] : FAR; // (i + 1, j + 1)
        const gone = i < n ? next[j + off - 1] + 1 : FAR, more = j < m ? left[j + off + 1] + 1 : FAR;
        left[j + off] = i === n && j === m ? 0 : Math.min(same, gone, more, FAR);
        if (same < FAR && here + same === all) pairs++;
        if (gone < FAR && here + gone === all) loose(i);
        if (more < FAR && here + more === all) at[i] = 1;
      }
      if (pairs > 1) loose(i);
      [next, left] = [left, next];
    }
    for (let i = n, j = m; i > 0 || j > 0; ) {
      const row = i * wide + band - i, here = to[row + j];
      if (i > 0 && j > 0 && B[i - 1] === X[j - 1] && to[row - wide + j] === here) { i--; j--; }
      else if (i > 0 && j < i + band && to[row - wide + 1 + j] + 1 === here) out[--i] = 1;
      else { const l = put.get(i); if (l) l.unshift(x[--j]); else put.set(i, [x[--j]]); }
    }
    return { at, out, put };
  }
}

const linesOf = (t: string) => t.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** (`first`, for tests: the same is found whatever it is) */
export function mergeLines(base: string, mine: string, theirs: string, first = 32): string | null {
  const b = linesOf(base), m = side(b, linesOf(mine), first), t = m && side(b, linesOf(theirs), first);
  if (!m || !t) return null;
  for (let i = 0; i <= b.length; i++) if (m.at[i] && t.at[i]) return null;
  const r: string[] = [];
  for (let i = 0; i <= b.length; i++) {
    r.push(...(m.put.get(i) ?? []), ...(t.put.get(i) ?? []));
    if (i < b.length && !m.out[i] && !t.out[i]) r.push(b[i]);
  }
  return r.join("");
}
