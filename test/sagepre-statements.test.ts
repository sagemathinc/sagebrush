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

// A top-level : in an f-string field always starts its format spec (a walrus in a field has to be parenthesised), so
// a spec whose fill is =, f'{x:=>8}', stays as written in both preparsers; it was read as a walrus and the spec
// preparsed, :=>Integer(8) (#5422). [source, from Python 3.12 on (and this preparser), before 3.12]
const FORMAT_SPEC: [string, string, string][] = [
  ["f'{float(1.5):=>8}'", "f'{float(RealNumber('1.5')):=>8}'", `f'{float(RealNumber("1.5")):=>8}'`],
  ["f'{x:=^8}'", "f'{x:=^8}'", "f'{x:=^8}'"],
  ["f'{1.5:=8}'", "f'{RealNumber('1.5'):=8}'", `f'{RealNumber("1.5"):=8}'`],
  ["f'{x=:=>8}'", "f'{x=:=>8}'", "f'{x=:=>8}'"],
  ["f'{d[a:b]:=>8}'", "f'{d[a:b]:=>8}'", "f'{d[a:b]:=>8}'"],
  ["f'{x!r:=>8}'", "f'{x!r:=>8}'", "f'{x!r:=>8}'"],
  // (a parenthesised walrus and a != are still the field's expression)
  ["f'{(y:=1.5)}'", "f'{(y:=RealNumber('1.5'))}'", `f'{(y:=RealNumber("1.5"))}'`],
  ["f'{a!=2.5}'", "f'{a!=RealNumber('2.5')}'", `f'{a!=RealNumber("2.5")}'`],
];

test("preparse: an f-string format spec whose fill is = is not a walrus, in both preparsers (#5422)", () => {
  for (const [src, want] of FORMAT_SPEC) assert.equal(preparse(src), want, src);
  const { spawnSync } = require("node:child_process") as typeof import("node:child_process");
  const { join } = require("node:path") as typeof import("node:path");
  const file = join(__dirname, "..", "..", "lib", "sagebrush", "preparse.py");
  // (the preparsed f'{float(1.5):=>8}' evaluated, RealNumber taken as float: '=====1.5', as Sage and CPython)
  const run = (version: string) => {
    const script = "import importlib.util, json, sys\n" + version +
      "spec = importlib.util.spec_from_file_location('pp', sys.argv[1]); pp = importlib.util.module_from_spec(spec); spec.loader.exec_module(pp)\n" +
      "srcs = json.loads(sys.stdin.read())\n" +
      "print(json.dumps([[pp.preparse(s) for s in srcs], eval(pp.preparse(srcs[0]), {'RealNumber': float})]))\n";
    const r = spawnSync("python3", ["-I", "-c", script, file], { input: JSON.stringify(FORMAT_SPEC.map(([s]) => s)), encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  assert.deepEqual(run(""), [FORMAT_SPEC.map(([, now]) => now), "=====1.5"]);
  assert.deepEqual(run("sys.version_info = (3, 11, 0)\n"), [FORMAT_SPEC.map(([, , old]) => old), "=====1.5"]);
});
