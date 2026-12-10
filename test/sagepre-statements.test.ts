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

// An f-string in another f-string's field has its own fields preparsed too, as Sage does (#5424): f'{(f"{1.5}")=}'
// shows 1.50000000000000, not Python's 1.5. Before Python 3.12 a field of the inner f-string can hold neither quote,
// so the CPython package leaves one there that would need a quote (RealNumber('1.5')) as written. (This preparser
// leaves integers and ^ to its runtime, as it does outside f-strings.)
const NESTED: [string, string, string, string][] = [
  // [source, this preparser, the CPython package's from Python 3.12 on, and before 3.12]
  [`f'{(f"{1.5}")=}'`, `f'{(f"{RealNumber('1.5')}")=}'`, `f'{(f"{RealNumber('1.5')}")=}'`, `f'{(f"{1.5}")=}'`],
  [`f'{f"{1.5}"}'`, `f'{f"{RealNumber('1.5')}"}'`, `f'{f"{RealNumber('1.5')}"}'`, `f'{f"{1.5}"}'`],
  [`f"{f'{2}'}"`, `f"{f'{2}'}"`, `f"{f'{Integer(2)}'}"`, `f"{f'{Integer(2)}'}"`],
  [`f'{f"{x^2}"}'`, `f'{f"{x^2}"}'`, `f'{f"{x**Integer(2)}"}'`, `f'{f"{x**Integer(2)}"}'`],
  [`f'{f"{2j}"}'`, `f'{f"{ComplexNumber(0, '2')}"}'`, `f'{f"{ComplexNumber(0, '2')}"}'`, `f'{f"{2j}"}'`],
  [`f"{F'{2.5:>{3}}'}"`, `f"{F'{RealNumber('2.5'):>{3}}'}"`, `f"{F'{RealNumber('2.5'):>{Integer(3)}}'}"`,
    `f"{F'{2.5:>{Integer(3)}}'}"`],
  [`f"{f'{1.5=}'}"`, `f"{f'{RealNumber('1.5')=}'}"`, `f"{f'{RealNumber('1.5')=}'}"`, `f"{f'{1.5=}'}"`],
  [`f'{f"{f'{1.5}'}"}'`, `f'{f"{f'{RealNumber('1.5')}'}"}'`, `f'{f"{f'{RealNumber('1.5')}'}"}'`,
    `f'{f"{f'{RealNumber('1.5')}'}"}'`],
  // (a plain string or bytes in a field is not a format string)
  [`f'{"{1.5}"} {b"{2.5}"}'`, `f'{"{1.5}"} {b"{2.5}"}'`, `f'{"{1.5}"} {b"{2.5}"}'`, `f'{"{1.5}"} {b"{2.5}"}'`],
];

test("preparse: the fields of an f-string in an f-string's field, as Sage", () => {
  for (const [src, want] of NESTED) assert.equal(preparse(src), want, src);
});

test("the CPython package's preparser agrees on nested f-strings, and before Python 3.12 leaves a field needing a quote", () => {
  const { spawnSync } = require("node:child_process") as typeof import("node:child_process");
  const { join } = require("node:path") as typeof import("node:path");
  const file = join(__dirname, "..", "..", "lib", "sagebrush", "preparse.py");
  const run = (version: string) => {
    const script = "import importlib.util, json, sys\n" + version +
      "spec = importlib.util.spec_from_file_location('pp', sys.argv[1]); pp = importlib.util.module_from_spec(spec); spec.loader.exec_module(pp)\n" +
      "print(json.dumps([pp.preparse(s) for s in json.loads(sys.stdin.read())]))\n";
    const r = spawnSync("python3", ["-I", "-c", script, file], { input: JSON.stringify(NESTED.map(([s]) => s)), encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  assert.deepEqual(run(""), NESTED.map(([, , now]) => now));
  assert.deepEqual(run("sys.version_info = (3, 11, 0)\n"), NESTED.map(([, , , old]) => old));
});
