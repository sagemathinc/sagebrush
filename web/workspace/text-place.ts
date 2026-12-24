// Where a place in a text is once the text was changed elsewhere (web/latex/posmap.ts has the maps): the caret, or a
// selection, of a person writing in it. The change is found by lines, then line by line in those that changed by names,
// spaces and signs, then by letters in what is left; so what the person was at is found though the line around it changed too.
//   - The caret stays after what it follows, before anything put in there.
//   - At the start of a line (or in the space before its first word) it goes with its line, below lines put in above it.
//   - A selection takes in nothing put in at its edges; all of it replaced or taken out: a caret after what's there now.
import { type Change, lineDiff, mapPos, mapRange, singleEdit } from "../latex/posmap";

export interface Places {
  /** where a caret at `k` is */
  at(k: number): number;
  /** where a selection from `s` to `e` is */
  range(s: number, e: number): [number, number];
}
type Edit = Change & { text: string };

const partsOf = (t: string) => t.match(/[\p{L}\p{N}\p{M}_]+|[^]/gu) ?? [];
const linesOf = (t: string) => t.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** The changes that make `a` into `b` (some lines of each, at `from`), name by name. */
function edits(a: string, b: string, from: number): Edit[] {
  // (each a line of its own for the diff by lines; no text here has a "\0")
  const A = partsOf(a), coded = (p: string[]) => p.map((x) => (x === "\n" ? "\0" : x) + "\n").join("");
  const d = lineDiff(coded(A), coded(partsOf(b)), 1000), real = new Map<number, number>([[0, 0]]);
  let k = 0, c = 0;
  for (const x of A) real.set((c += x.length + 1), (k += x.length));
  return d.changes.flatMap((x, i) => {
    const s = real.get(x.from)!, now = d.inserted[i].replace(/([^])\n/g, "$1").replace(/\0/g, "\n");
    return singleEdit(a.slice(s, real.get(x.to)!), now).map((e) => ({ from: from + s + e.from, to: from + s + e.to, insert: e.insert, text: now.slice(e.from, e.from + e.insert) }));
  });
}

/** How much of `a` these leave: the letters of its names; `signs`: and its signs, for a little. */
function left(a: string, from: number, es: Edit[], signs = false): number {
  let n = 0, at = 0;
  const add = (t: string) => { for (const x of partsOf(t)) n += /[\p{L}\p{N}_]/u.test(x) ? x.length : signs && x.trim() ? 0.1 : signs ? 0.01 : 0; };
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
  const A = a + "\n", lines = lineDiff(A, b + "\n", 1000), cs: Edit[] = [];
  lines.changes.forEach((c, i) => {
    const was = A.slice(c.from, c.to), now = lines.inserted[i];
    if (!was || !now) { cs.push({ ...c, text: now }); return; }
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
  return {
    at,
    range(s, e) {
      if (s === e) return [at(s), at(s)];
      const r = mapRange(s, e, cs), z = end(mapPos(e, cs, -1));
      return r.start === r.end ? [z, z] : [Math.min(z, inLine(s) ?? r.start), z];
    },
  };
}

/** The blank lines a text begins with, and what follows its last line that isn't blank. */
export const headOf = (t: string) => { let k = 0; for (let i = 0; i < t.length && " \t\n".includes(t[i]); i++) if (t[i] === "\n") k = i + 1; return t.slice(0, k); };
export const tailOf = (t: string) => { let i = t.length; while (i && " \t\n".includes(t[i - 1])) i--; const j = t.indexOf("\n", i); return j < 0 ? "" : t.slice(j); };
