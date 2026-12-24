// Where a place in a text is once the text was changed elsewhere (web/latex/posmap.ts has the maps): the caret, or a
// selection, of a person writing in it. The change is found by lines, then line by line in those that changed by names,
// spaces and signs, then by letters in what is left; so what the person was at is found though the line around it changed too.
//   - In a word, or at its edge, the caret stays with that word, wherever in its line it is now, if only one it can be.
//   - Else it stays after what it follows, before anything put in there.
//   - At the start of a line (or in the space before its first word) it goes with its line, below lines put in above it.
//   - A selection is kept only where all that changed is on one side of it, or all of it strictly inside it, by what the two
//     texts begin and end with alike (kept, below): nothing is looked for. Anything else: nothing is selected, the caret
//     where its end is. So typing never takes away what wasn't selected.
import { type Change, lineDiff, mapPos, singleEdit } from "../latex/posmap";

export interface Places {
  /** where a caret at `k` is */
  at(k: number): number;
  /** where a selection from `s` to `e` is */
  range(s: number, e: number): [number, number];
  /** where the place `k` between lines is (a block's start or end), whatever words went elsewhere */
  near(k: number): number;
}
type Edit = Change & { text: string };

const partsOf = (t: string) => t.match(/[\p{L}\p{N}\p{M}_]+|[^]/gu) ?? [];
const linesOf = (t: string) => t.match(/[^\n]*\n|[^\n]+$/g) ?? [];

const WORD = /[\p{L}\p{N}_]/u;
/** What a part found again is worth: a name its letters, a sign or a space next to nothing. */
const worth = (x: string) => (WORD.test(x) ? x.length + 1 : x.trim() ? 0.1 : 0.01);

/** The changes that make `a` into `b` (some lines of each, at `from`), name by name: those that leave the most of its
 *  names, however many signs and spaces that takes. */
function edits(a: string, b: string, from: number): Edit[] {
  const A = partsOf(a), B = partsOf(b);
  let p = 0, z = 0;
  while (p < A.length && p < B.length && A[p] === B[p]) p++;
  while (z < A.length - p && z < B.length - p && A[A.length - 1 - z] === B[B.length - 1 - z]) z++;
  const n = A.length - p - z, m = B.length - p - z;
  // (too much to compare: only what both begin and end with)
  const best = n * m <= 4e6 ? Array.from({ length: n + 1 }, () => new Float64Array(m + 1)) : null;
  if (best) for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = A[p + i] === B[p + j] ? worth(A[p + i]) + best[i + 1][j + 1] : Math.max(best[i + 1][j], best[i][j + 1]);
  const out: Edit[] = [];
  let k = from, gone = "", put = "";
  for (let i = 0; i < p; i++) k += A[i].length;
  const flush = () => {
    if (gone || put) for (const e of within(gone, put)) out.push({ from: k - gone.length + e.from, to: k - gone.length + e.to, insert: e.insert, text: put.slice(e.from, e.from + e.insert) });
    gone = put = "";
  };
  for (let i = 0, j = 0; i < n || j < m; ) {
    if (best && i < n && j < m && A[p + i] === B[p + j]) { flush(); k += A[p + i].length; i++; j++; }
    else if (j < m && (i === n || !best || best[i][j + 1] >= best[i + 1][j])) put += B[p + j++];
    else { gone += A[p + i]; k += A[p + i++].length; }
  }
  flush();
  return out;
}
/** …and letter by letter in one name that's mostly there still; anything else is replaced whole. */
function within(a: string, b: string): Change[] {
  const es = singleEdit(a, b), e = es[0];
  return !a || (e && partsOf(a).length === 1 && WORD.test(a) && 2 * (a.length - (e.to - e.from)) >= a.length) ? es : [{ from: 0, to: a.length, insert: b.length }];
}

/** How much of `a` these leave: the letters of its names; `signs`: and its signs, for a little. */
function left(a: string, from: number, es: Edit[], signs = false): number {
  let n = 0, at = 0;
  const add = (t: string) => { for (const x of partsOf(t)) n += WORD.test(x) ? x.length : signs && x.trim() ? 0.1 : signs ? 0.01 : 0; };
  for (const e of es) { add(a.slice(at, e.from - from)); at = e.to - from; }
  add(a.slice(at));
  return n;
}

/** The same line by line: each line of `a` as the line of `b` most like it, in order, the others put in or taken out
 *  whole. So a place is found in its own line, whatever the lines around it say too. Null: too much to compare. */
function pairs(a: string, b: string, from: number): { edits: Edit[]; lines: Part[] } | null {
  const A = linesOf(a), B = linesOf(b), n = A.length, m = B.length;
  if (n * m > 1 && a.length * b.length > 4e6) return null;
  // (the words of both in another order too, for nearly as much)
  const sorted = (x: string) => wordsIn(x, 0, x.length).map((q) => q.w).sort(), wa = A.map(sorted), wb = B.map(sorted);
  const both = (x: string[], y: string[]) => { let c = 0; for (let i = 0, j = 0; i < x.length && j < y.length; ) if (x[i] === y[j]) { c += x[i++].length; j++; } else if (x[i] < y[j]) i++; else j++; return c; };
  const same = n * m === 1 ? null : A.map((x, i) => B.map((y, j) => { const es = edits(x, y, 0), c = both(wa[i], wb[j]); return left(x, 0, es, true) + (c ? 0.9 * (c - left(x, 0, es)) : 0); }));
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const like = (i: number, j: number) => (same ? same[i][j] : 1);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], like(i, j) + best[i + 1][j + 1]);
  const out: Edit[] = [], its: Part[] = [];
  let k = from, gone = 0, put = "", to = 0;
  const flush = () => { if (gone || put) out.push({ from: k - gone, to: k, insert: put.length, text: put }); gone = 0; put = ""; };
  for (let i = 0, j = 0; i < n || j < m; ) {
    if (i < n && j < m && like(i, j) > 0.05 && best[i][j] === like(i, j) + best[i + 1][j + 1]) { flush(); out.push(...edits(A[i], B[j], k)); its.push({ from: k, to: k + A[i].length, at: to, end: to + B[j].length }); k += A[i++].length; to += B[j++].length; }
    else if (j < m && (i === n || best[i][j] === best[i][j + 1])) { to += B[j].length; put += B[j++]; }
    else { gone += A[i].length; k += A[i++].length; }
  }
  flush();
  return { edits: out, lines: its };
}

/** A part of the text from `from` to `to`, and where it is now: from `at` to `end`. */
type Part = { from: number; to: number; at: number; end: number };
/** A word at `k`, and where it is now (null: nowhere, or it can't be told). */
type Word = { k: number; w: string; now: number | null };
const wordsIn = (t: string, from: number, to: number): Word[] => [...t.slice(from, to).matchAll(/[\p{L}\p{N}\p{M}_]+/gu)].map((m) => ({ k: from + m.index, w: m[0], now: null }));

/** The words in the parts of `A` that changed (`hunks`), each where it is in `B`: where `cs` leave it whole; else, in the
 *  line that became its own (`lines`), where there's one such word that wasn't there, and only one of it gone. A word of
 *  no line that's there still: in the whole part, by the same rule. */
function wordsNow(A: string, B: string, hunks: Part[], lines: Part[], cs: Edit[], by = 0): Word[] {
  const words: Word[] = [], free = new Set<number>();
  let i = 0;
  for (const h of hunks) {
    const was = wordsIn(A, h.from, h.to), now = new Map(wordsIn(B, h.at, h.end).map((x) => [x.k, x.w]));
    for (const x of was) {
      while (i < cs.length && cs[i].to <= x.k) { by += cs[i].insert - (cs[i].to - cs[i].from); i++; }
      if ((i === cs.length || cs[i].from >= x.k + x.w.length) && now.get(x.k + by) === x.w) { x.now = x.k + by; now.delete(x.now); }
    }
    const match = (old: Word[], k0: number, k1: number) => {
      const gone = new Map<string, Word | null>(), put = new Map<string, number | null>();
      for (const x of old) if (x.now === null) gone.set(x.w, gone.has(x.w) ? null : x);
      if (!gone.size) return;
      for (const [k, w] of now) if (k >= k0 && k < k1) put.set(w, put.has(w) ? null : k);
      for (const [w, x] of gone) { const k = put.get(w); if (x && k !== undefined && k !== null) { x.now = k; now.delete(k); } }
    };
    const inLines = new Set<Word>();
    let j = 0;
    for (const l of lines) {
      if (l.from < h.from || l.from >= h.to) continue;
      const its: Word[] = [];
      for (; j < was.length && was[j].k < l.to; j++) if (was[j].k >= l.from) its.push(was[j]);
      match(its, l.at, l.end);
      // (a line with no word of the old one isn't that one)
      if (its.some((x) => x.now !== null)) for (const x of its) inLines.add(x);
    }
    match(was.filter((x) => !inLines.has(x)), h.at, h.end);
    words.push(...was);
    for (const k of now.keys()) free.add(k);
  }
  // (a whole line that went elsewhere: the one like it, none of its words another's)
  const alone = (text: string, parts: [number, number][], its: number[]) => {
    const all = new Map<string, number | null>();
    let j = 0;
    for (const [from, to] of parts) {
      let k = from;
      for (const l of linesOf(text.slice(from, to))) {
        let n = 0;
        while (j < its.length && its[j] < k) j++;
        while (j < its.length && its[j] < k + l.length) { j++; n++; }
        const line = l.trim();
        if (n && n === wordsIn(l, 0, l.length).length) all.set(line, all.has(line) ? null : k + l.indexOf(line));
        k += l.length;
      }
    }
    return all;
  };
  const gone = words.filter((x) => x.now === null);
  if (gone.length && free.size) {
    const put = alone(B, hunks.map((h) => [h.at, h.end]), [...free].sort((x, y) => x - y));
    for (const [line, k] of alone(A, hunks.map((h) => [h.from, h.to]), gone.map((x) => x.k))) {
      const now = put.get(line);
      if (k === null || now === null || now === undefined) continue;
      for (const x of gone) if (x.k >= k && x.k < k + line.length) { x.now = now + x.k - k; free.delete(x.now); }
    }
  }
  return words;
}

const newlines = (t: string) => t.split("\n").length - 1;

export function placesIn(a: string, b: string): Places {
  // (each text with a last line's end, so that a line added after the last one isn't a change of that one)
  const A = a + "\n", B = b + "\n", lines = lineDiff(A, B, 1000), cs: Edit[] = [], hunks: { from: number; to: number; now: string }[] = [];
  // (lines that stayed, but with no word in them, blank ones say, keep nothing apart: what was above one may be below it)
  lines.changes.forEach((c, i) => {
    const h = hunks.at(-1), between = h && A.slice(h.to, c.from);
    if (h && !WORD.test(between!)) { h.now += between + lines.inserted[i]; h.to = c.to; } else hunks.push({ from: c.from, to: c.to, now: lines.inserted[i] });
  });
  const parts: Part[] = [], ownLines: Part[] = [];
  let by = 0;
  hunks.forEach((c) => {
    const was = A.slice(c.from, c.to), now = c.now, h = { from: c.from, to: c.to, at: c.from + by, end: c.from + by + now.length };
    parts.push(h);
    by += now.length - was.length;
    if (!was || !now) { cs.push({ from: c.from, to: c.to, insert: now.length, text: now }); return; }
    // (by line, unless more of the text is found again across them: lines broken in other places)
    const byLine = pairs(was, now, c.from), across = edits(was, now, c.from), its = (byLine?.lines ?? []).map((l) => ({ ...l, at: h.at + l.at, end: h.at + l.end }));
    if (byLine && wordsNow(A, B, [h], its, byLine.edits, h.at - h.from).reduce((n, x) => n + (x.now === null ? 0 : x.w.length), 0) >= left(was, c.from, across)) { cs.push(...byLine.edits); ownLines.push(...its); } else cs.push(...across);
  });
  const words = wordsNow(A, B, parts, ownLines, cs);
  /** the word at `k` that changed lines have: the one it's in or at the end of, else the one that starts there */
  const wordAt = (k: number): Word | undefined => {
    let lo = 0, hi = words.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (words[m].k + words[m].w.length < k) lo = m + 1; else hi = m; }
    return words[lo] && words[lo].k <= k ? words[lo] : undefined;
  };
  const end = (k: number) => Math.min(b.length, k);
  /** a place at its line's start, where lines were put in above that line: in it, else null */
  const inLine = (k: number): number | null => {
    const i = cs.findIndex((c) => c.from === k);
    if (i < 0) return null;
    const c = cs[i], line = k ? A.lastIndexOf("\n", k - 1) + 1 : 0, more = newlines(c.text) - newlines(A.slice(c.from, c.to));
    if (/[^ \t]/.test(A.slice(line, k)) || more <= 0) return null;
    let p = 0;
    for (let n = more; n > 0; n--) p = c.text.indexOf("\n", p) + 1;
    for (let n = k - line; n > 0 && /[ \t]/.test(c.text[p] ?? ""); n--) p++;
    return mapPos(k, cs.slice(0, i), 1) + p;
  };
  const near = (k: number) => end(inLine(k) ?? mapPos(k, cs, -1));
  const at = (k: number) => { const x = wordAt(k); return x && x.now !== null ? x.now + k - x.k : near(k); };
  return {
    at,
    near,
    range(s, e) {
      const z = at(e);
      return s === e ? [z, z] : kept(a, b, s, e) ?? [z, z];
    },
  };
}

/** Where the selection from `s` to `e` of `a` is in `b`, if that's certain; else null. What both texts begin with, and end
 *  with, is as it was, the rest changed, as one part. They're counted in whole words, and in whole lines where more than one
 *  line changed: "x" isn't the beginning of "x_fit", nor "import" the same one with its line below another. */
function kept(a: string, b: string, s: number, e: number): [number, number] | null {
  if (a === b) return [s, e];
  const A = a.length, B = b.length, m = Math.min(A, B), word = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}\p{M}\p{Cs}_]/u.test(c), end = (c: string | undefined) => c === undefined || c === "\n";
  const start = (max: number) => { let p = 0; while (p < max && a[p] === b[p]) p++; return p; };
  const tail = (max: number) => { let z = 0; while (z < max && a[A - 1 - z] === b[B - 1 - z]) z++; return z; };
  const p0 = start(m), z0 = tail(m - p0), lines = a.slice(p0, A - z0).includes("\n") || b.slice(p0, B - z0).includes("\n");
  // (a line with its end; the last one may have none)
  const cutStart = (p: number) => {
    if (lines) return (p === A || p === B) && end(a[p]) && end(b[p]) ? p : p && a.lastIndexOf("\n", p - 1) + 1;
    if (word(a[p]) || word(b[p])) while (p && word(a[p - 1])) p--;
    return p;
  };
  const cutTail = (z: number) => {
    const i = A - z, j = B - z;
    if (lines) { if (end(a[i - 1]) && end(b[j - 1])) return z; const k = a.indexOf("\n", i); return k < 0 ? 0 : A - k - 1; }
    if (word(a[i - 1]) || word(b[j - 1])) while (z && word(a[A - z])) z--;
    return z;
  };
  const is = (p: number, z: number): [number, number] | null => (e <= p ? [s, e] : s >= A - z ? [s + B - A, e + B - A] : s < p && A - z < e ? [s, e + B - A] : null);
  // (what was put in beside the same could be either of the two: kept only if both say so)
  const p1 = cutStart(p0), z2 = cutTail(tail(m)), x = is(p1, cutTail(tail(m - p1))), y = is(cutStart(start(m - z2)), z2);
  return x && y && x[0] === y[0] && x[1] === y[1] ? x : null;
}

/** The blank lines a text begins with, and what follows its last line that isn't blank. */
export const headOf = (t: string) => { let k = 0; for (let i = 0; i < t.length && " \t\n".includes(t[i]); i++) if (t[i] === "\n") k = i + 1; return t.slice(0, k); };
export const tailOf = (t: string) => { let i = t.length; while (i && " \t\n".includes(t[i - 1])) i--; const j = t.indexOf("\n", i); return j < 0 ? "" : t.slice(j); };
