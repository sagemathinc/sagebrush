// Sage's syntax (pyparse/gen/sage.gram, pyparse/src/sage.ts): what is typed must have the meaning that Sage 10.10's
// printed answers give it, errors must point into the typed text, and plain Python must read as with Python's parser.
//   SAGE_SYNTAX_LIBRARY=/usr/lib/python3.14 node --test dist/test/pyparse-sage.test.js      the whole library too
// The answers come from sage-out (its input and preparse's text); test/fixtures/pyparse-sage/differences.json lists
// where we differ on purpose, and with what meaning (design/sage-syntax-differences.md).
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse, PegenError } from "../pyparse/src/index";
import * as AST from "../pyparse/src/ast.gen";
import { parseSage, lowerSage } from "../pyparse/src/sage";
import { _sage_plain_number } from "../pyparse/src/sage-actions";
import * as choices from "../pyparse/src/sage-choices";
import { TokState } from "../pyparse/src/lexer";
import * as T from "../pyparse/src/tokens.gen";

const DATA = "test/fixtures/pyparse-sage/";
const data = (name: string) => JSON.parse(readFileSync(DATA + name, "utf8"));
const INV = "invalid syntax";

// ---- reading and comparing

type Opts = { implicit?: number; prompts?: boolean };
type Err = [type: string, msg: string, line: number, col: number, end_line: number, end_col: number];
type Read = { tree: any; error?: undefined } | { tree?: undefined; error: Err };

/** The tree, or the error; anything thrown but a PegenError is a crash and goes on. */
function read(f: () => any): Read {
  try {
    return { tree: f() };
  } catch (e) {
    if (!(e instanceof PegenError)) throw e;
    const i = e.info;
    return { error: [i.type, i.msg, i.lineno, i.offset, i.end_lineno, i.end_offset] as Err };
  }
}
const python = (src: string) => read(() => parse(src));
const typed = (src: string, opts: Opts = {}) => read(() => parseSage(src, "exec", opts));
const lowered = (src: string, opts: Opts = {}, hoist = false) => read(() => lowerSage(parseSage(src, "exec", opts), { hoist }));

const PLACE = new Set(["lineno", "col_offset", "end_lineno", "end_col_offset"]);
const OURS = new Set(["silent", "implicit"]);

/** Where two trees differ, or null.  A SageNumber is as good as Python's number. */
function differ(a: any, b: any, places: boolean, at = ""): string | null {
  if (a?._type === "SageNumber") a = _sage_plain_number(null as any, a);
  if (Object.is(a, b)) return null;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return `${at}: ${String(a)} and ${String(b)}`;
  if (Array.isArray(a) !== Array.isArray(b)) return `${at}: a list and no list`;
  if (a._type !== b._type) return `${at}: ${a._type} and ${b._type}`;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (OURS.has(k) || (!places && PLACE.has(k))) continue;
    const r = differ(a[k] ?? null, b[k] ?? null, places, `${at}.${k}`);
    if (r !== null) return r;
  }
  return null;
}

/** Sage's own text: its name Ellipsis is our "...", and its __tmp__ we don't bind. */
function sages(v: any): any {
  if (Array.isArray(v)) return v.map(sages);
  if (v === null || typeof v !== "object" || typeof v._type !== "string" || Object.isFrozen(v)) return v;
  if (v._type === "Name" && v.id === "Ellipsis") return parse("...").body[0].value;
  if (v._type === "Assign" && v.targets.length === 1 && v.targets[0].id === "__tmp__") return { _type: "Expr", value: sages(v.value) };
  const o: any = {};
  for (const k of Object.keys(v)) o[k] = sages(v[k]);
  return o;
}

// ---- checks that go on after a failure: a part shows all of its failures at once

let failures: string[] = [];
const show = (v: any) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? `${x}n` : x));
const checked = (f: (files: string[]) => void, files: string[] = []) => () => {
  failures = [];
  f(files);
  assert.ok(failures.length === 0, `${failures.length} failed\n${failures.slice(0, 20).join("\n")}`);
};
const part = (name: string, f: () => void) => test(name, checked(f));
function same(what: string, got: any, want: any): void {
  if (show(got) !== show(want)) failures.push(`${what}\n    got  ${show(got)?.slice(0, 300)}\n    want ${show(want)?.slice(0, 300)}`);
}
/** Sage's `src` has the meaning of Python's `text`. */
function means(src: string, text: string, opts: Opts = {}): void {
  const a = lowered(src, opts);
  const r = a.error ? `refused: ${show(a.error)}` : differ(a.tree, parse(text), false);
  if (r !== null) failures.push(`${show(src)}: ${r}`);
}
/** `src` is refused, the place in characters from 1, the end after the last one. */
function refused(src: string, msg: string, place: [number, number, number, number], opts: Opts = {}): void {
  const e = typed(src, opts).error;
  // (the tokenizer's errors have no end of their own, in CPython too: one caret is shown)
  if (e && (e[4] < e[2] || (e[4] === e[2] && e[5] <= e[3]))) [e[4], e[5]] = [e[2], e[3] + 1];
  same(show(src), e ?? "accepted", ["SyntaxError", msg, ...place]);
}

function designTable(): void {
  // numbers
  means("5; 1.5; 2j; 042", "Integer(5); RealNumber('1.5'); ComplexNumber(0,'2'); Integer(42)");
  means("5r; 1.5R; 5jr; 5L; 0x1fr; 0xffL", "5; 1.5; 5j; 5; 0x1f; 0xff");
  means("5.factor(); 5.e3; 5.j; 5.r", "Integer(5).factor(); RealNumber('5.e3'); ComplexNumber(0,'5.'); 5.");
  means("1_000", "Integer(1000)");
  // powers
  means("a^b^^c; a^=2; a^^=b", "a**b^c; a**=Integer(2); a^=b");
  means("-2^2; 2^-1; a^b^c", "-Integer(2)**Integer(2); Integer(2)**-Integer(1); a**b**c");
  // generators
  means('x.0; "s".1; f(x).0; a[b].1; x.0.1', 'x.gen(0); "s".gen(1); f(x).gen(0); a[b].gen(1); x.gen(0).gen(1)');
  means("x.12; A.0r; A.0R; A.12r; A.0r in A; A.0r.x; [A.0r..A.5r]", "x.gen(12); A.gen(0); A.gen(0); A.gen(12); A.gen(0) in A; A.gen(0).x; ellipsis_range(A.gen(0), ..., A.gen(5))");
  means("A.0L; A.0l; A.0Lr; A.0rL; x.0l + A.12l", "A.gen(0); A.gen(0); A.gen(0); A.gen(0); x.gen(0) + A.gen(12)");
  means("A.0l; A.0Lr", "A.gen(0)*l; A.gen(0)*Lr", { implicit: 1 });
  means("A.0ry; A.0r y", "A.gen(0)*ry; A.gen(0)*y", { implicit: 3 });
  refused("x.01r", choices.GENERATOR_NUMBER, [1, 2, 1, 6]);
  for (const [s, end] of [["x.1_0", 6], ["x.0e5", 6], ["x.01", 5], ["x.010", 6]] as const) refused(s, choices.GENERATOR_NUMBER, [1, 2, 1, end]);
  // ranges
  means("[a..b]; [a,b..c]; [1,..,n]", "ellipsis_range(a,...,b); ellipsis_range(a,b,...,c); ellipsis_range(Integer(1),...,n)");
  means("(a..b); (a..); f(a..b)", "ellipsis_iter(a,...,b); ellipsis_iter(a,...); f(ellipsis_iter(a,...,b))");
  means("[1..5, 9, 11..]", "ellipsis_range(Integer(1),...,Integer(5),Integer(9),Integer(11),...)");
  means("[1, 2, ...]", "[Integer(1), Integer(2), ...]");
  // step=
  means("[1..3, step=0.5]; (1..3, step=0.5)", "ellipsis_range(Integer(1),...,Integer(3),step=RealNumber('0.5')); ellipsis_iter(Integer(1),...,Integer(3),step=RealNumber('0.5'))");
  means("[CC(0)..3*I,step=I]; [1,..,3,step=2]; [1..3,step=2,]", "ellipsis_range(CC(Integer(0)),...,Integer(3)*I,step=I); ellipsis_range(Integer(1),...,Integer(3),step=Integer(2)); ellipsis_range(Integer(1),...,Integer(3),step=Integer(2))");
  means("(1.., step=2); (1.. step=2); f(1..3, step=2)", "ellipsis_iter(Integer(1),...,step=Integer(2)); ellipsis_iter(Integer(1),...,step=Integer(2)); f(ellipsis_iter(Integer(1),...,Integer(3),step=Integer(2)))");
  means("[1..3, step]; [1..3, step==2]; f(1, step=2); [1..3, step=[1..2]]", "ellipsis_range(Integer(1),...,Integer(3),step); ellipsis_range(Integer(1),...,Integer(3),step==Integer(2)); f(Integer(1),step=Integer(2)); ellipsis_range(Integer(1),...,Integer(3),step=ellipsis_range(Integer(1),...,Integer(2)))");
  refused("[1..3, foo=2]", choices.RANGE_KEYWORD, [1, 8, 1, 13]);
  refused("f(1..3, k=2)", choices.RANGE_KEYWORD, [1, 9, 1, 12]);
  refused("f(1..3, step=2, k=1)", choices.RANGE_KEYWORD, [1, 17, 1, 20]);
  refused("[1..3, step=2, step=3]", "keyword argument repeated: step", [1, 16, 1, 22]);
  refused("x[1..3, step=2]", choices.SUBSCRIPT_RANGE!, [1, 2, 1, 16]);
  refused("{1..3, step=2}", INV, [1, 3, 1, 5]);
  refused("[1..3, step=2, 5]", INV, [1, 16, 1, 17]);
  refused("[1..3 step=2]", "invalid syntax. Perhaps you forgot a comma?", [1, 5, 1, 11]);
  // R.<x> = v
  means("R.<x> = QQ[]", "R = QQ['x']; (x,) = R._first_ngens(1)");
  means("R.<x,y> = QQ[[]]", "R = QQ[['x, y']]; (x,y) = R._first_ngens(2)");
  means("R.<x, y> = f(1)", "R = f(Integer(1), names=('x','y')); (x,y) = R._first_ngens(2)");
  for (const v of ["S", "a.b", "QQ['t']"]) means(`R.<x> = ${v}`, `R = ${v}; (x,) = R._first_ngens(1)`);
  // f(x) = e
  means("f(x, y) = x^2", 'var("x,y"); f = symbolic_expression(x**Integer(2)).function(x,y)');
  // implicit products
  means("2x; x y", "Integer(2)*x; x*y", { implicit: 3 });
  // prompts
  const cell = { prompts: true };
  means("sage: 5\n>>> 5\n....: 5\n... 5\nsage: >>> 5", Array(5).fill("Integer(5)").join("\n"), cell);
  means("sage: r = 2", "sage: r = Integer(2)"); // (a file: Python's annotation)
  // on one line after a colon; the choices of the design's last table
  means("if c: R.<x> = QQ[]", "if c:\n R = QQ['x']; (x,) = R._first_ngens(1)");
  means("if c: a; f(x) = x; b", "if c:\n a; var('x'); f = symbolic_expression(x).function(x); b");
  means("match v:\n case 1: pass\n case -1: pass\n case 1+2j: pass\n case {1: 2}: pass\n case -1.5: pass", "match v:\n case 1: pass\n case -1: pass\n case 1+2j: pass\n case {1: 2}: pass\n case -1.5: pass");
  refused("f(x) = x, 2", choices.FUNCTION_TUPLE, [1, 8, 1, 12]);
  means("f(x) = (x, 2)", "var('x'); f = symbolic_expression((x, Integer(2))).function(x)");
  refused("f(x) = (x), 2", choices.FUNCTION_TUPLE, [1, 8, 1, 14]);
  means("5r.real; def_ = 1", "(5).real; def_ = Integer(1)");
  means("def f(): return.5", "def f(): return RealNumber('.5')");
  refused("R.<x> = -f(1)", choices.GENS_VALUE, [1, 9, 1, 14]);
  // conflicts with Python
  means("5.e", "Integer(5).e");
  refused("1..real", INV, [1, 2, 1, 4]);
  refused("A \\ b", "unexpected character after line continuation character", [1, 4, 1, 5]);
  means("from .. import x; from ... import x; from .... import x; from ..a import x; from . import x", "from .. import x; from ... import x; from .... import x; from ..a import x; from . import x");
}

function enginePoints(): void {
  const im = { implicit: 3 };
  // 1
  means("x -1", "x - Integer(1)", im);
  means('x (y); x [1]; "a" "b"; x not in y; lambda x: 1', 'x (y); x [Integer(1)]; "a" "b"; x not in y; lambda x: Integer(1)', im);
  means("2x^2; 1/2x; -2x; 2x(3); x^2 y", "Integer(2)*x**Integer(2); Integer(1)/Integer(2)*x; -Integer(2)*x; Integer(2)*x(Integer(3)); x**Integer(2)*y", im);
  means("(a)(b); (a) (b)", "a*b; a*b", { implicit: 10 });
  means("f(a)(b)", "f(a)*b", { implicit: 10 });
  // 2
  means("x.0.1", "x.gen(0).gen(1)");
  // 3
  means("5.if x else 2; 1.or 2; 1.and 2; 5.in L; 5.is x", "RealNumber('5.') if x else Integer(2); RealNumber('1.') or Integer(2); RealNumber('1.') and Integer(2); RealNumber('5.') in L; RealNumber('5.') is x");
  // 4
  means("R.<x>=QQ[]", "R = QQ['x']; (x,) = R._first_ngens(1)");
  means("R.<x>=QQ[]; a >= b; a>=b", "R = QQ['x']; (x,) = R._first_ngens(1); a >= b; a>=b");
  // 5
  means('f"{x:^10}"; f"{x:5}"; f"{x:{5}}"; f"{x:.3f}"; f"{x^2:>{w^2}}"', 'f"{x:^10}"; f"{x:5}"; f"{x:{Integer(5)}}"; f"{x:.3f}"; f"{x**Integer(2):>{w**Integer(2)}}"');
  means('t"{2^2}"', 't"{2^2}"');
  // 6
  const cell = { prompts: true };
  means('x = """\nsage: 2+2\n"""', 'x = """\nsage: 2+2\n"""', cell);
  means("...", "...", cell);
  means("sage: ...", "...", cell);
  means("sage: for i in L:\n....:     f(i)\n....: \nsage: 5", "for i in L:\n    f(i)\n\nInteger(5)", cell);
  means("sage: x = (1,\n....:  2)", "x = (Integer(1), Integer(2))", cell);
  means('"a" # sage: 5\nb', '"a"\nb', cell);
  means(">>> >>> 5\n>>> sage: 5\n>>>\n>>> 5", "Integer(5)\nInteger(5)\nInteger(5)", cell);
  means('sage: "a\\\nsage: b"', '"asage: b"', cell);
  refused("sage:\nsage: 5", INV, [1, 6, 1, 7], cell);
  // 7
  refused("QQ[]", INV, [1, 4, 1, 5]);
  refused("R.<x> = QQ[] + 1", choices.EMPTY_BRACKETS, [1, 11, 1, 13]);
  refused("R.<x> = f(QQ[])", choices.EMPTY_BRACKETS, [1, 13, 1, 15]);
  means("R.<x> = f(1)[]", "R = f(Integer(1))['x']; (x,) = R._first_ngens(1)");
  // 8
  means("f(1..3, 2)", "f(ellipsis_iter(Integer(1), ..., Integer(3), Integer(2)))");
  for (const s of ["{1..3}", "{*a..b}", "[1..n for n in y]", "[*a..b for n in y]", "(1..n for n in y)", "{1..3: 2}"]) {
    same(s, typed(s).error?.[1] ?? "accepted", INV);
  }
  // 9
  refused('R.<x> = f(y, names="z")', "keyword argument repeated: names", [1, 14, 1, 23]);
  means("R.<x> = f(*a, **k); S.<y> = f(i for i in y)", "R = f(*a, **k, names=('x',)); (x,) = R._first_ngens(1); S = f((i for i in y), names=('y',)); (y,) = S._first_ngens(1)");
  // 10
  const file = lowerSage(parseSage('"""doc"""\nfrom __future__ import annotations\nInteger = int\ndef f(a: 5 = 5) -> 7: return 5 + 6r + 1.5\nx: 8 = 5\n'), { hoist: true });
  const ids = file.body.map((s: any) => (s._type === "Assign" ? s.targets[0].id : s._type));
  same("10: order in a file", ids, ["Expr", "ImportFrom", ".Integer(5)", ".RealNumber(1.5)", "Integer", "FunctionDef", "AnnAssign"]);
  const f = file.body[5];
  same("10: annotations keep theirs", [f.args.args[0].annotation._type, f.returns._type, file.body[6].annotation._type, f.args.defaults[0].id, file.body[6].value.id], ["Call", "Call", "Call", ".Integer(5)", ".Integer(5)"]);
  same("10: a cell", lowerSage(parseSage("Integer = int\n5")).body.length, 2);
  same("10: nothing of Sage's, nothing changed", (() => { const t = parseSage("x = y\n"); return lowerSage(t, { hoist: true }) === t; })(), true);
  // 11: for who follows names (the scope itself is dataflow's and rename's, step 4)
  const g = parseSage("def g():\n  h(x) = x\n  R.<y> = S\n").body[0].body;
  same("11", [g[0]._type, g[0].target.id, g[0].args.map((a: any) => a.id), g[1]._type, g[1].target.id, g[1].names.map((a: any) => a.id)], ["SageFunction", "h", ["x"], "SageGens", "R", ["y"]]);
  // 12: nodes count UTF-8 bytes, errors characters
  const n = parseSage('"\u{1d538}"; x.0').body[1].value;
  same("12: node", [n._type, n.col_offset, n.end_col_offset], ["SageGen", 8, 11]);
  refused('"\u{1d538}" + 2^', INV, [1, 9, 1, 10]);
  refused('"\u{1d538}" + x.0e5', choices.GENERATOR_NUMBER, [1, 8, 1, 12]);
  // 13
  const long = "7".repeat(5000);
  same("13: node", parseSage(long).body[0].value.digits, long);
  same("13: lowered", lowerSage(parseSage(long)).body[0].value.args[0].value, long);
  same("13: 4300 digits", typeof lowerSage(parseSage("7".repeat(4300))).body[0].value.args[0].value, "bigint");
}

/** What is made up has the place of the form that asked for it. */
function places(): void {
  const text = (src: string, n: any) => Buffer.from(src.split("\n")[n.lineno - 1]).subarray(n.col_offset, n.end_col_offset).toString();
  const low = (src: string) => lowerSage(parseSage(src)).body;
  let s = "a = é + [1..]";
  same(s, text(s, low(s)[0].value.right), "[1..]");
  s = "R.<x,y> = QQ[1]";
  let b = low(s);
  same(s, [text(s, b[0]), text(s, b[0].value), text(s, b[1]), text(s, b[1].value), text(s, b[1].targets[0])], [s, "QQ[1]", s, "x,y", "x,y"]);
  s = "f(x, y) = x/0";
  b = low(s);
  same(s, [text(s, b[0].value), text(s, b[1].value), text(s, b[1].value.func.value.args[0])], ["f(x, y)", "f(x, y)", "x/0"]);
  s = "r = 2^3/z";
  same(s, [text(s, low(s)[0].value), text(s, low(s)[0].value.left)], ["2^3/z", "2^3"]);
  s = "r = 5.foo + x.0.bar";
  same(s, [text(s, low(s)[0].value.left), text(s, low(s)[0].value.right.value)], ["5.foo", "x.0"]);
  s = "f(1..3, 2)";
  same(s, text(s, low(s)[0].value.args[0]), "1..3, 2");
  s = "r = [1..3, step=0.5]";
  same(s, [text(s, low(s)[0].value.keywords[0]), text(s, low(s)[0].value.keywords[0].value)], ["step=0.5", "0.5"]);
  // a range in a call, with brackets of its items' own
  for (const [src, want] of [["f((1)..(3))", "(1)..(3)"], ["f((1)..(3),)", "(1)..(3)"], ["f((1),(2)..((3)), (4) , )", "(1),(2)..((3)), (4)"], ["(f)((1)..)", "(1).."],
    ["f((1)..(3), step=(2))", "(1)..(3), step=(2)"], ["é((é)..(3))", "(é)..(3)"], ["f(((1)..(3))..(2))", "((1)..(3))..(2)"], ["f((1)..(3))((4)..(5))", "(4)..(5)"], ["f(1..3)", "1..3"]]) {
    same(src, text(src, low(src)[0].value.args[0]), want);
  }
  same("f((1)..(3)): bytes", [low("f((1)..(3))")[0].value.args[0]].map((n: any) => [n.col_offset, n.end_col_offset]), [[2, 10]]);
  same("f((1)..(3)).x = 2", text("f((1)..(3)).x = 2", low("f((1)..(3)).x = 2")[0].targets[0].value.args[0]), "(1)..(3)");
  s = "f(\n (1)..\n (3) ,\n)";
  const over = low(s)[0].value.args[0];
  same(s, [over.lineno, over.col_offset, over.end_lineno, over.end_col_offset], [2, 1, 3, 4]);
  // our refusals over several lines: each end in characters of its own line
  refused("x[1..\n  20, step=3]", choices.SUBSCRIPT_RANGE!, [1, 2, 2, 14]);
  refused("é + x[1..\n\n  é]", choices.SUBSCRIPT_RANGE!, [1, 6, 3, 5]);
  refused("[1..3, foo=(\n  2)]", choices.RANGE_KEYWORD, [1, 8, 2, 5]);
  refused("[1..3, step=2, step=(3,\n  3)]", "keyword argument repeated: step", [1, 16, 2, 5]);
  refused("f(x) = 1, (2,\n  é)", choices.FUNCTION_TUPLE, [1, 8, 2, 5]);
  refused("R.<x> = -f(1,\n  2)", choices.GENS_VALUE, [1, 9, 2, 5]);
  refused("R.<x> = (QQ[\n  ])", choices.GENS_VALUE, [1, 9, 2, 5]);
  refused("R.<x> = f(QQ[\n  ])", choices.EMPTY_BRACKETS, [1, 13, 2, 4]);
  refused("R.<x> = f(names=(1,\n  2))", "keyword argument repeated: names", [1, 11, 2, 5]);
  const im = parseSage("r = 2x y", "exec", { implicit: 3 }).body[0].value;
  same("2x y", [text("r = 2x y", im), im.implicit, text("r = 2x y", im.left), im.left.implicit], ["2x y", true, "2x", true]);
}

/** What a review of these forms found, each with its neighbours. */
function review(): void {
  const im = { implicit: 1 }, cell = { prompts: true };
  // 1: a generator's number of any length
  const gen = (src: string) => lowerSage(parseSage(src)).body[0].value.args[0].value;
  same("x.9007199254740993", [parseSage("x.9007199254740993").body[0].value.n, gen("x.9007199254740993"), gen("x.9007199254740993r")], [9007199254740993n, 9007199254740993n, 9007199254740993n]);
  for (const n of [310, 5000]) same(`x. and ${n} nines`, gen("x." + "9".repeat(n)) === 10n ** BigInt(n) - 1n, true);
  means("a.b.18014398509481985.0", "a.b.gen(18014398509481985).gen(0)");
  // 2: "e+" after digits, with products
  means("2e+1; 2e+pi; 2E+1; 2.5e+1; .5e+pi; 07e+1; -2e+pi", "Integer(2)*e + Integer(1); Integer(2)*e + pi; Integer(2)*E + Integer(1); RealNumber('2.5')*e + Integer(1); RealNumber('.5')*e + pi; Integer(7)*e + Integer(1); -Integer(2)*e + pi", im);
  means("2e1; 2e-1; 2.e+1; 2e+1r; 1e3x; 2e; 2e+(1); f'{2e+1}'", "RealNumber('2e1'); RealNumber('2e-1'); RealNumber('2.e+1'); Integer(2)*e + 1; RealNumber('1e3')*x; Integer(2)*e; Integer(2)*e + (Integer(1)); f'{Integer(2)*e+Integer(1)}'", im);
  means("2e+1; 2.5e+1", "RealNumber('2e+1'); RealNumber('2.5e+1')");
  refused("2e+pi", "invalid decimal literal", [1, 3, 1, 4]);
  // 3: "_" after digits, with products
  means("1_2; 0_x; 0_7; 007_2; 1_0.5; 2.5_2; 1e3_2; 2__2; 1_; x_1; x1_2; 1.e4_2; 0x1f_2", "Integer(1)*_2; Integer(0)*_x; Integer(0)*_7; Integer(7)*_2; Integer(1)*_0.gen(5); RealNumber('2.5')*_2; RealNumber('1e3')*_2; Integer(2)*__2; Integer(1)*_; x_1; x1_2; RealNumber('1.e4_2'); Integer(0x1f_2)", im);
  means("x.0_1; A.0_x; x.0j; x.0jx; x.0rr", "x.gen(0)*_1; A.gen(0)*_x; x.gen(0)*j; x.gen(0)*jx; x.gen(0)*rr", im);
  for (const s of ["x.0e5", "x.0rj", "x.0jr"]) refused(s, choices.GENERATOR_NUMBER, [1, 2, 1, s.length + 1], im);
  means("1_2; 1_0.5", "Integer(12); RealNumber('1_0.5')");
  for (const s of ["x.0x1f", "x.0x", "x.0x1fr"]) refused(s, choices.GENERATOR_NUMBER, [1, 2, 1, s.length + 1], im);
  means("x.0X1F; x.0b1; x.10x1", "x.gen(0)*X1F; x.gen(0)*b1; x.gen(10)*x1", im);
  // a product after a range in square brackets, not after another list
  const three = { implicit: 3 };
  means("[1..3] x + [1..2] y; [1..3] 2; [[1..2]..3]x; [1..3][0]", "ellipsis_range(Integer(1),...,Integer(3))*x + ellipsis_range(Integer(1),...,Integer(2))*y; ellipsis_range(Integer(1),...,Integer(3))*Integer(2); ellipsis_range(ellipsis_range(Integer(1),...,Integer(2)),...,Integer(3))*x; ellipsis_range(Integer(1),...,Integer(3))[Integer(0)]", three);
  means("[1..3](y); [a..b, step=2](c)(d); [[1..3]](y); [f(1..3)](y)", "ellipsis_range(Integer(1),...,Integer(3))*y; ellipsis_range(a,...,b,step=Integer(2))*c*d; [ellipsis_range(Integer(1),...,Integer(3))](y); [f(ellipsis_iter(Integer(1),...,Integer(3)))](y)", { implicit: 10 });
  means("[1..3](y)", "ellipsis_range(Integer(1),...,Integer(3))(y)", three);
  for (const s of ["[1, 2] x", "[[1..3]] x", "[(1..3)] x", "[1..3][0] x", "x.print a", "x.exec a"]) same(s, !typed(s, three).error, false);
  // the numbers of a file's powers stand at its top in the order typed
  const made = (src: string, opts: Opts = {}) => lowerSage(parseSage(src, "exec", opts), { hoist: true }).body.filter((s: any) => s._type === "Assign").map((s: any) => /\((.*)\)/.exec(s.targets[0].id)?.[1]).join(" ");
  same("2^3", made("2^3\n"), "2 3");
  same("nested powers", made("(2^3)^(4^5)^6 + 7^-8 + 9**10^x\n"), "2 3 4 5 6 7 8 9 10");
  same("powers and implicit products", made("2x^3 + 4(5^6) + 7^8y\n", im), "2 3 4 5 6 7 8");
  // 4: an expression has no top to make its numbers at
  // the refusal of an implicit product: from the name before it to its end, for a name and a number, not for other
  // errors in a statement with products
  refused("return x y", choices.IMPLICIT_REFUSED, [1, 8, 1, 11], three);
  refused("a = 1; assert xy  zw + 1", choices.IMPLICIT_REFUSED, [1, 15, 1, 21], three);
  refused("return x 2", choices.IMPLICIT_REFUSED, [1, 8, 1, 11], three);
  refused("a = 1\nwhile xy 25: b", choices.IMPLICIT_REFUSED, [2, 7, 2, 12], three);
  refused("return x 'y'", "invalid syntax", [1, 10, 1, 13], three);
  refused("a b + 2c +", "invalid syntax", [1, 11, 1, 12], three);
  means("return x (y); return x [y]", "return x(y); return x[y]", three);
  const e = lowerSage(parseSage("2^3 + x.0 + 1.5", "eval"), { hoist: true });
  same("eval, hoist", differ(e, parse("Integer(2)**Integer(3) + x.gen(0) + RealNumber('1.5')", "eval"), false), null);
  same("single, hoist", lowerSage(parseSage("2^3\n", "single"), { hoist: true }).body.map((s: any) => s._type), ["Assign", "Assign", "Expr"]);
  // 8: prompts and line ends in empty brackets
  const ring = "R = QQ['x']; (x,) = R._first_ngens(1)";
  for (const s of ["sage: R.<x> = QQ[\n....: ]", ">>> R.<x> = QQ[\n... ]", "sage: R.<x> = QQ[\n....: \n....:  ]\n", "sage: R.<x> = QQ[ \\\n....: ]", "sage: R.<x> = QQ[\nsage: >>> ]", "sage: R.<x> = QQ[\n]"]) means(s, ring, cell);
  means("sage: R.<x> = QQ[\n....: ]\nsage: x^2", ring + "\nx**Integer(2)", cell);
  means("sage: R.<x> = QQ[[\n....: ]]", ring.replace("['x']", "[['x']]"), cell);
  means("R.<x> = QQ[\\\n]", ring);
  refused("R.<x> = QQ[\n....: ]", INV, [2, 5, 2, 6]);
  // 9: nothing of Sage's in a t-string
  const ten = { implicit: 10 };
  means('t"{f(x)(y)}"; rt"{(x)(y)}"; t"{x:{(a)(b)}}"; t"{f\'{(x)(y)}\'}"', 't"{f(x)(y)}"; rt"{(x)(y)}"; t"{x:{(a)(b)}}"; t"{f\'{(x)(y)}\'}"', ten);
  means('f"{f(x)(y)}"; f(x)(t"{f(x)(y)}"); t"{(x)(y)}" + (x)(y)', 'f"{f(x)*y}"; f(x)*(t"{f(x)(y)}"); t"{(x)(y)}" + x*y', ten);
  // 10: forms of numbers
  means("0x_ff; 0b_1; 0o_17; 07; 09; 07.5; 1_0.5r; 1_000r", "Integer(0x_ff); Integer(0b_1); Integer(0o_17); Integer(7); Integer(9); RealNumber('07.5'); 1_0.5; 1000");
  means("0x1rL; 0x1Lr; 0b1lR; 0o7Rl; 1.e4rL; 1.e4Lr; 1.5rL; 07rj; 07jr; 0_7rj; 07.5r", "0x1; 0x1; 0b1; 0o7; 1.e4; 1.e4; 1.5; 07j; 07j; 0_7j; 7.5");
  means("07rj; 1.e4rL; 07L; 07j; 0x1rL", "07j; 1.e4; Integer(7)*L; Integer(7)*j; 0x1", im);
  for (const s of ["07r", "09r", "07L", "07rL", "0_7", "0x_ffr", "0x_ffL", "0b_1r", "0o_7r", "1e_5", "1__0", "0x1rr", "0x1rj"]) same(s, !typed(s).error, false);
  // 11: a name's letters as typed, and the name Python reads
  const math = "\u{1d465}";
  means(`R.<${math}> = QQ[]; R.<${math}, y> = QQ[[]]`, `R = QQ['${math}']; (x,) = R._first_ngens(1); R = QQ[['${math}, y']]; (x, y) = R._first_ngens(2)`);
  means(`R.<${math}> = f(1); R.<\ufb01> = QQ[]`, `R = f(Integer(1), names=('${math}',)); (x,) = R._first_ngens(1); R = QQ['\ufb01']; (fi,) = R._first_ngens(1)`);
  means(`f(${math}, y) = ${math} + 1; var("${math}")`, `var("x,y"); f = symbolic_expression(x + Integer(1)).function(x, y); var("${math}")`);
  same("the bound name", parseSage(`R.<${math}> = S`).body[0].names[0].id, "x");
  // several targets
  means("R.<x>, phi = S; R.<x>, = S; R.<x,y>, a, b, = f(1)", "R, phi = S; (x,) = R._first_ngens(1); R, = S; (x,) = R._first_ngens(1); R, a, b = f(Integer(1), names=('x', 'y')); (x, y) = R._first_ngens(2)");
  means("R.<x> = S = QQ[]; R.<x> = a.b = c[0] = T; R.<x>, phi = u = S", "R = S = QQ['x']; (x,) = R._first_ngens(1); R = a.b = c[Integer(0)] = T; (x,) = R._first_ngens(1); R, phi = u = S; (x,) = R._first_ngens(1)");
  const many = parseSage("R.<x>, phi = u = S").body[0], low = lowerSage(parseSage("R.<x>, phi = S")).body[0].targets[0];
  same("several targets: nodes", [many.more.map((n: any) => n.id), many.also.map((n: any) => n.id), low.col_offset, low.end_col_offset], [["phi"], ["u"], 0, 10]);
  for (const s of ["(R.<x>, phi) = S", "phi, R.<x> = S", "R.<x>, a.b = S", "R.<x>, *a = S", "R.<x>, phi += S", "R.<x> = S.<y> = QQ[]", "R.<x>,, = S", "R.<x>,,phi = S", "R.<x>, phi,, = S"]) same(s, typed(s).error?.[1] ?? "accepted", INV);
  refused("R.<x>, phi = QQ[], 3", choices.EMPTY_BRACKETS, [1, 16, 1, 18]);
  // empty brackets as a target inside the value
  refused("R.<x> = f(i for i[] in y)", choices.EMPTY_BRACKETS, [1, 18, 1, 20]);
  refused("R.<x> = f(i for (a, i[]) in y)", choices.EMPTY_BRACKETS, [1, 22, 1, 24]);
  refused("R.<x> = f(i[] for i[] in R.<x>)", choices.EMPTY_BRACKETS, [1, 12, 1, 14]);
  refused("R.<x> = QQ[]; R.<x> = f(i[] for i[] in y)", choices.EMPTY_BRACKETS, [1, 26, 1, 28]);
  // a comment between the arguments: gone, and the lines after it are right
  means("f(x, # c\ny) = 2\nf(x # c\n) = 2\nR.<x> = f(# c\n)", "var('x,y'); f = symbolic_expression(Integer(2)).function(x, y)\nvar('x'); f = symbolic_expression(Integer(2)).function(x)\nR = f(names=('x',)); (x,) = R._first_ngens(1)");
  const lines = lowerSage(parseSage("f(x, # c\ny) = y/0\ng = 1\n")).body;
  same("a comment: lines", [lines[1].value.func.value.args[0], lines[1].value, lines[2]].map((n: any) => [n.lineno, n.end_lineno]), [[2, 2], [1, 2], [3, 3]]);
  refused("f(x, # c\ny) = 2\ng = 2^", INV, [3, 7, 3, 8]);
}

/** Forms that Sage 10.10 runs, once refused here, each with its neighbours. */
function accepted(): void {
  const first = "; (x,) = R._first_ngens(1)", names = "names=('x',)";
  // 1: the right side of R.<x> = v: the names go to its last part
  for (const [v, want] of [["QQ['x'] if c else ZZ['x']", "QQ['x'] if c else ZZ['x']"], ["S if c else f(1)", `S if c else f(Integer(1), ${names})`], ["f(1) if c else S", "f(Integer(1)) if c else S"],
    ["S or f()", `S or f(${names})`], ["f() or S and T", "f() or S and T"], ["S if a else T if b else QQ[]", "S if a else T if b else QQ['x']"], ["S or QQ[[]]", "S or QQ[['x']]"], ["None or []", null],
    ["S or []", "S or ['x']"], ["S^n", "S**n"], ["F/[a^2, b]", "F/[a**Integer(2), b]"], ["S*f(2)", `S*f(Integer(2), ${names})`], ["S or 5", `S or Integer(5, ${names})`], ["S or 5r", "S or 5"], ["S or T.0", `S or T.gen(0, ${names})`],
    ["(S or T)[0]", "(S or T)[Integer(0)]"], ["(lambda: S)()", `(lambda: S)(${names})`], ["S or not f(1)", `S or not f(Integer(1), ${names})`], ["T = S or f(1)", `T = S or f(Integer(1), ${names})`], ["S or f(1..3)", `S or f(ellipsis_iter(Integer(1),...,Integer(3)), ${names})`]] as const) {
    if (want === null) refused(`R.<x> = ${v}`, choices.GENS_VALUE, [1, 9, 1, 9 + v.length]);
    else means(`R.<x> = ${v}`, `R = ${want}${first}`);
  }
  means("def g():\n  R.<x> = yield\n  R.<x> = yield f(1)\n  R.<x>, u = yield 3, None\n  R.<x> = yield from f()", `def g():\n  R = yield${first}\n  R = yield f(Integer(1), ${names})${first}\n  R, u = yield Integer(3), None${first}\n  R = yield from f(${names})${first}`);
  means("async def g():\n  R.<x> = await f(1)\n  R.<x> = await f", `async def g():\n  R = await f(Integer(1), ${names})${first}\n  R = await f${first}`);
  for (const [v, want] of [["S, T", "S, T"], ["S, T,", "S, T"], ["S, f(1)", `S, f(Integer(1), ${names})`], ["S, f(1),", "S, f(Integer(1))"], ["S, QQ[]", "S, QQ['x']"], ["[S, f(1)]", "[S, f(Integer(1))]"], ["*L, None", "*L, None"], ["S, 's'", "S, 's'"], ["(S, 3) if c else T", "(S, Integer(3)) if c else T"]]) means(`R.<x>, y = ${v}`, `R, y = ${want}${first}`);
  // (still refused: Sage's text can't run)
  for (const v of ["(S)", "(S if c else T)", "S or (T)", "S or (T,)", "S, T", "S,", "S + 1", "S^2", "S if c else (f(1))", "(S := T)", "-f(1)", "not S", "a == b", "'s'", "5", "x.0", "5 if a else 6", "[S]", "{}", "lambda: S", "yield 5", "S or (1..3)", "S or [1..3]"]) refused(`R.<x> = ${v}`, choices.GENS_VALUE, [1, 9, 1, 9 + v.length]);
  for (const v of ["S, 3", "(S, T)", "*L", "S, x.0", "{S, T}"]) refused(`R.<x>, y = ${v}`, choices.GENS_VALUE, [1, 12, 1, 12 + v.length]);
  refused("R.<x> = QQ[] if c else ZZ[]", choices.EMPTY_BRACKETS, [1, 11, 1, 13]);
  refused("R.<x> = a, b[]", choices.EMPTY_BRACKETS, [1, 13, 1, 15]);
  refused("R.<x> = S or f(names=1)", "keyword argument repeated: names", [1, 16, 1, 23]);
  // the numbers of a file stay in their order, and the last one gets no names there
  same("a file's last number", lowerSage(parseSage("R.<x> = S if 2 else 5\n"), { hoist: true }).body.slice(0, 3).map((n: any) => n.value.orelse?.id ?? n.targets[0].id), [".Integer(2)", ".Integer(5)", ".Integer(5)"]);
  // (a file's numbers are made at its top, so its values may end in one: V.<a,b> = QQ^2 is right in a file)
  const inFile = (src: string) => read(() => lowerSage(parseSage(src, "exec", { file: true }), { hoist: true }));
  for (const [v, more] of [["S^2", ""], ["S^2 if c else S^3", ""], ["S + 1", ""], ["S or S^2", ""], ["S, 3", ", y"], ["S, 3,", ", y"], ["S, 1.5", ", y"], ["S, 2j", ", y"]]) {
    const src = `R.<x>${more} = ${v}`, assigned = inFile(src).tree?.body.filter((n: any) => n.value?._type !== "Call");
    same(`${src} in a file`, assigned?.map((n: any) => n.targets[0]._type === "Name" || n.targets[0].elts[0].id === "R"), [true]);
    if (!/^S or| if |,$/.test(v)) refused(src, choices.GENS_VALUE, [1, src.indexOf("=") + 3, 1, src.length + 1]);
  }
  same("yield 5 in a file", inFile("def g():\n  R.<x> = yield 5").error, undefined);
  for (const src of ["R.<x> = 5", "R.<x> = S, 3", "R.<x> = (S^2)", "R.<x>, y = S, x.0", "R.<x> = 's'"]) same(`${src} in a file`, inFile(src).error?.[1], choices.GENS_VALUE);
  // 2, 3: the items of a range are a call's: *a, y := a, **k
  const range = (a: string) => `ellipsis_range(${a})`, iter = (a: string) => `ellipsis_iter(${a})`;
  for (const [src, a] of [["1..3, *[5,7]", "Integer(1),...,Integer(3),*[Integer(5),Integer(7)]"], ["*a..b", "*a,...,b"], ["0, *a..8", "Integer(0),*a,...,Integer(8)"], ["1..*a", "Integer(1),...,*a"], ["1.., *a", "Integer(1),...,*a"], ["*a, .., 3", "*a,...,Integer(3)"], ["*a, 5..9, *b, 2", "*a,Integer(5),...,Integer(9),*b,Integer(2)"], ["1..3, *a, step=2", "Integer(1),...,Integer(3),*a,step=Integer(2)"], ["1..3, step=2, *a", "Integer(1),...,Integer(3),*a,step=Integer(2)"],
    ["1..3, *a if c else b", "Integer(1),...,Integer(3),*a if c else b"], ["s:=1..3", "s:=Integer(1),...,Integer(3)"], ["1..e:=3", "Integer(1),...,e:=Integer(3)"], ["1, s:=3..9, t:=20", "Integer(1),s:=Integer(3),...,Integer(9),t:=Integer(20)"], ["1..3, step:=2", "Integer(1),...,Integer(3),step:=Integer(2)"], ["1..3, **k", "Integer(1),...,Integer(3),**k"], ["1..3, **k, step=2", "Integer(1),...,Integer(3),**k,step=Integer(2)"], ["1..3, step=2, **k", "Integer(1),...,Integer(3),step=Integer(2),**k"]]) {
    means(`[${src}]; (${src}); f(${src}); [${src},]`, `${range(a)}; ${iter(a)}; f(${iter(a)}); ${range(a)}`);
  }
  means("[*a..]; (*a..)", "ellipsis_range(*a,...); ellipsis_iter(*a,...)");
  refused("[1..3, *a, foo=2]", choices.RANGE_KEYWORD, [1, 12, 1, 17]);
  refused("[1..3, **k, *a]", "iterable argument unpacking follows keyword argument unpacking", [1, 13, 1, 15]);
  refused("x[*a..b]", choices.SUBSCRIPT_RANGE!, [1, 2, 1, 9]);
  for (const s of ["[1.. ..5]", "[1..3,,]", "[1..3, a:=b:=2]", "[*..3]", "class A(1..3): pass"]) same(s, !typed(s).error, false);
  // 4: f(x) = v with a comma after it, *v, y := v
  const fun = (v: string) => `var("x"); f = symbolic_expression(${v}).function(x)`;
  for (const [v, want] of [["x,", "x"], ["x^2 ,", "x**Integer(2)"], ["(x,)", "(x,)"], ["(x, 2),", "(x, Integer(2))"], ["*a", "*a"], ["*a,", "*a"], ["*a if b else c", "*a if b else c"], ["y := 2", "y := Integer(2)"], ["y := x,", "y := x"]]) means(`f(x) = ${v}`, fun(want));
  means("f(x) = x, # c\ng(3)", fun("x") + "\ng(Integer(3))");
  for (const v of ["x, x", "x, 2,", "x, *a", "*a, *b"]) refused(`f(x) = ${v}`, choices.FUNCTION_TUPLE, [1, 8, 1, 8 + v.length]);
  for (const v of ["y := 2, 3", "y = 2", "yield", ""]) same(`f(x) = ${v}`, !typed(`f(x) = ${v}`).error, false);
  // 5: x.00 is x.0
  means("x.00; x.000r; x.00L; x.00.degree(); f(1).00; [x.00..3]", "x.gen(0); x.gen(0); x.gen(0); x.gen(0).degree(); f(Integer(1)).gen(0); ellipsis_range(x.gen(0),...,Integer(3))");
  means("x.00 y; x.00y; x.0_0", "x.gen(0)*y; x.gen(0)*y; x.gen(0)*_0", { implicit: 1 });
  for (const s of ["x.0_0", "x.00_0", "x.001", "x.00e5"]) refused(s, choices.GENERATOR_NUMBER, [1, 2, 1, s.length + 1]);
  // 6: 5r.0 is Python's 5.0
  means("5r.0; 5r.1; 5r.0r; 5r.; 1_0r.5; 007r.5; 0r.5; 5L.5; 5rl.5; 5r.1_0; 5r.1e3; 5r.e5; 5r.5E-2; 5r.0j; 5r.j; 5r.5rj", "5.0; 5.1; 5.0; 5.; 1_0.5; 7.5; .5; 5.5; 5.5; 5.1_0; 5.1e3; 5.e5; 5.5E-2; 5.0j; 5.j; 5.5j");
  means("5r.0.real; 5r.0^2; -5r.5; [5r.0..7]; [5r..7]; 5r.if x else 2; 5r.0if x else 2", "5.0.real; 5.0**Integer(2); -5.5; ellipsis_range(5.0,...,Integer(7)); ellipsis_range(5,...,Integer(7)); 5. if x else Integer(2); 5.0 if x else Integer(2)");
  means("5r.real; 5r .real; 5r. real; 0x1fr.real; 5r.e; 5r.jr", "(5).real; (5).real; (5).real; (0x1f).real; (5).e; (5).jr");
  means("5r.5x; 5r.5 x; 5r.5j; 5r.5e+2; 5r.1_0; 5l.5", "5.5*x; 5.5*x; 5.5*j; 5.5*e + Integer(2); 5.1*_0; Integer(5)*l.gen(5)", { implicit: 1 });
  for (const s of ["0x1fr.0", "0b1r.1", "5.0r.0", "1e3r.0", "5jr.0", "5r.0.0", "5r .0", "5.0.0", "5r.5x", 't"{5r.0}"']) same(s, !typed(s).error, false);
  // a line's end beside the dot of R.<x>
  for (const s of ["R\\\n.<x> = S", "R.\\\n<x> = S", "R\\\n\\\n.\\\n<x> = S"]) means(s + "\ny", `R = S${first}\ny`);
  means("sage: R.\\\n....: <x> = S\nsage: R\\\n....: .<x> = S", `R = S${first}\nR = S${first}`, { prompts: true });
  for (const s of ["R \\\n.<x> = S", "R.\\\n <x> = S", "x\\\n.0"]) same(s, !typed(s).error, false);
  refused("R.\\\n<x> = 5", choices.GENS_VALUE, [2, 7, 2, 8]);
  // a backslash at the end of the last line
  for (const [s, want] of [["a = 5\\\n", "a = Integer(5)"], ["a = 5 \\\n\\\n", "a = Integer(5)"], ["if a:\n  R.<x> = f(1)\\\n", `if a:\n  R = f(Integer(1), ${names})${first}`], ["\\\n", ""]]) means(s, want);
  for (const [s, col] of [["a = 5\\", 7], ["a = \\\n", 6], ["for i in L:\\\n", 13]] as const) refused(s, "unexpected EOF while parsing", [1, col, 1, col + 1]);
  refused("a = (5\\\n", "'(' was never closed", [1, 5, 1, 6]);
  same("a prompt waits", read(() => parseSage("a = 5\\\n", "single")).error?.[1], "unexpected EOF while parsing");
  // implicit products after the words inside an expression, not after a statement's
  const three = { implicit: 3 };
  means("a and x y; a or x y or z w; x y in z w; a is x 2; a if x y else z w; [f(x y) for x in a b if c d]; not x y; x if not y z else w", "a and x*y; a or x*y or z*w; x*y in z*w; a is x*Integer(2); a if x*y else z*w; [f(x*y) for x in a*b if c*d]; not x*y; x if not y*z else w", three);
  means("if not x y: pass\ndef g(): yield from x y\nasync def h(): return await x y", "if not x*y: pass\ndef g(): yield from x*y\nasync def h(): return await x*y", three);
  for (const [s, at] of [["return x y", 8], ["assert x y", 8], ["raise x y", 7], ["del x y", 5], ["while x y: pass", 7]] as const) refused(s, choices.IMPLICIT_REFUSED, [1, at, 1, at + 3], three);
}

/** Numbers of terms and brackets that a recursion or a second reading would not stand. */
function size(): void {
  for (const term of ["2", "x.0", "2^3", "a"]) {
    const src = "r = " + Array(8000).fill(term).join(" + ");
    for (const hoist of [false, true]) {
      try {
        same(`8000 terms ${term}`, lowerSage(parseSage(src), { hoist }).body.at(-1)._type, "Assign");
      } catch (e) {
        failures.push(`8000 terms ${term}, hoist ${hoist}: ${String(e).slice(0, 200)}`);
      }
    }
  }
  // (5: chains as long as the text, in a declaration's value and down either side)
  const n = 8000;
  for (const [what, src] of Object.entries({
    names: `R.<x> = NumberField(${Array(n).fill("x").join("+")})`, attributes: "x" + ".a".repeat(n), calls: "R.<x> = f" + "(1)".repeat(n), indices: "x" + "[1]".repeat(n),
    generators: "x" + ".0".repeat(n), mixed: "x" + ".a(1)[2].0".repeat(n / 4), powers: Array(n).fill("2").join("^"), "powers and signs": Array(n).fill("x").join("^-"), signs: "- + ~ ".repeat(n / 4) + "2", targets: `R.<x>, ${Array(n).fill("b").join(", ")} = S`, blank: "R.<x> = QQ[" + "\n".repeat(n) + "]",
  })) {
    for (const hoist of [false, true]) {
      try {
        lowerSage(parseSage(src), { hoist });
      } catch (e) {
        failures.push(`${what}, ${n} long, hoist ${hoist}: ${String((e as any).info?.msg ?? e).slice(0, 200)}`);
      }
    }
  }
  // (powers and signs: a loop in the parser that Python's part shares, however long; the places and errors are CPython's)
  let e = parse(Array(50 * n).fill("x").join("**-"), "eval").body, depth = 0;
  for (; e._type !== "Name"; e = e.right ?? e.operand) depth++;
  same("a long chain", [depth, e.col_offset], [2 * (50 * n - 1), 4 * (50 * n - 1)]);
  const spans = (m: any): any => [m.col_offset, m.end_col_offset, ...(m._type === "Name" ? [] : m._type === "UnaryOp" ? [m.op, spans(m.operand)] : [spans(m.left), spans(m.right)])];
  same("places in a chain", spans(parse("-a**-~b**c", "eval").body), [0, 10, AST.USub, [1, 10, [1, 2], [4, 10, AST.USub, [5, 10, AST.Invert, [6, 10, [6, 7], [9, 10]]]]]]);
  for (const [src, at] of [["a**", 0], ["a**-", 0], ["a**-*b", 5], ["- -", 0], ["a**b**)", 7]] as const) {
    let col = null;
    try { parse(src, "eval"); } catch (err) { col = (err as any).info?.offset; }
    same(`no operand: ${src}`, col, at);
  }
  const t0 = performance.now();
  for (const [o, c] of [["[", "..5]"], ["(", "..5)"], ["f(", ", 1..2)"], ["[", "..5, step=2]"], ["[1..5, step=", "]"], ["(1.., step=", ")"], ["[", "]"]]) {
    const a = lowered(o.repeat(60) + "1" + c.repeat(60));
    if (a.error) failures.push(`60 brackets ${o}: ${show(a.error)}`);
  }
  const ms = performance.now() - t0; // (about 20 ms; with a reading twice at each bracket it would never end)
  if (ms > 5000) failures.push(`brackets inside each other take ${ms.toFixed(0)} ms`);
}

/** Faulty programs with the traceback we want: those that are the parser's to refuse. */
function faulty(): void {
  const cases = data("faulty.json");
  let n = 0;
  for (const c of cases.cases ?? cases) {
    if (c.type !== "SyntaxError" || c.id === "return-outside") continue; // (that one is the compiler's to find)
    n++;
    const src = Object.values(c.typed)[0] as string, f = c.frames[0];
    refused(src, c.message, [f.line, f.col, f.end_line, f.end_col], { implicit: c.implicit_multiplication ? 5 : 0, prompts: /^sage: /.test(src) });
  }
  same("how many", n, 28);
}

/** Every printed answer: the same tree as Sage's text, both refuse, or it is in the list with our meaning (or null). */
function answers(): void {
  const listed = new Map<string, string | null>();
  for (const g of data("differences.json")) for (const [level, input, meaning] of g.rows) listed.set(`${level} ${input}`, meaning);
  for (const [implicit, input, text] of data("answers.json")) {
    const key = `${implicit} ${input}`, what = `level ${implicit} ${show(input)}`, meaning = listed.get(key);
    const ours = lowered(input, { implicit }), theirs = python(text);
    const alike = ours.error || theirs.error ? !!ours.error && !!theirs.error : differ(ours.tree, sages(theirs.tree), false) === null;
    if (alike && listed.has(key)) failures.push(`${what}: listed as a difference, but it is none`);
    else if (!alike && !listed.has(key)) failures.push(`${what}: ${ours.error ? ours.error[1] : "another tree"}, not listed; Sage: ${text}`);
    else if (!alike && (meaning === null) !== !!ours.error) failures.push(`${what}: ${ours.error ? ours.error[1] + ", listed as accepted" : "accepted, listed as refused"}`);
    else if (!alike && typeof meaning === "string") {
      const r = differ(ours.tree, parse(meaning), false);
      if (r !== null) failures.push(`${what}: means something else than ${meaning}: ${r}`);
    }
    listed.delete(key);
  }
  for (const k of listed.keys()) failures.push(`${k}: listed, but there is no answer of Sage's`);
}

function pythonFiles(dir: string, most = Infinity): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const f = join(dir, e.name);
    if (e.isDirectory()) out.push(...pythonFiles(f, most));
    else if (e.name.endsWith(".py") && statSync(f).size <= most) out.push(f);
  }
  return out;
}

/** The text with Python's xor "^", which Sage reads as a power, written "|". */
function withoutCarets(src: string): string {
  if (!src.includes("^")) return src;
  const tok = new TokState(src), at: number[] = [];
  for (;;) {
    const raw: any = { type: 0, start: -1, end: -1, metadata: null }, t = tok.get(raw);
    if (t === T.CIRCUMFLEX || t === T.CIRCUMFLEXEQUAL) at.push(raw.start);
    if (t === T.ENDMARKER || t === T.ERRORTOKEN) break;
  }
  if (at.length === 0) return src;
  const b = Buffer.from(tok.source, "utf8");
  for (const i of at) b[i] = 0x7c;
  return b.toString("utf8");
}

/** Python's files give the same tree, places too, but for the numbers' nodes. */
function library(files: string[]): void {
  for (const f of files) {
    const src = withoutCarets(readFileSync(f, "utf8")), a = python(src), b = typed(src);
    const r = a.error || b.error ? (show(a.error) === show(b.error) ? null : `Python ${show(a.error)}, Sage ${show(b.error)}`) : differ(b.tree, a.tree, true);
    if (r !== null) failures.push(`${f}: ${r}`);
  }
}

function random(seed: number): (k: number) => number {
  return (k) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % k;
}

/** Wrong Python (pieces of files with one word left out, put in or replaced) gets Python's error, but where Sage's
 *  syntax has a meaning for it: in fewer than one piece in 100. */
function errors(files: string[]): void {
  const r = random(12345), other: string[] = [];
  const words = ["(", ")", "[", "]", ":", ",", "=", "if", "for", "x", "7", ".", "*", "in", "'s'", "return", "else"];
  let n = 0;
  for (const file of files) {
    const lines = readFileSync(file, "utf8").split("\n");
    if (lines.length < 40) continue;
    for (let i = 0; i < 4; i++) {
      const from = r(lines.length - 30), piece = lines.slice(from, from + 30).join("\n").split(/(\s+|\b)/);
      const at = r(piece.length), how = r(3);
      if (how === 0) piece.splice(at, 1);
      else piece.splice(at, how - 1, " " + words[r(words.length)] + " ");
      const src = piece.join("");
      if (src.includes("^")) continue;
      n++;
      const a = python(src), b = typed(src);
      if (a.error || b.error ? show(a.error) !== show(b.error) : differ(b.tree, a.tree, true) !== null) other.push(`${file} from line ${from + 1}: Python ${show(a.error)}, Sage ${show(b.error)}`);
    }
  }
  if (other.length > n / 100) failures.push(`${other.length} of ${n} pieces`, ...other);
}

/** Words of Sage's in any order: a tree of Python's nodes only, or an error with a place; never a crash. */
function soup(): void {
  const r = random(7);
  const words = ["R", "x", "f", "5", "1.5", "2j", "5r", ".0", ".0r", ".<", "<", ">", ">=", "=", "[]", "[", "[", "]", "]", "(", "(", ")", ")", "..", "...", ".", ",", "^", "^^", ":", "if", "else", "for", "in", "not",
    "def", "lambda", "return", "from", "import", '"s"', 'f"{', '}"', "\n", " ", "  ", "\n  ", "sage: ", ">>> ", "\\", "*", "**", "-", "x.0", "R.<x> = QQ[]", "f(x) = x", "[1..3]", "[1..3,", "step=2", "{", "}", "\u00e9",
    "\u{1d538}", ";", "match", "case", "print", "names=", "1__0", "0x1", "@", "async", "await", ":=", "!", "$", "`", "\t", "#c\n", '"""', "'", "\0", "1_2", "2e", "+1", "_", "07rj", "0x1rL", "0x_f", "\u{1d465}", 't"{', "QQ[\n....: ]", "R.<x>, y = "];
  let trees = 0;
  for (let i = 0; i < 20000; i++) {
    let src = "";
    for (let j = 1 + r(12); j > 0; j--) src += words[r(words.length)] + (r(3) === 0 ? " " : "");
    try {
      const a = lowered(src, { implicit: [0, 0, 5, 10][r(4)], prompts: r(2) === 1 }, r(2) === 1);
      if (a.error ? a.error[2] < 1 : /"_type":"Sage/.test(show(a.tree))) failures.push(`${show(src)}: ${show(a.error ?? "a node of Sage's is left")}`);
      if (a.tree) trees++;
    } catch (e) {
      failures.push(`${show(src)}: ${String((e as Error).stack).slice(0, 300)}`);
    }
  }
  if (trees < 200) failures.push(`only ${trees} trees`);
}

part("the forms of the design's table", designTable);
part("a reader's points: products, numbers before keywords, format specs, prompts, empty brackets, files, columns, long numbers", enginePoints);
part("what a review found: generator numbers, 2e+1, 1_2, eval, prompts in brackets, t-strings, suffixes, letters, targets, comments", review);
part("forms that Sage runs: values of R.<x>, *a and := in ranges, a comma after f(x) = v, x.00, 5r.0, ends of lines, products after and, or, not", accepted);
part("made-up nodes have the place of the form that asked for them", places);
part("sums of 8000 terms, brackets inside each other", size);
part("faulty programs: line, columns and message", faulty);
part("Sage 10.10's printed answers", answers);
part("words in any order", soup);

// (Python text, only read: the smaller files, one in three)
const small = existsSync("lib") ? pythonFiles("lib", 60000).filter((_f, i) => i % 3 === 0) : [];
const none = small.length === 0 ? { skip: "no Python files in lib/ of the working folder" } : {};
test("Python's text under Sage's syntax: files of lib/", none, checked(library, small));
test("wrong Python under Sage's syntax: pieces of lib/", none, checked(errors, small));
const folder = process.env.SAGE_SYNTAX_LIBRARY;
test("Python's text under Sage's syntax: SAGE_SYNTAX_LIBRARY", folder ? {} : { skip: "SAGE_SYNTAX_LIBRARY names no folder" }, () => {
  const files = pythonFiles(folder!);
  assert.ok(files.length > 0, `no Python files in ${folder}`);
  checked(library, files)();
});
