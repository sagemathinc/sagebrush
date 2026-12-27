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
import { TokState, decodeBytes, type RawToken, type SageSyntax } from "./lexer";
import { PegenError } from "./pegen";
import { MAX_DIGITS, parseSage } from "./sage";
import { numberParts } from "./sage-actions";
import * as T from "./sage-tokens.gen";

/** preparse's own options, by its manual's names and with its defaults. */
export interface TextOptions {
  /** false: go on in a string or bracket that the call before left open.  OPEN: the manual says nothing about it. */
  reset?: boolean;
  /** `time x = 1` prints the time it took */
  do_time?: boolean;
  /** one "sage:" or ">>>" at the start of the text is taken off */
  ignore_prompts?: boolean;
  /** false: numbers stay as typed */
  numeric_literals?: boolean;
  /** the level of implicit_multiplication(): true is 5; 0 or false (the default): off */
  implicit?: number | boolean;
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
}

const NL = 10, BACKSLASH = 92, HASH = 35;
const isBlank = (c: number) => c === 32 || c === 9 || c === 12;
const isWord = (c: number) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || c === 95 || (c >= 97 && c <= 122) || c >= 128;
const isDigit = (c: number) => c >= 48 && c <= 57;

/** All tokens of a text, right or wrong: what the tokenizer refuses is passed over. */
class Tokens {
  buf: Uint8Array;
  list: Tok[] = [];
  end: number; // the text's end, without the line end the tokenizer may add

  constructor(source: string, syntax: SageSyntax) {
    const t = new TokState(source, { syntax });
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
  private after(t: TokState, last: number): number {
    const message = t.error?.msg ?? "", inString = t.insideFString();
    if (t.error === null) return this.skipBlanks(Math.max(last, t.lineStart)); // (an indentation that fits nothing)
    if (/unterminated|null bytes|too many|too deeply|newlines are not|expecting/.test(message)) return -1;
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
const BEGINS_VALUE = new Set(["None", "True", "False", "lambda", "await", "not"]); // (keywords after `time` that begin an expression)

/** Without the word `time` of `time x = 1`; where such a statement now starts. */
function takeTime(source: string, syntax: SageSyntax): { source: string; timed: number[] } {
  const tokens = new Tokens(source, syntax), { list, buf } = tokens;
  const timed: number[] = [];
  let out = "", at = 0, taken = 0, first = true;
  list.forEach((t, i) => {
    const next = list[i + 1];
    if (first && t.type === T.NAME && next && next.start > t.end && isWord(buf[next.start]) && !isWord(buf[t.end]) && tokens.text(t) === "time") {
      const word = tokens.text(next);
      let blanks = true;
      for (let k = t.end; k < next.start; k++) blanks &&= isBlank(buf[k]);
      if (blanks && (!Object.hasOwn(KEYWORDS, word) || BEGINS_VALUE.has(word))) {
        out += decodeBytes(buf, at, t.start);
        taken += next.start - t.start;
        at = next.start;
        timed.push(next.start - taken);
      }
    }
    first = t.type === T.NEWLINE || (t.type === T.SEMI && t.level === 0);
  });
  return timed.length === 0 ? { source, timed } : { source: out + decodeBytes(buf, at, tokens.end), timed };
}

/** The tree, and the lines and bytes put before the text so that it parses; null: it doesn't. */
function treeOf(source: string, implicit: number): { tree: any; lines: number } | null {
  const attempt = (text: string, lines: number) => {
    try {
      return { tree: parseSage(text, "exec", { implicit }), lines };
    } catch (e) {
      if (e instanceof PegenError) return null;
      throw e;
    }
  };
  const r = attempt(source, 0);
  // (a piece from inside a block)
  if (r === null && /^(?:[ \t\f]*(?:#[^\n]*)?\n)*[ \t]+[^\s#]/.test(source)) return attempt("if 1:\n" + source, 1);
  return r;
}

class Writer {
  private tokens: Tokens;
  private buf: Uint8Array;
  private edits: Edit[] = [];
  private lineStarts: number[] = [0];
  private pythons = new Set<number>(); // where a pattern's numbers start
  private products: Set<number> | null = null; // the places of implicit products; null: wherever the tokenizer sees one
  private quote: string | null; // for RealNumber('1.5'), null: no quote is safe
  constants: Map<string, string> | null; // a file's numbers, by name
  private future = -1; // the end of the last `from __future__ import`

  constructor(private source: string, private o: { implicit: number; numbers: boolean; file: boolean; timed: number[] }) {
    const syntax = { implicit: o.implicit, prompts: false, keywords: KEYWORDS as Record<string, number> };
    this.tokens = new Tokens(source, syntax);
    this.buf = this.tokens.buf;
    this.constants = o.file ? new Map() : null;
    this.quote = this.safeQuote();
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

  private number(t: Tok, next: Tok | undefined): string {
    const [typed, suffix] = numberParts(this.tokens.text(t)), imaginary = suffix.includes("j");
    // (with implicit multiplication Sage prints 2E5 as 2e5, but 2.E5 as typed)
    const digits = this.o.implicit && !/^0[xX]/.test(typed) ? typed.replace(/([0-9])E/, "$1e") : typed;
    if (/[rl]/.test(suffix)) {
      // ("5r.real" is 5 .real; a file has a blank after each number)
      const blank = this.o.file || (!imaginary && /^[0-9_]+$/.test(digits) && next?.type === T.DOT && next.start === t.end);
      return digits + (imaginary ? "J" : "") + (blank ? " " : "");
    }
    let made: string;
    if (imaginary) made = `ComplexNumber(0, ${this.quoted(digits)})`;
    else if (/^0[xXoObB]/.test(digits)) made = `Integer(${digits})`;
    else if (/^[0-9_]+$/.test(digits)) {
      const plain = digits.replace(/^[0_]+(?=.)/, "");
      made = `Integer(${plain.replace(/_/g, "").length > MAX_DIGITS ? this.quoted(plain) : plain})`;
    } else made = `RealNumber(${this.quoted(digits)})`;
    if (this.constants === null) return made;
    const name = "_sage_const_" + digits.replace(/\./g, "p").replace(/-/g, "n").replace(/\+/g, "") + (imaginary ? "j" : "");
    if (!this.constants.has(name)) this.constants.set(name, made);
    return name + " ";
  }

  /** The words and signs. */
  private signs(): void {
    const { list } = this.tokens, open: { t: Tok; dots: number[] }[] = [];
    const adjacent = (a: Tok | undefined, b: Tok | undefined) => a !== undefined && b !== undefined && a.end === b.start;
    for (let i = 0; i < list.length; i++) {
      const t = list[i], prev = list[i - 1], next = list[i + 1];
      if (!t.sage) continue;
      const word = adjacent(prev, t) && prev.type === T.NAME ? " " : ""; // ("else.5")
      if (this.products === null ? t.product || t.type === T.SAGE_TIMES : this.products.has(i)) {
        this.put(prev.end, t.type === T.SAGE_TIMES ? next.start : t.start, "*");
      }
      switch (t.type) {
        case T.NUMBER:
          if (this.o.numbers && !this.pythons.has(t.start)) this.put(t.start, t.end, word + this.number(t, next));
          break;
        case T.DOUBLESTAR: case T.DOUBLESTAREQUAL: case T.CIRCUMFLEX: case T.CIRCUMFLEXEQUAL: {
          const typed = this.tokens.text(t), text = typed.startsWith("^^") ? typed.slice(1) : typed.replace(/^\^/, "**");
          if (text !== typed) this.put(t.start, t.end, text);
          break;
        }
        case T.SAGE_GEN: {
          const typed = this.tokens.text(t), n = /^\.([0-9]+)/.exec(typed)![1];
          this.put(t.start, t.end, `.gen(${n})` + (this.o.file && typed.length > n.length + 1 ? " " : ""));
          break;
        }
        case T.ELLIPSIS:
          // (at the very start it may be a prompt; `from ... import x` is Python's)
          if (i > 0 && !this.inImport(i)) this.put(t.start, t.end, word + "Ellipsis" + (adjacent(t, next) && isWord(this.buf[next.start]) ? " " : ""));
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
    return k >= 0 && list[k].type === T.NAME && this.tokens.text(list[k]) === "from" && !(k > 0 && list[k - 1].type === T.NAME && this.tokens.text(list[k - 1]) === "yield");
  }

  /** Lines continued with a backslash become one line. */
  private continued(): void {
    let at = 0;
    const gap = (to: number) => {
      for (; at < to; at++) {
        if (this.buf[at] === HASH) while (at < to && this.buf[at] !== NL) at++;
        else if (this.buf[at] === BACKSLASH && this.buf[at + 1] === NL && at + 1 < this.tokens.end) {
          this.put(at, at + 2, at > 0 && isWord(this.buf[at - 1]) && isWord(this.buf[at + 2]) ? " " : "");
          at++;
        }
      }
    };
    for (const t of this.tokens.list) {
      if (t.start > at) gap(t.start);
      at = Math.max(at, t.end);
    }
    // (after an open quote nothing is changed: the tokens end there, but the text goes on)
    if (this.tokens.list.length > 0) gap(Math.min(this.tokens.end, this.lastBlank(at)));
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

  private walk(tree: any, lines: number): void {
    this.lines = lines;
    for (let i = this.buf.indexOf(NL); i >= 0; i = this.buf.indexOf(NL, i + 1)) this.lineStarts.push(i + 1);
    this.products = new Set();
    // (a stack of our own: a sum of many terms is deep)
    const stack: [n: any, pattern: boolean][] = (lines ? [...tree.body[0].body, ...tree.body.slice(1)] : tree.body).map((s: any) => [s, false]);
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
        case "BinOp":
          if (n.implicit) {
            let i = this.tokens.from(this.last(n.left));
            while (!(this.tokens.list[i].product || this.tokens.list[i].type === T.SAGE_TIMES)) i++;
            this.products.add(i);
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
    const { target, value: v } = n, ids: string[] = n.typed, end = this.last(v), list = ids.join(", ");
    const signs = this.tokens.list, close = this.tokens.from(this.last(n.names_span)); // (the ">")
    let equal = close + 1;
    while (signs[equal].type !== T.EQUAL) equal++;
    // (", phi " as typed, blanks too)
    const more = n.more === null ? "" : this.tokens.text({ start: signs[close + 1].start, end: signs[equal].start }).replace(/\\\n/g, "");
    this.put(this.last(target), signs[equal + 1].start, more + " = ");
    if (v._type === "SageEmpty") this.put(this.first(v.brackets), end, `['${list}']`);
    else if (v._type === "Subscript" && v.slice._type === "List" && v.slice.elts.length === 0) this.put(this.first(v.slice), this.last(v.slice), `['${list}']`);
    else if (v._type === "Call") {
      const { list: tokens } = this.tokens, close = this.tokens.from(end - 1), before = tokens[close - 1].type;
      const names = `names=(${ids.map((id) => `'${id}'`).join(", ")},)`;
      const only = v.args.length === 1 && v.keywords.length === 0 && v.args[0]._type === "GeneratorExp" ? v.args[0] : null;
      if (only && this.last(only) === end) { // (f(i for i in y): the brackets are the call's and the generator's)
        this.put(this.first(only), this.first(only) + 1, "((");
        this.put(end - 1, end - 1, "), " + names);
      } else this.put(end - 1, end - 1, (before === T.LPAR ? "" : before === T.COMMA ? " " : ", ") + names);
    }
    const timed = this.o.timed.includes(this.first(n)) ? `; ${TIMED}` : "";
    this.put(end, this.tokens.statementEnd(end), `${timed}; (${list},) = ${this.typed(target)}._first_ngens(${ids.length})`);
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
    const read = treeOf(this.source, this.o.implicit);
    if (read !== null) this.walk(read.tree, read.lines);
    this.signs();
    this.continued();
    this.time();
    if (this.constants !== null && this.constants.size > 0) {
      const made = [...this.constants].map(([name, value]) => `${name} = ${value}`).join("; ");
      // (at the top, as Sage; but `from __future__` has to stay first)
      if (this.future >= 0) this.put(this.future, this.future, "; " + made);
      else this.put(0, 0, made + (this.buf[0] === HASH || this.buf[0] === NL ? "" : "\n"));
    }
    // (of two at one place first the one that inserts, then the one that covers more; what a form covers is its own.
    // The sort keeps the order of the rest: `time` comes last and stands first.)
    const edits = this.edits.map((e, i) => ({ ...e, i })).sort((a, b) =>
      a.start - b.start || Number(a.end > a.start) - Number(b.end > b.start) || (a.end === a.start ? b.i - a.i : b.end - a.end || a.i - b.i));
    const ascii = this.buf.length === this.source.length + (this.tokens.end < this.buf.length ? 1 : 0);
    const slice = ascii ? (a: number, b: number) => this.source.slice(a, b) : (a: number, b: number) => decodeBytes(this.buf, a, b);
    let out = "", at = 0;
    for (const e of edits) {
      if (e.start < at) continue;
      out += slice(at, e.start) + e.text;
      at = e.end;
    }
    return out + slice(at, Math.max(at, this.tokens.end));
  }
}

const level = (o: TextOptions) => (o.implicit === true ? 5 : Number(o.implicit ?? 0));

/** preparse(source): Python text.  Never refuses a text. */
export function preparseText(source: string, o: TextOptions = {}): string {
  if (o.reset === false) throw new Error("preparse: reset=False is not known yet: its manual doesn't say what it keeps");
  const bom = source.startsWith("\ufeff") ? "\ufeff" : "";
  let text = source.slice(bom.length);
  const crlf = /\r/.test(text) && !/(^|[^\r])\n|\r(?!\n)/.test(text); // (all line ends are \r\n: they stay)
  text = text.replace(/\r\n?/g, "\n");
  if (o.ignore_prompts) text = text.replace(/^(?:sage:|>>>)[ \t]*/, "");
  const implicit = level(o);
  let timed: number[] = [];
  if (o.do_time) ({ source: text, timed } = takeTime(text, { implicit, prompts: false, keywords: KEYWORDS as Record<string, number> }));
  const out = new Writer(text, { implicit, numbers: o.numeric_literals ?? true, file: false, timed }).write();
  return bom + (crlf ? out.replace(/\n/g, "\r\n") : out);
}

/** preparse_file(contents): a file's text, its numbers made once at the top.  OPEN: `load` and `attach` lines, of which
 *  the manual only says that they get attention, stay as typed. */
export function preparseFileText(contents: string, o: { numeric_literals?: boolean; implicit?: number | boolean } = {}): string {
  const text = contents.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n").replace(/\n$/, "");
  return new Writer(text, { implicit: level(o), numbers: true, file: o.numeric_literals ?? true, timed: [] }).write();
}
