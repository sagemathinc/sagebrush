// A text as its words, or a code's lines, and which of them are still there in the text someone made of it: how two changes of
// one text are told apart where they aren't lines apart (shared-text.ts), and no word is ever put together of two.

/** A text's pieces, all of it: its words, the spaces between them, each line's end; code's: its lines. */
export const pieces = (field: string, t: string): string[] => t.match(field === "code" ? /\n|[^\n]+/g : /\n|[^\S\n]+|\S+/g) ?? [];
/** Whether a piece is more than the space between two words. */
export const solid = (p: string) => p === "\n" || /\S/.test(p);
/** …and a word (a line of code). */
export const word = (p: string) => /\S/.test(p);
const weight = (p: string) => (p === "\n" ? 2 : /\S/.test(p) ? 4 : 1);

/** Where each piece of `a` is in `b`, that is `a` changed; -1: not there. */
export function align(a: string[], b: string[]): number[] {
  const at = new Array<number>(a.length).fill(-1);
  let p = 0, s = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) at[p] = p++;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) { s++; at[a.length - s] = b.length - s; }
  const n = a.length - s - p, m = b.length - s - p;
  if (!n || !m || n * m > 1_000_000) return at;
  const best = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = a[p + i] === b[p + j] ? best[i + 1][j + 1] + weight(a[p + i]) : Math.max(best[i + 1][j], best[i][j + 1]);
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[p + i] === b[p + j]) at[p + i++] = p + j++;
    else if (best[i][j + 1] >= best[i + 1][j]) j++;
    else i++;
  }
  return at;
}
/** …and where that is beyond doubt: a line whose words are together only once in both; between those, a word that may as well be another like it
 * isn't there. */
export function surely(a: string[], b: string[]): number[] {
  const at = new Array<number>(a.length).fill(-1), A = lines(a), B = lines(b);
  let same = [...A].flatMap(([l, i]) => { const j = B.get(l), n = lineAt(a, i).length; return j !== undefined && once(a, a.slice(i, i + n)) && once(b, a.slice(i, i + n)) ? [{ i, j, n }] : []; });
  if (same.some((x, k) => k > 0 && x.j < same[k - 1].j)) same = [];
  let i = 0, j = 0;
  for (const x of [...same, { i: a.length, j: b.length, n: 0 }]) {
    const p = a.slice(i, x.i), q = b.slice(j, x.j), back = align([...p].reverse(), [...q].reverse());
    align(p, q).forEach((k, m) => { if (k >= 0 && !(word(p[m]) && back[p.length - 1 - m] !== q.length - 1 - k)) at[i + m] = j + k; });
    for (let k = 0; k < x.n; k++) at[x.i + k] = x.j + k;
    i = x.i + x.n;
    j = x.j + x.n;
  }
  return at;
}
const lineAt = (t: string[], i: number) => { const e = t.indexOf("\n", i); return t.slice(i, e < 0 ? t.length : e); };
/** The lines with something in them, each with where it begins. */
function lines(t: string[]): Map<string, number> {
  const at = new Map<string, number>();
  for (let i = 0; i < t.length; i++) {
    const l = lineAt(t, i);
    if (l.some(word)) at.set(l.join(""), i);
    i += l.length;
  }
  return at;
}
/** Whether `some` is in `t` at one place alone. */
const once = (t: string[], some: string[]) => { let n = 0; for (let i = 0; i + some.length <= t.length && n < 2; i++) if (some.every((p, k) => t[i + k] === p)) n++; return n === 1; };
/** Two who both only added lines to a code: all of it, `a`'s first where they added at one place; null: one changed more. */
export function addedLines(was: string, a: string, b: string): string | null {
  const [W, A, B] = [was, a, b].map((t) => pieces("code", t + "\n")), x = align(W, A), y = align(W, B);
  if (!was || [...x, ...y].includes(-1)) return null;
  let out = "", i = 0, j = 0;
  for (let k = 0; k < W.length; k++) {
    out += A.slice(i, x[k]).join("") + B.slice(j, y[k]).join("") + W[k];
    i = x[k] + 1;
    j = y[k] + 1;
  }
  return (out + A.slice(i).join("") + B.slice(j).join("")).replace(/\n$/, "");
}
