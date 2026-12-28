// preparse("..."): Sage's syntax rewritten as Python text, as Sage 10.10 prints it.
//
//   preparseText("R.<x> = QQ[]; f = x^2")    "R = QQ['x']; (x,) = R._first_ngens(1); f = x**Integer(2)"
//   preparseFileText("x = 2^3\n")            the same with the numbers made once, on a line at the top
//
// Rewritten from public sources: the manual's page on sage.repl.preparse and its faq, and printed answers of Sage 10.10
// (test/fixtures/pyparse-sage/text-answers.json).
//
// Each form writes its replacement over its own place in the text; everything else stays as typed, blanks and comments
// too.  What single words and signs mean (numbers, ^, x.0, .., the brackets around a range) comes from the tokenizer, what
// needs a statement or an operand comes from the tree of parseSage: R.<x> = v, f(x) = e, implicit products, and the
// numbers of a match statement's patterns, which are Python's.  A text that parseSage refuses gets the tokens' part
// alone, and what the tokenizer refuses stays as typed: Sage never refuses here.
import { KEYWORDS } from "./parser.gen";
import { E_ERROR, E_OK, TokState, decodeBytes, type RawToken, type SageSyntax } from "./lexer";
import { PegenError } from "./pegen";
import { MAX_DIGITS, parseSage } from "./sage";
import { namedPart, numberParts } from "./sage-actions";
import * as T from "./sage-tokens.gen";

/** preparse's own options, by its manual's names and with its defaults. */
export interface TextOptions {
  /** false: go on in a string or bracket that the call before left open.  OPEN: the manual says nothing about it. */
  reset?: boolean;
  /** `time x = 1` prints the time it took (in a file always) */
  do_time?: boolean;
  /** one "sage:" or ">>>" at the start of the text is taken off */
  ignore_prompts?: boolean;
  /** false: numbers stay as typed */
  numeric_literals?: boolean;
  /** the level of implicit_multiplication(): true is 5; 0 or false (the default): off */
  implicit?: number | boolean;
  /** (ours) for a Python session, where a number stays Python's: whole numbers as typed, but QQ(1)/2 for a quotient of
   *  two, QQ(2)**-1, and Integer(5).factor() for a method of one */
  python?: boolean;
}

interface Tok {
  type: number;
  start: number;
  end: number;
  level: number;
  product: boolean; // an implicit product with the token before
  sage: boolean; // not in a t-string, whose text Sage leaves alone
}
interface Edit {
  start: number;
  end: number;
  text: string;
  joins?: boolean; // a continued line's end, where two words may meet
}

const NL = 10, BACKSLASH = 92, HASH = 35;
const isBlank = (c: number) => c === 32 || c === 9 || c === 12;
const isWord = (c: number) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || c === 95 || (c >= 97 && c <= 122) || c >= 128;
const isDigit = (c: number) => c >= 48 && c <= 57;

/** The tokenizer for a text with many errors on one line: they get no column, and going on doesn't read the line again. */
class Reader extends TokState {
  private line = -1; // (the start of a line that is known to end where the window ends)

  syntaxerrorRange(msg: string): number {
    if (this.done === E_ERROR) return T.ERRORTOKEN;
    this.error = { type: "SyntaxError", msg, lineno: this.lineno, offset: 0, text: "", end_lineno: this.lineno, end_offset: 0 };
    this.done = E_ERROR;
    return T.ERRORTOKEN;
  }

  resume(at: number): void {
    if (at < this.lineStart || at >= this.inp || (this.line !== this.lineStart && this.buf.indexOf(NL, this.lineStart) < this.inp - 1)) return super.resume(at);
    this.line = this.lineStart;
    this.done = E_OK;
    this.error = null;
    this["tail"] = null;
    this.atbol = 0;
    this.start = -1;
    this.cur = at;
  }
}

/** All tokens of a text, right or wrong: what the tokenizer refuses is passed over. */
class Tokens {
  buf: Uint8Array;
  list: Tok[] = [];
  end: number; // the text's end, without the line end the tokenizer may add

  constructor(source: string, syntax: SageSyntax) {
    const t = new Reader(source, { syntax });
    this.buf = t.buf;
    this.end = t.buf.length - (t.addedNewline ? 1 : 0);
    const raw: RawToken = { type: 0, start: -1, end: -1, level: 0, lineno: 0, col_offset: 0, end_lineno: 0, end_col_offset: 0, metadata: null } as RawToken;
    let last = 0, resumed = -1;
    const strings: boolean[] = []; // (the open f- and t-strings: whether it is a t-string)
    for (;;) {
      const type = t.get(raw);
      if (type === T.ENDMARKER) break;
      if (type === T.ERRORTOKEN) {
        let at = this.after(t, last);
        if (at < 0) break;
        at = Math.max(at, resumed + 1); // (never twice at one place)
        if (at >= this.end) break;
        t.resume(at);
        last = resumed = at;
        continue;
      }
      if (raw.start < 0) continue; // (INDENT, DEDENT)
      if (type === T.TSTRING_START || type === T.FSTRING_START) strings.push(type === T.TSTRING_START);
      const sage = !strings.includes(true);
      if (type === T.TSTRING_END || type === T.FSTRING_END) strings.pop();
      this.list.push({ type, start: raw.start, end: raw.end, level: raw.level, product: raw.metadata === "*" && (type === T.NAME || type === T.NUMBER), sage });
      last = Math.max(last, raw.end);
    }
  }

  /** Where to go on after an error; -1: nowhere (Sage leaves all that follows an open quote as it is). */
  private after(t: Reader, last: number): number {
    const message = t.error?.msg ?? "", inString = t.insideFString();
    if (t.error === null) return this.skipBlanks(Math.max(last, t.lineStart)); // (an indentation that fits nothing)
    if (/unterminated|null bytes|too many nested [^p]|too deeply|newlines are not|expecting/.test(message)) return -1;
    let at = inString ? last : this.skipBlanks(last);
    if (at >= this.end) return -1;
    const word = at + (this.buf[at] === 46 && isDigit(this.buf[at + 1]) ? 1 : 0);
    if (!isWord(this.buf[word])) return at + 1;
    const number = isDigit(this.buf[word]);
    for (at = word; at < this.end && isWord(this.buf[at]); ) at++;
    if (number && this.buf[at] === 46 && isDigit(this.buf[at + 1])) for (at++; at < this.end && isWord(this.buf[at]); ) at++;
    return at;
  }

  /** From `at` over blanks, line ends, continued lines and comments. */
  private skipBlanks(at: number): number {
    for (; at < this.end; at++) {
      const c = this.buf[at];
      if (c === HASH) while (at + 1 < this.end && this.buf[at + 1] !== NL) at++;
      else if (!isBlank(c) && c !== NL && !(c === BACKSLASH && this.buf[at + 1] === NL)) break;
    }
    return at;
  }

  text(t: { start: number; end: number }): string {
    return decodeBytes(this.buf, t.start, t.end);
  }

  /** The first token that starts at byte `at` or after it. */
  from(at: number): number {
    let a = 0, b = this.list.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.list[m].start < at) a = m + 1;
      else b = m;
    }
    return a;
  }

  /** The end of the statement whose last token ends at `at`: up to its ";", comment or line end. */
  statementEnd(at: number): number {
    while (at < this.end && (isBlank(this.buf[at]) || (this.buf[at] === BACKSLASH && at + 1 < this.end && this.buf[at + 1] === NL))) at += this.buf[at] === BACKSLASH ? 2 : 1;
    return at;
  }
}

const TIME = "__time__ = cputime(); __wall__ = walltime(); ";
const TIMED = 'print("Time: CPU {:.2f} s, Wall: {:.2f} s".format(cputime(__time__), walltime(__wall__)))';

/** Whether the word after the name `time`, token i, goes on with an expression, as in `time is x`: then Python reads the
 *  name.  (Sage takes every word for a statement's first.) */
function goesOn(tokens: Tokens, i: number): boolean {
  const { list } = tokens, word = (k: number) => (k < list.length && list[k].type === T.NAME ? tokens.text(list[k]) : "");
  switch (word(i)) {
    case "and": case "or": case "is": case "in": return true;
    case "not": return word(i + 1) === "in";
    case "if": // (a value if there is an `else`, a statement if there is a ":")
      for (let k = i + 1; k < list.length && list[k].type !== T.NEWLINE; k++) {
        if (list[k].level > list[i].level) continue;
        if (list[k].type === T.COLON || list[k].type === T.SEMI) return false;
        if (word(k) === "else") return true;
      }
  }
  return false;
}

/** Without the word `time` of `time x = 1`; where such a statement now starts.  (`ends`: the text's line ends.) */
function takeTime(source: string, syntax: SageSyntax, numbers: boolean, ends: string[]): { source: string; timed: number[]; ends: string[] } {
  const tokens = new Tokens(source, syntax), { list, buf } = tokens;
  const timed: number[] = [], left: string[] = [];
  let out = "", at = 0, taken = 0, first = true, line = 0, seen = 0;
  const lines = (to: number, keep: boolean) => {
    for (; seen < to; seen++) if (buf[seen] === NL) (keep ? left : []).push(ends[line++] ?? "\n");
  };
  // (Sage looks for a word, after its own changes: .5 is RealNumber('.5') then, .5r is .5)
  const word = (t: Tok) => isWord(buf[t.start]) || t.type === T.ELLIPSIS || (t.type === T.NUMBER && numbers && !/[rRlL]/.test(tokens.text(t)));
  list.forEach((t, i) => {
    const next = list[i + 1];
    if (first && t.type === T.NAME && next && next.start > t.end && word(next) && tokens.text(t) === "time") {
      let blanks = true;
      for (let k = t.end; k < next.start; k++) blanks &&= buf[k] === 32 || (buf[k] === BACKSLASH && buf[k + 1] === NL) || (buf[k] === NL && buf[k - 1] === BACKSLASH);
      if (blanks && !goesOn(tokens, i + 1)) {
        lines(t.start, true);
        lines(next.start, false);
        out += decodeBytes(buf, at, t.start);
        taken += next.start - t.start;
        at = next.start;
        timed.push(next.start - taken);
      }
    }
    first = t.type === T.NEWLINE || (t.type === T.SEMI && t.level === 0) || (first && t.type === T.ELLIPSIS);
  });
  if (timed.length === 0) return { source, timed, ends };
  lines(tokens.end, true);
  return { source: out + decodeBytes(buf, at, tokens.end), timed, ends: left };
}

/** Whether `e` says that the stack is full: V8's and WebKit's words, and Firefox's. */
const stackFull = (e: any) => (e instanceof RangeError && /call stack/i.test(e.message)) || (e?.name === "InternalError" && /recursion/i.test(e.message));

/** Statements, and how many lines of their tree's text stand before the text's first line (negative: the text starts
 *  before them). */
type Read = { body: any[]; lines: number };

/** The statement of a text; null: it doesn't parse.  A text with more brackets, words or signs in each other than the
 *  parser has stack for is read in pieces, and "deep" is a piece that is still too deep. */
function read(text: string, o: { implicit: number; file: boolean }, lines: number): Read | null | "deep" {
  const attempt = (t: string) => {
    try {
      return parseSage(t, "exec", { implicit: o.implicit, file: o.file }).body as any[];
    } catch (e) {
      if (e instanceof PegenError) return null;
      if (stackFull(e)) return "deep";
      throw e;
    }
  };
  const body = attempt(text);
  if (body !== null) return body === "deep" ? body : { body, lines };
  // (a piece from inside a block)
  if (/^(?:[ \t\f]*(?:#[^\n]*)?\n)*[ \t]+[^\s#]/.test(text)) {
    const inner = attempt("if 1:\n" + text);
    if (inner === null) return null;
    if (inner === "deep") return "deep";
    return { body: [...inner[0].body, ...inner.slice(1)], lines: lines + 1 };
  }
  // ("..." before a statement: a prompt)
  if (/^[ \t\n]*\.\.\./.test(text)) return read(text.replace("...", "   "), o, lines);
  return null;
}

/** From this many numbers on a file has them on lines of their own. */
const MANY = 500;

/** What has to stand between two pieces of text that a continued line held apart: `return` and RealNumber('.5'), 5 and .real. */
function between(a: string, b: string): string {
  const last = a.charCodeAt(a.length - 1), first = b.charCodeAt(0);
  if (!isWord(last)) return "";
  if (isWord(first)) return " ";
  if (first !== 46 || !isDigit(last)) return "";
  let i = a.length - 1;
  while (i >= 0 && isWord(a.charCodeAt(i))) i--;
  return isDigit(a.charCodeAt(i + 1)) && a[i] !== "." && !/^0[xXoObB]/.test(a.slice(i + 1, i + 3)) ? " " : "";
}

class Writer {
  private tokens: Tokens;
  private buf: Uint8Array;
  private edits: Edit[] = [];
  private lineStarts: number[] = [0];
  private pythons = new Set<number>(); // where a pattern's numbers start
  private named = new Map<number, string>(); // the ends of numbers and generators that get the names of R.<x> = v, for their ")"
  private integers = new Set<number>(); // (python) where the whole numbers start that need Integer(...)
  private products: Set<number> | null = null; // the places of implicit products; null: wherever the tokenizer sees one
  private quote: string | null; // for RealNumber('1.5'), null: no quote is safe
  constants: Map<string, string> | null; // a file's numbers, by name
  private future = -1; // the end of the last `from __future__ import`

  private returns = new Map<number, string>(); // the places of the line ends that aren't "\n", and what was typed

  constructor(private source: string, private o: { implicit: number; numbers: boolean; file: boolean; timed: number[]; ends?: string[]; python?: boolean }) {
    const syntax = { implicit: o.implicit, prompts: false, keywords: KEYWORDS as Record<string, number> };
    this.tokens = new Tokens(source, syntax);
    this.buf = this.tokens.buf;
    this.constants = o.file ? new Map() : null;
    this.quote = this.safeQuote();
    if (o.ends?.some((e) => e !== "\n")) {
      for (let i = this.buf.indexOf(NL), k = 0; k < o.ends.length; i = this.buf.indexOf(NL, i + 1), k++) if (o.ends[k] !== "\n") this.returns.set(i, o.ends[k]);
    }
  }

  private put(start: number, end: number, text: string): void {
    this.edits.push({ start, end, text });
  }

  /** The quote that no f-string of the text begins with (Python before 3.12 refused it inside). */
  private safeQuote(): string | null {
    let single = true, double = true;
    for (const t of this.tokens.list) {
      if (t.type !== T.FSTRING_START || !t.sage) continue;
      const q = /(['"])\1*$/.exec(this.tokens.text(t))![0];
      if (q === "'") single = false;
      if (q === '"') double = false;
    }
    return single ? "'" : double ? '"' : null;
  }

  private quoted(digits: string): string {
    if (this.o.file) return `'${digits}'`;
    return this.quote === null ? `str().join(map(chr, [${[...digits].map((c) => c.charCodeAt(0)).join(", ")}]))` : this.quote + digits + this.quote;
  }

  private number(t: Tok, next: Tok | undefined, times: boolean): string {
    const [typed, suffix] = numberParts(this.tokens.text(t)), imaginary = suffix.includes("j");
    // (with implicit multiplication Sage prints 2E5 as 2e5, but 2.E5 as typed)
    const digits = this.o.implicit && !/^0[xX]/.test(typed) ? typed.replace(/([0-9])E/, "$1e") : typed;
    if (/^[0-9_]+[rRlL]+\./.test(this.tokens.text(t)) && !/[rl]/.test(numberParts("0" + this.tokens.text(t).replace(/^[^.]+/, ""))[1])) {
      return digits + (imaginary ? this.tokens.text(t).slice(-1) : "") + (this.o.file && !times ? " " : ""); // (5r.0j is 5.0j)
    }
    if (/[rl]/.test(suffix)) {
      // ("5r.real" is 5 .real; a file has a blank after each number, but not before an implicit product's "*")
      const blank = (this.o.file && !times) || (!imaginary && /^[0-9_]+$/.test(digits) && next?.type === T.DOT && next.start === t.end);
      return digits + (imaginary ? "J" : "") + (blank ? " " : "");
    }
    // (python: whole numbers as typed, but where names or a method need Sage's, or Python can't read one so long)
    const typedWhole = this.o.python && !this.integers.has(t.start) && !this.named.has(t.end);
    let made: string;
    if (imaginary) made = `ComplexNumber(0, ${this.quoted(digits)})`;
    else if (/^0[xXoObB]/.test(digits)) made = typedWhole ? digits : `Integer(${digits})`;
    else if (/^[0-9_]+$/.test(digits)) {
      const plain = digits.replace(/^[0_]+(?=.)/, "");
      const long = plain.replace(/_/g, "").length > MAX_DIGITS;
      if (typedWhole && !long) return this.quotient(t, next) ? `QQ(${plain})` : plain;
      made = `Integer(${long ? this.quoted(plain) : plain})`;
    } else made = `RealNumber(${this.quoted(digits)})`;
    if (this.constants === null) return made;
    const name = "_sage_const_" + digits.replace(/\./g, "p").replace(/-/g, "n").replace(/\+/g, "") + (imaginary ? "j" : "");
    this.constants.set(name, made); // (1e1 and 1e+1 have one name: the last one's spelling, at the first one's place)
    return times ? name : name + " ";
  }

  /** Integer(5, names=('x',)) at the end of R.<x> = v; a file's number has no blank after it there. */
  private numberNamed(t: Tok, made: string): string {
    const names = this.named.get(t.end);
    return names === undefined ? made : made.trimEnd().replace(/\)$/, () => names);
  }

  /** Whether an implicit product stands before token i. */
  private times(i: number): boolean {
    const t = this.tokens.list[i];
    return t !== undefined && (this.products === null ? t.product || t.type === T.SAGE_TIMES : this.products.has(i));
  }

  /** Whether the text has a ".." that is no range, as `from .. import a`: then Sage leaves each "..." as it is. */
  private looseDots(): boolean {
    const { list } = this.tokens, open: number[] = [];
    return list.some((t, i) => {
      if (t.type === T.LPAR || t.type === T.LSQB || t.type === T.LBRACE) open.push(t.type);
      else if (t.type === T.RPAR || t.type === T.RSQB || t.type === T.RBRACE) open.pop();
      else if (t.type === T.SAGE_RANGE) return open.length === 0 || open[open.length - 1] === T.LBRACE;
      else if (t.type === T.DOT) return list[i + 1]?.type === T.DOT && list[i + 1].start === t.end;
      return false;
    });
  }

  /** (python) In a text without a tree: whether whole number `t` is all that is divided by one, or has a power -n. */
  private quotient(t: Tok, next: Tok | undefined): boolean {
    if (this.products !== null) return false;
    const { list } = this.tokens, i = this.tokens.from(t.start), over = list[i + 2], before = list[i - 1]?.type;
    if (next?.type === T.DOUBLESTAR || next?.type === T.CIRCUMFLEX) return this.tokens.text(next) !== "^^" && over?.type === T.MINUS;
    if (next?.type !== T.SLASH) return false;
    if (over?.type !== T.NUMBER || !/^(?:[0-9_]+|0[xXoObB]\w+)$/.test(this.tokens.text(over))) return false;
    return ![T.DOUBLESTAR, T.CIRCUMFLEX, T.PERCENT, T.DOUBLESLASH, T.AT].includes(before);
  }

  /** (python) Whether the value of `n` is one of Python's ints where Sage has an Integer: whole numbers and their sums. */
  private whole(n: any): boolean {
    for (;;) {
      if (n._type === "SageNumber") return n.kind === "Integer";
      if (n._type === "UnaryOp" && (n.op._type === "USub" || n.op._type === "UAdd")) n = n.operand;
      else if (n._type === "BinOp" && ["Add", "Sub", "Mult", "Mod", "FloorDiv", "Pow"].includes(n.op._type)) {
        if (!this.whole(n.right) || (n.op._type === "Pow" && n.right._type === "UnaryOp")) return false;
        n = n.left;
      } else return false;
    }
  }

  /** (python) `kind(...)` around the value of `n`, for what Python's ints do not do as Sage's. */
  private wrap(n: any, kind: "QQ" | "Integer"): void {
    if (kind === "Integer" && n._type === "SageNumber") return void this.integers.add(this.first(n)); // (Integer(5).factor())
    this.put(this.first(n), this.first(n), `${kind}(`);
    this.put(this.last(n), this.last(n), ")");
  }

  /** The words and signs. */
  private signs(): void {
    const { list } = this.tokens, open: { t: Tok; dots: number[] }[] = [];
    const timed = new Set(this.o.timed), loose = this.looseDots();
    let prompts = 0; // (how many "..." begin the text; in a file its numbers stand before them)
    if (!/^\s*\.\.\./.test(this.source) || (this.constants !== null && list.some((t) => t.type === T.NUMBER && !this.pythons.has(t.start) && !/[rRlL]/.test(this.tokens.text(t))))) prompts = -1;
    const adjacent = (a: Tok | undefined, b: Tok | undefined) => a !== undefined && b !== undefined && a.end === b.start;
    for (let i = 0; i < list.length; i++) {
      const t = list[i], prev = list[i - 1], next = list[i + 1];
      if (!t.sage) continue;
      const word = adjacent(prev, t) && prev.type === T.NAME ? " " : ""; // ("else.5")
      if (this.times(i)) {
        this.put(prev.end, t.type === T.SAGE_TIMES ? next.start : t.start, "*");
      }
      switch (t.type) {
        case T.NUMBER:
          if (!this.o.numbers) break;
          if (!this.pythons.has(t.start)) this.put(t.start, t.end, word + this.numberNamed(t, this.number(t, next, this.times(i + 1))));
          else {
            const typed = this.tokens.text(t);
            if (/[rl]/.test(numberParts(typed)[1])) this.put(t.start, t.end, word + this.number(t, next, false));
            else if (/^[0_][0-9_]*[1-9][0-9_]*$/.test(typed)) this.put(t.start, t.end, word + typed.replace(/^[0_]+/, "")); // (007)
          }
          break;
        case T.DOUBLESTAR: case T.DOUBLESTAREQUAL: case T.CIRCUMFLEX: case T.CIRCUMFLEXEQUAL: {
          const typed = this.tokens.text(t), text = typed.startsWith("^^") ? typed.slice(1) : typed.replace(/^\^/, "**");
          if (text !== typed) this.put(t.start, t.end, text);
          break;
        }
        case T.SAGE_GEN: {
          const typed = this.tokens.text(t), n = /^\.([0-9]+)/.exec(typed)![1];
          this.put(t.start, t.end, `.gen(${n}${this.named.get(t.end) ?? ")"}` + (this.o.file && typed.length > n.length + 1 && !this.named.has(t.end) ? " " : ""));
          break;
        }
        case T.ELLIPSIS:
          // (at the very start it is a prompt; `from ... import x` is Python's)
          if (loose) break;
          if (!(i === prompts && !timed.has(t.start) && (prompts++, true)) && !this.inImport(i)) this.put(t.start, t.end, word + "Ellipsis" + (adjacent(t, next) && isWord(this.buf[next.start]) ? " " : ""));
          break;
        case T.SAGE_RANGE:
          if (open.length > 0) open[open.length - 1].dots.push(i);
          break;
        case T.LPAR: case T.LSQB: case T.LBRACE:
          open.push({ t, dots: [] });
          break;
        case T.RPAR: case T.RSQB: case T.RBRACE: {
          const o = open[open.length - 1];
          if (o === undefined || o.t.type !== (t.type === T.RPAR ? T.LPAR : t.type === T.RSQB ? T.LSQB : T.LBRACE)) break; // (one that fits nothing)
          open.pop();
          if (o.dots.length === 0 || t.type === T.RBRACE) break;
          this.put(o.t.start, o.t.end, o.t.type === T.LSQB ? "(ellipsis_range(" : "(ellipsis_iter(");
          this.put(t.start, t.end, "))");
          for (const d of o.dots) this.dots(d);
        }
      }
    }
  }

  private onlyBlanks(from: number, to: number): boolean {
    for (let i = from; i < to; i++) if (!isBlank(this.buf[i]) && this.buf[i] !== NL && this.buf[i] !== BACKSLASH) return false;
    return true;
  }

  /** The ".." of a range: "Ellipsis" between commas, those typed beside it drawn to it. */
  private dots(i: number): void {
    const { list } = this.tokens, t = list[i], prev = list[i - 1], next = list[i + 1];
    let { start, end } = t, before = ",", after = ",";
    if (prev.type === T.COMMA) {
      before = "";
      if (this.onlyBlanks(prev.end, start)) start = prev.end; // (else a comment stands between)
    }
    if (next.type === T.COMMA) {
      after = "";
      if (this.onlyBlanks(end, next.start)) end = next.start;
    }
    this.put(start, end, before + "Ellipsis" + after);
  }

  private inImport(i: number): boolean {
    const { list } = this.tokens;
    let k = i - 1;
    while (k >= 0 && (list[k].type === T.DOT || list[k].type === T.ELLIPSIS || list[k].type === T.SAGE_RANGE)) k--;
    if (k < 0 || list[k].type !== T.NAME || this.tokens.text(list[k]) !== "from") return false;
    return k === 0 || [T.NEWLINE, T.SEMI, T.COLON].includes(list[k - 1].type); // (not `yield from` and `raise x from`)
  }

  /** Lines continued with a backslash become one line (not where the line end is \r\n or \r: as Sage). */
  private continued(): void {
    let at = 0;
    // (`first`: before a statement.  Its indentation is what stands before the first backslash.)
    const gap = (to: number, first: boolean) => {
      for (; at < to; at++) {
        if (this.buf[at] === HASH) while (at < to && this.buf[at] !== NL) at++;
        else if (this.buf[at] === BACKSLASH && this.buf[at + 1] === NL && at + 1 < this.tokens.end) {
          if (this.returns.has(at + 1)) continue;
          let end = at + 2;
          if (first && at > 0 && isBlank(this.buf[at - 1])) while (end < to && isBlank(this.buf[end])) end++;
          this.edits.push({ start: at, end, text: "", joins: true });
          at = end - 1;
        }
      }
    };
    let first = true;
    for (const t of this.tokens.list) {
      if (t.start > at) gap(t.start, first);
      at = Math.max(at, t.end);
      first = t.type === T.NEWLINE;
    }
    // (after an open quote nothing is changed: the tokens end there, but the text goes on)
    gap(Math.min(this.tokens.end, this.lastBlank(at)), false);
  }

  private lastBlank(at: number): number {
    while (at < this.tokens.end && (isBlank(this.buf[at]) || this.buf[at] === NL || this.buf[at] === BACKSLASH)) at++;
    return at;
  }

  // ---- what the tree knows

  private lines = 0;
  /** The byte where a node starts or ends. */
  private at(line: number, col: number): number {
    return this.lineStarts[line - 1 - this.lines] + col;
  }
  private first = (n: any) => this.at(n.lineno, n.col_offset);
  private last = (n: any) => this.at(n.end_lineno, n.end_col_offset);

  /** What the trees of the whole text know, or of its pieces. */
  private trees(): void {
    for (let i = this.buf.indexOf(NL); i >= 0; i = this.buf.indexOf(NL, i + 1)) this.lineStarts.push(i + 1);
    const whole = read(this.source, this.o, 0), products = new Set<number>();
    if (whole === null) return;
    this.products = products;
    if (whole !== "deep") return this.walk(whole, products);
    const { list } = this.tokens, starts = this.pieces();
    starts.forEach((from, i) => {
      const line = this.lineOf(list[from].start), start = this.lineStarts[line], to = starts[i + 1] ?? list.length;
      const piece = read(this.tokens.text({ start, end: to < list.length ? list[to].start : this.tokens.end }), this.o, -line);
      if (piece !== null && piece !== "deep") this.walk(piece, products);
      else for (let k = from; k < to; k++) if (list[k].product || list[k].type === T.SAGE_TIMES) products.add(k);
    });
  }

  /** The line, from 0, of a byte. */
  private lineOf(at: number): number {
    let a = 0, b = this.lineStarts.length;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (this.lineStarts[m] <= at) a = m;
      else b = m;
    }
    return a;
  }

  /** The tokens that begin a statement at the left edge, with all of its blocks. */
  private pieces(): number[] {
    const { list } = this.tokens, starts: number[] = [];
    let first = 0; // (the line's first token)
    for (let i = 0; i < list.length; i++) {
      if (i > 0 && list[i - 1].type !== T.NEWLINE) continue;
      const decorated = i > 0 && list[first].type === T.AT, edge = i === 0 || this.lineStarts[this.lineOf(list[i].start)] === list[i].start;
      if (edge && !decorated && !/^(?:else|elif|except|finally)$/.test(this.tokens.text(list[i]))) starts.push(i);
      first = i;
    }
    return starts;
  }

  private walk({ body, lines }: Read, products: Set<number>): void {
    this.lines = lines;
    // (a stack of our own: a sum of many terms is deep)
    const stack: [n: any, pattern: boolean][] = body.map((s: any) => [s, false]);
    while (stack.length > 0) {
      const [n, pattern] = stack.pop()!;
      if (Array.isArray(n)) {
        for (const e of n) if (e !== null && typeof e === "object") stack.push([e, pattern]);
        continue;
      }
      switch (n._type) {
        case "SageGens": this.gens(n); break;
        case "SageFunction": this.function(n); break;
        case "Constant":
          if (pattern && n.lineno !== undefined) this.pythons.add(this.first(n));
          continue;
        case "Name": case "SageNumber": continue;
        case "ImportFrom":
          if (n.module === "__future__" && n.level === 0) this.future = Math.max(this.future, this.last(n));
          continue;
        case "Attribute":
          if (this.o.python && this.whole(n.value)) this.wrap(n.value, "Integer");
          break;
        case "BinOp":
          if (this.o.python && (n.op._type === "Div" ? this.whole(n.right) : n.op._type === "Pow" && n.right._type === "UnaryOp" && n.right.op._type === "USub") && this.whole(n.left)) this.wrap(n.left, "QQ");
          if (n.implicit) {
            let i = this.tokens.from(this.last(n.left));
            while (!(this.tokens.list[i].product || this.tokens.list[i].type === T.SAGE_TIMES)) i++;
            products.add(i);
          }
      }
      for (const k of Object.keys(n)) {
        const v = n[k];
        if (v !== null && typeof v === "object" && (Array.isArray(v) || typeof v._type === "string")) {
          stack.push([v, n._type === "match_case" ? k === "pattern" : pattern]);
        }
      }
    }
  }

  /** A node's own text. */
  private typed = (n: any) => this.tokens.text({ start: this.first(n), end: this.last(n) });

  /** R.<x,y> = v, R.<x>, phi = v, R.<x> = S = v. */
  private gens(n: any): void {
    const { target } = n, v = namedPart(n.value), ids: string[] = n.typed, end = this.last(n.value), list = ids.join(", ");
    const names = `names=(${ids.map((id) => `'${id}'`).join(", ")},)`;
    const signs = this.tokens.list, close = this.tokens.from(this.last(n.names_span)); // (the ">")
    let equal = close + 1;
    while (signs[equal].type !== T.EQUAL) equal++;
    // (", phi " as typed, blanks too)
    const more = n.more === null ? "" : this.tokens.text({ start: signs[close + 1].start, end: signs[equal].start }).replace(/\\\n/g, "");
    this.put(this.last(target), signs[equal + 1].start, more + " = ");
    if (v === null) {} // (it ends with a comma)
    else if (v._type === "SageNumber" || v._type === "SageGen" || v._type === "Constant") this.named.set(end, `, ${names})`);
    else if (v._type === "List" && v.elts.length === 0) this.put(this.first(v), end, `['${list}']`);
    else if (v._type === "SageEmpty") this.put(this.first(v.brackets), end, `['${list}']`);
    else if (v._type === "Subscript" && v.slice._type === "List" && v.slice.elts.length === 0) this.put(this.first(v.slice), this.last(v.slice), `['${list}']`);
    else if (v._type === "Call") {
      const { list: tokens } = this.tokens, close = this.tokens.from(end - 1), before = tokens[close - 1].type;
      const only = this.isRange(close) ? null : v.args.length === 1 && v.keywords.length === 0 && v.args[0]._type === "GeneratorExp" ? v.args[0] : null;
      if (only && this.last(only) === end) { // (f(i for i in y): the brackets are the call's and the generator's)
        this.put(this.first(only), this.first(only) + 1, "((");
        this.put(end - 1, end - 1, "), " + names);
      } else if (this.isRange(close)) this.put(end - 1, end, `), ${names})`); // (f(1..3): its brackets are ellipsis_iter's)
      else this.put(end - 1, end - 1, (before === T.LPAR ? "" : before === T.COMMA ? " " : ", ") + names);
    }
    const timed = this.o.timed.includes(this.first(n)) ? `; ${TIMED}` : "";
    this.put(end, this.tokens.statementEnd(end), `${timed}; (${list},) = ${this.typed(target)}._first_ngens(${ids.length})`);
  }

  /** Whether the bracket that token `close` closes has a ".." of its own. */
  private isRange(close: number): boolean {
    const { list } = this.tokens;
    for (let i = close - 1, depth = 0; i >= 0; i--) {
      const { type } = list[i];
      if (type === T.RPAR || type === T.RSQB || type === T.RBRACE) depth++;
      else if ((type === T.LPAR || type === T.LSQB || type === T.LBRACE) && depth-- === 0) return false;
      else if (type === T.SAGE_RANGE && depth === 0) return true;
    }
    return false;
  }

  /** f(x, y) = e. */
  private function(n: any): void {
    const { list } = this.tokens, close = this.tokens.from(this.last(n.head) - 1); // (")", then "=")
    // (var gets the names Python reads: src/sage.ts)
    const comma = list[close - 1].type === T.COMMA ? "," : "", names = n.args.map((a: any) => a.id).join(",") + comma;
    const timed = this.o.timed.includes(this.first(n)) ? `${TIMED}; ` : "";
    this.put(this.first(n), list[close + 2].start, `__tmp__=var("${names}"); ${timed}${this.typed(n.target)} = symbolic_expression(`);
    const end = this.tokens.statementEnd(this.last(n));
    this.put(end, end, `).function(${n.args.map(this.typed).join(",") + comma})`);
  }

  /** `time x = 1`, but for the two statements above, which print the time after their first part. */
  private time(): void {
    const { list } = this.tokens, done = new Set(this.edits.filter((e) => e.text.includes(TIMED)).map((e) => e.start));
    for (const at of this.o.timed) {
      let i = this.tokens.from(at);
      while (i + 1 < list.length && list[i + 1].type !== T.NEWLINE && !(list[i + 1].type === T.SEMI && list[i + 1].level === 0)) i++;
      const end = this.tokens.statementEnd(list[i].end);
      if (!done.has(at) && !done.has(list[i].end)) this.put(end, end, `; ${TIMED}`);
      this.put(at, at, TIME);
    }
  }

  write(): string {
    this.trees();
    this.signs();
    this.continued();
    this.time();
    if (this.constants !== null && this.constants.size > 0) {
      const many = this.constants.size >= MANY, made = [...this.constants].map(([name, value]) => `${name} = ${value}`);
      // (at the top, as Sage; but `from __future__` has to stay first)
      if (this.future >= 0) this.put(this.future, this.future, "; " + made.join("; "));
      else this.put(0, 0, made.join(many ? "\n" : "; ") + (many ? "\n\n" : "") + (/^[ \t]*[#\n]/.test(this.source) && this.returns.get(this.buf.indexOf(NL))?.[0] !== "\r" ? "" : "\n"));
    }
    // (of two at one place first the one that inserts, then the one that covers more; what a form covers is its own.
    // The sort keeps the order of the rest: `time` comes last and stands first.)
    const edits = this.edits.map((e, i) => ({ ...e, i })).sort((a, b) =>
      a.start - b.start || Number(a.end > a.start) - Number(b.end > b.start) || (a.end === a.start ? b.i - a.i : b.end - a.end || a.i - b.i));
    const ascii = this.buf.length === this.source.length + (this.tokens.end < this.buf.length ? 1 : 0);
    const text = ascii ? (a: number, b: number) => this.source.slice(a, b) : (a: number, b: number) => decodeBytes(this.buf, a, b);
    const returns = [...this.returns.keys()];
    let out = "", at = 0, next = 0, joins = false;
    const slice = (a: number, b: number) => {
      let s = "";
      for (; next < returns.length && returns[next] < b; next++) {
        if (returns[next] < a) continue;
        s += text(a, returns[next]) + this.returns.get(returns[next]);
        a = returns[next] + 1;
      }
      return s + text(a, b);
    };
    const add = (s: string) => {
      if (s === "") return;
      out += (joins ? between(out, s) : "") + s;
      joins = false;
    };
    for (const e of edits) {
      if (e.start < at) continue;
      add(slice(at, e.start) + e.text);
      if (e.joins) joins = true;
      at = e.end;
    }
    add(slice(at, Math.max(at, this.tokens.end)));
    return out;
  }
}

const level = (o: TextOptions) => (o.implicit === true ? 5 : Number(o.implicit ?? 0));

/** preparse(source): Python text.  Never refuses a text. */
export function preparseText(source: string, o: TextOptions = {}): string {
  if (o.reset === false) throw new Error("preparse: reset=False is not known yet: its manual doesn't say what it keeps");
  const bom = source.startsWith("\ufeff") ? "\ufeff" : "";
  let text = source.slice(bom.length);
  // (after "..." at its start, a prompt, Sage goes on with this option's default)
  const numbers = (o.numeric_literals ?? true) || /^[ \t\r\n]*\.\.\./.test(text);
  if (o.ignore_prompts) text = text.replace(/^(?:sage:|>>>)[ \t\r\n]*/, "");
  return bom + rewrite(text, { implicit: level(o), numbers, file: false, ends: lineEnds(text), python: o.python }, o.do_time ?? false);
}

/** The line ends as typed; they all stay.  None if there are only "\n". */
const lineEnds = (text: string): string[] => (text.includes("\r") ? text.match(/\r\n?|\n/g)! : []);

function rewrite(source: string, o: { implicit: number; numbers: boolean; file: boolean; ends: string[]; python?: boolean }, time: boolean): string {
  let text = source.replace(/\r\n?/g, "\n"), timed: number[] = [], { ends } = o;
  if (time) ({ source: text, timed, ends } = takeTime(text, { implicit: o.implicit, prompts: false, keywords: KEYWORDS as Record<string, number> }, o.numbers, ends));
  return new Writer(text, { ...o, timed, ends }).write();
}

/** preparse_file(contents): a file's text, its numbers made once at the top, and `time x` as with do_time.  OPEN: `load` and `attach` lines, of which
 *  the manual only says that they get attention, stay as typed. */
export function preparseFileText(contents: string, o: { numeric_literals?: boolean; implicit?: number | boolean } = {}): string {
  const text = contents.replace(/^\ufeff/, "");
  const out = rewrite(text, { implicit: level(o), numbers: true, file: o.numeric_literals ?? true, ends: lineEnds(text) }, true).replace(/\r\n?/g, "\n");
  return /[\r\n]$/.test(text) ? out.replace(/\n$/, "") : out; // (without its last line end)
}
