// Where the equations of a Markdown text are (web/markdown.ts), found in one pass over it. Marked asks at each place in
// a text whether an equation starts there, and before each paragraph where the next one is: a search for the closing
// delimiter at each opening one reads the rest of the text each time, which freezes the page on a long line of them.
// Here one pass from the end notes, for every position, where the next closing of each kind is, so every question after
// it is answered at once, however many there are.

/** What a scan reads: a string (the tests count the reads of one). */
export type Source = Pick<string, "length" | "charCodeAt" | "indexOf" | "slice">;
/** An equation: the text up to `end`, its TeX from `from` to `to`. */
export interface Found { from: number; to: number; end: number }

const NL = 10, TAB = 9, SPACE = 32, DOLLAR = 36, OPEN = 40, CLOSE = 41, LEFT = 91, SLASH = 92, RIGHT = 93;

/** Whether a text has an opening delimiter at all. */
export const hasMath = (s: Source) => s.indexOf("$") >= 0 || s.indexOf("\\(") >= 0 || s.indexOf("\\[") >= 0;

export class MathScan {
  private readonly n: number;
  // (each: the first position at or after this one where it stands, or n)
  private readonly dollars: Int32Array; // "$$", neither dollar's backslash its own
  private readonly escapedDollars: Int32Array; // a backslash, then "$$"
  private readonly bracket: Int32Array; // "\]"
  private readonly paren: Int32Array; // "\)"
  private readonly single: Int32Array; // an unescaped "$", or a newline
  private readonly newline: Int32Array;
  private readonly blankLine: Int32Array; // the newline before a blank line or the end
  private readonly opening: Int32Array; // an unescaped "$", "\(" or "\["
  private readonly blocks: Int32Array; // the start of a line on which an equation stands alone
  private readonly escaped: Uint8Array; // after a backslash that isn't itself
  private readonly lineOver: Uint8Array; // only spaces from here to the line's end

  constructor(private readonly src: Source) {
    const n = (this.n = src.length), next = () => new Int32Array(n + 3).fill(n);
    this.dollars = next(); this.escapedDollars = next(); this.bracket = next(); this.paren = next(); this.single = next();
    this.newline = next(); this.blankLine = next(); this.opening = next(); this.blocks = next();
    const escaped = (this.escaped = new Uint8Array(n + 1)), lineOver = (this.lineOver = new Uint8Array(n + 1)), code = new Uint16Array(n + 2);
    for (let i = 0; i < n; i++) {
      code[i] = src.charCodeAt(i);
      if (code[i] === SLASH && !escaped[i]) escaped[i + 1] = 1;
    }
    lineOver[n] = 1;
    for (let i = n - 1; i >= 0; i--) {
      const c = code[i], d = code[i + 1], free = !escaped[i];
      const set = (a: Int32Array, here: boolean) => { a[i] = here ? i : a[i + 1]; };
      set(this.dollars, c === DOLLAR && d === DOLLAR && free);
      set(this.escapedDollars, c === SLASH && free && d === DOLLAR && code[i + 2] === DOLLAR);
      set(this.bracket, c === SLASH && d === RIGHT);
      set(this.paren, c === SLASH && d === CLOSE);
      set(this.single, (c === DOLLAR && free) || c === NL);
      set(this.newline, c === NL);
      set(this.blankLine, c === NL && !!lineOver[i + 1]);
      set(this.opening, free && (c === DOLLAR || (c === SLASH && (d === OPEN || d === LEFT))));
      lineOver[i] = c === NL || (lineOver[i + 1] && (c === SPACE || c === TAB)) ? 1 : 0;
    }
    for (let i = n - 1; i > 0; i--) this.blocks[i] = code[i - 1] === NL && this.block(i) ? i : this.blocks[i + 1];
  }

  /** The display equation at `p`, as JupyterLab reads one. `$$...$$`: up to the first `$$` that isn't in an escape (`\$`
   * is a dollar sign of the equation, `$$\$$$` is one dollar), and empty for `$$$$`; where none closes it in its
   * paragraph, a `$$` right after a backslash does (`$$a\$$`). `\[...\]`: up to the first `\]`, in its paragraph. A
   * backslash that escapes the closing is left out of the TeX. */
  display(p: number): Found | null {
    const from = p + 2;
    if (this.is(p, DOLLAR, DOLLAR)) {
      const close = this.dollars[from], loose = this.escapedDollars[from], blank = this.blankLine[from];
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
    const from = p + 1, to = this.single[from];
    if (to >= this.n || to === from || this.src.charCodeAt(to) !== DOLLAR || /\s/.test(this.src.slice(from, from + 1) + this.src.slice(to - 1, to)) || /\d/.test(this.src.slice(to + 1, to + 2))) return null;
    return { from, to, end: to + 1 };
  }
  /** The display equation that stands alone on its lines from the line start `p`, its `end` after its newline. */
  block(p: number): Found | null {
    let at = p;
    while (at < p + 3 && at < this.n && this.src.charCodeAt(at) === SPACE) at++;
    const m = this.display(at);
    if (!m) return null;
    return this.lineOver[m.end] ? { ...m, end: Math.min(this.newline[m.end] + 1, this.n) } : null;
  }
  /** Where the next opening delimiter is, or -1. */
  nextOpening(p: number): number { return this.opening[p] < this.n ? this.opening[p] : -1; }
  /** Where the next line after `p` with an equation alone on it starts, in the same paragraph, or -1. (Marked
   * takes a paragraph cut for a later one to go on, and joins the next to it) */
  nextBlock(p: number): number {
    const at = this.blocks[Math.min(p + 1, this.n)];
    return at < this.n && at <= this.blankLine[p] ? at : -1;
  }

  private is(p: number, a: number, b: number) { return p + 1 < this.n && this.src.charCodeAt(p) === a && this.src.charCodeAt(p + 1) === b; }
  private upTo(closing: Int32Array, from: number): Found | null {
    const at = closing[from];
    return at < this.n && at < this.blankLine[from] ? { from, to: this.escaped[at] ? at - 1 : at, end: at + 2 } : null;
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
