// The actions of gen/sage.gram: they build Sage's nodes (src/sage.ts describes them).
import * as S from "./sage-tokens.gen";
import * as AST from "./ast.gen";
import * as choices from "./sage-choices";
import { Py_Ellipsis } from "./helpers";
import {
  BaseParser, GiveUp, PyComplex, Token, parseNumber, RAISE_SYNTAX_ERROR_KNOWN_LOCATION, RAISE_SYNTAX_ERROR_KNOWN_RANGE,
} from "./pegen";

type P = BaseParser;
type Loc = [l: number, c: number, el: number, ec: number, _arena: any];
const at = ([lineno, col_offset, end_lineno, end_col_offset]: Loc) => ({ lineno, col_offset, end_lineno, end_col_offset });
const name = (n: any, ctx: any) => ({ ...n, ctx });

// ---- numbers

// a number as typed, its suffix off: [digits, the suffix's letters in small]
function split(text: string): [string, string] {
  if (/^0[xXoObB]/.test(text)) {
    const m = /[rRlL]$/.exec(text);
    return m ? [text.slice(0, -1), m[0].toLowerCase()] : [text, ""];
  }
  const m = /[rRjJlL]+$/.exec(text);
  return m ? [text.slice(0, m.index), m[0].toLowerCase()] : [text, ""];
}

/** The node of a number token: SageNumber, or Python's Constant for one of Python's (5r, 5L, any in a t-string). */
export function numberNode(p: P, t: Token): any {
  const loc = { lineno: t.lineno, col_offset: t.col_offset, end_lineno: t.end_lineno, end_col_offset: t.end_col_offset };
  const python = (value: any) => ({ _type: "Constant", value, kind: null, ...loc });
  if (t.metadata === "python") return python(parseNumber(t.str));
  const [digits, suffix] = split(t.str);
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
  return { _type: "SageGen", value, n: parseInt(t.str.slice(1), 10), ...at(loc) };
}

/** Whether the next token makes a product with the one before it (the tokenizer has marked it). */
export function sage_juxtaposed(p: P): boolean {
  if (p.mark === p.fill) p.fill_token();
  const t = p.tokens[p.mark], m = t.metadata;
  if (m === null || (t.type !== S.NAME && t.type !== S.NUMBER)) return false;
  if (m === "!" && p.call_invalid_rules) RAISE_SYNTAX_ERROR_KNOWN_RANGE(p, p.tokens[p.mark - 1], t, choices.IMPLICIT_REFUSED);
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
  if (other) RAISE_SYNTAX_ERROR_KNOWN_LOCATION(p, other, choices.RANGE_KEYWORD);
  if (keywords.length > 1) RAISE_SYNTAX_ERROR_KNOWN_LOCATION(p, keywords[1], "keyword argument repeated: step");
  return [...items, keywords[0]];
}
export const _sage_open_items = (p: P, first: any, rest: any[][], dots: Token, keywords: any[]) =>
  _sage_items(p, first, [...rest, _sage_dots(p, dots, null)], keywords);

export function _sage_range(_p: P, func: string, items: any[], ...loc: Loc): any {
  const step = last(items)._type === "keyword" ? last(items) : null;
  return { _type: "SageRange", func, items: step ? items.slice(0, -1) : items, step, ...at(loc) };
}

const last = (items: any[]) => items[items.length - 1];

/** f(1..3, 2): one argument, an iterator. */
export function _sage_call_range(p: P, f: any, items: any[], ...loc: Loc): any {
  const a = items[0], b = last(items);
  return AST._PyAST_Call(f, [_sage_range(p, "ellipsis_iter", items, a.lineno, a.col_offset, b.end_lineno, b.end_col_offset, null)], [], ...loc);
}

/** x[1..3]: refused, or Sage's call. */
export function _sage_subscript_range(p: P, x: any, open: Token, items: any[], close: Token, ...loc: Loc): any {
  if (choices.SUBSCRIPT_RANGE !== null) RAISE_SYNTAX_ERROR_KNOWN_RANGE(p, open, close, choices.SUBSCRIPT_RANGE);
  return AST._PyAST_Call(x, [_sage_range(p, "ellipsis_range", items, open.lineno, open.col_offset, close.end_lineno, close.end_col_offset, null)], [], ...loc);
}

// ---- R.<x> = v, f(x) = e

export function _sage_empty(_p: P, value: any, t: Token, ...loc: Loc): any {
  return { _type: "SageEmpty", value, brackets: { lineno: t.lineno, col_offset: t.col_offset, end_lineno: t.end_lineno, end_col_offset: t.end_col_offset }, ...at(loc) };
}

export const _sage_names = (_p: P, names: any[], ...loc: Loc) => ({ names: names.map((n) => name(n, AST.Store)), span: at(loc) });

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

function findEmpty(n: any): any {
  if (Array.isArray(n)) {
    for (const e of n) {
      const r = findEmpty(e);
      if (r !== null) return r;
    }
    return null;
  }
  if (n === null || typeof n !== "object" || typeof n._type !== "string") return null;
  if (n._type === "SageEmpty") return n;
  return findEmpty(Object.values(n));
}

export function _sage_gens(p: P, r: any, n: any, v: any, ...loc: Loc): any {
  const e = v.value;
  const inner = findEmpty(e._type === "SageEmpty" ? e.value : e);
  if (inner !== null) RAISE_SYNTAX_ERROR_KNOWN_LOCATION(p, inner.brackets, choices.EMPTY_BRACKETS);
  if (v.bracketed || !["Name", "Attribute", "Subscript", "Call", "SageEmpty"].includes(e._type)) {
    RAISE_SYNTAX_ERROR_KNOWN_LOCATION(p, v, choices.GENS_VALUE);
  }
  if (e._type === "Call") {
    // (Python's own message for f(names=1, names=2))
    const twice = (e.keywords ?? []).find((k: any) => k.arg === "names");
    if (twice) RAISE_SYNTAX_ERROR_KNOWN_LOCATION(p, twice, "keyword argument repeated: names");
  }
  return { _type: "SageGens", target: name(r, AST.Store), names: n.names, names_span: n.span, value: e, ...at(loc) };
}

export function _sage_function(p: P, f: any, args: any[], v: any, ...loc: Loc): any {
  const e = v.value;
  if ((e._type === "Tuple" && !v.bracketed) || e._type === "Starred") {
    RAISE_SYNTAX_ERROR_KNOWN_LOCATION(p, e, choices.FUNCTION_TUPLE);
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
