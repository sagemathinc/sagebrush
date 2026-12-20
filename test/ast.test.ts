import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// ast.parse, dump, walk, the visitors, unparse and the location helpers (#17637), as CPython 3.14.10: CPython's
// Lib/ast.py and Lib/_ast_unparse.py over the node classes built from Sagebrush's parser. test/ast_cases.py; its .out
// is CPython 3.14.10's (python3 -I).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/ast_cases.py");
const OUT = join(ROOT, "test/ast_cases.out");

test("ast.parse, dump, walk, visitors, unparse and location helpers, as CPython 3.14.10", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 250, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `ast_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("ast_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// What is not here yet is refused by name, never answered as something else
test("ast.parse refuses what it doesn't have yet with NotImplementedError", () => {
  const src = String.raw`
import ast
for f in (lambda: ast.parse("x = 1", mode="single"), lambda: ast.parse("(int) -> str", mode="func_type"),
          lambda: ast.parse("x = 1  # type: int", type_comments=True), lambda: ast.parse("1 + 2", optimize=1),
          lambda: ast.parse("match x:\n case 1: pass", feature_version=(3, 9)), lambda: ast.parse("x", feature_version=13)):
    try:
        f()
        print("answered")
    except NotImplementedError as e:
        print("NotImplementedError", e)
`;
  const got = execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(got, [
    "NotImplementedError ast.parse's mode 'single' is not supported yet: Sagebrush's ast parses 'exec' and 'eval'",
    "NotImplementedError ast.parse's mode 'func_type' is not supported yet: Sagebrush's ast parses 'exec' and 'eval'",
    "NotImplementedError ast.parse's type_comments=True is not supported yet",
    "NotImplementedError ast.parse's optimize > 0 (PyCF_OPTIMIZED_AST) is not supported yet",
    "NotImplementedError ast.parse's feature_version below (3, 14) is not supported yet: Sagebrush's parser has Python 3.14's grammar only",
    "NotImplementedError ast.parse's feature_version below (3, 14) is not supported yet: Sagebrush's parser has Python 3.14's grammar only",
  ]);
});

// Known divergences, pinned beside CPython 3.14.10's answers: no cp1252 codec (#17724), and an eval-mode SyntaxError at
// the end of input without a final newline has the end marker's position after the newline Sagebrush's tokenizer adds
// (#17725). When either is fixed, its row moves to test/ast_cases.py.
test("ast.parse's known divergences from CPython 3.14.10 (#17724, #17725)", () => {
  const src = String.raw`
import ast
for f in (lambda: ast.parse(b"# coding: cp1252\nx = '\x80'"), lambda: ast.parse("1 +", mode="eval")):
    try:
        print(ast.dump(f()))
    except SyntaxError as e:
        print(repr(e.msg), e.lineno, e.offset, repr(e.text), e.end_lineno, e.end_offset)
`;
  const got = execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(got, [
    // CPython: Module(body=[Assign(targets=[Name(id='x', ctx=Store())], value=Constant(value='€'))])
    "'unknown encoding: cp1252' 0 -1 None None None",
    // CPython: 'invalid syntax' 1 0 '1 +' 1 0
    "'invalid syntax' 1 4 '1 +' 1 5",
  ]);
});
