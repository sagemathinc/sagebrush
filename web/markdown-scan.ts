// Where the equations of a Markdown text are (web/markdown.ts), found in one pass over it. Marked asks at each place in
// a text whether an equation starts there, and before each paragraph where the next one is: a search for the closing
// delimiter at each opening one reads the rest of the text each time, which freezes the page on a long line of them.
// Here one pass notes where each kind of delimiter stands, so every question after it is a look into short sorted
// lists. Only the places are kept, never a table as long as the text: a text in a quote or a list is read again at each
// level around it, and the scans of all the levels are kept while the innermost is read.

/** What a scan reads: a string (the tests count the reads of one). */
export type Source = Pick<string, "length" | "charCodeAt" | "indexOf" | "slice">;
/** An equation: the text up to `end`, its TeX from `from` to `to`. */
export interface Found { from: number; to: number; end: number }

const TAB = 9, SPACE = 32, DOLLAR = 36, OPEN = 40, CLOSE = 41, LEFT = 91, SLASH = 92, RIGHT = 93;

/** Whether a text has an opening delimiter at all. */
export const hasMath = (s: Source) => s.indexOf("$") >= 0 || s.indexOf("\\(") >= 0 || s.indexOf("\\[") >= 0;

/** Places in a text, in order. */
class Places {
  private at = new Int32Array(4);
  private n = 0;
  private last = 0; // (where the last answer was: the next is mostly there or just after)
  get count() { return this.n; }
  get(i: number) { return this.at[i]; }
  push(p: number) {
    if (this.n === this.at.length) { const more = new Int32Array(2 * this.n); more.set(this.at); this.at = more; }
    this.at[this.n++] = p;
  }
  has(p: number) { const i = this.from(p); return i < this.n && this.at[i] === p; }
  /** The index of the first place at or after `p`; count if there is none. */
  from(p: number): number {
    // (steps that double from the last answer, then halves between them)
    let lo = this.last, hi = lo, step = 1;
    if (lo < this.n && this.at[lo] < p) {
      do { lo = hi + 1; hi += step; step *= 2; } while (hi < this.n && this.at[hi] < p);
      hi = Math.min(hi, this.n);
    } else {
      while (lo > 0 && this.at[lo - 1] >= p) { hi = lo - 1; lo = Math.max(0, hi - step); step *= 2; }
    }
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.at[mid] < p) lo = mid + 1; else hi = mid;
    }
    return (this.last = lo);
  }
}

export class MathScan {
  private readonly n: number;
  private readonly dollar = new Places(); // an unescaped "$"
  private readonly dollars = new Places(); // "$$", neither dollar's backslash its own
  private readonly escapedDollars = new Places(); // a backslash, then "$$"
  private readonly bracket = new Places(); // "\]"
  private readonly paren = new Places(); // "\)"
  private readonly escapedClosing = new Places(); // a "\\]" or "\\)" whose backslash is itself escaped
  private readonly opening = new Places(); // an unescaped "\(" or "\["
  private readonly newline = new Places();
  private readonly over = new Places(); // for each newline, then the end: from where its line has only spaces
  private readonly blankLine = new Places(); // the newline before a blank line or the end
  private readonly blocks = new Places(); // the start of a line on which an equation stands alone

  constructor(private readonly src: Source) {
    const n = (this.n = src.length);
    const find = (c: string, from: number) => { const at = src.indexOf(c, from); return at < 0 ? n : at; };
    // (a line's end at `end`, the line from `start`)
    const line = (start: number, end: number) => {
      let over = end;
      while (over > start) { const c = src.charCodeAt(over - 1); if (c !== SPACE && c !== TAB) break; over--; }
      this.over.push(over);
      if (start > 0 && over === start) this.blankLine.push(start - 1);
    };
    let start = 0, escaped = -1, d = find("$", 0), s = find("\\", 0), l = find("\n", 0);
    for (let i = Math.min(d, s, l); i < n; i = Math.min(d, s, l)) {
      const free = i !== escaped;
      if (i === d) {
        d = find("$", i + 1);
        if (free) { this.dollar.push(i); if (d === i + 1 && d < n) this.dollars.push(i); }
      } else if (i === l) {
        l = find("\n", i + 1);
        this.newline.push(i);
        line(start, i);
        start = i + 1;
      } else {
        s = find("\\", i + 1);
        const c = i + 1 < n ? src.charCodeAt(i + 1) : 0;
        if (c === RIGHT) this.bracket.push(i);
        else if (c === CLOSE) this.paren.push(i);
        if (!free) { if (c === RIGHT || c === CLOSE) this.escapedClosing.push(i); continue; }
        escaped = i + 1;
        if (c === OPEN || c === LEFT) this.opening.push(i);
        else if (c === DOLLAR && i + 2 < n && src.charCodeAt(i + 2) === DOLLAR) this.escapedDollars.push(i);
      }
    }
    line(start, n);
    for (let k = 0; k < this.newline.count; k++) {
      const p = this.newline.get(k) + 1;
      if (p < n && this.block(p)) this.blocks.push(p);
    }
  }

  // (the first of a kind at or after `p`, or n)
  private next(places: Places, p: number) { const i = places.from(p); return i < places.count ? places.get(i) : this.n; }

  /** The display equation at `p`, as JupyterLab reads one. `$$...$$`: up to the first `$$` that isn't in an escape (`\$`
   * is a dollar sign of the equation, `$$\$$$` is one dollar), and empty for `$$$$`; where none closes it in its
   * paragraph, a `$$` right after a backslash does (`$$a\$$`). `\[...\]`: up to the first `\]`, in its paragraph. A
   * backslash that escapes the closing is left out of the TeX. */
  display(p: number): Found | null {
    const from = p + 2;
    if (this.is(p, DOLLAR, DOLLAR)) {
      const close = this.next(this.dollars, from), loose = this.next(this.escapedDollars, from), blank = this.next(this.blankLine, from);
      if (loose < blank && close >= blank) return { from, to: loose, end: loose + 3 };
      return close < this.n ? { from, to: close, end: close + 2 } : null;
    }
    return this.is(p, SLASH, LEFT) ? this.upTo(this.bracket, from) : null;
  }
  /** The equation in the line at `p`: `$x$`, with no space just inside the dollars and no digit right after (prices),
   * or `\(...\)`, read as `\[...\]` is. */
  inline(p: number): Found | null {
    if (this.is(p, SLASH, OPEN)) return this.upTo(this.paren, p + 2);
    if (p >= this.n || this.src.charCodeAt(p) !== DOLLAR) return null;
    const from = p + 1, to = this.next(this.dollar, from);
    if (to >= this.n || to === from || to > this.next(this.newline, from) || /\s/.test(this.src.slice(from, from + 1) + this.src.slice(to - 1, to)) || /\d/.test(this.src.slice(to + 1, to + 2))) return null;
    return { from, to, end: to + 1 };
  }
  /** The display equation that stands alone on its lines from the line start `p`, its `end` after its newline. */
  block(p: number): Found | null {
    let at = p;
    while (at < p + 3 && at < this.n && this.src.charCodeAt(at) === SPACE) at++;
    const m = this.display(at);
    if (!m) return null;
    const line = this.newline.from(m.end);
    return m.end >= this.over.get(line) ? { ...m, end: line < this.newline.count ? this.newline.get(line) + 1 : this.n } : null;
  }
  /** Where the next opening delimiter is, or -1. */
  nextOpening(p: number): number {
    const at = Math.min(this.next(this.dollar, p), this.next(this.opening, p));
    return at < this.n ? at : -1;
  }
  /** Where the next line after `p` with an equation alone on it starts, in the same paragraph, or -1. (Marked
   * takes a paragraph cut for a later one to go on, and joins the next to it) */
  nextBlock(p: number): number {
    const at = this.next(this.blocks, p + 1);
    return at < this.n && at <= this.next(this.blankLine, p) ? at : -1;
  }

  private is(p: number, a: number, b: number) { return p + 1 < this.n && this.src.charCodeAt(p) === a && this.src.charCodeAt(p + 1) === b; }
  private upTo(closing: Places, from: number): Found | null {
    const at = this.next(closing, from);
    return at < this.n && at < this.next(this.blankLine, from) ? { from, to: this.escapedClosing.has(at) ? at - 1 : at, end: at + 2 } : null;
  }
}

/** The scan of the text a Marked lexer is reading, and the place in it, for an extension's `src` (the rest of that
 * text). A lexer reads texts inside texts (a quote's, a link's), each with its own scan, made when first asked for. */
export function scans(source: (s: string) => Source = (s) => s) {
  type Text = { src: string; scan?: MathScan | null };
  const reading = new WeakMap<object, Text[]>();
  const begin = (lexer: any, src: string) => {
    const texts: Text[] = [{ src }];
    reading.set(lexer, texts);
    for (const name of ["blockTokens", "inlineTokens"]) {
      const read = lexer[name];
      lexer[name] = function (text: string, ...rest: unknown[]) {
        texts.push({ src: text });
        try { return read.call(this, text, ...rest); } finally { texts.pop(); }
      };
    }
    return texts;
  };
  // (whether `rest` is what is left of `text`: by its length and its first characters, a constant's work)
  const isRestOf = (rest: Source, text: string) => {
    const at = text.length - rest.length;
    if (at < 0) return false;
    for (let i = 0; i < 8 && i < rest.length; i++) if (rest.charCodeAt(i) !== text.charCodeAt(at + i)) return false;
    return true;
  };
  // (`tokenizer`: whether an equation starts right here is asked, which no scan is made for where none can: quotes in
  //  quotes are read again at each level)
  return (lexer: object, rest: Source, tokenizer = false): { scan: MathScan; at: number } | null => {
    const texts = reading.get(lexer) ?? begin(lexer, rest.slice(0));
    if (tokenizer) {
      let i = 0;
      while (i < 3 && i < rest.length && rest.charCodeAt(i) === SPACE) i++;
      if (i >= rest.length || (rest.charCodeAt(i) !== DOLLAR && rest.charCodeAt(i) !== SLASH)) return null;
    }
    let text = texts[texts.length - 1];
    if (!isRestOf(rest, text.src)) text = texts[texts.length - 1] = { src: rest.slice(0) };
    if (text.scan === undefined) {
      const s = source(text.src);
      text.scan = hasMath(s) ? new MathScan(s) : null;
    }
    return text.scan && { scan: text.scan, at: text.src.length - rest.length };
  };
}
