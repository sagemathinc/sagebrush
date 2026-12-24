import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Hand-built trees that ast.parse refuses (lib/ast.py's _Validator), the patterns of match statements above all
// (#17758). test/ast_validate_cases.py; its .out is CPython 3.14.10's (python3 -I).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/ast_validate_cases.py");
const OUT = join(ROOT, "test/ast_validate_cases.out");

test("ast.parse validates a hand-built tree as CPython 3.14.10", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 200, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `ast_validate_cases.py line ${i + 1} of the output`);
});

test("ast_validate_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// (CPython 3.14.10 crashes on these)
test("a None among patterns, a pattern's keys or attributes, or except handlers is a ValueError", () => {
  const src = String.raw`
import ast
x, C, A = ast.Name("x"), ast.Name("C"), ast.MatchAs()
P = [ast.MatchSequence([None]), ast.MatchOr([A, None]), ast.MatchClass(C, [None], [], []),
     ast.MatchClass(C, [], ["a"], [None]), ast.MatchMapping([ast.Constant(1)], [None], None),
     ast.MatchMapping([None], [A], None), ast.MatchClass(C, [], [None], [A])]
for s in [ast.Match(x, [ast.match_case(p, None, [ast.Pass()])]) for p in P] + [ast.Try([ast.Pass()], [None], [], [])]:
    try:
        ast.parse(ast.fix_missing_locations(ast.Module([s], [])))
        print("accepted")
    except ValueError as e:
        print(e)
`;
  const got = execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(got, [...Array(5).fill("None disallowed in pattern list"), "None disallowed in expression list",
    "None disallowed in identifier list", "None disallowed in except handler list"]);
});

// (CPython removes the docstring: not supported, so refused rather than given back as it was)
test("optimize > 0 of a tree is refused in words", () => {
  const src = "import ast\ntry:\n    print(ast.dump(ast.parse(ast.parse('0'), optimize=2)))\nexcept NotImplementedError as e:\n    print(e)";
  const got = execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim();
  assert.equal(got, "ast.parse's optimize > 0 (PyCF_OPTIMIZED_AST) is not supported yet");
});
