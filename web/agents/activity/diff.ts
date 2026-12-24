// What a new version of a script or a prompt changes, line by line, against the one the person approved (activity/view.ts).
export type Line = { op: " " | "-" | "+"; line: string };
/** Lines of a and b as one list (kept, removed, added), by their longest common subsequence; two long texts with little
 *  in common, all of a's own lines removed and all of b's added. */
export function lineDiff(a: string, b: string, most = 4_000_000): Line[] {
  const A = a.split("\n"), B = b.split("\n");
  let s = 0, e = 0;
  while (s < A.length && s < B.length && A[s] === B[s]) s++;
  while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
  const x = A.slice(s, A.length - e), y = B.slice(s, B.length - e), n = x.length, m = y.length, W = m + 1, out: Line[] = [];
  const keep = (l: string[]) => { for (const line of l) out.push({ op: " ", line }); };
  keep(A.slice(0, s));
  let i = 0, j = 0;
  if (n * m <= most) {
    const L = new Uint32Array((n + 1) * W);
    for (let p = n - 1; p >= 0; p--) for (let q = m - 1; q >= 0; q--) L[p * W + q] = x[p] === y[q] ? L[(p + 1) * W + q + 1] + 1 : Math.max(L[(p + 1) * W + q], L[p * W + q + 1]);
    while (i < n && j < m) if (x[i] === y[j]) { out.push({ op: " ", line: x[i++] }); j++; } else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) out.push({ op: "-", line: x[i++] }); else out.push({ op: "+", line: y[j++] });
  }
  while (i < n) out.push({ op: "-", line: x[i++] });
  while (j < m) out.push({ op: "+", line: y[j++] });
  keep(A.slice(A.length - e, A.length));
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
