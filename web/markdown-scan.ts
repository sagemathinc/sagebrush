// The equations of a Markdown text (web/markdown.ts), taken out of it before Marked reads it and put back into the page
// after, as JupyterLab does: so nothing in an equation is Markdown ("- 1" at a line's start is no list, "_a_" no
// emphasis), whatever Marked's own rules make of the text around it. They are found in one pass over the text, whose
// tables hold only the places of delimiters: never a search of the rest of the text at each of them, nor a table as
// long as the text.

/** What the pass reads: a string (the tests count the reads of one). */
export type Source = Pick<string, "length" | "charCodeAt" | "indexOf" | "slice">;
/** An equation: the text from `at` to `end`, its TeX from `from` to `to`. `quotes`: how many quotes (">") it is in. */
export interface Equation { at: number; from: number; to: number; end: number; display: boolean; quotes: number }
export interface Reading {
  /** `\(...\)` and `\[...\]` are equations too, not only `\\(...\\)` and `\\[...\\]` as in a notebook. */
  texParens?: boolean;
  /** A line starting with ":::" is the edge of a MyST directive, which no equation crosses. */
  colons?: boolean;
}

const TAB = 9, NL = 10, SPACE = 32, BANG = 33, HASH = 35, DOLLAR = 36, OPEN = 40, CLOSE = 41, STAR = 42, PLUS = 43, DASH = 45, DOT = 46, SLASH = 47, COLON = 58, LT = 60, GT = 62;
const LEFT = 91, BACKSLASH = 92, RIGHT = 93, TICK = 96, BRACE = 123, UNBRACE = 125, TILDE = 126;
const digit = (c: number) => c >= 48 && c <= 57;
const space = (c: number) => c === SPACE || c === TAB || c === NL;

/** Whether a text has an opening delimiter at all. */
export const hasMath = (s: Source) => s.indexOf("$") >= 0 || s.indexOf("\\(") >= 0 || s.indexOf("\\[") >= 0;

/** Numbers, in the order they came. */
class List {
  private at = new Int32Array(8);
  n = 0;
  get(i: number) { return this.at[i]; }
  push(v: number) {
    if (this.n === this.at.length) { const more = new Int32Array(2 * this.n); more.set(this.at); this.at = more; }
    this.at[this.n++] = v;
  }
}

// what stands at a place. (An unescaped "$" each, PAIR if it and the next are a "$$", counted from their run's start.
// The brackets are those after two backslashes, and SINGLE more those after one. LINE: a line that starts another block, which no code span crosses)
const EDGE = 0, SINGLE_DOLLAR = 1, PAIR = 2, ESCAPED_PAIR = 3, PAREN = 4, BRACKET = 5, SINGLE = 2, UNPAREN = 8, UNBRACKET = 9, TICKS = 12, MARKUP = 13, LINE = 14;

/** The equations of `s`, in order. The rule is JupyterLab's (4.6.7, by what it shows):
 * - What starts first is read first: an equation, or a code span, a tag, a link's address, a URL.
 * - `$$...$$` and `\\[...\\]` are displayed, `$...$` and `\\(...\\)` in the line. One ends at the first closing outside
 *   any {...} opened in it, and never crosses a blank line or a code block.
 * Not as JupyterLab: a `$` has no space just inside it and no digit after its closing (prices); `$$...$$` alone on its
 * lines may hold a blank line; the ">" of a quote's lines aren't part of an equation in it. */
export function equations(s: Source, o: Reading = {}): Equation[] {
  const n = s.length, kind = new List(), place = new List(), depth = new List(), extra = new List();
  let braces = 0;
  const note = (k: number, p: number, x = 0) => { kind.push(k); place.push(p); depth.push(braces); extra.push(x); };
  // (the lines in quotes: where each starts and ends, and how many quotes)
  const quoteAt = new List(), quoteEnd = new List(), quoteDepth = new List();
  const code = (i: number) => (i < n ? s.charCodeAt(i) : NL);
  const lineEnd = (p: number) => { const e = s.indexOf("\n", p); return e < 0 ? n : e; };

  // ---- the first pass: lines, then what is on each
  let fence = 0, fenceLength = 0, fenceQuotes = 0, quotesBefore = 0;
  for (let start = 0; start < n;) {
    const end = lineEnd(start);
    let i = start, quotes = 0, indent = 0, wide = false;
    const over = () => { indent = 0; while (i < end && (s.charCodeAt(i) === SPACE || s.charCodeAt(i) === TAB)) { indent += s.charCodeAt(i) === TAB ? 4 : 1; i++; } if (indent > 3) wide = true; };
    over();
    while (code(i) === GT && i < end && (!fence || quotes < fenceQuotes)) { quotes++; i++; over(); }
    let c = code(i), run = 0;
    if (fence && quotes < fenceQuotes) fence = 0;
    if (fence) {
      if (c === fence) {
        while (code(i + run) === fence) run++;
        let k = i + run;
        while (k < end && space(s.charCodeAt(k))) k++;
        if (run >= fenceLength && k === end) { fence = 0; note(EDGE, end); }
      }
      start = end + 1;
      continue;
    }
    if (i >= end) note(EDGE, start);
    // (a list's markers before a fence: "- ```")
    let j = i;
    for (;;) {
      const m = code(j);
      let k = j;
      if (m === DASH || m === PLUS || m === STAR) k = j + 1;
      else if (digit(m)) { while (digit(code(k)) && k < j + 9) k++; k = code(k) === DOT || code(k) === CLOSE ? k + 1 : j; }
      if (k === j || !space(code(k)) || k >= end) break;
      while (k < end && space(s.charCodeAt(k))) k++;
      j = k;
      wide = true;
    }
    c = code(j);
    if (c === TICK || c === TILDE) {
      while (code(j + run) === c) run++;
      let info = -1;
      if (run >= 3 && c === TICK) { info = s.indexOf("`", j + run); if (info > end) info = -1; }
      if (run >= 3 && info < 0) {
        let closed = true;
        // (indented as code may be, or not: one in a list. Taken for one only if a closing is ahead)
        if (wide) closed = s.indexOf(c === TICK ? "```" : "~~~", end) >= 0;
        if (closed) { fence = c; fenceLength = run; fenceQuotes = quotes; note(EDGE, start); start = end + 1; continue; }
      }
    }
    if (j > i || code(i) === HASH || quotes !== quotesBefore) note(LINE, start);
    quotesBefore = quotes;
    if (o.colons && code(i) === COLON && code(i + 1) === COLON && code(i + 2) === COLON) note(EDGE, start);
    if (quotes) { quoteAt.push(start); quoteEnd.push(end); quoteDepth.push(quotes); }
    for (; i < end; i++) {
      c = s.charCodeAt(i);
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
    if (k === LINE) { ticks.clear(); continue; }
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
  let at = 0, q = 0, escaped = 0, dollars = 0, comment = -1;
  const quotesAt = (p: number) => { while (q < quoteAt.n && quoteEnd.get(q) < p) q++; return q < quoteAt.n && quoteAt.get(q) <= p ? quoteDepth.get(q) : 0; };
  const take = (p: number, from: number, to: number, end: number, display: boolean) => { found.push({ at: p, from, to, end, display, quotes: quotesAt(p) }); at = end; };
  for (let i = 0; i < m; i++) {
    const k = kind.get(i), p = place.get(i);
    if (p < at || k === EDGE) continue;
    if (k === TICKS) {
      const j = match[i];
      if (j >= 0) at = place.get(j) + Math.abs(extra.get(j));
      else if (extra.get(i) > 0) at = p + extra.get(i);
    } else if (k === MARKUP) {
      const c = s.charCodeAt(p);
      if (c === LT && s.charCodeAt(p + 1) === BANG) {
        if (code(p + 2) === DASH && code(p + 3) === DASH) { if (comment < p + 4 && comment !== n) { comment = s.indexOf("-->", p + 4); if (comment < 0) comment = n; } if (comment < n) at = comment + 3; }
      } else if (c === LT) {
        let e = s.indexOf("<", p + 1);
        if (e < 0) e = n;
        const t = TAG.exec(s.slice(p, e));
        if (t) at = p + t[0].length;
      } else at = Math.max(at, c === COLON ? urlEnd(p) : addressEnd(p));
    } else if (k === SINGLE_DOLLAR || k === PAIR) {
      // (not one right before a code span on its line: the span is read)
      const two = i + 1 < m && place.get(i + 1) === p + 1 && (kind.get(i + 1) === PAIR || kind.get(i + 1) === SINGLE_DOLLAR), after = i + (two ? 2 : 1);
      if (after < m && kind.get(after) === TICKS && place.get(after) === p + (two ? 2 : 1) && match[after] >= 0) { at = place.get(after); continue; }
      if (two) {
        const from = p + 2, j = pair[i];
        // ("$$$$", also where the run of dollars starts with the end of another: "$a$$$$$")
        if (i + 3 < m && place.get(i + 3) === p + 3 && s.charCodeAt(p + 2) === DOLLAR && s.charCodeAt(p + 3) === DOLLAR) { take(p, from, from, from + 2, true); continue; }
        if (j >= 0) { take(p, from, place.get(j), place.get(j) + 2, true); continue; }
        // (none in its paragraph: a "$$" right after a backslash closes; and one alone on its lines may close further on)
        if (escaped < i) escaped = i;
        while (escaped < m && kind.get(escaped) !== ESCAPED_PAIR && kind.get(escaped) !== EDGE) escaped++;
        if (escaped < m && kind.get(escaped) === ESCAPED_PAIR) { const e = place.get(escaped); take(p, from, e, e + 3, true); continue; }
        if (dollars <= i + 1) dollars = i + 2;
        while (dollars < m && kind.get(dollars) !== PAIR) dollars++;
        if (dollars < m && alone(p, place.get(dollars) + 2) && !hasFence(i, dollars)) { const e = place.get(dollars); take(p, from, e, e + 2, true); continue; }
        at = from;
        continue;
      }
      const from = p + 1, j = match[i], to = j < 0 ? 0 : place.get(j);
      if (j >= 0 && !space(s.charCodeAt(from)) && !space(s.charCodeAt(to - 1)) && !digit(code(to + 1))) take(p, from, to, to + 1, false);
    } else if (k >= PAREN && k < UNPAREN) {
      const j = match[i], single = k >= PAREN + SINGLE, width = single ? 2 : 3;
      // (after one backslash an empty pair is punctuation, "f\(\)")
      if (j < 0 || (single && place.get(j) === p + width)) continue;
      take(p, p + width, place.get(j) - extra.get(j), place.get(j) + width, k === BRACKET || k === BRACKET + SINGLE);
    }
  }
  return found;

  function urlEnd(p: number) { let e = p; while (e < n && !space(s.charCodeAt(e)) && s.charCodeAt(e) !== LT) e++; return e; }
  /** The end of a link's address after the "](" at `p`, or `p`: in <...>, or up to its ")" with a few levels of parentheses in it. */
  function addressEnd(p: number) {
    let e = p + 2, open = 0;
    if (code(e) === LT) { for (e++; e < n; e++) { const c = s.charCodeAt(e); if (c === GT) return e + 1; if (c === NL || c === LT) return p; } return p; }
    for (; e < n; e++) {
      const c = s.charCodeAt(e);
      if (c === BACKSLASH) e++;
      else if (space(c)) return e;
      else if (c === OPEN) { if (++open > 3) return p; }
      else if (c === CLOSE && --open < 0) return e;
    }
    return p;
  }
  /** Whether only spaces and the marks of quotes and lists are before `p` on its line, and only spaces after `end`. */
  function alone(p: number, end: number) {
    let b = p - 1, e = end;
    while (b >= 0 && s.charCodeAt(b) !== NL && " \t>-+*.)0123456789".includes(String.fromCharCode(s.charCodeAt(b)))) b--;
    while (e < n && s.charCodeAt(e) !== NL && space(s.charCodeAt(e))) e++;
    return (b < 0 || s.charCodeAt(b) === NL) && MARKS.test(s.slice(b + 1, p)) && (e >= n || s.charCodeAt(e) === NL);
  }
  /** Whether an edge other than a blank line is between two events. */
  function hasFence(i: number, j: number) {
    for (let k = i; k < j; k++) if (kind.get(k) === EDGE) { let p = place.get(k); while (p < n && (space(s.charCodeAt(p)) || s.charCodeAt(p) === GT) && s.charCodeAt(p) !== NL) p++; if (p < n && s.charCodeAt(p) !== NL) return true; }
    return false;
  }
}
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
/** `src` with its equations out of Marked's way, or null if it has none. */
export function masked(src: string, o: Reading): Masked | null {
  if (!hasMath(src)) return null;
  // (line ends as Marked reads them)
  const s = src.replace(/\r\n|\r/g, "\n"), block = freeBlock(s), all = block ? equations(s, o) : [];
  if (!all.length) return null;
  const ch = (k: number) => String.fromCharCode(block + k), D = ch(DISPLAY), I = ch(INLINE), E = ch(END), N = ch(NEXT);
  const hide = (t: string) => t.replace(/[\0-\x7f]/g, (c) => ch(c.charCodeAt(0)));
  // (in a quote, its lines' ">" are the quote's, as Marked drops them)
  const unquoted = (t: string, quotes: number) => (quotes ? t.replace(new RegExp(`\\n(?: {0,3}>){1,${Math.min(quotes, 1000)}} ?`, "g"), "\n") : t);
  // (a line "```x`" is text, no fence, for its last backtick: an equation that would hide that one is left as it is)
  let line = 0, next = -1;
  const ticked = (at: number) => { while (next < at && next < s.length) { line = next + 1; next = s.indexOf("\n", line); if (next < 0) next = s.length; } return /^[ \t>*+.)\d-]*```/.test(s.slice(line, at)); };
  // (each equation's start and end, in the text and in `s`)
  const runs = new List();
  let text = "", from = 0;
  for (const e of all) {
    if (s.slice(e.at, e.end).includes("`") && ticked(e.at)) continue;
    const tex = unquoted(s.slice(e.from, e.to), e.quotes);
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
    const tex = written(t);
    return `<${tag} class="math${kind === D ? " display" : ""}" data-tex="${esc(tex.trim())}">${esc(written(a) + tex + written(b))}</${tag}>`;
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
