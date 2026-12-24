// Where a place in a text is once the text was changed elsewhere (web/latex/posmap.ts has the maps): the caret, or a
// selection, of a person writing in it. The change is found by lines, then line by line in those that changed by names,
// spaces and signs, then by letters in what is left; so what the person was at is found though the line around it changed too.
//   - The caret stays after what it follows, before anything put in there.
//   - At the start of a line (or in the space before its first word) it goes with its line, below lines put in above it.
//   - A selection is from its first letter to its last, wherever those are, so it takes in nothing put in or changed at its
//     edges. Either of the two replaced or taken out: nothing is selected, the caret after what's there now.
import { type Change, lineDiff, mapPos, singleEdit } from "../latex/posmap";

export interface Places {
  /** where a caret at `k` is */
  at(k: number): number;
  /** where a selection from `s` to `e` is */
  range(s: number, e: number): [number, number];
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
function pairs(a: string, b: string, from: number): Edit[] | null {
  const A = linesOf(a), B = linesOf(b), n = A.length, m = B.length;
  if (n * m > 1 && a.length * b.length > 4e6) return null;
  const same = n * m === 1 ? null : A.map((x) => B.map((y) => left(x, 0, edits(x, y, 0), true)));
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const like = (i: number, j: number) => (same ? same[i][j] : 1);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], like(i, j) + best[i + 1][j + 1]);
  const out: Edit[] = [];
  let k = from, gone = 0, put = "";
  const flush = () => { if (gone || put) out.push({ from: k - gone, to: k, insert: put.length, text: put }); gone = 0; put = ""; };
  for (let i = 0, j = 0; i < n || j < m; ) {
    if (i < n && j < m && like(i, j) > 0.05 && best[i][j] === like(i, j) + best[i + 1][j + 1]) { flush(); out.push(...edits(A[i], B[j], k)); k += A[i++].length; j++; }
    else if (j < m && (i === n || best[i][j] === best[i][j + 1])) put += B[j++];
    else { gone += A[i].length; k += A[i++].length; }
  }
  flush();
  return out;
}

const newlines = (t: string) => t.split("\n").length - 1;

export function placesIn(a: string, b: string): Places {
  // (each text with a last line's end, so that a line added after the last one isn't a change of that one)
  const A = a + "\n", lines = lineDiff(A, b + "\n", 1000), cs: Edit[] = [], hunks: { from: number; to: number; now: string }[] = [];
  // (lines that stayed, but with no word in them, blank ones say, keep nothing apart: what was above one may be below it)
  lines.changes.forEach((c, i) => {
    const h = hunks.at(-1), between = h && A.slice(h.to, c.from);
    if (h && !WORD.test(between!)) { h.now += between + lines.inserted[i]; h.to = c.to; } else hunks.push({ from: c.from, to: c.to, now: lines.inserted[i] });
  });
  hunks.forEach((c) => {
    const was = A.slice(c.from, c.to), now = c.now;
    if (!was || !now) { cs.push({ from: c.from, to: c.to, insert: now.length, text: now }); return; }
    // (by line, unless more of the text is found again across them: lines broken in other places)
    const byLine = pairs(was, now, c.from), across = edits(was, now, c.from);
    cs.push(...(byLine && left(was, c.from, byLine) >= left(was, c.from, across) ? byLine : across));
  });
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
  const at = (k: number) => end(inLine(k) ?? mapPos(k, cs, -1));
  /** where the letter at `k` is; null: it's gone */
  const letter = (k: number) => (cs.some((c) => c.from <= k && k < c.to) ? null : mapPos(k, cs, 1));
  return {
    at,
    range(s, e) {
      if (s === e) return [at(s), at(s)];
      const first = letter(s), last = letter(e - 1), z = end(mapPos(e, cs, -1));
      return first === null || last === null ? [z, z] : [end(first), end(last + 1)];
    },
  };
}

/** The blank lines a text begins with, and what follows its last line that isn't blank. */
export const headOf = (t: string) => { let k = 0; for (let i = 0; i < t.length && " \t\n".includes(t[i]); i++) if (t[i] === "\n") k = i + 1; return t.slice(0, k); };
export const tailOf = (t: string) => { let i = t.length; while (i && " \t\n".includes(t[i - 1])) i--; const j = t.indexOf("\n", i); return j < 0 ? "" : t.slice(j); };
