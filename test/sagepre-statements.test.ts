import test from "node:test";
import assert from "node:assert/strict";
import { preparse } from "../src/sagepre";

// Each statement of a line is preparsed, as Sage's preparser does (z = 1; P.<t> = QQ[]; f(t) = t^2), in one pass
// over the line: it recursed once per ';', so a line of many statements could exhaust the stack.

test("preparse: every statement of a line, as Sage", () => {
  assert.equal(preparse("f(x) = x; g(y) = y"),
    '__tmp__=var("x"); f = symbolic_expression(x).function(x); __tmp__=var("y"); g = symbolic_expression(y).function(y)');
  assert.equal(preparse("R.<x> = QQ[]; f(t) = t"),
    "R = QQ[('x',)]; (x,) = R._first_ngens(1); __tmp__=var(\"t\"); f = symbolic_expression(t).function(t)");
  assert.equal(preparse("z = 1; P.<t> = QQ[] # c"), "z = 1; P = QQ[('t',)]; (t,) = P._first_ngens(1)# c");
  // (a line the preparser does not rewrite is left exactly as it was)
  assert.equal(preparse("a=1;b = [2;3]  # x; f(t) = t"), "a=1;b = [2;3]  # x; f(t) = t");
});

test("preparse: a line of 100000 statements", () => {
  const src = "a=0;".repeat(100000) + "f(t)=t; R.<x>=QQ[]";
  const out = preparse(src);
  assert.ok(out.startsWith("a=0;a=0;"));
  assert.ok(out.endsWith('__tmp__=var("t"); f = symbolic_expression(t).function(t); R = QQ[(\'x\',)]; (x,) = R._first_ngens(1)'));
});

// Imaginary literals in f-string fields and with misplaced underscores, in both preparsers (this one and the CPython
// package's lib/sagebrush/preparse.py): a field's literals are Sage's numbers, written as Sage writes them, so a debug
// field (f'{1j=}') shows the same text whatever the string's quotes (Python 3.12 lets a field reuse its string's
// quote; before 3.12 the CPython preparser writes the other kind, to compile at all); and a literal whose underscores
// Python refuses stays as written, so Python raises its SyntaxError, as Sage does.
const IMAGINARY: [string, string, string][] = [
  // [source, from Python 3.12 on (and this preparser), before 3.12 (the CPython package's)]
  ["print(f'{1j}')", "print(f'{ComplexNumber(0, '1')}')", `print(f'{ComplexNumber(0, "1")}')`],
  ['print(f"{1j=}")', `print(f"{ComplexNumber(0, '1')=}")`, `print(f"{ComplexNumber(0, '1')=}")`],
  ["f'''{2.5j} {x}'''", "f'''{ComplexNumber(0, '2.5')} {x}'''", `f'''{ComplexNumber(0, "2.5")} {x}'''`],
  [`f'{d["a"]} {3j}'`, `f'{d["a"]} {ComplexNumber(0, '3')}'`, `f'{d["a"]} {ComplexNumber(0, "3")}'`],
  ["x = 1__2j", "x = 1__2j", "x = 1__2j"],
  ["x = 1_j", "x = 1_j", "x = 1_j"],
  ["x = 1_0j", "x = ComplexNumber(0, '1_0')", "x = ComplexNumber(0, '1_0')"],
];

test("preparse: imaginary literals in f-string fields, and misplaced underscores, as Sage", () => {
  for (const [src, want] of IMAGINARY) assert.equal(preparse(src), want, src);
});

test("the CPython package's preparser agrees on those literals, and before Python 3.12 writes the other quotes", () => {
  const { spawnSync } = require("node:child_process") as typeof import("node:child_process");
  const { join } = require("node:path") as typeof import("node:path");
  const file = join(__dirname, "..", "..", "lib", "sagebrush", "preparse.py");
  // (the version the preparser sees: this Python's, or 3.11 set before it runs)
  const run = (version: string) => {
    const script = "import importlib.util, json, sys\n" + version +
      "spec = importlib.util.spec_from_file_location('pp', sys.argv[1]); pp = importlib.util.module_from_spec(spec); spec.loader.exec_module(pp)\n" +
      "print(json.dumps([pp.preparse(s) for s in json.loads(sys.stdin.read())]))\n";
    const r = spawnSync("python3", ["-I", "-c", script, file], { input: JSON.stringify(IMAGINARY.map(([s]) => s)), encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  assert.deepEqual(run(""), IMAGINARY.map(([, now]) => now));
  assert.deepEqual(run("sys.version_info = (3, 11, 0)\n"), IMAGINARY.map(([, , old]) => old));
});

// Rows of #3763, in both preparsers. As Sage 10.10: 3.rj is a raw Python complex as 3.jr is (it was (3).rj, an
// attribute); a parameter or generator whose name has a mark, which \w does not match (f(का) = का^2, P.<का> = QQ[], and
// f(ᢅ́): U+1885 starts a name though it is not a letter); and a declaration or definition after a statement whose
// bracket opened on an earlier line, or whose own right-hand side spans lines (each logical line is preparsed whole).
const SAGE_3763: [string, string, string][] = [
  // [source, this preparser, the CPython package's]
  ["z = 3.rj", "z = 3.j", "z = 3.j"],
  ["z = 3.RJ + 2.jR", "z = 3.j + 2.j", "z = 3.j + 2.j"],
  ["f(का) = का^2", '__tmp__=var("का"); f = symbolic_expression(का^2).function(का)',
    '__tmp__=var("का"); f = symbolic_expression(का**Integer(2)).function(का)'],
  ["f(ᢅ́) = ᢅ́", '__tmp__=var("ᢅ́"); f = symbolic_expression(ᢅ́).function(ᢅ́)', '__tmp__=var("ᢅ́"); f = symbolic_expression(ᢅ́).function(ᢅ́)'],
  ["P.<का> = QQ[]", "P = QQ[('का',)]; (का,) = P._first_ngens(1)", "P = QQ[('का',)]; (का,) = P._first_ngens(1)"],
  ["a = (\n1); P.<t> = QQ[]", "a = (\n1); P = QQ[('t',)]; (t,) = P._first_ngens(1)",
    "a = (\nInteger(1)); P = QQ[('t',)]; (t,) = P._first_ngens(1)"],
  ["a = [1,\n2]; f(t) = t # c", 'a = [1,\n2]; __tmp__=var("t"); f = symbolic_expression(t).function(t)  # c',
    'a = [Integer(1),\nInteger(2)]; __tmp__=var("t"); f = symbolic_expression(t).function(t)  # c'],
  ["a = (\n1); P.<t> = PolynomialRing(\nQQ)", "a = (\n1); P = PolynomialRing(\nQQ, names=('t',)); (t,) = P._first_ngens(1)",
    "a = (\nInteger(1)); P = PolynomialRing(\nQQ, names=('t',)); (t,) = P._first_ngens(1)"],
  ["a = (\n1); f(t) = (\nt + 1)", 'a = (\n1); __tmp__=var("t"); f = symbolic_expression((\nt + 1)).function(t)',
    'a = (\nInteger(1)); __tmp__=var("t"); f = symbolic_expression((\nt + Integer(1))).function(t)'],
  ["R.<x> = PolynomialRing(QQ,  # c\n  order='lex')  # d\ny = 1",
    "R = PolynomialRing(QQ,  # c\n  order='lex', names=('x',)); (x,) = R._first_ngens(1)# d\ny = 1",
    "R = PolynomialRing(QQ,  # c\n  order='lex', names=('x',)); (x,) = R._first_ngens(1)# d\ny = Integer(1)"],
  // (beyond Sage: Sage 10.10 raises SyntaxError for each of these, a function or ring whose name has a mark and a
  // number after a mark; Python allows those names, so Sagebrush takes them, and no program Sage runs changes)
  ["का(x) = x", '__tmp__=var("x"); का = symbolic_expression(x).function(x)', '__tmp__=var("x"); का = symbolic_expression(x).function(x)'],
  ["का.<t> = QQ[]", "का = QQ[('t',)]; (t,) = का._first_ngens(1)", "का = QQ[('t',)]; (t,) = का._first_ngens(1)"],
  ["कि2 = 1.5; y = कि2.real()", "कि2 = RealNumber('1.5'); y = कि2.real()", "कि2 = RealNumber('1.5'); y = कि2.real()"],
];

test("preparse: 3.rj, names with marks, and declarations after or across lines, as Sage (#3763)", () => {
  for (const [src, want] of SAGE_3763) assert.equal(preparse(src), want, src);
  const { spawnSync } = require("node:child_process") as typeof import("node:child_process");
  const { join } = require("node:path") as typeof import("node:path");
  const script = "import importlib.util, json, sys\n" +
    "spec = importlib.util.spec_from_file_location('pp', sys.argv[1]); pp = importlib.util.module_from_spec(spec); spec.loader.exec_module(pp)\n" +
    "print(json.dumps([pp.preparse(s) for s in json.loads(sys.stdin.read())]))\n";
  const r = spawnSync("python3", ["-I", "-c", script, join(__dirname, "..", "..", "lib", "sagebrush", "preparse.py")],
    { input: JSON.stringify(SAGE_3763.map(([s]) => s)), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), SAGE_3763.map(([, , py]) => py));
});
