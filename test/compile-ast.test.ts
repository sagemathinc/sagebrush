import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// compile() of an ast.AST, in its three modes: test/compile_ast_cases.py, whose .out is CPython 3.14.10's (python3 -I).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/compile_ast_cases.py");
const OUT = join(ROOT, "test/compile_ast_cases.out");
const run = (src: string) => execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" });

test("compile() makes code of a tree as CPython 3.14.10", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 250, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `compile_ast_cases.py line ${i + 1} of the output`);
});

test("compile_ast_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// (CPython takes these trees; no source gives them)
test("a tree that the compiler can't take is refused in words", () => {
  const src = String.raw`
import ast
N, C, S = ast.Name, ast.Constant, ast.Store()
def let(v): return ast.Assign([N("r", S)], v)
def field(v, spec=None): return ast.FormattedValue(v, -1, spec)
for s in [ast.Assign([N("a b", S)], C(1)), let(N("$s0")), let(N("")), let(N("\ufb01")), let(ast.Attribute(N("a"), "x-y")), let(ast.Call(N("dict"), [], [ast.keyword("x y", C(1))])),
          ast.Import([ast.alias("a..b")]), ast.Import([ast.alias("*")]), ast.ImportFrom("os", [ast.alias("*", "q")], 0), ast.ImportFrom("os", [ast.alias("path"), ast.alias("*")], 0), ast.ImportFrom(None, [ast.alias("x")], 0), ast.Global(["a", "1"]),
          let(ast.JoinedStr([C(5)])), let(ast.JoinedStr([N("a")])), let(ast.JoinedStr([field(C(5), N("a"))])), let(ast.JoinedStr([field(C(5), C(3))])),
          let(ast.TemplateStr([N("a")])), let(ast.Interpolation(C(5), "5", -1, None)), let(ast.TemplateStr([ast.Interpolation(C(5), 7, -1, None)]))]:
    try:
        compile(ast.fix_missing_locations(ast.Module([s], [])), "f", "exec")
        print("accepted")
    except NotImplementedError as e:
        print(str(e).removeprefix("compile() can't make code of this tree yet: "))
for kind, part in ((ast.JoinedStr, lambda s: ast.JoinedStr([C(s)])), (ast.JoinedStr, C), (ast.TemplateStr, C)):
    try:
        compile(ast.fix_missing_locations(ast.Module([let(kind([C("\ud83d"), part("\ude00")]))], [])), "f", "exec")
    except SyntaxError as e:
        print(e.msg)
f = ast.parse("from __future__ import annotations\nx: 0 = 1")
f.body[1].annotation = field(C(5))
try:
    compile(ast.fix_missing_locations(f), "f", "exec")
except SyntaxError as e:
    print("not supported yet" in e.msg)
`;
  const name = (what: string, got: string) => `${what} must be a Python identifier, normalized as Python's NFKC, not ${got}`;
  const dots = (what: string, got: string) => `${what} must be identifiers with dots between them, not ${got}`;
  assert.deepEqual(run(src).trim().split("\n"), [
    name("Name.id", "'a b'"), name("Name.id", "'$s0'"), name("Name.id", "''"), name("Name.id", "'\ufb01'"), name("Attribute.attr", "'x-y'"), name("keyword.arg", "'x y'"),
    dots("alias.name", "'a..b'"), dots("alias.name", "'*'"), "an ImportFrom of * must have no other name, and no asname", "an ImportFrom of * must have no other name, and no asname", "an ImportFrom without a module must have a level above 0", name("Global.names", "'1'"),
    "a JoinedStr's values must be Constants with a str, FormattedValues and JoinedStrs, not a Constant with another value", "a JoinedStr's values must be Constants with a str, FormattedValues and JoinedStrs, not Name",
    "a format_spec must be a JoinedStr, a FormattedValue or a Constant with a str, not Name", "a format_spec must be a JoinedStr, a FormattedValue or a Constant with a str, not a Constant with another value",
    "a TemplateStr's values must be Constants with a str and Interpolations, not Name", "outside a TemplateStr's values there can't be Interpolation", "an Interpolation's str must be a str, not int",
    ...Array(3).fill("a lone high surrogate followed by a lone low surrogate in an f- or t-string is not supported yet"), "True",
  ]);
});

test("t-strings, a template's parts from a tree", () => {
  const src = String.raw`
import ast
t = eval(compile(ast.parse("t'a{1+1!r:>{4}}b{x}'", mode="eval"), "f", "eval"), {"x": 5})
print(t.strings, [(i.value, i.expression, i.conversion, i.format_spec) for i in t.interpolations])
`;
  assert.equal(run(src), "('a', 'b', '') [(2, '1+1', 'r', '>4'), (5, 'x', None, '')]\n");
});

// (a tree has no text: what looks for one says so, and a traceback has the line's number alone)
test("code of a tree has no source lines", () => {
  const src = String.raw`
import ast
def go(text):
    ns = {}
    exec(compile(ast.parse(text), "nofile.py", "exec"), ns)
    return ns
e = go("class A:\n    n = 1\n    r = [f('n') for f in ()]\ndef f():\n    n = 2\n    try: return list(map(eval, ['n']))\n    except NotImplementedError as e: return 'refused'\nr = f()\ns = list(map(eval, ['r']))")
print(e["r"], e["s"])
go("def f():\n    return 1/0\nf()")
`;
  const p = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" });
  assert.equal(p.stdout, "refused ['refused']\n");
  assert.match(p.stderr, /File "nofile\.py", line 3, in <module>\n {2}File "nofile\.py", line 2, in f\nZeroDivisionError: division by zero\n$/);
});
