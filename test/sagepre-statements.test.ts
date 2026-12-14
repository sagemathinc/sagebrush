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

// A string in an f-string field is part of its expression (#5423): a :, !, { or } in it doesn't end the field, so
// the rest of the field is still preparsed, as Sage: f'{"a:b"+str(1.5r)=}' is "a:b"+str(1.5)='a:b1.5'.
const FIELD_STRINGS: [string, string, string][] = [
  // [source, from Python 3.12 on (and this preparser), before 3.12 (the CPython package's)]
  [`f'{"a:b"+str(1.5r)=}'`, `f'{"a:b"+str(1.5)=}'`, `f'{"a:b"+str(1.5)=}'`],
  [`f'{"a!b"+str(1j)}'`, `f'{"a!b"+str(ComplexNumber(0, '1'))}'`, `f'{"a!b"+str(ComplexNumber(0, "1"))}'`],
  [`f'{"a}b"+str(1j)} {2j}'`, `f'{"a}b"+str(ComplexNumber(0, '1'))} {ComplexNumber(0, '2')}'`,
    `f'{"a}b"+str(ComplexNumber(0, "1"))} {ComplexNumber(0, "2")}'`],
  [`f'{"a{b"+str(1j)} {2j}'`, `f'{"a{b"+str(ComplexNumber(0, '1'))} {ComplexNumber(0, '2')}'`,
    `f'{"a{b"+str(ComplexNumber(0, "1"))} {ComplexNumber(0, "2")}'`],
  [`f"{d['a:b']+1j}"`, `f"{d['a:b']+ComplexNumber(0, '1')}"`, `f"{d['a:b']+ComplexNumber(0, '1')}"`],
  [`f'''{"""a:b"""+str(1j):>9}'''`, `f'''{"""a:b"""+str(ComplexNumber(0, '1')):>9}'''`,
    `f'''{"""a:b"""+str(ComplexNumber(0, "1")):>9}'''`],
  // (an escaped quote doesn't end the field's string; an escaped backslash before one does)
  [String.raw`f'{"a\":b"+str(1j)!r}'`, String.raw`f'{"a\":b"+str(ComplexNumber(0, '1'))!r}'`,
    String.raw`f'{"a\":b"+str(ComplexNumber(0, "1"))!r}'`],
  [String.raw`f'{"a\\":b"+str(1j)}'`, String.raw`f'{"a\\":b"+str(1j)}'`, String.raw`f'{"a\\":b"+str(1j)}'`],
  // (a comment in a field runs to its line's end, a quote in it too (Codex review of #10356); an f-string in a field
  // is preparsed too, a : in it or not)
  [`f"""{1r # don't\n} 2.5"""`, `f"""{1 # don't\n} 2.5"""`, `f"""{1 # don't\n} 2.5"""`],
  [`f'''{f"{2r:>{3r}}" # it's\n}'''`, `f'''{f"{2:>{3}}" # it's\n}'''`, `f'''{f"{2:>{3}}" # it's\n}'''`],
  [`f'{f":{1r}"}'`, `f'{f":{1}"}'`, `f'{f":{1}"}'`],
  [`f'{f"a{1r}"}'`, `f'{f"a{1}"}'`, `f'{f"a{1}"}'`],
  // (a comment ends at \r too, as at \n and \r\n, and the fields after it are preparsed; before 3.12 an f-string in a
  // field whose preparsed fields would need a quote stays as written, as Python can't nest a quote there; Codex
  // review of #10356, round 2)
  [`f"""{1r # c\r} {2r}"""`, `f"""{1 # c\r} {2}"""`, `f"""{1 # c\r} {2}"""`],
  [`f"""{1r # c\r\n} {2r}"""`, `f"""{1 # c\r\n} {2}"""`, `f"""{1 # c\r\n} {2}"""`],
  [`f'{f"{1.5:.1f}"}'`, `f'{f"{RealNumber('1.5'):.1f}"}'`, `f'{f"{1.5:.1f}"}'`],
];
// (an f-string in a field, with Sage's quotes in its own field: only from Python 3.12 on, which lets them nest)
const NESTED_312: [string, string][] = [
  [`f'{f":{1j}"}'`, `f'{f":{ComplexNumber(0, '1')}"}'`],
  [`f"{f':{2.5j!r}'}"`, `f"{f':{ComplexNumber(0, '2.5')!r}'}"`],
];

test("preparse: a string in an f-string field doesn't end the field (#5423)", () => {
  for (const [src, want] of [...FIELD_STRINGS, ...NESTED_312]) assert.equal(preparse(src), want, src);
});

test("the CPython package's preparser agrees on those literals and field strings, and before Python 3.12 writes the other quotes", () => {
  const { spawnSync } = require("node:child_process") as typeof import("node:child_process");
  const { join } = require("node:path") as typeof import("node:path");
  const file = join(__dirname, "..", "..", "lib", "sagebrush", "preparse.py");
  const ROWS = [...IMAGINARY, ...FIELD_STRINGS];
  // (the version the preparser sees: this Python's, or 3.11 set before it runs)
  const run = (version: string, rows: string[][] = ROWS) => {
    const script = "import importlib.util, json, sys\n" + version +
      "spec = importlib.util.spec_from_file_location('pp', sys.argv[1]); pp = importlib.util.module_from_spec(spec); spec.loader.exec_module(pp)\n" +
      "print(json.dumps([pp.preparse(s) for s in json.loads(sys.stdin.read())]))\n";
    const r = spawnSync("python3", ["-I", "-c", script, file], { input: JSON.stringify(rows.map(([s]) => s)), encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  assert.deepEqual(run(""), ROWS.map(([, now]) => now));
  if (!/^3\.(10|11)\./.test(spawnSync("python3", ["-I", "-c", "import sys; print(sys.version)"], { encoding: "utf8" }).stdout))
    assert.deepEqual(run("", NESTED_312), NESTED_312.map(([, now]) => now));
  assert.deepEqual(run("sys.version_info = (3, 11, 0)\n"), ROWS.map(([, , old]) => old));
});
