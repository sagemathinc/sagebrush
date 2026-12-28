// Sage's syntax: the parser for gen/sage.gram, and the pass that turns Sage's nodes into Python's.
//
//   const tree = parseSage(source, "exec", { implicit: 0, prompts: false });   // what was typed
//   const python = lowerSage(tree, { hoist: true });                           // Python's nodes only
//
// A tree of parseSage has CPython's nodes (src/ast.gen.ts) and these, each with the place it was typed at (lineno,
// col_offset, end_lineno, end_col_offset; columns count UTF-8 bytes, as everywhere in Python's ast):
//
//   SageNumber    kind, digits            1.5: kind "Integer", "RealNumber" or "ComplexNumber" (2j), the digits as typed
//   SageGen       value, n                x.0, x.0r (n: a bigint)
//   SageRange     func, items, step, rest [1,3..n], (1..n): func "ellipsis_range" or "ellipsis_iter", ".." as Ellipsis;
//                                         step: Python's keyword node of [1..n, step=2], or null; rest: those of **k
//   SageGens      target, names, typed, names_span, more, more_span, also, value    R.<x,y> = v (a statement)
//                                         typed: the names' letters as typed (𝑥, where the name is x); more: the names
//                                         beside R in "R.<x>, phi = v", or null; also: S in "R.<x> = S = v"
//   SageEmpty     value, brackets         QQ[], only at the end of the value of SageGens
//   SageFunction  target, args, head, value           f(x, y) = e (a statement); head: the place of "f(x, y)"
//   BinOp         implicit: true          2x
//
// For who follows names: SageGens binds target, names, more and also where it stands; SageFunction binds target there, and its args
// as global names, also inside a function (var("x,y")).
import * as AST from "./ast.gen";
import { KEYWORDS } from "./parser.gen";
import { SageGeneratedParser } from "./sage-parser.gen";
import { LAST, lastPart, namedPart, numberNode } from "./sage-actions";
import { PegenError, PyComplex, parseNumber, type ParseWarning } from "./pegen";
import * as T from "./tokens.gen";
export { PegenError };

class SageParser extends SageGeneratedParser {
  number_token(): any {
    const t = this.expect(T.NUMBER);
    return t === null ? null : numberNode(this, t);
  }
}

export interface SageOptions {
  /** the level of implicit_multiplication(): true is 5; 0 or false (the default): off */
  implicit?: number | boolean;
  /** a cell: the prompts of a pasted session are skipped */
  prompts?: boolean;
  /** a file, to be lowered with `hoist`: R.<x>, n = S, 3 and V.<a,b> = K^2 are right there; in a cell the names go to
   *  the last number, which Sage refuses */
  file?: boolean;
  warn?: (w: ParseWarning) => void;
  interactive?: boolean;
  /** `from __future__ import barry_as_FLUFL` holds from the start (<> for !=) */
  barry?: boolean;
}

/** Parses Sage source: the tree of what was typed.  Throws PegenError, its place in the typed text. */
export function parseSage(source: string, mode: "exec" | "eval" | "single" = "exec", opts: SageOptions = {}): any {
  const implicit = opts.implicit === true ? 5 : Number(opts.implicit ?? 0);
  const run = (text: string, warn: SageOptions["warn"]) => new SageParser(text, {
    warn, interactive: opts.interactive, barry: opts.barry, bareEnd: mode === "eval",
    syntax: { implicit, prompts: !!opts.prompts, file: !!opts.file, keywords: KEYWORDS },
  }).run(mode);
  try {
    return run(source, opts.warn);
  } catch (e) {
    // (a backslash that ends the last line has nothing to join: Sage drops it.  A prompt waits for more.)
    const end = /(?:\\\n)+$/.exec(source);
    if (end === null || opts.interactive || mode === "single" || !(e instanceof PegenError) || !/^unexpected EOF/.test(e.info.msg)) throw e;
    try {
      return run(source.slice(0, end.index) + end[0].replace(/\\/g, " "), undefined);
    } catch {
      throw e;
    }
  }
}

/** The fields of Sage's nodes that hold nodes or lists of them, for a walk over the tree. */
export const SAGE_FIELDS: Record<string, string[]> = {
  SageNumber: [], SageGen: ["value"], SageRange: ["items", "step", "rest"], SageEmpty: ["value"],
  SageGens: ["target", "names", "more", "also", "value"], SageFunction: ["target", "args", "value"],
};

// ---- lowering

type Span = { lineno: number; col_offset: number; end_lineno: number; end_col_offset: number };
const place = (s: Span) => [s.lineno, s.col_offset, s.end_lineno, s.end_col_offset, null] as const;
const constant = (value: any, s: Span) => AST._PyAST_Constant(value, null, ...place(s));
const load = (id: string, s: Span) => AST._PyAST_Name(id, AST.Load, ...place(s));
const call = (f: any, args: any[], s: Span) => AST._PyAST_Call(f, args, [], ...place(s));

// CPython refuses to read or compile a decimal number of more digits, so Sage's Integer gets it as a string
export const MAX_DIGITS = 4300;

/** A whole number's digits without "_" and leading zeros: Python's own reading of 042 is refused, and Sage's is 42. */
const wholeDigits = (n: any): string => (/^[0-9_]+$/.test(n.digits) ? n.digits.replace(/_/g, "").replace(/^0+(?=.)/, "") : n.digits);

/** The call that makes a number: Integer(5), RealNumber('1.5'), ComplexNumber(0, '2'). */
function numberCall(n: any): any {
  let args: any[];
  if (n.kind === "Integer") {
    const decimal = /^[0-9_]+$/.test(n.digits), digits = wholeDigits(n);
    args = [constant(decimal && digits.length > MAX_DIGITS ? digits : parseNumber(digits), n)];
  } else if (n.kind === "RealNumber") args = [constant(n.digits, n)];
  else args = [constant(0n, n), constant(n.digits, n)];
  return call(load(n.kind, n), args, n);
}

export interface LowerOptions {
  /** make each number once, at the module's top (a file), rather than where it stands (a cell) */
  hoist?: boolean;
  /** a whole number is an int constant of its value where it stands, for a reader that takes those of Sage code for
   *  Integers.  (5r is an int constant too, with or without this: the two look the same then.) */
  plainIntegers?: boolean;
}

// what a number's slot is called: no name a person can type; the same number has the same slot, since the files of a
// session share their global names
const slotName = (n: any) => `.${n.kind}(${n.digits})`;

// the field that holds a node's left side
const LEFT: Record<string, string> = { BinOp: "left", Attribute: "value", Subscript: "value", Call: "func", SageGen: "value" };

// (as typed: f(1..3, **k, step=2))
const inOrder = (l: any[]) => l.sort((a, b) => a.lineno - b.lineno || a.col_offset - b.col_offset);

class Lower {
  slots: Map<string, any> | null; // the numbers made at the top, by slot; null: made in place
  private annotation = false; // (an annotation's numbers stay in place: printed as text it would show a slot's name)

  private plain: boolean;

  constructor(opts: LowerOptions) {
    this.plain = !!opts.plainIntegers;
    this.slots = opts.hoist ? new Map() : null;
  }

  private number(n: any): any {
    if (this.plain && n.kind === "Integer") return constant(parseNumber(wholeDigits(n)), n);
    // (the last part of R.<x> = v: Integer(5, names=('x',)), as Sage writes it where the number is made in place)
    if (this.slots === null || this.annotation) return n.names ? { ...numberCall(n), keywords: n.names } : numberCall(n);
    const id = slotName(n);
    if (!this.slots.has(id)) this.slots.set(id, n);
    return load(id, n);
  }

  private list(l: any[]): any[] {
    let out: any[] | null = null;
    for (let i = 0; i < l.length; i++) {
      const e = l[i];
      const r = this.node(e);
      if (r !== e && out === null) out = l.slice(0, i);
      if (out !== null) {
        if (Array.isArray(r)) for (const x of r) out.push(x);
        else out.push(r);
      }
    }
    return out ?? l;
  }

  /** A sum of many terms, and x.a.b, f(1)(2), x[1][2], x.0.1, are chains down their left sides: followed in a loop, not
   *  by recursion. */
  private spine(n: any): any {
    const chain: any[] = [];
    let first = n;
    for (let f = LEFT[n._type]; f !== undefined; f = LEFT[first._type]) {
      chain.push(first);
      first = first[f];
    }
    let r = this.node(first);
    for (let i = chain.length - 1; i >= 0; i--) r = this.link(chain[i], r);
    return r;
  }

  /** 2^3^4 is a chain down its right side, and so are signs: 2^-3^-4. */
  private power(n: any): any {
    const chain: any[] = [];
    let last = n;
    for (; last._type === "UnaryOp" || (last._type === "BinOp" && last.op === AST.Pow); last = last.right ?? last.operand) chain.push(last);
    // (the left sides first, as with every other operator: the numbers made at a file's top stand there in that order)
    const lefts = chain.map((c) => (c._type === "BinOp" ? this.node(c.left) : null));
    let r = this.node(last);
    for (let i = chain.length - 1; i >= 0; i--) r = this.link(chain[i], lefts[i], r);
    return r;
  }

  /** The node `n` of a chain, its left side lowered to `left` (a power's right side to `right`). */
  private link(n: any, left: any, right?: any): any {
    switch (n._type) {
      case "UnaryOp": return right === n.operand ? n : { ...n, operand: right };
      case "BinOp": {
        right ??= this.node(n.right);
        return left === n.left && right === n.right && n.implicit === undefined ? n : AST._PyAST_BinOp(left, n.op, right, ...place(n));
      }
      case "SageGen": return AST._PyAST_Call(AST._PyAST_Attribute(left, "gen", AST.Load, ...place(n)), [constant(n.n, n)], n.names ?? [], ...place(n));
      case "Attribute": return left === n.value ? n : { ...n, value: left };
      case "Subscript": {
        const slice = this.node(n.slice);
        return left === n.value && slice === n.slice ? n : { ...n, value: left, slice };
      }
      default: { // Call
        const args = this.list(n.args), keywords = this.list(n.keywords);
        return left === n.func && args === n.args && keywords === n.keywords ? n : { ...n, func: left, args, keywords };
      }
    }
  }

  /** Python's node for `n` (itself where nothing in it is Sage's), or for a statement a list of them. */
  node(n: any): any {
    if (n === null || typeof n !== "object" || typeof n._type !== "string") return n;
    switch (n._type) {
      case "Name": case "Constant": return n;
      case "SageNumber": return this.number(n);
      case "BinOp": return n.op === AST.Pow ? this.power(n) : this.spine(n);
      case "UnaryOp": return this.power(n);
      case "Attribute": case "Subscript": case "Call": case "SageGen": return this.spine(n);
      case "SageRange": return AST._PyAST_Call(load(n.func, n), this.list(n.items), this.list(n.step ? inOrder([n.step, ...n.rest]) : n.rest), ...place(n));
      case "SageGens": return this.gens(n);
      case "SageFunction": return this.function(n);
    }
    let out: any = null;
    for (const f of AST.FIELDS[n._type] ?? []) {
      const v = n[f];
      if (v === null || typeof v !== "object") continue;
      const was = this.annotation;
      if (f === "annotation" || f === "returns") this.annotation = true;
      const r = Array.isArray(v) ? this.list(v) : this.node(v);
      this.annotation = was;
      if (r !== v) (out ??= { ...n })[f] = r;
    }
    return out ?? n;
  }

  /** The value of R.<x,y> = v with the names in its last part: f(1, names=('x', 'y')), QQ['x, y'], QQ[['x, y']]. */
  private named(value: any, ids: string[], span: Span): any {
    const last = namedPart(value);
    if (last === null) return value;
    const list = () => constant(ids.join(", "), span);
    const names = () => AST._PyAST_keyword("names", AST._PyAST_Tuple(ids.map((id) => constant(id, span)), AST.Load, ...place(span)), ...place(span));
    const empty = (l: any) => l._type === "List" && l.elts.length === 0;
    let e: any;
    if (last._type === "SageEmpty") e = AST._PyAST_Subscript(last.value, list(), AST.Load, ...place(last));
    else if (empty(last)) e = { ...last, elts: [list()] };
    else if (last._type === "Subscript" && empty(last.slice)) e = { ...last, slice: { ...last.slice, elts: [list()] } };
    else if (last._type === "Call") e = { ...last, keywords: [...last.keywords, names()] };
    else if (last._type === "SageNumber" || last._type === "SageGen") e = { ...last, names: [names()] };
    else return value;
    const above: any[] = [];
    for (let n = value; n !== last; n = lastPart(n)) above.push(n);
    for (let n = above.pop(); n !== undefined; n = above.pop()) {
      const f = LAST[n._type];
      e = { ...n, [f]: Array.isArray(n[f]) ? [...n[f].slice(0, -1), e] : e };
    }
    return e;
  }

  /** R.<x,y> = v: R = v with the names, then (x, y) = R._first_ngens(2). */
  private gens(n: any): any[] {
    const span = n.names_span as Span, ids: string[] = n.typed;
    const value = this.node(this.named(n.value, ids, span));
    // (the places: the whole statement's, the names' for what the form itself does with them)
    const first = AST._PyAST_Attribute(load(n.target.id, n.target), "_first_ngens", AST.Load, ...place(span));
    const target = n.more === null ? n.target
      : AST._PyAST_Tuple([n.target, ...n.more], AST.Store, n.lineno, n.col_offset, n.more_span.end_lineno, n.more_span.end_col_offset, null);
    return [
      AST._PyAST_Assign([target, ...this.list(n.also)], value, null, ...place(n)),
      AST._PyAST_Assign([AST._PyAST_Tuple(n.names, AST.Store, ...place(span))], call(first, [constant(BigInt(ids.length), span)], span), null, ...place(n)),
    ];
  }

  /** f(x, y) = e: var("x,y"), then f = symbolic_expression(e).function(x, y).  (`silent`: the first is no value to show.)
   *  For f(𝑥) var gets "x", the name Python looks up: var("𝑥") binds a name that no program can reach. */
  private function(n: any): any[] {
    const head = n.head as Span;
    const variables = call(load("var", head), [constant(n.args.map((a: any) => a.id).join(","), head)], head);
    const expression = call(load("symbolic_expression", head), [this.node(n.value)], head);
    const made = call(AST._PyAST_Attribute(expression, "function", AST.Load, ...place(head)), n.args.map((a: any) => load(a.id, a)), head);
    return [
      { ...AST._PyAST_Expr(variables, ...place(n)), silent: true },
      AST._PyAST_Assign([n.target], made, null, ...place(n)),
    ];
  }

  module(tree: any): any {
    if (tree._type === "Expression") {
      this.slots = null; // (an expression has no top to make them at)
      return AST._PyAST_Expression(this.node(tree.body), null);
    }
    const body = this.list(tree.body);
    if (this.slots === null || this.slots.size === 0) return body === tree.body ? tree : { ...tree, body };
    // (the slots come after the docstring and the __future__ lines, which must stay first)
    let at = 0;
    const doc = body[0];
    if (doc?._type === "Expr" && doc.value._type === "Constant" && typeof doc.value.value === "string") at = 1;
    while (body[at]?._type === "ImportFrom" && body[at].module === "__future__" && body[at].level === 0) at++;
    const made = [...this.slots.values()].map((n) =>
      AST._PyAST_Assign([AST._PyAST_Name(slotName(n), AST.Store, ...place(n))], numberCall(n), null, ...place(n)));
    return { ...tree, body: [...body.slice(0, at), ...made, ...body.slice(at)] };
  }
}

/** Python's tree for a tree of parseSage, which stays as it is; what is made up has the place of the form that asked
 *  for it.  Parts without anything of Sage's are shared with the tree given. */
export function lowerSage(tree: any, opts: LowerOptions = {}): any {
  return new Lower(opts).module(tree);
}
