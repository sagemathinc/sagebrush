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
  // (a '''-string's field may use ' before 3.12 too, so it keeps Sage's text, #5420)
  ["f'''{2.5j} {x}'''", "f'''{ComplexNumber(0, '2.5')} {x}'''", "f'''{ComplexNumber(0, '2.5')} {x}'''"],
  [`f'{d["a"]} {3j}'`, `f'{d["a"]} {ComplexNumber(0, '3')}'`, `f'{d["a"]} {ComplexNumber(0, "3")}'`],
  ["x = 1__2j", "x = 1__2j", "x = 1__2j"],
  ["x = 1_j", "x = 1_j", "x = 1_j"],
  ["x = 1_0j", "x = ComplexNumber(0, '1_0')", "x = ComplexNumber(0, '1_0')"],
  // (a real keeps its underscores too, as Sage 10.10 writes RealNumber('1_000.5'), so a debug field shows them)
  ['print(f"{1_000.5=}")', `print(f"{RealNumber('1_000.5')=}")`, `print(f"{RealNumber('1_000.5')=}")`],
  ["x = 1_0e3 + .5_0", "x = RealNumber('1_0e3') + RealNumber('.5_0')", "x = RealNumber('1_0e3') + RealNumber('.5_0')"],
  ["x = 1_000.5r", "x = 1_000.5", "x = 1_000.5"],
  ["x = 1__0.5", "x = 1__0.5", "x = 1__0.5"],
  ["x = 1_.5", "x = 1_.5", "x = 1_.5"],
  ["x = 1.5_", "x = 1.5_", "x = 1.5_"],
  ["x = 1_e5", "x = 1_e5", "x = 1_e5"],
  ["x = 1e_5", "x = 1e_5", "x = 1e_5"],
];

test("preparse: imaginary and real literals in f-string fields, and misplaced underscores, as Sage", () => {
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
    `f'''{"""a:b"""+str(ComplexNumber(0, '1')):>9}'''`],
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
  // (a comment ends at \r too, as at \n and \r\n, and the fields after it are preparsed (Codex review of #10356,
  // round 2); an f-string in a field whose preparsed fields need a quote both f-strings end with takes neither, as
  // the f-strings-in-fields rule does (#5424), so the code is the same on every Python version)
  [`f"""{1r # c\r} {2r}"""`, `f"""{1 # c\r} {2}"""`, `f"""{1 # c\r} {2}"""`],
  [`f"""{1r # c\r\n} {2r}"""`, `f"""{1 # c\r\n} {2}"""`, `f"""{1 # c\r\n} {2}"""`],
  [`f'{f"{1.5:.1f}"}'`, `f'{f"{RealNumber(str().join(map(chr, [49, 46, 53]))):.1f}"}'`,
    `f'{f"{RealNumber(str().join(map(chr, [49, 46, 53]))):.1f}"}'`],
  [`f'{f":{1j}"}'`, `f'{f":{ComplexNumber(0, str().join(map(chr, [49])))}"}'`,
    `f'{f":{ComplexNumber(0, str().join(map(chr, [49])))}"}'`],
  [`f"{f':{2.5j!r}'}"`, `f"{f':{ComplexNumber(0, str().join(map(chr, [50, 46, 53])))!r}'}"`,
    `f"{f':{ComplexNumber(0, str().join(map(chr, [50, 46, 53])))!r}'}"`],
];

test("preparse: a string in an f-string field doesn't end the field (#5423)", () => {
  for (const [src, want] of FIELD_STRINGS) assert.equal(preparse(src), want, src);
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
  assert.deepEqual(run("sys.version_info = (3, 11, 0)\n"), ROWS.map(([, , old]) => old));
});

test("a real literal with underscores, run: the debug field shows them, and they count as digits for the precision, as Sage 10.10", () => {
  const { spawnSync } = require("node:child_process") as typeof import("node:child_process");
  const { join } = require("node:path") as typeof import("node:path");
  const CLI = join(__dirname, "..", "src", "cli.js");
  const sage = (code: string) => spawnSync(process.execPath, [CLI, "--sage", "-c", code], { encoding: "utf8", timeout: 120_000 });
  const r = sage([
    'print(f"{1_000.5=}", f"{1_0e3=}")',
    // (an underscore counts as a digit, as Sage 10.10 counts it: 26 characters are 87 bits, 16 are 54; the value is
    // the digits', and RealField(100)(0.000_1) is exact)
    "x = 1_234_567.890_123_456_789_1",
    "print(x.prec(), x == RealField(87)('1234567.8901234567891'), (1.234_56789012345).prec(), (1.23456789012345).prec())",
    "print(RealField(100)(0.000_1) == RealField(100)('0.0001'), (1_000.5).prec())",
    // (RealNumber of a string drops its underscores wherever they are, as Sage 10.10; a string it can't read is still
    // a TypeError past 15 digits)
    "print(RealNumber('1.000_000_000_000_000_000_1_').prec(), RealNumber('1__0.5'))",
    // (underscores among a zero's leading zeros are not digits: it stays the double -0.0, its sign kept)
    "print(1 / (-0.000_000_000_000_000), (-0.000_000_000_000_000).prec())",
    "try: RealNumber('1_2345678901234567x')",
    "except TypeError: print('TypeError')",
  ].join("\n"));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "RealNumber('1_000.5')=1000.50000000000 RealNumber('1_0e3')=10000.0000000000\n87 True 54 53\nTrue 53\n90 10.5000000000000\n-infinity 53\nTypeError\n");
  // (a literal whose underscores Python refuses is its SyntaxError)
  const bad = sage("x = 1__0.5");
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /SyntaxError/);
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
  // (a spec's precision is not a number literal of the field's: the TS preparser made it RealNumber('8.3'))
  ["f'{float(1.2345):=>8.3}'", "f'{float(RealNumber('1.2345')):=>8.3}'", `f'{float(RealNumber("1.2345")):=>8.3}'`],
  // (a string or comment in a field is skipped whole: its :=, [ or } are not the field's; Codex review of #9911)
  [`f"{':=' + str(2r)}"`, `f"{':=' + str(2)}"`, `f"{':=' + str(2)}"`],
  [`f"{':=' + str(type(1.5) is float)}"`, `f"{':=' + str(type(RealNumber('1.5')) is float)}"`,
    `f"{':=' + str(type(RealNumber('1.5')) is float)}"`],
  [`f"{'abc[':=>8.3}"`, `f"{'abc[':=>8.3}"`, `f"{'abc[':=>8.3}"`],
  // (a '''-string keeps Sage's ' before 3.12 too; Sage leaves the 2r after the comment, design/sage-deviations.md)
  ["f'''{1.5 # := comment\n + 2r}'''", "f'''{RealNumber('1.5') # := comment\n + 2}'''",
    "f'''{RealNumber('1.5') # := comment\n + 2}'''"],
  [`f'{"}":>3}'`, `f'{"}":>3}'`, `f'{"}":>3}'`],
  // (in a spec a { always starts a nested field, {{ too: {{ and }} are escapes only in the literal text)
  ["f'{1r:=>{{8r}.pop()}}'", "f'{1:=>{{8}.pop()}}'", "f'{1:=>{{8}.pop()}}'"],
  ["f'{1.5:=>{{2.5}.pop()}}'", "f'{RealNumber('1.5'):=>{{RealNumber('2.5')}.pop()}}'",
    `f'{RealNumber("1.5"):=>{{RealNumber("2.5")}.pop()}}'`],
  ["f'{{{1.5}}}'", "f'{{{RealNumber('1.5')}}}'", `f'{{{RealNumber("1.5")}}}'`],
  ["f'{x!r:>{1.5}}{{'", "f'{x!r:>{RealNumber('1.5')}}{{'", `f'{x!r:>{RealNumber("1.5")}}{{'`],
  // (a field's comment ends at a bare carriage return too, and an f-string in a field is skipped with its own fields,
  // whose quotes it may reuse (PEP 701); Codex review of #9911, round 2)
  ["f'''{1r # comment\r:>{8r}}'''", "f'''{1 # comment\r:>{8}}'''", "f'''{1 # comment\r:>{8}}'''"],
  [`f'''{f"{ ":" }" + str(2r)}'''`, `f'''{f"{ ":" }" + str(2)}'''`, `f'''{f"{ ":" }" + str(2)}'''`],
  [`f'''{rf"{ ":" }" + str(2r)}'''`, `f'''{rf"{ ":" }" + str(2)}'''`, `f'''{rf"{ ":" }" + str(2)}'''`],
];

// Their values, as Sage 10.10 gives them (but the comment's: 3, as CPython and the base preparsers give it, where
// Sage 10.10 raises SyntaxError): the CPython preparser's evaluated with RealNumber and Integer taken as float and
// int, the TS runtime's run by the CLI.
const FORMAT_SPEC_VALUES: [string, string][] = [
  ["f'{float(1.5):=>8}'", "=====1.5"],
  ["f'{float(1.2345):=>8.3}'", "====1.23"],
  [`f"{':=' + str(2r)}"`, ":=2"],
  [`f"{'abc[':=>8.3}"`, "=====abc"],
  ["f'''{1 # := comment\n + 2r}'''", "3"],
  ["f'{1r:=>{{8r}.pop()}}'", "=======1"],
  ["f'{1r:=>{{2^3}.pop()}}'", "=======1"],
  ["f'''{1r # comment\r:>{8r}}'''", "       1"],
  [`f'''{f"{ ":" }" + str(2r)}'''`, ":2"],
  [`f'''{f"{ ":" }" + str(2^3)}'''`, ":8"],
];

test("preparse: an f-string format spec whose fill is = is not a walrus, in both preparsers (#5422)", () => {
  for (const [src, want] of FORMAT_SPEC) assert.equal(preparse(src), want, src);
  const { spawnSync } = require("node:child_process") as typeof import("node:child_process");
  const { join } = require("node:path") as typeof import("node:path");
  const file = join(__dirname, "..", "..", "lib", "sagebrush", "preparse.py");
  const run = (version: string) => {
    const script = "import importlib.util, json, sys\n" + version +
      "spec = importlib.util.spec_from_file_location('pp', sys.argv[1]); pp = importlib.util.module_from_spec(spec); spec.loader.exec_module(pp)\n" +
      "srcs, vals = json.loads(sys.stdin.read())\n" +
      "print(json.dumps([[pp.preparse(s) for s in srcs], [eval(pp.preparse(s), {'RealNumber': float, 'Integer': int}) for s in vals]]))\n";
    const input = JSON.stringify([FORMAT_SPEC.map(([s]) => s), FORMAT_SPEC_VALUES.map(([s]) => s)]);
    const r = spawnSync("python3", ["-I", "-c", script, file], { input, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const values = FORMAT_SPEC_VALUES.map(([, v]) => v);
  assert.deepEqual(run(""), [FORMAT_SPEC.map(([, now]) => now), values]);
  assert.deepEqual(run("sys.version_info = (3, 11, 0)\n"), [FORMAT_SPEC.map(([, , old]) => old), values]);
});

test("f-string format specs whose fill is =, and the fields around them, run as in Sage in the TS runtime (#5422)", () => {
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  // (type(1.5) is float only here: the CPython check above takes RealNumber as float)
  const rows: [string, string][] = [...FORMAT_SPEC_VALUES, [`f"{':=' + str(type(1.5) is float)}"`, ":=False"],
    ["f'''{1r # comment\r:>{2 if type(1.5) is float else 8}}'''", "       1"]];
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", rows.map(([s]) => `print(${s})`).join("\n")],
    { encoding: "utf8" });
  assert.deepEqual(out.split("\n").slice(0, -1), rows.map(([, v]) => v));
});

// An f-string in another f-string's field has its own fields preparsed too, as Sage does (#5424): f'{(f"{1.5}")=}'
// shows 1.50000000000000, not Python's 1.5. A string the preparser adds there takes a quote none of the f-strings
// around it ends with, as Sage writes it: the other quote, or str().join(map(chr, [...])) when both are taken, so the
// code is the same on every Python version (3.10 and 3.11 too, where a field can't reuse a quote around it). A string
// in a field is text, its : and { } too, and so is \N{...} in an f-string that isn't raw. (This preparser leaves
// integers and ^ to its runtime, as it does outside f-strings.)
const CHR_15 = "str().join(map(chr, [49, 46, 53]))";
const NESTED: [string, string, string, string?][] = [
  // [source, this preparser, the CPython package's (from Python 3.12 on, and before unless a fourth is given)]
  [`f'{(f"{1.5}")=}'`, `f'{(f"{RealNumber(${CHR_15})}")=}'`, `f'{(f"{RealNumber(${CHR_15})}")=}'`],
  [`f'{f"{1.5}"}'`, `f'{f"{RealNumber(${CHR_15})}"}'`, `f'{f"{RealNumber(${CHR_15})}"}'`],
  [`f"""{f'{1.5}'}"""`, `f"""{f'{RealNumber("1.5")}'}"""`, `f"""{f'{RealNumber("1.5")}'}"""`],
  [`f'''{f"{1.5}"}'''`, `f'''{f"{RealNumber('1.5')}"}'''`, `f'''{f"{RealNumber('1.5')}"}'''`],
  [`f'{f"{1.5 + 2r}"}'`, `f'{f"{RealNumber(${CHR_15}) + 2}"}'`, `f'{f"{RealNumber(${CHR_15}) + 2}"}'`],
  [`f"{f'{2}'}"`, `f"{f'{2}'}"`, `f"{f'{Integer(2)}'}"`],
  [`f'{f"{x^2}"}'`, `f'{f"{x^2}"}'`, `f'{f"{x**Integer(2)}"}'`],
  [`f'{f"{2j}"}'`, `f'{f"{ComplexNumber(0, str().join(map(chr, [50])))}"}'`,
    `f'{f"{ComplexNumber(0, str().join(map(chr, [50])))}"}'`],
  [`f"{F'{2.5:>{3}}'}"`, `f"{F'{RealNumber(str().join(map(chr, [50, 46, 53]))):>{3}}'}"`,
    `f"{F'{RealNumber(str().join(map(chr, [50, 46, 53]))):>{Integer(3)}}'}"`],
  [`f"{f'{1.5=}'}"`, `f"{f'{RealNumber(${CHR_15})=}'}"`, `f"{f'{RealNumber(${CHR_15})=}'}"`],
  [`f'''{f"{f'{1.5}'}"}'''`, `f'''{f"{f'{RealNumber(${CHR_15})}'}"}'''`, `f'''{f"{f'{RealNumber(${CHR_15})}'}"}'''`],
  // (a plain string or bytes in a field is not a format string, and its : { } don't end the field)
  [`f'{"{1.5}"} {b"{2.5}"}'`, `f'{"{1.5}"} {b"{2.5}"}'`, `f'{"{1.5}"} {b"{2.5}"}'`],
  [`f'''{f"{'label: {1.5}'}"}'''`, `f'''{f"{'label: {1.5}'}"}'''`, `f'''{f"{'label: {1.5}'}"}'''`],
  [`f'''{f"{'label: {2}'}"}'''`, `f'''{f"{'label: {2}'}"}'''`, `f'''{f"{'label: {2}'}"}'''`],
  [`f'''{f"{'a:b' + str(1.5)}"}'''`, `f'''{f"{'a:b' + str(RealNumber('1.5'))}"}'''`,
    `f'''{f"{'a:b' + str(RealNumber('1.5'))}"}'''`],
  [`f"{'label: {1.5}'}"`, `f"{'label: {1.5}'}"`, `f"{'label: {1.5}'}"`],
  // (\N{...} is a character's name, not a field, unless the f-string is raw; \\ before N is a backslash)
  [String.raw`f'{f"\N{CJK UNIFIED IDEOGRAPH-4E00}"}'`, String.raw`f'{f"\N{CJK UNIFIED IDEOGRAPH-4E00}"}'`,
    String.raw`f'{f"\N{CJK UNIFIED IDEOGRAPH-4E00}"}'`],
  [String.raw`f'\N{DIGIT ONE} {1.5}'`, String.raw`f'\N{DIGIT ONE} {RealNumber('1.5')}'`,
    String.raw`f'\N{DIGIT ONE} {RealNumber('1.5')}'`, String.raw`f'\N{DIGIT ONE} {RealNumber("1.5")}'`],
  [String.raw`f'\\N{x} {1.5}'`, String.raw`f'\\N{x} {RealNumber('1.5')}'`, String.raw`f'\\N{x} {RealNumber('1.5')}'`,
    String.raw`f'\\N{x} {RealNumber("1.5")}'`],
  [String.raw`rf'\N{x} {1.5}'`, String.raw`rf'\N{x} {RealNumber('1.5')}'`, String.raw`rf'\N{x} {RealNumber('1.5')}'`,
    String.raw`rf'\N{x} {RealNumber("1.5")}'`],
  // (a comment in a field, which from Python 3.12 can span lines, is text: its quote doesn't start a string)
  [`f"""{(1.5 # don't round\n)} label 2.5"""`, `f"""{(RealNumber('1.5') # don't round\n)} label 2.5"""`,
    `f"""{(RealNumber('1.5') # don't round\n)} label 2.5"""`],
  [`f'''{f"""{(1.5 # don't round\n)} label 2.5"""}'''`, `f'''{f"""{(RealNumber('1.5') # don't round\n)} label 2.5"""}'''`,
    `f'''{f"""{(RealNumber('1.5') # don't round\n)} label 2.5"""}'''`],
];

test("preparse: the fields of an f-string in an f-string's field, as Sage", () => {
  for (const [src, want] of NESTED) assert.equal(preparse(src), want, src);
});

test("the CPython package's preparser agrees on nested f-strings, also before Python 3.12, and its code compiles", () => {
  const { spawnSync } = require("node:child_process") as typeof import("node:child_process");
  const { join } = require("node:path") as typeof import("node:path");
  const file = join(__dirname, "..", "..", "lib", "sagebrush", "preparse.py");
  const run = (version: string) => {
    // (each preparsed row is compiled by this Python too: an error is returned in place of the code)
    const script = "import importlib.util, json, sys\n" + version +
      "spec = importlib.util.spec_from_file_location('pp', sys.argv[1]); pp = importlib.util.module_from_spec(spec); spec.loader.exec_module(pp)\n" +
      "def check(s):\n  try:\n    compile(s, '<row>', 'eval'); return s\n  except SyntaxError as e:\n    return 'SyntaxError: %s: %s' % (e, s)\n" +
      "print(json.dumps([check(pp.preparse(s)) for s in json.loads(sys.stdin.read())]))\n";
    const r = spawnSync("python3", ["-I", "-c", script, file], { input: JSON.stringify(NESTED.map(([s]) => s)), encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  assert.deepEqual(run(""), NESTED.map(([, , py]) => py));
  assert.deepEqual(run("sys.version_info = (3, 11, 0)\n"), NESTED.map(([, , py, old]) => old ?? py));
});

// R.0 is R.gen(0) whatever follows it: a word (M.0 in M was a SyntaxError), a call, or nothing. The rows are Sage
// 10.10's own output; .5 and 0.5 stay numbers, and so does a .0 after a space.
const GENERATORS: [string, string][] = [
  ["M.0 in M", "M.gen(0) in M"],
  ["M.0 not in N", "M.gen(0) not in N"],
  ["[M.0 for M in L]", "[M.gen(0) for M in L]"],
  ["x = M.0 if y else M.12", "x = M.gen(0) if y else M.gen(12)"],
  ["M.0 and M.1 or M.2 is M.3", "M.gen(0) and M.gen(1) or M.gen(2) is M.gen(3)"],
  ["M.0(x, y)", "M.gen(0)(x, y)"],
  ["M.0 (x)", "M.gen(0) (x)"],
  ["QQ['x'].0 in M", "QQ['x'].gen(0) in M"],
  ["(a).0\tin M", "(a).gen(0)\tin M"],
  ["α.0 in M", "α.gen(0) in M"],
  ["x1.0 in M", "x1.gen(0) in M"],
  ["M.0 in M  # M.0 in M", "M.gen(0) in M  # M.0 in M"],
  ["'M.0 in M'", "'M.0 in M'"],
  [".5 in M", "RealNumber('.5') in M"],
  ["0.5 in M", "RealNumber('0.5') in M"],
  ["M .0 in M", "M RealNumber('.0') in M"],
  // (names that start with a letter number, words with no space before them, and raw suffixes)
  ["\u2163A.0 in \u2163A", "\u2163A.gen(0) in \u2163A"],
  // (identifiers that end like a keyword: a middle dot and combining marks continue a name)
  ["print(a\u00b7in.0)", "print(a\u00b7in.gen(0))"],
  ["print(R\u0302in.0)", "print(R\u0302in.gen(0))"],
  ["R\u0302.0 in R\u0302", "R\u0302.gen(0) in R\u0302"],
  ["M.0l in M", "M.gen(0) in M"],
  ["M.0in M", "M.gen(0)in M"],
  ["[M.0for M in L]", "[M.gen(0)for M in L]"],
  ["M.0if x else M.12", "M.gen(0)if x else M.gen(12)"],
  ["M.0in M.1or M.2", "M.gen(0)in M.gen(1)or M.gen(2)"],
  ["M.0r in M", "M.gen(0) in M"],
  // (a debug field shows its text: the index is a plain 0, as Sage's)
  ["f'{M.0 in M=}'", "f'{M.gen(0) in M=}'"],
  ["f'{M.0=}'", "f'{M.gen(0)=}'"],
];

// Not Sage's: a keyword has no generators, so these are the numbers Python reads. Sage 10.10 writes return.gen(5).
const KEYWORDS: [string, string][] = [
  ["return.5", "return RealNumber('.5')"],
  ["x if y else.5", "x if y else RealNumber('.5')"],
  ["x if y else.5e3", "x if y else RealNumber('.5e3')"],
  ["x in.5, y", "x in RealNumber('.5'), y"],
];

test("preparse: R.0 before a word or a call is R.gen(0), as Sage, in both preparsers", () => {
  const rows = [...GENERATORS, ...KEYWORDS];
  for (const [src, want] of rows) assert.equal(preparse(src), want, src);
  const { spawnSync } = require("node:child_process") as typeof import("node:child_process");
  const { join } = require("node:path") as typeof import("node:path");
  const file = join(__dirname, "..", "..", "lib", "sagebrush", "preparse.py");
  const script = "import importlib.util, json, sys\n" +
    "spec = importlib.util.spec_from_file_location('pp', sys.argv[1]); pp = importlib.util.module_from_spec(spec); spec.loader.exec_module(pp)\n" +
    "print(json.dumps([pp.preparse(s) for s in json.loads(sys.stdin.buffer.read())]))\n";
  const r = spawnSync("python3", ["-I", "-c", script, file], { input: JSON.stringify(rows.map(([s]) => s)), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), rows.map(([, want]) => want));
});
