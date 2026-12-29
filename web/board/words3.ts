// A text as its words, or a code's lines, and which of them are still there in the text someone made of it: how two changes of
// one text are told apart where they aren't lines apart (shared-text.ts), and no word is ever put together of two.

/** A text's pieces, all of it: its words, the spaces between them, each line's end; code's: its lines. */
export const pieces = (field: string, t: string): string[] => t.match(field === "code" ? /\n|[^\n]+/g : /\n|[^\S\n]+|\S+/g) ?? [];
/** Whether a piece is more than the space between two words. */
export const solid = (p: string) => p === "\n" || word(p);
/** …and a word (a line of code). */
export const word = (p: string) => { const c = p.charCodeAt(0); return (c > 32 && c < 127) || /\S/.test(p); };
const weight = (p: string) => (p === "\n" ? 2 : word(p) ? 4 : 1);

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
/** …and where that is beyond doubt: a line whose words are together only once in both; between those, a word that may as well
 * be another like it isn't there. */
export function surely(a: string[], b: string[]): number[] {
  if (a.length === b.length && a.every((p, i) => p === b[i])) return a.map((_, i) => i);
  const at = new Array<number>(a.length).fill(-1), B = new Map(linesIn(b).map(([i, n]) => [b.slice(i, i + n).join(""), i])), inA = once(a), inB = once(b);
  let same = linesIn(a).flatMap(([i, n]) => { const l = a.slice(i, i + n), j = B.get(l.join("")); return j !== undefined && inA(l) && inB(l) ? [{ i, j, n }] : []; });
  if (same.some((x, k) => k > 0 && x.j < same[k - 1].j)) same = [];
  let i = 0, j = 0;
  for (const x of [...same, { i: a.length, j: b.length, n: 0 }]) {
    const p = a.slice(i, x.i), q = b.slice(j, x.j), back = align([...p].reverse(), [...q].reverse());
    align(p, q).forEach((k, m) => { if (k >= 0 && !(word(p[m]) && back[p.length - 1 - m] !== q.length - 1 - k)) at[i + m] = j + k; });
    for (let k = 0; k < x.n; k++) at[x.i + k] = x.j + k;
    i = x.i + x.n;
    j = x.j + x.n;
  }
  // (a space is where it is next to what it was next to, whatever its length there: one like it elsewhere isn't it)
  const space = (p: string | undefined) => p !== undefined && !solid(p);
  for (let k = 0, last = -1; k < a.length; k++) {
    if (space(a[k])) {
      const l = k > 0 && at[k - 1] >= 0 ? at[k - 1] + 1 : k ? -1 : 0, r = at[k + 1] >= 0 ? at[k + 1] - 1 : -1;
      at[k] = l > last && space(b[l]) ? l : r > last && space(b[r]) ? r : -1;
    }
    if (at[k] >= 0) last = at[k];
  }
  return at;
}
/** The lines with something in them, or what is between two `end`s: where each begins, and how many pieces it is. */
export function linesIn(t: string[], end = "\n"): [at: number, n: number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < t.length; i++) {
    let e = i, some = false;
    while (e < t.length && t[e] !== end) some = word(t[e++]) || some;
    let f = i, l = e;
    if (some && end !== "\n") { while (!word(t[f])) f++; while (!word(t[l - 1])) l--; }
    if (some) out.push([f, l - f]);
    i = e;
  }
  return out;
}
/** Whether some pieces are in `t` together at one place alone. */
function once(t: string[]): (some: string[]) => boolean {
  const at = new Map<string, number[]>();
  t.forEach((p, i) => { const l = at.get(p); if (l) l.push(i); else at.set(p, [i]); });
  return (some) => {
    // (looked for where its rarest piece is)
    let k = 0, n = 0;
    some.forEach((p, i) => { if ((at.get(p)?.length ?? 0) < (at.get(some[k])?.length ?? 0)) k = i; });
    for (const i of at.get(some[k]) ?? []) if (some.every((p, m) => t[i - k + m] === p) && ++n > 1) break;
    return n === 1;
  };
}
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
/** Where the paragraphs `f` to `t` of `P` are in `Q`, that was made of it, or what was made of them; null: not to be told. */
export function placeOf(P: string[], Q: string[], f: number, t: number): [from: number, to: number] | null {
  const to = align(P, Q);
  if (to.slice(f, t).every((k, i) => k >= 0 && k === to[f] + i)) return [to[f], to[f] + t - f];
  let l = f - 1, r = t;
  while (l >= 0 && to[l] < 0) l--;
  while (r < P.length && to[r] < 0) r++;
  const a = l < 0 ? 0 : to[l] + 1, b = r < P.length ? to[r] : Q.length;
  if (l === f - 1 && r === t) return a <= b ? [a, b] : null;
  // (those next to them are others too: as many as there were, each in its place)
  return b - a === r - l - 1 ? [a + f - l - 1, a + t - l - 1] : null;
}
