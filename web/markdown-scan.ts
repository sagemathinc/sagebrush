// The equations of a Markdown text (web/markdown.ts), taken out of it before Marked reads it and put back into the page
// after, as JupyterLab does: so nothing in an equation is Markdown ("- 1" at a line's start is no list, "_a_" no
// emphasis), whatever Marked's own rules make of the text around it. They are found in one pass over the text, whose
// tables hold only the places of delimiters: never a search of the rest of the text at each of them, nor a table as
// long as the text. Where its blocks are (code, a list's items, a table's rows) is what Marked's own lexer says.
import type { Token, Tokens } from "marked";
import { newLexer, sealed } from "./markdown-lexer";

/** What the pass reads: a string (the tests count the reads of one). */
export type Source = Pick<string, "length" | "charCodeAt" | "indexOf" | "slice">;
/** An equation: the text from `at` to `end`, its TeX from `from` to `to`. `quotes`: how many quotes (">") it is in. */
export interface Equation { at: number; from: number; to: number; end: number; display: boolean; quotes: number }
export interface Reading {
  /** `\(...\)` and `\[...\]` are equations too, not only `\\(...\\)` and `\\[...\\]` as in a notebook. */
  texParens?: boolean;
  /** A line starting with ":::" is the edge of a MyST directive, which no equation crosses. */
  colons?: boolean;
  /** `\\(...\\)` is put back as `$...$` and `\\[...\\]` as `$$...$$`, as nbconvert's headings' ids have them. */
  dollars?: boolean;
  /** Where the text's blocks are, by `blocksOf`. */
  blocks?: Numbers | null;
}

const TAB = 9, NL = 10, SPACE = 32, BANG = 33, DOLLAR = 36, OPEN = 40, CLOSE = 41, STAR = 42, PLUS = 43, DASH = 45, DOT = 46, SLASH = 47, COLON = 58, LT = 60, GT = 62;
const LEFT = 91, BACKSLASH = 92, RIGHT = 93, TICK = 96, W = 119, BRACE = 123, PIPE = 124, UNBRACE = 125;
const digit = (c: number) => c >= 48 && c <= 57;
const space = (c: number) => c === SPACE || c === TAB || c === NL;

/** Whether a text has an opening delimiter at all. */
export const hasMath = (s: Source) => s.indexOf("$") >= 0 || s.indexOf("\\(") >= 0 || s.indexOf("\\[") >= 0;

export type Numbers = Pick<List, "n" | "get">;
/** Numbers, in the order they came. */
class List {
  private at = new Int32Array(8);
  n = 0;
  get(i: number) { return this.at[i]; }
  push(v: number) {
    if (this.n === this.at.length) { const more = new Int32Array(2 * this.n); more.set(this.at); this.at = more; }
    this.at[this.n++] = v;
  }
  set(i: number, v: number) { this.at[i] = v; }
}

// what stands at a place. (An unescaped "$" each, PAIR if it and the next are a "$$", counted from their run's start.
// The brackets are those after two backslashes, and SINGLE more those after one. LINE: the start of another block, or of a table's row (1) or cell (2), which no code span
// and no "$...$" crosses. CELL: of what may be a cell, or an equation's "|". CODE: of indented code or raw HTML, to `extra`.
// ITEM, TABLE: of a list's item, of a table, to `extra`)
const EDGE = 0, SINGLE_DOLLAR = 1, PAIR = 2, ESCAPED_PAIR = 3, PAREN = 4, BRACKET = 5, SINGLE = 2, UNPAREN = 8, UNBRACKET = 9, TICKS = 12, MARKUP = 13, LINE = 14, CELL = 15, CODE = 16, ITEM = 17, TABLE = 18;

/** The equations of `s`, in order. The rule is JupyterLab's (4.6.7, by what it shows):
 * - What starts first is read first: an equation, or a code span, a tag, a link's address, a URL.
 * - `$$...$$` and `\\[...\\]` are displayed, `$...$` and `\\(...\\)` in the line. One ends at the first closing outside
 *   any {...} opened in it, and never crosses a blank line or a code block.
 * Not as JupyterLab: a `$` has no space just inside it and no digit after its closing (prices); `$$...$$` alone on its
 * lines may hold a blank line; the ">" of a quote's lines aren't part of an equation in it; `$...$` stays in its block (an
 * item of a list, a heading, a paragraph), its table row and its cell, so that two prices never join them. No
 * equation leaves its table row and cell. Four dollars or more in a row are text. And `$$...$$` goes on into a later block
 * (what would be a list, a heading, a table...) only where it doesn't look like two prices, "$$":
 * - One first on its line (after the marks of quotes and lists) may, to a "$$" that ends its line. One right after a
 *   list's mark stays in its item, unless both it and its closing are alone on their lines.
 * - One after text may if its TeX follows at once ("A $$x"), in its item and into no table; one at its line's end, to a
 *   "$$" alone on its line. */
export function equations(s: Source, o: Reading = {}): Equation[] {
  const n = s.length, kind = new List(), place = new List(), depth = new List(), extra = new List();
  let braces = 0;
  const put = (k: number, p: number, x: number) => { kind.push(k); place.push(p); depth.push(braces); extra.push(x); };
  // (the blocks that start up to `p`)
  const blocks = o.blocks, blocksEnd = blocks ? blocks.n : 0;
  let b = 0;
  const enter = () => {
    const t = blocks!.get(b), from = blocks!.get(b + 1);
    if (t === FENCED) put(EDGE, from, 1); else if (t === AS_WRITTEN) put(CODE, from, blocks!.get(b + 2)); else if (t >= AN_ITEM) put(t === AN_ITEM ? ITEM : TABLE, from, blocks!.get(b + 2)); else put(t === MAYBE_CELL ? CELL : LINE, from, t);
    b += 3;
  };
  const reach = (p: number) => { while (b < blocksEnd && blocks!.get(b + 1) <= p) enter(); };
  const note = (k: number, p: number, x = 0) => { reach(p); put(k, p, x); };
  // (the lines in quotes: where each starts and ends, and how many quotes)
  const quoteAt = new List(), quoteEnd = new List(), quoteDepth = new List();
  const code = (i: number) => (i < n ? s.charCodeAt(i) : NL);
  const lineEnd = (p: number) => { const e = s.indexOf("\n", p); return e < 0 ? n : e; };

  // ---- the first pass: lines, then what is on each
  for (let start = 0; start < n;) {
    const end = lineEnd(start);
    // (fenced code: past it)
    if (start) reach(start - 1);
    // (what the fence is in starts on its line too)
    while (b < blocksEnd && blocks!.get(b) >= AN_ITEM && blocks!.get(b + 1) <= end) enter();
    if (b < blocksEnd && blocks!.get(b) === FENCED && blocks!.get(b + 1) <= end) {
      start = lineEnd(blocks!.get(b + 2) - 1) + 1;
      reach(end);
      continue;
    }
    let i = start, quotes = 0;
    const over = () => { while (i < end && space(s.charCodeAt(i))) i++; };
    over();
    while (i < end && s.charCodeAt(i) === GT) { quotes++; i++; over(); }
    if (i >= end) note(EDGE, start);
    if (o.colons && code(i) === COLON && code(i + 1) === COLON && code(i + 2) === COLON) note(EDGE, start, 1);
    // (and those of a quote in an item, on the item's first line)
    for (let k = i; k < end;) {
      const c = s.charCodeAt(k), from = k;
      if (c === GT) quotes++; else if (!space(c)) { while (digit(code(k))) k++; if (!(k > from ? code(k) === DOT || code(k) === CLOSE : c === DASH || c === STAR || c === PLUS) || !space(code(k + 1))) break; }
      k++;
    }
    if (quotes) { quoteAt.push(start); quoteEnd.push(end); quoteDepth.push(quotes); }
    for (; i < end; i++) {
      const c = s.charCodeAt(i);
      // (letters and most of the rest: nothing)
      if (c === BACKSLASH) {
        let k = i + 1;
        while (code(k) === BACKSLASH) k++;
        const slashes = k - i, odd = slashes % 2 === 1, b = code(k);
        if (b === OPEN || b === LEFT || b === CLOSE || b === RIGHT) {
          const which = b === OPEN ? PAREN : b === LEFT ? BRACKET : b === CLOSE ? UNPAREN : UNBRACKET, closes = b === CLOSE || b === RIGHT;
          if (closes ? slashes > 1 : slashes === 2) note(which, k - 2);
          if (o.texParens && (closes || odd)) note(which + SINGLE, k - 1, closes && !odd ? 1 : 0);
          if (b === RIGHT) { i = k - 1; continue; }
        } else if (odd && b === DOLLAR && code(k + 1) === DOLLAR) note(ESCAPED_PAIR, k - 1);
        // (the character after an odd run is an escaped one)
        if (odd && (b === DOLLAR || b === BRACE || b === UNBRACE || b === OPEN || b === LEFT || b === CLOSE || b === LT)) k++;
        else if (odd && b === TICK) { let e = k; while (code(e) === TICK) e++; note(TICKS, k, -(e - k)); k = e; }
        i = k - 1;
      } else if (c === DOLLAR) {
        let k = i;
        while (code(k) === DOLLAR) k++;
        for (let p = i; p < k; p++) note((p - i) % 2 === 0 && p + 1 < k ? PAIR : SINGLE_DOLLAR, p);
        i = k - 1;
      } else if (c === TICK) {
        let k = i;
        while (code(k) === TICK) k++;
        note(TICKS, i, k - i);
        i = k - 1;
      } else if (c === BRACE) braces++;
      else if (c === UNBRACE) braces--;
      else if (c === LT) { const a = code(i + 1) | 32; if (code(i + 1) === BANG || code(i + 1) === SLASH || (a >= 97 && a <= 122)) note(MARKUP, i); }
      else if (c === RIGHT) { if (code(i + 1) === OPEN) note(MARKUP, i); }
      else if (c === COLON && code(i + 1) === SLASH && code(i + 2) === SLASH) note(MARKUP, i);
      else if (c === W && code(i + 1) === W && code(i + 2) === W && code(i + 3) === DOT) note(MARKUP, i);
    }
    start = end + 1;
  }

  // ---- the second, from the end: for each opening, its closing (an index, or -1), and each run of backticks' own.
  // (For each kind of closing, the ones ahead that can still be an answer: each less deep in braces than those before
  // it, so the first at most as deep as an opening is found by halves)
  const m = kind.n, match = new Int32Array(m).fill(-1), pair = new Int32Array(m).fill(-1);
  const ahead = new Map<number, List>(), ticks = new Map<number, number>();
  const closes = (k: number, i: number) => { let l = ahead.get(k); if (!l) ahead.set(k, (l = new List())); while (l.n && depth.get(l.get(l.n - 1)) >= depth.get(i)) l.n--; l.push(i); };
  const closingOf = (k: number, i: number, after: number) => {
    const l = ahead.get(k), d = depth.get(i);
    if (!l?.n) return -1;
    let lo = 0, hi = l.n;
    // (the list's last is the nearest: from there back they're further and less deep)
    while (lo < hi) { const mid = (lo + hi) >> 1; if (depth.get(l.get(mid)) <= d && place.get(l.get(mid)) >= after) lo = mid + 1; else hi = mid; }
    return lo > 0 ? l.get(lo - 1) : -1;
  };
  for (let i = m - 1; i >= 0; i--) {
    const k = kind.get(i), p = place.get(i);
    if (k === EDGE) { for (const l of ahead.values()) l.n = 0; ticks.clear(); continue; }
    if (k >= ITEM) continue;
    if (k >= LINE) {
      ticks.clear();
      if (k !== CELL) { const l = ahead.get(SINGLE_DOLLAR); if (l) l.n = 0; }
      continue;
    }
    if (k === TICKS) {
      const x = extra.get(i), whole = x < 0 ? -x : x, opens = x < 0 ? -x - 1 : x;
      if (opens) match[i] = ticks.get(opens) ?? -1;
      ticks.set(whole, i);
      if (x < 0 && opens === 0) match[i] = -1;
    } else if (k === SINGLE_DOLLAR || k === PAIR) {
      if (i + 1 < m && place.get(i + 1) === p + 1 && (kind.get(i + 1) === PAIR || kind.get(i + 1) === SINGLE_DOLLAR)) pair[i] = k === SINGLE_DOLLAR && kind.get(i + 1) === PAIR ? pair[i + 1] : closingOf(PAIR, i, p + 2);
      match[i] = closingOf(SINGLE_DOLLAR, i, p + 1);
      closes(SINGLE_DOLLAR, i);
      if (k === PAIR) closes(PAIR, i);
    } else if (k >= PAREN && k < UNPAREN) match[i] = closingOf(k + UNPAREN - PAREN, i, p + 2);
    else if (k >= UNPAREN && k < TICKS) closes(k, i);
  }

  // ---- the third: what starts first is read first
  const found: Equation[] = [];
  let at = 0, q = 0, escaped = 0, dollars = 0, comment = -1, next = 0, row = false, urls = -1, lastClose = -1;
  /** Where the block after the event `i` starts. */
  const blockEnd = (i: number) => { if (next <= i) next = i + 1; while (next < m && kind.get(next) !== LINE && kind.get(next) !== CODE && !(kind.get(next) === EDGE && extra.get(next))) next++; return next < m ? place.get(next) : n; };
  const quotesAt = (p: number) => { while (q < quoteAt.n && quoteEnd.get(q) < p) q++; return q < quoteAt.n && quoteAt.get(q) <= p ? quoteDepth.get(q) : 0; };
  // (the ends of the items that the place reached is in; the end of what is no table, as an equation goes into it; the first
  // item and the first table after an event)
  const items: number[] = [];
  let noTable = 0, item = 0, table = 0;
  const inItem = (p: number) => { while (items.length && items[items.length - 1] <= p) items.pop(); return items.length ? items[items.length - 1] : n; };
  const nextItem = (i: number) => { if (item <= i) item = i + 1; while (item < m && kind.get(item) !== ITEM) item++; return item < m ? place.get(item) : n; };
  const nextTable = (i: number) => { if (table <= i) table = i + 1; while (table < m && kind.get(table) !== TABLE) table++; return table < m ? place.get(table) : n; };
  // (of each closing, once, as many openings can have the same: whether it is first on its line, 1, and last, 2)
  const sides = new Map<number, number>();
  const sidesOf = (e: number, end: number) => { let x = sides.get(e); if (x === undefined) sides.set(e, (x = code(end) === DOLLAR ? 0 : (startsLine(e) ? 1 : 0) + (endsLine(end) ? 2 : 0))); return x; };
  /** Whether the "$$" that the event `i` has at `p` may be closed by the one from `e` to `end`: always in its block. */
  const reaches = (i: number, p: number, e: number, end: number) => {
    if (e < blockEnd(i)) return true;
    const c = code(p + 2);
    if (row || c === DOLLAR) return false;
    const first = before(p), last = endsLine(p + 2), to = sidesOf(e, end);
    if (last && to === 3) return true;
    // (what follows is its TeX, or the rest of a sentence)
    const tex = !space(c) && !AFTER_PRICE.test(String.fromCharCode(c));
    if (first === MARKED) return e < inItem(p) && (tex || (space(c) && to > 1 && nextItem(i) > e));
    if (first) return tex || (space(c) && to > 1) || (last && to > 0);
    return tex && e < inItem(p) && nextTable(i) > e;
  };
  /** The place of the closing `j` of the bracket that the event `i` has, or -1 where it would leave or enter a table's row. */
  const bracketEnd = (i: number, j: number) => { const e = j < 0 ? -1 : place.get(j); return e < 0 || (row ? blockEnd(i) : nextTable(i)) <= e ? -1 : e; };
  const take = (p: number, from: number, to: number, end: number, display: boolean) => { found.push({ at: p, from, to, end, display, quotes: quotesAt(p) }); at = end; };
  for (let i = 0; i < m; i++) {
    const k = kind.get(i), p = place.get(i);
    if (k === LINE) row = extra.get(i) > 0 && p >= noTable;
    // (one that starts in an equation is none)
    if (k === ITEM && p >= at) { inItem(p); items.push(extra.get(i)); }
    if (k === TABLE && p < at) noTable = extra.get(i);
    if (p < at || k === EDGE || k >= LINE && k !== CODE) continue;
    // (no equation starts in it; one before may reach over what only looks like it)
    if (k === CODE) { at = extra.get(i); continue; }
    if (k === TICKS) {
      const j = match[i];
      if (j >= 0) at = place.get(j) + Math.abs(extra.get(j));
      else if (extra.get(i) > 0) at = p + extra.get(i);
    } else if (k === MARKUP) {
      const c = s.charCodeAt(p);
      if (c === LT && s.charCodeAt(p + 1) === BANG) {
        if (code(p + 2) === DASH && code(p + 3) === DASH) { if (comment < p + 4 && comment !== n) { comment = s.indexOf("-->", p + 4); if (comment < 0) comment = n; } if (comment < blockEnd(i)) at = comment + 3; }
      } else if (c === LT) {
        let e = s.indexOf("<", p + 1);
        e = Math.min(e < 0 ? n : e, blockEnd(i));
        const t = TAG.exec(s.slice(p, e));
        if (t) at = p + t[0].length;
      } else at = Math.max(at, c === RIGHT ? addressEnd(p) : urlEnd(p));
    } else if (k === SINGLE_DOLLAR || k === PAIR) {
      // (not one right before a code span on its line: the span is read)
      const two = i + 1 < m && place.get(i + 1) === p + 1 && (kind.get(i + 1) === PAIR || kind.get(i + 1) === SINGLE_DOLLAR), after = i + (two ? 2 : 1);
      if (after < m && kind.get(after) === TICKS && place.get(after) === p + (two ? 2 : 1) && match[after] >= 0) { at = place.get(after); continue; }
      if (two) {
        const from = p + 2, j = pair[i] < 0 ? -1 : place.get(pair[i]);
        // (a price of four dollars or more, not an empty equation)
        let run = from;
        while (code(run) === DOLLAR) run++;
        if (run - p > 3) { at = run; continue; }
        if (j >= 0) { if (reaches(i, p, j, j + 2)) take(p, from, j, j + 2, true); else at = from; continue; }
        // (none in its paragraph: a "$$" right after a backslash closes; and one alone on its lines may close further on)
        if (escaped < i) escaped = i;
        while (escaped < m && kind.get(escaped) !== ESCAPED_PAIR && kind.get(escaped) !== EDGE) escaped++;
        if (escaped < m && kind.get(escaped) === ESCAPED_PAIR && reaches(i, p, place.get(escaped), place.get(escaped) + 3)) { const e = place.get(escaped); take(p, from, e, e + 3, true); continue; }
        if (dollars <= i + 1) dollars = i + 2;
        while (dollars < m && kind.get(dollars) !== PAIR) dollars++;
        if (dollars < m && before(p)) { const e = place.get(dollars); if (sidesOf(e, e + 2) > 1 && reaches(i, p, e, e + 2) && !hasFence(i, dollars)) { take(p, from, e, e + 2, true); continue; } }
        at = from;
        continue;
      }
      const from = p + 1, j = match[i], to = j < 0 ? 0 : place.get(j);
      if (j >= 0 && !space(s.charCodeAt(from)) && !space(s.charCodeAt(to - 1)) && !digit(code(to + 1))) take(p, from, to, to + 1, false);
    } else if (k >= PAREN && k < UNPAREN) {
      const j = match[i], single = k >= PAREN + SINGLE, width = single ? 2 : 3, to = bracketEnd(i, j);
      // (after one backslash an empty pair is punctuation, "f\(\)")
      if (to < 0 || (single && to === p + width)) continue;
      take(p, p + width, to - extra.get(j), to + width, k === BRACKET || k === BRACKET + SINGLE);
    }
  }
  return found;

  /** The end of the address with the "://" (or "www.") at `p`, or `p` if it's none that Marked makes a link: in <...>, or up to a space. */
  function urlEnd(p: number) {
    const www = s.charCodeAt(p) === W, ends = (c: number) => space(c) || c === LT || (row && c === PIPE);
    let b = p, e = p + (www ? 4 : 3);
    while (!www && b > 0 && p - b < 32 && /[a-z0-9+.-]/i.test(String.fromCharCode(s.charCodeAt(b - 1)))) b--;
    if (b > 0 && s.charCodeAt(b - 1) === LT && !(b > 1 && s.charCodeAt(b - 2) === BACKSLASH)) {
      let k = e;
      while (k < n && !ends(s.charCodeAt(k)) && s.charCodeAt(k) !== GT) k++;
      if (code(k) === GT) return k + 1;
    }
    if (!(www || /(?:https?|ftp)$/i.test(s.slice(b, p))) || !/[a-z0-9-]/i.test(String.fromCharCode(code(e)))) return p;
    // (a "*" ends it too: "**http://a.b**$x$"; and a "(" with no ")" after it. The next address may be in the same run of
    // characters: its end and its last ")" are looked for once)
    if (e > urls) {
      lastClose = -1;
      for (urls = e; urls < n && !ends(s.charCodeAt(urls)) && s.charCodeAt(urls) !== STAR; urls++) if (s.charCodeAt(urls) === CLOSE) lastClose = urls;
    }
    e = Math.max(e, lastClose);
    while (e < urls && s.charCodeAt(e) !== OPEN) e++;
    return e;
  }
  /** The end of a link's address after the "](" at `p`, or `p`: in <...>, or up to its ")" with a few levels of parentheses in it. */
  function addressEnd(p: number) {
    let e = p + 2, open = 0;
    if (code(e) === LT) { for (e++; e < n; e++) { const c = s.charCodeAt(e); if (c === GT) return e + 1; if (c === NL || c === LT) return p; } return p; }
    for (; e < n; e++) {
      const c = s.charCodeAt(e);
      if (c === BACKSLASH) e++;
      else if (space(c)) return e;
      else if (row && c === PIPE) return p;
      else if (c === OPEN) { if (++open > 3) return p; }
      else if (c === CLOSE && --open < 0) return e;
    }
    return p;
  }
  /** Whether only spaces and quotes' ">" are before `p` on its line; whether only spaces are after it. */
  function startsLine(p: number) { let b = p - 1; while (b >= 0 && s.charCodeAt(b) !== NL && (space(s.charCodeAt(b)) || s.charCodeAt(b) === GT)) b--; return b < 0 || s.charCodeAt(b) === NL; }
  function endsLine(p: number) { let e = p; while (e < n && s.charCodeAt(e) !== NL && space(s.charCodeAt(e))) e++; return e >= n || s.charCodeAt(e) === NL; }
  /** What is before `p` on its line: 0 text, 1 only spaces and quotes' ">", MARKED if a list's mark is among them. */
  function before(p: number) {
    let b = p - 1;
    while (b >= 0 && s.charCodeAt(b) !== NL && " \t>-+*.)0123456789".includes(String.fromCharCode(s.charCodeAt(b)))) b--;
    if (b >= 0 && s.charCodeAt(b) !== NL) return 0;
    const marks = s.slice(b + 1, p);
    return !MARKS.test(marks) ? 0 : /[^ \t>]/.test(marks) ? MARKED : 1;
  }
  /** Whether fenced code or a directive's edge is between two events. */
  function hasFence(i: number, j: number) {
    for (let k = i; k < j; k++) if (kind.get(k) === EDGE && extra.get(k)) return true;
    return false;
  }
}

/** The parts of `s` that aren't code or raw HTML, a paragraph, a cell or the like each, from the start of its first line with
 *  a character that matters to an equation to its last such character; null where `blocksOf` tells nothing (one block). */
export function proseOf(s: string): { from: number; to: number }[] | null {
  const b = blocksOf(s), out: { from: number; to: number }[] = [];
  if (!b) return null;
  for (let i = 0; i < b.n; i += 3) if (b.get(i) === BLOCK || b.get(i) === ROW || b.get(i) === HARD_CELL || b.get(i) === MAYBE_CELL) out.push({ from: b.get(i + 1), to: b.get(i + 2) });
  return out;
}

// ---- a text's blocks, found by the characters in them that can matter to an equation
const MATTERS = /[$`~\\{}<]/g;
const BLOCK = 0, ROW = 1, HARD_CELL = 2, MAYBE_CELL = 3, FENCED = 4, AS_WRITTEN = 5, AN_ITEM = 6, A_TABLE = 7;
/** Where Marked's lexer has the blocks of `s` (its line ends "\n"): three numbers each, what it is, the start of its first line
 * with a character that matters (a cell's: that character), and the end of its last such character; or null if there's only one, or they're nested too deeply for it. The blocks come
 * in the text's order and hold every such character once, so it's by their number that a block is found in `s`. */
export function blocksOf(s: string): Numbers | null {
  if (!/\n|```|~~~| {4}|\t/.test(s)) return null;
  let tokens: Token[];
  const lexer = newLexer({ gfm: true, breaks: false });
  // (a second definition of a link has no token: here none is a second)
  lexer.tokens.links = new Proxy({}, { get: () => undefined });
  try { tokens = lexer.blockTokens(sealed(s).text, []); } catch { return null; }
  // (`groups`: what each item and table is, its start and its end)
  const out = new List(), groups = new List(), count = (t: string) => { let k = 0; MATTERS.lastIndex = 0; while (MATTERS.test(t)) k++; return k; };
  let at = 0, filled = false;
  const add = (what: number, raw: string) => { const k = count(raw); if (k) { out.push(what); out.push(at); out.push(at += k); } return k > 0; };
  // (what of a block's text is in none of its blocks: Marked loses a line of some quotes in quotes)
  const group = (type: number, what: () => void) => { const g = groups.n, from = at; groups.push(type); groups.push(from); groups.push(0); what(); if (at > from) groups.set(g + 2, at); else groups.n = g; };
  const inside = (t: { raw: string; tokens: Token[] }) => { const from = at; walk(t.tokens); if (filled) { const k = from + count(t.raw) - at; if (k > 0) { out.push(BLOCK); out.push(at); out.push(at += k); } } };
  const walk = (list: Token[]) => {
    for (const t of list) {
      if (t.type === "blockquote") inside(t as Tokens.Blockquote);
      else if (t.type === "list") for (const i of (t as Tokens.List).items) group(AN_ITEM, () => inside(i));
      else if (t.type === "code") add((t as Tokens.Code).codeBlockStyle === "indented" ? AS_WRITTEN : FENCED, t.raw);
      // (raw HTML is shown as written too)
      else if (t.type === "html") add(AS_WRITTEN, t.raw);
      else if (t.type === "table") group(A_TABLE, () => {
        // (a row with more cells than the table has may have an equation's "|" among its own)
        const columns = (t as Tokens.Table).header.length;
        for (const line of t.raw.split("\n")) {
          const cells = line.trim().replace(/^\|/, "").replace(/(^|[^\\])\|$/, "$1").match(/(?:\\[^]?|[^\\|])+|\|/g) ?? [];
          let bars = 0, first = true;
          for (const c of cells) if (c === "|") bars++;
          for (const c of cells) if (c !== "|" && add(first ? ROW : bars < columns ? HARD_CELL : MAYBE_CELL, c)) first = false;
        }
      });
      else add(BLOCK, t.raw);
    }
  };
  walk(tokens);
  const all = count(s);
  if (at !== all) { filled = true; out.n = groups.n = at = 0; walk(tokens); if (at !== all) return null; }
  // (their places by number, as places in the text)
  const places = new List();
  // (the groups and the block a character is in: the numbers of their ends, and where in `places` each goes)
  const open: number[] = [];
  let i = 0, g = 0, k = 0, last = 0, line = 0, lineEnd = -1;
  const end = () => { while (open.length && open[open.length - 2] <= k) { places.set(open.pop()!, last); open.pop(); } };
  MATTERS.lastIndex = 0;
  for (let m = MATTERS.exec(s); m; m = MATTERS.exec(s), k++) {
    end();
    // (no two blocks are on one line, but for a row's cells: from the line's start)
    if (m.index > lineEnd) { line = s.lastIndexOf("\n", m.index) + 1; lineEnd = s.indexOf("\n", m.index); if (lineEnd < 0) lineEnd = s.length; }
    for (; g < groups.n && groups.get(g + 1) === k; g += 3) { places.push(groups.get(g)); places.push(line); places.push(0); open.push(groups.get(g + 2), places.n - 1); }
    if (i < out.n && out.get(i + 1) === k) {
      const what = out.get(i);
      places.push(what); places.push(what === HARD_CELL || what === MAYBE_CELL ? m.index : line); places.push(0); open.push(out.get(i + 2), places.n - 1);
      i += 3;
    }
    last = m.index + 1;
  }
  end();
  return places;
}
const MARKED = 2;
// (after a "$$" that is a price: "($$)", "$$/night", "**$$**")
const AFTER_PRICE = /[)\],.;:!?\/*_~'"|\u2019\u201d\u2013\u2014\u2026]/;
const MARKS = /^[ \t>]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+)*$/;
const TAG = /^<\/?[a-z][a-z0-9-]*(?:\s+[a-z_:][\w.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>/i;

// ---- an equation in the text Marked reads: one run of characters that mean nothing to it. Its ASCII characters are each
// written as a private-use one (block + its code), between two marks, so a run holds its own text: it is put back
// wherever a piece of it ends up (a code block, an address), with no list of equations to look it up in. The marks have a
// symbol outside, for the Markdown rules that look at what is beside a "*".
const SIZE = 0x84, BLOCKS = 48, DISPLAY = 0x80, INLINE = 0x81, END = 0x82, NEXT = 0x83, SYMBOL = "\u00a6";
/** The first private-use block with no character in `s`, or 0. */
function freeBlock(s: string): number {
  if (!/[\ue000-\uf8ff]/.test(s)) return 0xe000;
  const used = new Set<number>();
  for (const c of s.matchAll(/[\ue000-\uf8ff]/g)) used.add(Math.floor((c[0].charCodeAt(0) - 0xe000) / SIZE));
  for (let b = 0; b < BLOCKS; b++) if (!used.has(b)) return 0xe000 + b * SIZE;
  return 0;
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface Masked {
  /** The text for Marked. */
  text: string;
  /** Text of Marked's as it was written, its equations put back: what isn't shown as Markdown (code, addresses, HTML). */
  written(s: string): string;
  /** Where in `src` the place `p` of the text is (outside the equations). */
  origin(p: number): number;
  /** A paragraph's HTML, an equation alone on its line taken out as a block; `p`: whether the rest is in <p>s. */
  paragraph(html: string, p: boolean): string;
  /** Marked's HTML with its equations as the elements the page typesets. */
  page(html: string): string;
}
/** The equations the page typesets in `src`, in order, each with its TeX (the white space at its ends kept); `s`: the text
 * they are places in, its line ends as Marked reads them. */
export function mathIn(src: string, o: Reading): { s: string; math: (Equation & { tex: string })[] } {
  if (!hasMath(src)) return { s: src, math: [] };
  const s = src.replace(/\r\n|\r/g, "\n"), all = equations(s, { ...o, blocks: blocksOf(s) });
  // (in a quote, its lines' ">" are the quote's, as Marked drops them)
  const unquoted = (t: string, quotes: number) => (quotes ? t.replace(new RegExp(`\\n[ \\t]*>(?: {0,3}>){0,${Math.min(quotes, 1000) - 1}} ?`, "g"), "\n") : t);
  // (a line "```x`" is text, no fence, for its last backtick: an equation that would hide that one is left as it is)
  let next = -1, ticks = 0;
  const ticked = (at: number) => {
    while (next < at && next < s.length) {
      const line = next + 1, e = s.indexOf("\n", line);
      next = e < 0 ? s.length : e;
      if (next >= at) ticks = line + (/^[ \t>*+.)\d-]*```/.exec(s.slice(line, next))?.[0].length ?? Infinity);
    }
    return ticks <= at;
  };
  const math: (Equation & { tex: string })[] = [];
  for (const e of all) if (!(s.slice(e.at, e.end).includes("`") && ticked(e.at))) math.push({ ...e, tex: unquoted(s.slice(e.from, e.to), e.quotes) });
  return { s, math };
}
/** `src` with its equations out of Marked's way, or null if it has none. */
export function masked(src: string, o: Reading): Masked | null {
  const { s, math } = mathIn(src, o), block = math.length ? freeBlock(s) : 0;
  if (!block) return null;
  const ch = (k: number) => String.fromCharCode(block + k), D = ch(DISPLAY), I = ch(INLINE), E = ch(END), N = ch(NEXT);
  const hide = (t: string) => t.replace(/[\0-\x7f]/g, (c) => ch(c.charCodeAt(0)));
  // (each equation's start and end, in the text and in `s`)
  const runs = new List();
  let text = "", from = 0;
  for (const e of math) {
    const { tex } = e;
    // (its opening, its TeX and its closing, a mark between them)
    text += s.slice(from, e.at);
    runs.push(text.length); runs.push(e.at);
    text += SYMBOL + (e.display ? D : I) + hide(s.slice(e.at, e.from)) + N + hide(tex) + N + hide(s.slice(e.to, e.end)) + E + SYMBOL;
    runs.push(text.length); runs.push(e.end);
    from = e.end;
  }
  text += s.slice(from);
  const marks = new RegExp(`${SYMBOL}[${D}${I}]|${E}${SYMBOL}|${N}`, "g"), hidden = new RegExp(`[${ch(0)}-${ch(0x7f)}]`, "g");
  const written = (t: string) => t.replace(marks, "").replace(hidden, (c) => String.fromCharCode(c.charCodeAt(0) - block));
  const run = `${SYMBOL}([${D}${I}])([^${N}<]*)${N}([^${N}<]*)${N}([^${E}<]*)${E}${SYMBOL}`;
  const draw = (tag: string, kind: string, a: string, t: string, b: string) => {
    const tex = written(t), open = written(a), dollars = o.dollars && open.startsWith("\\") ? (kind === D ? "$$" : "$") : null;
    return `<${tag} class="math${kind === D ? " display" : ""}" data-tex="${esc(tex.trim())}">${esc((dollars ?? open) + tex + (dollars ?? written(b)))}</${tag}>`;
  };
  const inTags = new RegExp(`<(/?)([a-z][a-z0-9]*)[^>]*>|${run}`, "gi");
  const aloneInTags = new RegExp(`<(/?)([a-z][a-z0-9]*)[^>]*>|(?<=^|\\n|<br>) *${run.replace(`${D}${I}`, D)}[ \\t]*(?:\\n|<br>|$)`, "gi");
  return {
    text,
    written,
    origin(p) {
      let i = 0, at = p;
      for (; i < runs.n && runs.get(i) <= p; i += 2) at = p - runs.get(i) + runs.get(i + 1);
      // (the "\r\n"s before it, one character each in `s`)
      if (src.length !== s.length) for (let k = src.indexOf("\r\n"); k >= 0 && k < at; k = src.indexOf("\r\n", k + 2)) at++;
      return at;
    },
    paragraph(html, p) {
      let out = "", last = 0, open = 0;
      const rest = (t: string) => { if (t.trim()) out += p ? `<p>${t.replace(/\n$/, "")}</p>\n` : t; };
      for (const m of html.matchAll(aloneInTags)) {
        if (m[2]) { if (!/^(?:br|img|hr|wbr|input|col)$/i.test(m[2])) open += m[1] ? -1 : 1; continue; }
        if (open) continue;
        rest(html.slice(last, m.index));
        out += draw("div", m[3], m[4], m[5], m[6]) + "\n";
        last = m.index! + m[0].length;
      }
      rest(html.slice(last));
      return out;
    },
    page(html) {
      let code = 0;
      return html.replace(inTags, (all, close, tag, kind, a, t, b) => {
        // (in code, an equation is its text, as JupyterLab shows it)
        if (tag) { if (/^(?:code|pre)$/i.test(tag)) code = Math.max(0, code + (close ? -1 : 1)); return all; }
        return code ? esc(written(all)) : draw("span", kind, a, t, b);
      });
    },
  };
}
