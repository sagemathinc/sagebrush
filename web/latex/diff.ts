// What changed between two renders of a document, as lists of chunks (the worker's reply, worker.ts), and what a chunk out
// of sight is shown as till it's drawn (editor.ts). Pure: test-latex-diff.mjs.

/** One change: at `from` in the old list, `drop` chunks go, and the new list's `n` from `at` on come. */
export type Change = { from: number; drop: number; at: number; n: number };

/** The changes from `a` to `b`, in order, in the old list's numbers: what they leave out is the same in both. Chunks that are
 *  in each list once are matched first (the longest run of them in the same order), then what is equal beside a match; so a
 *  number changed in chunks all over the document costs those chunks, and a chunk repeated many times is at worst sent again. */
export function changes(a: string[], b: string[]): Change[] {
  let p = 0, ea = a.length, eb = b.length;
  while (p < ea && p < eb && a[p] === b[p]) p++;
  while (ea > p && eb > p && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  // (where each is in the other's middle: -1 for one there more than once)
  const once = (l: string[], end: number) => { const m = new Map<string, number>(); for (let i = p; i < end; i++) m.set(l[i], m.has(l[i]) ? -1 : i); return m; };
  const ia = once(a, ea), ib = once(b, eb);
  // the longest increasing run of the pairs (patience): tails[k] the pair a run of k + 1 ends in, `back` the one before
  const js: number[] = [], is: number[] = [], back: number[] = [], tails: number[] = [];
  for (let j = p; j < eb; j++) {
    const i = ib.get(b[j]) === j ? ia.get(b[j]) ?? -1 : -1;
    if (i < 0) continue;
    let lo = 0, hi = tails.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (is[tails[m]] < i) lo = m + 1; else hi = m; }
    const me = js.length;
    js.push(j); is.push(i); back.push(lo ? tails[lo - 1] : -1); tails[lo] = me;
  }
  const run: [number, number][] = [];
  for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = back[k]) run.push([is[k], js[k]]);
  run.reverse(); run.push([ea, eb]);
  const out: Change[] = [];
  let i = p, j = p;
  for (const [mi, mj] of run) {
    // (what is equal right after the last match, and right before this one)
    while (i < mi && j < mj && a[i] === b[j]) { i++; j++; }
    let x = mi, y = mj;
    while (x > i && y > j && a[x - 1] === b[y - 1]) { x--; y--; }
    if (x > i || y > j) out.push({ from: i, drop: x - i, at: j, n: y - j });
    i = mi; j = mj;
    if (mi < ea) { i++; j++; }
  }
  return out;
}

/** `list` with `changes` made: `make` the new ones. */
export function applyChanges<T, U>(list: T[], cs: { from: number; drop: number; add: U[] }[], make: (u: U) => T): T[] {
  const out: T[] = [];
  let i = 0;
  for (const c of cs) { while (i < c.from) out.push(list[i++]); for (const u of c.add) out.push(make(u)); i += c.drop; }
  while (i < list.length) out.push(list[i++]);
  return out;
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: "\u00a0" };
/** A chunk's words, for the page to hold in its place till it's drawn (found by the browser's own find, read by a screen
 *  reader), and about how many pixels high it will be, at the page's usual width. */
export function asWords(html: string): { t: string; px: number } {
  // (a formula set apart, a picture, a row of a table: each its own height)
  const count = (re: RegExp) => (html.match(re) ?? []).length;
  const maths = count(/class="dmath/g), rows = count(/<tr[ >]/g), pics = count(/<(?:img|svg)[ >]/g) - count(/class="hide-tail/g), heads = count(/<h[1-4][ >]/g);
  const t = html.replace(/<math[\s>][^]*?<\/math>|<svg[\s>][^]*?<\/svg>/g, "").replace(/<\/(?:div|p|li|tr|h\d)>/g, " ").replace(/<[^>]*>/g, "")
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, n) => (d || x ? String.fromCodePoint(Math.min(0x10ffff, d ? +d : parseInt(x, 16))) : ENTITY[n] ?? m)).replace(/\s+/g, " ").trim();
  return { t, px: Math.max(24, Math.round(Math.ceil(t.length / 90) * 27 + maths * 45 + rows * 12 + Math.max(0, pics) * 60 + heads * 40)) };
}
