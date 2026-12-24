// One scanner of Python's strings, f-strings and comments, for everything that rewrites or searches source text before
// it is parsed: the Sage preparser (src/sagepre.ts), the magics and help lines (src/magic-syntax.ts,
// src/help-syntax.ts), the renamer (src/rename.ts) and the incomplete-input check (src/compile.ts).
// lib/sagebrush/preparse.py has the same scanner in Python.
//
// It reads strings as CPython 3.12 and later do (PEP 701, and PEP 750's t-strings): a replacement field is code, with
// its own strings, comments, line breaks and f-strings, whatever quotes these use; {{ and }} are text, but in a
// format spec a { opens a field, up to the first field in it: after that {{ is text there too, as CPython has it.  It keeps the open strings and fields on a stack of its own (no
// recursion), takes each character once, and never fails: a string left open ends where CPython reports it.

export type PyFrame =
  | { k: "code"; depth: number }                          // the source itself; depth: its open brackets
  | { k: "str"; q: string; raw: boolean; f: boolean }     // a string: its quote, and whether it has fields
  // a replacement field; past: after its !, in the conversion; str: where on the stack its string is
  | { k: "field"; depth: number; past: boolean; str: number }
  // the format spec of the field below it, in the same string; had: after a field in it
  | { k: "spec"; str: number; had: boolean };

/** What a step took:
 *  code     code without strings, comments and brackets (a field's conversion too)
 *  bracket  one of ( [ { ) ] }, in code
 *  comment  a comment, without its line's end
 *  open     a string's opening quote (its prefix is the end of the code before it)
 *  text     a string's text, or a format spec's
 *  close    a string's closing quote
 *  broken   nothing: a one-quote string ends unclosed, at the line's end
 *  field    the { of a replacement field
 *  conv     a field's !, the end of its expression
 *  spec     a field's :, the end of its expression or conversion
 *  end      the } of a field */
export type PyToken = "code" | "bracket" | "comment" | "open" | "text" | "close" | "broken" | "field" | "conv" | "spec" | "end";

// (a whole word: the if of `0 if"a"else 1` is no prefix f)
const PREFIX = /(?<!\p{ID_Continue})(?:[bft]?r|r?[bft]|u)$/iu;
/** The string prefix (r, f, Rb, ... or none) that ends at s[i], a quote. */
export const stringPrefix = (s: string, i: number): string => PREFIX.exec(s.slice(Math.max(0, i - 4), i))?.[0] ?? "";

const CODE = /[^#'"()[\]{}:!\\]+/y;
const TEXT = /[^\\'"{}\r\n]+/y;
// (a continued line; before anything else Python refuses the backslash, and it escapes nothing)
const CONTINUED = /\\(?:\r\n|[\r\n])?/y;
const ESCAPE = /\\(?:\r\n|[^])?/y;
// (\N{EM DASH} is a character, not a field, unless the string is raw)
const NAMED = /\\N\{[^{}'"\\\r\n]*\}?/y;
const LINE = /[^\r\n]*/y;

const end = (re: RegExp, s: string, i: number): number => {
  re.lastIndex = i;
  return re.test(s) ? re.lastIndex : i;
};

export class PyScanner {
  stack: PyFrame[] = [{ k: "code", depth: 0 }];
  /** What the last step took. */
  token: PyToken = "code";

  get top(): PyFrame { return this.stack[this.stack.length - 1]; }

  /** Take the token at s[i] (i < s.length) and return its end. */
  step(s: string, i: number): number {
    const top = this.top;
    return top.k === "str" || top.k === "spec" ? this.text(s, i, top) : this.code(s, i, top);
  }

  /** The } at i ends the field on top. */
  private endField(i: number): number {
    this.stack.pop();
    const top = this.top;
    if (top.k === "spec") top.had = true;
    this.token = "end";
    return i + 1;
  }

  private code(s: string, i: number, top: PyFrame & { depth: number }): number {
    const c = s[i], field = top.k === "field" && top.depth === 0 ? top : null;
    if (c === "#") { this.token = "comment"; return end(LINE, s, i); }
    if (c === "'" || c === '"') {
      const q = s.startsWith(c.repeat(3), i) ? c.repeat(3) : c, prefix = stringPrefix(s, i);
      this.stack.push({ k: "str", q, raw: /r/i.test(prefix), f: /[ft]/i.test(prefix) });
      this.token = "open";
      return i + q.length;
    }
    if (c === "}" && field) return this.endField(i);
    if ("([{".includes(c)) { top.depth++; this.token = "bracket"; return i + 1; }
    if (")]}".includes(c)) { if (top.depth) top.depth--; this.token = "bracket"; return i + 1; }
    // (a : outside brackets always starts the spec, f'{x:=>8}': a walrus or a lambda in a field is parenthesised)
    if (c === ":" && field) { this.stack.push({ k: "spec", str: field.str, had: false }); this.token = "spec"; return i + 1; }
    if (c === "!" && s[i + 1] !== "=" && field && !field.past) { field.past = true; this.token = "conv"; return i + 1; }
    this.token = "code";
    if (c === "\\") return end(CONTINUED, s, i);
    // (another : or ! is code, one at a time)
    return Math.max(end(CODE, s, i), i + 1);
  }

  private text(s: string, i: number, top: PyFrame & { k: "str" | "spec" }): number {
    const spec = top.k === "spec", at = spec ? top.str : this.stack.length - 1;
    const { q, raw, f } = this.stack[at] as PyFrame & { k: "str" };
    const c = s[i];
    this.token = "text";
    if (c === "\\") {
      // (r"\"" has a quote in it, raw or not; \{ is a backslash and a field)
      if (f && (s[i + 1] === "{" || s[i + 1] === "}")) return i + 1;
      return Math.max(f && !raw ? end(NAMED, s, i) : i, end(ESCAPE, s, i));
    }
    if (s.startsWith(q, i)) { this.stack.length = at; this.token = "close"; return i + q.length; }
    if ((c === "\n" || c === "\r") && q.length === 1) { this.stack.length = at; this.token = "broken"; return i; }
    if (f && c === "{") {
      if (!(spec && !top.had) && s[i + 1] === "{") return i + 2;
      this.stack.push({ k: "field", depth: 0, past: false, str: at });
      this.token = "field";
      return i + 1;
    }
    if (f && c === "}") {
      if (!spec) return s[i + 1] === "}" ? i + 2 : i + 1;
      this.stack.pop();
      return this.endField(i);
    }
    return Math.max(end(TEXT, s, i), i + 1);
  }
}
