// What a new version of a script or a prompt changes, line by line, against the one the person approved (activity/view.ts).
import { reviewLineDiff } from "../../workspace/review/line-diff";

export type Line = { op: " " | "-" | "+"; line: string };
/** How far a long text's shortest comparison is looked for: at most so many changed lines, and so many comparisons. */
const LONG = { maxD: 1500, budget: 20_000_000 };
/** Lines of a and b as one list (kept, removed, added), by their longest common subsequence. Two long texts that differ in
 *  very many lines (`most`, `long`: from where): in parts, between the lines that each of them has just once; the parts
 *  that have no such line, all of a's removed and all of b's added. */
export function lineDiff(a: string, b: string, most = 4_000_000, long = LONG): Line[] {
  const out: Line[] = [], put = (op: Line["op"], l: string[]) => { for (const line of l) out.push({ op, line }); };
  const part = (A: string[], B: string[]) => {
    let s = 0, e = 0;
    while (s < A.length && s < B.length && A[s] === B[s]) s++;
    while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
    put(" ", A.slice(0, s));
    middle(A.slice(s, A.length - e), B.slice(s, B.length - e));
    put(" ", A.slice(A.length - e));
  };
  function middle(x: string[], y: string[]) {
    const n = x.length, m = y.length, W = m + 1;
    let i = 0, j = 0;
    if (!n || !m) { put("-", x); put("+", y); return; }
    if (n * m <= most) {
      const L = new Uint32Array((n + 1) * W);
      for (let p = n - 1; p >= 0; p--) for (let q = m - 1; q >= 0; q--) L[p * W + q] = x[p] === y[q] ? L[(p + 1) * W + q + 1] + 1 : Math.max(L[(p + 1) * W + q], L[p * W + q + 1]);
      while (i < n && j < m) if (x[i] === y[j]) { put(" ", [x[i++]]); j++; } else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) put("-", [x[i++]]); else put("+", [y[j++]]);
      put("-", x.slice(i)); put("+", y.slice(j));
      return;
    }
    // (each line with its end, the last one too: the same lines as here)
    const d = reviewLineDiff(`${x.join("\n")}\n`, `${y.join("\n")}\n`, long);
    if (d.ok) { for (const g of d.segs) put(g.t === "=" ? " " : g.t, g.t === "+" ? y.slice(g.b, g.b + g.n) : x.slice(g.a, g.a + g.n)); return; }
    const pairs = once(x, y);
    for (const [p, q] of pairs) { part(x.slice(i, p), y.slice(j, q)); put(" ", [x[p]]); i = p + 1; j = q + 1; }
    if (pairs.length) part(x.slice(i), y.slice(j)); else { put("-", x); put("+", y); }
  }
  part(a.split("\n"), b.split("\n"));
  return out;
}
/** The lines that x and y each have just once, where they are in both: the most of them that come in the same order. */
function once(x: string[], y: string[]): [number, number][] {
  const at = (l: string[]) => { const m = new Map<string, number>(); l.forEach((s, k) => m.set(s, m.has(s) ? -1 : k)); return m; };
  const inY = at(y), all = [...at(x)].flatMap(([s, p]): [number, number][] => { const q = inY.get(s) ?? -1; return p >= 0 && q >= 0 ? [[p, q]] : []; }).sort((a, b) => a[0] - b[0]);
  // (the longest run of growing places in y: `ends[k]` is the pair that ends one of k + 1 at the lowest place)
  const ends: number[] = [], before: number[] = [];
  all.forEach(([, q], k) => {
    let lo = 0, hi = ends.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (all[ends[mid]][1] < q) lo = mid + 1; else hi = mid; }
    before[k] = lo ? ends[lo - 1] : -1; ends[lo] = k;
  });
  const out: [number, number][] = [];
  for (let k = ends.at(-1) ?? -1; k >= 0; k = before[k]) out.unshift(all[k]);
  return out;
}
/** The lines to show: those that changed, with `near` lines around them; the others counted. */
export function folded(l: Line[], near = 3): (Line | { same: number })[] {
  const show = new Uint8Array(l.length), out: (Line | { same: number })[] = [];
  l.forEach((x, k) => { if (x.op !== " ") show.fill(1, Math.max(0, k - near), k + near + 1); });
  for (let k = 0; k < l.length; k++) {
    if (show[k]) { out.push(l[k]); continue; }
    const from = k;
    while (k + 1 < l.length && !show[k + 1]) k++;
    out.push({ same: k + 1 - from });
  }
  return out;
}
