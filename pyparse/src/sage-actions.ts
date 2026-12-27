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

export const _sage_keyword = (_p: P, n: any, e: any, ...loc: Loc) => AST._PyAST_keyword(n.id, e, ...loc);

/** The items of a range, `..` as Ellipsis, and last its step=, a keyword node; null without a "..". */
export function _sage_items(p: P, first: any, rest: any[][], keywords: any[] | null): any[] | null {
  const items = [first, ...rest.flat()];
  if (!items.some((e) => e._type === "Constant" && e.value === Py_Ellipsis && e.end_col_offset - e.col_offset === 2)) return null;
  if (keywords === null) return items;
  const other = keywords.find((k) => k.arg !== "step");
  if (other) refuse(p, other, choices.RANGE_KEYWORD);
  if (keywords.length > 1) refuse(p, keywords[1], "keyword argument repeated: step");
  return [...items, keywords[0]];
}
export const _sage_open_items = (p: P, first: any, rest: any[][], dots: Token, keywords: any[]) =>
  _sage_items(p, first, [...rest, _sage_dots(p, dots, null)], keywords);

export function _sage_range(_p: P, func: string, items: any[], ...loc: Loc): any {
  const step = last(items)._type === "keyword" ? last(items) : null;
  return { _type: "SageRange", func, items: step ? items.slice(0, -1) : items, step, ...at(loc) };
}

const last = (items: any[]) => items[items.length - 1];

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

export function _sage_gens(p: P, r: any, n: any, more: any, also: any[], v: any, ...loc: Loc): any {
  const e = v.value;
  const inner = emptyInside(p, r, e);
  if (inner !== null) refuse(p, inner, choices.EMPTY_BRACKETS);
  if (v.bracketed || !["Name", "Attribute", "Subscript", "Call", "SageEmpty"].includes(e._type)) {
    refuse(p, v, choices.GENS_VALUE);
  }
  if (e._type === "Call") {
    // (Python's own message for f(names=1, names=2))
    const twice = (e.keywords ?? []).find((k: any) => k.arg === "names");
    if (twice) refuse(p, twice, "keyword argument repeated: names");
  }
  return { _type: "SageGens", target: name(r, AST.Store), names: n.names, typed: n.typed, names_span: n.span,
    more: more?.names ?? null, more_span: more?.span ?? null, also, value: e, ...at(loc) };
}

export function _sage_function(p: P, f: any, args: any[], v: any, ...loc: Loc): any {
  const e = v.value;
  if ((e._type === "Tuple" && !v.bracketed) || e._type === "Starred") {
    refuse(p, e, choices.FUNCTION_TUPLE);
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
