// The actions of gen/sage.gram: they build Sage's nodes (src/sage.ts describes them).
import * as S from "./sage-tokens.gen";
import * as AST from "./ast.gen";
import * as choices from "./sage-choices";
import { Py_Ellipsis } from "./helpers";
import {
  BaseParser, GiveUp, PegenError, PyComplex, Token, byteToCharOffset, parseNumber, RAISE_SYNTAX_ERROR_KNOWN_RANGE,
} from "./pegen";

type P = BaseParser;
type Loc = [l: number, c: number, el: number, ec: number, _arena: any];
const at = ([lineno, col_offset, end_lineno, end_col_offset]: Loc) => ({ lineno, col_offset, end_lineno, end_col_offset });
const name = (n: any, ctx: any) => ({ ...n, ctx });

/** The SyntaxError `msg` from a's start to b's end.  Over several lines each end is counted in characters of its own
 *  line; CPython counts both in the first line, which cuts the end off, and Python's own errors keep that. */
function refuseRange(p: P, a: any, b: any, msg: string): never {
  if (a.lineno === b.end_lineno) RAISE_SYNTAX_ERROR_KNOWN_RANGE(p, a, b, msg);
  const text = p.sourceLine(a.lineno);
  throw new PegenError({
    type: "SyntaxError", msg, text, lineno: a.lineno, offset: byteToCharOffset(text, a.col_offset) + 1,
    end_lineno: b.end_lineno, end_offset: byteToCharOffset(p.sourceLine(b.end_lineno), b.end_col_offset) + 1,
  });
}
const refuse = (p: P, a: any, msg: string): never => refuseRange(p, a, a, msg);

// ---- numbers

// a number as typed, its suffix off: [digits, the suffix's letters in small]
export function numberParts(text: string): [string, string] {
  // (5r.5 is 5.5r)
  const inner = /^([0-9_]+)[rRlL]+(?=\.)/.exec(text);
  if (inner) {
    const [digits, suffix] = numberParts(inner[1] + text.slice(inner[0].length));
    return [digits, /[rl]/.test(suffix) ? suffix : suffix + "r"];
  }
  if (/^0[xXoObB]/.test(text)) {
    const m = /[rRlL]+$/.exec(text);
    return m ? [text.slice(0, m.index), m[0].toLowerCase()] : [text, ""];
  }
  const m = /[rRjJlL]+$/.exec(text);
  return m ? [text.slice(0, m.index), m[0].toLowerCase()] : [text, ""];
}

/** The node of a number token: SageNumber, or Python's Constant for one of Python's (5r, 5L, any in a t-string). */
export function numberNode(p: P, t: Token): any {
  const loc = { lineno: t.lineno, col_offset: t.col_offset, end_lineno: t.end_lineno, end_col_offset: t.end_col_offset };
  const python = (value: any) => ({ _type: "Constant", value, kind: null, ...loc });
  if (t.metadata === "python") return python(parseNumber(t.str));
  const [digits, suffix] = numberParts(t.str);
  const imaginary = suffix.includes("j");
  if (/[rl]/.test(suffix)) return python(parseNumber(digits + (imaginary ? "j" : "")));
  const kind = imaginary ? "ComplexNumber" : /^0[xXoObB]|^[0-9_]+$/.test(digits) ? "Integer" : "RealNumber";
  return { _type: "SageNumber", kind, digits, ...loc };
}

/** Python's number for a SageNumber (a pattern's). */
export function _sage_plain_number(_p: P, n: any): any {
  if (n._type !== "SageNumber") return n;
  const { lineno, col_offset, end_lineno, end_col_offset } = n;
  return AST._PyAST_Constant(n.kind === "ComplexNumber" ? new PyComplex(parseNumber(n.digits + "j").imag) : parseNumber(n.digits), null,
    lineno, col_offset, end_lineno, end_col_offset, null);
}

// ---- x.0, implicit products

export function _sage_gen(p: P, value: any, t: Token, ...loc: Loc): any {
  return { _type: "SageGen", value, n: BigInt(/[0-9]+/.exec(t.str)![0]), ...at(loc) };
}

/** Whether the next token makes a product with the one before it (the tokenizer has marked it). */
export function sage_juxtaposed(p: P): boolean {
  if (p.mark === p.fill) p.fill_token();
  const t = p.tokens[p.mark], m = t.metadata;
  if (m === null || (t.type !== S.NAME && t.type !== S.NUMBER)) return false;
  if (m === "!" && p.call_invalid_rules) refuseRange(p, p.tokens[p.mark - 1], t, choices.IMPLICIT_REFUSED);
  return m === "*";
}

export function _sage_product(_p: P, a: any, b: any, ...loc: Loc): any {
  return { ...AST._PyAST_BinOp(a, AST.Mult, b, ...loc), implicit: true };
}

// ---- ranges

export const _sage_dots = (_p: P, t: Token, e: any) => {
  const dots = AST._PyAST_Constant(Py_Ellipsis, null, t.lineno, t.col_offset, t.end_lineno, t.end_col_offset, null);
  return e === null ? [dots] : [dots, e];
};
export const _sage_one_item = (_p: P, e: any) => [e];

export const _sage_keyword = (_p: P, n: any, e: any, ...loc: Loc) => AST._PyAST_keyword(n === null ? null : n.id, e, ...loc);

/** The items of a range, `..` as Ellipsis, and among the last its step= and **k, keyword nodes; null without a "..". */
export function _sage_items(p: P, first: any, rest: any[][], keywords: any[] | null): any[] | null {
  const items = [first, ...rest.flat()];
  if (!items.some((e) => e._type === "Constant" && e.value === Py_Ellipsis && e.end_col_offset - e.col_offset === 2)) return null;
  if (keywords === null) return items;
  const isWord = (k: any) => k._type === "keyword" && k.arg !== null;
  const other = keywords.find((k) => isWord(k) && k.arg !== "step");
  if (other) refuse(p, other, choices.RANGE_KEYWORD);
  const steps = keywords.filter(isWord);
  if (steps.length > 1) refuse(p, steps[1], "keyword argument repeated: step");
  // (Python's order in a call: *a can come after step=2, not after **k)
  const unpacked = keywords.findIndex((k) => k._type === "keyword" && k.arg === null);
  const late = unpacked < 0 ? undefined : keywords.slice(unpacked).find((k) => k._type === "Starred");
  if (late) refuse(p, late, "iterable argument unpacking follows keyword argument unpacking");
  return [...items, ...keywords];
}
export const _sage_open_items = (p: P, first: any, rest: any[][], dots: Token, keywords: any[]) =>
  _sage_items(p, first, [...rest, _sage_dots(p, dots, null)], keywords);

export function _sage_range(_p: P, func: string, items: any[], ...loc: Loc): any {
  const words = items.filter((e) => e._type === "keyword");
  return { _type: "SageRange", func, items: words.length ? items.filter((e) => e._type !== "keyword") : items,
    step: words.find((k) => k.arg !== null) ?? null, rest: words.filter((k) => k.arg === null), ...at(loc) };
}

/** f(1..3, 2): one argument, an iterator.  Its place is that of the tokens between the call's brackets, without a comma
 *  at the end: a node has lost the brackets around it, as in f((1)..(3)). */
export function _sage_call_range(p: P, f: any, open: Token, items: any[], ...loc: Loc): any {
  let i = p.mark - 2; // (the last token before ")")
  const b = p.tokens[p.tokens[i].type === S.COMMA ? i - 1 : i];
  while (p.tokens[i - 1] !== open) i--;
  const a = p.tokens[i];
  return AST._PyAST_Call(f, [_sage_range(p, "ellipsis_iter", items, a.lineno, a.col_offset, b.end_lineno, b.end_col_offset, null)], [], ...loc);
}

/** x[1..3]: refused, or Sage's call. */
export function _sage_subscript_range(p: P, x: any, open: Token, items: any[], close: Token, ...loc: Loc): any {
  if (choices.SUBSCRIPT_RANGE !== null) refuseRange(p, open, close, choices.SUBSCRIPT_RANGE);
  return AST._PyAST_Call(x, [_sage_range(p, "ellipsis_range", items, open.lineno, open.col_offset, close.end_lineno, close.end_col_offset, null)], [], ...loc);
}

// ---- R.<x> = v, f(x) = e

export function _sage_empty(_p: P, value: any, t: Token, ...loc: Loc): any {
  return { _type: "SageEmpty", value, brackets: { lineno: t.lineno, col_offset: t.col_offset, end_lineno: t.end_lineno, end_col_offset: t.end_col_offset }, ...at(loc) };
}

/** A name's node and its letters as typed: Python reads 𝑥 as the name x. */
export const _sage_name = (p: P, node: any) => ({ node, typed: p.tokens[p.mark - 1].str });

export const _sage_names = (_p: P, names: { node: any; typed: string }[], ...loc: Loc) =>
  ({ names: names.map((n) => name(n.node, AST.Store)), typed: names.map((n) => n.typed), span: at(loc) });

/** The names beside R in "R.<x>, phi = v"; [] for "R.<x>, = v". */
export const _sage_more = (_p: P, names: any[] | null, ...loc: Loc) =>
  ({ names: (names ?? []).map((n) => name(n, AST.Store)), span: at(loc) });

/** Whether one pair of round brackets stands around all the tokens from place l, c to the last one read. */
function bracketed(p: P, l: number, c: number): boolean {
  let from = p.mark - 1;
  while (from > 0 && !(p.tokens[from].lineno === l && p.tokens[from].col_offset === c)) from--;
  if (p.tokens[from].type !== S.LPAR) return false;
  let depth = 0;
  for (let i = from; i < p.mark; i++) {
    const t = p.tokens[i].type;
    if (t === S.LPAR) depth++;
    else if (t === S.RPAR && --depth === 0) return i === p.mark - 1;
  }
  return false;
}

/** A statement's right side: its node, its place with any brackets, and whether they stand around all of it. */
export const _sage_value = (p: P, value: any, ...[l, c, el, ec]: Loc) => ({
  value, bracketed: bracketed(p, l, c), lineno: l, col_offset: c, end_lineno: el, end_col_offset: ec,
});

/** The first empty brackets in the statement that starts with node `start`, other than those of `own` (the value, if it
 *  ends with them): a token. */
function emptyInside(p: P, start: any, own: any): Token | null {
  let first: Token | null = null;
  for (let i = p.mark - 1; i >= 0; i--) {
    const t = p.tokens[i];
    if (t.type === S.SAGE_EMPTY && !(own._type === "SageEmpty" && t.lineno === own.brackets.lineno && t.col_offset === own.brackets.col_offset)) first = t;
    if (t.lineno === start.lineno && t.col_offset === start.col_offset) break;
  }
  return first;
}

/** The field that holds the last part of a node, for those that end with it. */
export const LAST: Record<string, string> = {
  IfExp: "orelse", BoolOp: "values", Compare: "comparators", BinOp: "right", UnaryOp: "operand", Lambda: "body",
  Await: "value", Yield: "value", YieldFrom: "value", Tuple: "elts", Starred: "value",
};
export const lastPart = (n: any): any => {
  const c = n[LAST[n._type]] ?? null;
  return Array.isArray(c) ? c[c.length - 1] ?? null : c;
};
function lastOf(e: any): any {
  for (let c = lastPart(e); c !== null; c = lastPart(e)) e = c;
  return e;
}
const sameEnd = (a: any, b: any) => a.end_lineno === b.end_lineno && a.end_col_offset === b.end_col_offset;

/** The part of the value of R.<x> = v that gets the names: d(e) in "f(b) if c else d(e)", as in Sage 10.10's text; null
 *  after a comma, as in "R.<x>, phi = S, f(1),". */
export function namedPart(value: any): any {
  const e = lastOf(value);
  return sameEnd(e, value) ? e : null;
}

/** Whether v can make R.<x> = v run in Sage 10.10: not a value that never has a _first_ngens (a number, "s", -S, not S,
 *  a tuple without names beside R), and none where the names go to a number or a generator, as in S + 1, for which
 *  Sage's text is S + Integer(1, names=('x',)).  (In a file the number is a name, and gets none.)  `named`: the last part
 *  of v; `more`: names stand beside R. */
function usable(e: any, named: any, more: boolean, file: boolean): boolean {
  switch (e._type) {
    case "Name": case "Attribute": case "Subscript": case "Call": case "SageEmpty": case "Await": return true;
    case "IfExp": return usable(e.body, named, more, file) || usable(e.orelse, named, more, file);
    case "BoolOp": return e.values.some((x: any) => usable(x, named, more, file));
    case "List": case "ListComp": return more;
    case "Tuple": case "BinOp": case "Yield": case "YieldFrom":
      return (more || e._type !== "Tuple") && !(lastOf(e) === named && ((named._type === "SageNumber" && !file) || named._type === "SageGen"));
    default: return false;
  }
}

export function _sage_gens(p: P, r: any, n: any, more: any, also: any[], v: any, ...loc: Loc): any {
  const value = v.value, e = lastOf(value);
  // (a ")" at the end that isn't a call's, and the "]" of [1..3], would get the names: a SyntaxError in Sage)
  const end = p.tokens[p.mark - 1].type, whole = sameEnd(e, v);
  const good = !v.bracketed && (end !== S.RPAR || (whole && e._type === "Call")) && !(whole && e._type === "SageRange")
    && usable(value, end === S.COMMA ? null : e, more !== null, !!p.tok.syntax?.file);
  const inner = emptyInside(p, r, good ? e : value);
  if (inner !== null) refuse(p, inner, choices.EMPTY_BRACKETS);
  if (!good) refuse(p, v, choices.GENS_VALUE);
  if (e._type === "Call" && whole) {
    // (Python's own message for f(names=1, names=2))
    const twice = (e.keywords ?? []).find((k: any) => k.arg === "names");
    if (twice) refuse(p, twice, "keyword argument repeated: names");
  }
  return { _type: "SageGens", target: name(r, AST.Store), names: n.names, typed: n.typed, names_span: n.span,
    more: more?.names ?? null, more_span: more?.span ?? null, also, value, ...at(loc) };
}

export function _sage_function(p: P, f: any, args: any[], v: any, ...loc: Loc): any {
  let e = v.value;
  if (e._type === "Tuple" && !v.bracketed) {
    if (e.elts.length > 1) refuse(p, e, choices.FUNCTION_TUPLE);
    e = e.elts[0]; // (f(x) = x, is symbolic_expression(x,) in Sage)
  }
  // (the head's place, "f(x, y)", for the calls that only the form asks for)
  let i = p.mark - 1;
  while (!(p.tokens[i].type === S.EQUAL && (p.tokens[i].lineno < v.lineno || (p.tokens[i].lineno === v.lineno && p.tokens[i].col_offset < v.col_offset)))) i--;
  const close = p.tokens[i - 1];
  const span = { lineno: f.lineno, col_offset: f.col_offset, end_lineno: close.end_lineno, end_col_offset: close.end_col_offset };
  return { _type: "SageFunction", target: name(f, AST.Store), args, head: span, value: e, ...at(loc) };
}

export function _sage_give_up(_p: P): never {
  throw new GiveUp();
}

// ---- from .. import x

export function _sage_count_dots(_p: P, dots: Token[] | null): number {
  let n = 0;
  for (const t of dots ?? []) n += t.type === S.ELLIPSIS ? 3 : t.type === S.SAGE_RANGE ? 2 : 1;
  return n;
}
