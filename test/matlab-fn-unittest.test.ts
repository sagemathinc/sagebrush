import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// matlab.unittest at the prompt (lib/_matlab_fn/language_unittest.py).  The outcomes follow the documentation of the
// constraints; a failure whose text isn't known is refused.  One start of the program for each block of statements.
const CLI = join(__dirname, "..", "src", "cli.js");

const run = (code: string) => {
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-unittest-"));
  try {
    const file = join(dir, "prog.m");
    writeFileSync(file, code);
    const r = spawnSync(process.execPath, [CLI, file], { encoding: "utf8", timeout: 240000, cwd: dir });
    return { out: r.stdout.split(dir).join("DIR").split("/private").join(""), err: r.stderr, status: r.status };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

// (which of the statements pass: P, F, the refusal R, or another error's message)
const HEAD = `import matlab.unittest.constraints.*
t = matlab.unittest.TestCase.forInteractiveUse;
`;
const outcomes = (statements: [string, string][]) => {
  const r = run(HEAD + statements.map(([s]) => `
fprintf('\\n@@');
try
  ${s}
catch e
  if startsWith(e.identifier, 'Sagebrush:unittest:'), fprintf('R\\n'); else, fprintf('E %s\\n', e.message); end
end`).join(""));
  assert.equal(r.status, 0, r.out + r.err);
  const got = r.out.split("\n@@").slice(1).map((x) => x.split("\n")[0]
    .replace("Verification passed.", "P").replace("Verification failed.", "F"));
  assert.deepEqual(got.map((g, i) => [statements[i]?.[0], g]), statements);
};
const that = (actual: string, constraint: string, want: string): [string, string] => [`verifyThat(t, ${actual}, ${constraint})`, want];

test("equality: class, size, value, complexity, NaN and tolerances", () => outcomes([
  ["verifyEqual(t, [], [])", "P"],
  ["verifyEqual(t, zeros(0,3), zeros(0,3))", "P"],
  ["verifyEqual(t, 11, single(11))", "F"],
  ["verifyEqual(t, [1 2 6], [1;2;6])", "F"],
  ["verifyEqual(t, NaN, NaN)", "P"],
  ["verifyEqual(t, [NaN 4], [NaN 4])", "P"],
  ["verifyEqual(t, Inf, -Inf, AbsTol=9)", "F"],
  ["verifyEqual(t, 3+0i, 3)", "P"],
  ["verifyEqual(t, 5.25, 5, AbsTol=0.25)", "P"],
  ["verifyEqual(t, 5.26, 5, AbsTol=0.25)", "F"],
  ["verifyEqual(t, -51, -50, RelTol=0.02)", "P"],
  ["verifyEqual(t, 0.001, 0, RelTol=0.5)", "F"],
  // (within one of the two is enough)
  ["verifyEqual(t, [0.05 102], [0 100], AbsTol=0.1, RelTol=0.02)", "P"],
  // (a tolerance counts for its own class)
  ["verifyEqual(t, single(5.1), single(5), AbsTol=single(0.2))", "P"],
  ["verifyEqual(t, 'abc', 'abc')", "P"],
  ["verifyEqual(t, 'abc', \"abc\")", "F"],
  ["verifyEqual(t, {1, 'q'}, {1, 'q'})", "P"],
  ["verifyEqual(t, struct('a',1,'b',2), struct('b',2,'a',1))", "P"],
  ["verifyEqual(t, int16([3 4]), int16([3 4]))", "P"],
  ["verifyEqual(t, int16([3 4]), int16([3 5]))", "R"],
  ["verifyNotEqual(t, 4, 5)", "P"],
  ["verifyNotEqual(t, uint8(4), 4)", "P"],
]));

test("constraints, and &, | and ~ of them", () => outcomes([
  that("[3 4 5]", "IsGreaterThan(2) & IsLessThan(6)", "P"),
  that("7", "IsLessThan(3) | IsGreaterThan(6)", "P"),
  that("7", "~IsEqualTo(8)", "P"),
  that("[]", "IsEmpty", "P"),
  that("[]", "IsScalar", "F"),
  that("1", "IsTrue", "F"),
  that("true", "IsTrue", "P"),
  that("complex(3,0)", "IsReal", "F"),
  that("[1 NaN]", "IsFinite", "F"),
  that("[1 NaN]", "HasNaN", "P"),
  that("[1 -Inf]", "HasInf", "P"),
  that("string(missing)", "HasMissing", "P"),
  that("ones(4,6)", "HasSize([4 6]) & HasLength(6) & HasElementCount(24)", "P"),
  that("ones(4,6)", "HasSize([6 4])", "F"),
  that("containers.Map", "IsOfClass(?containers.Map)", "P"),
  that("containers.Map", "IsOfClass(?handle)", "F"),
  that("containers.Map", "IsInstanceOf(?handle)", "P"),
  that("struct('w',1)", "HasField('w')", "P"),
  that("'mississippi'", "ContainsSubstring('ss', WithCount=2)", "P"),
  that("'aaaa'", "ContainsSubstring('aa', WithCount=2)", "P"),
  that("'mississippi'", "StartsWithSubstring('MISS', IgnoringCase=true)", "P"),
  that("'pi'", "IsSubstringOf('mississippi')", "P"),
  that("'x9'", "Matches('^\\d')", "R"),
  that("[8 3 8]", "HasUniqueElements", "F"),
  that("[8 3 8]", "IsSameSetAs([3 8])", "P"),
  that("[8 3 8]", "IsSameSetAs([3 8], RespectingCount=true)", "F"),
  that("[3 8]", "IsSubsetOf([8 1 3])", "P"),
  that("[3 8]", "IsSupersetOf([8 8])", "P"),
  that("AnyElementOf([1 9])", "IsEqualTo(9)", "P"),
  that("EveryElementOf([1 9])", "IsGreaterThan(0)", "P"),
  that("EveryCellOf({1, 'a'})", "~IsEmpty", "P"),
  that("[1 505]", "IsEqualTo([1.1 500], Within=AbsoluteTolerance(0.2) | RelativeTolerance(0.01))", "P"),
  that("'A b'", "IsEqualTo('ab', IgnoringCase=true, IgnoringWhitespace=true)", "P"),
  ["1 & IsTrue;", "E A constraint can only be combined with another constraint."],
  ["verifyThat(t, 1, IsGreaterThan())", "E Not enough input arguments."],
  ["verifyThat(t, 1, 1)", "E verifyThat: the second argument must be a constraint of matlab.unittest.constraints."],
]));

test("functions, errors, warnings and handles", () => outcomes([
  ["verifyError(t, @() error('w:x', 'No.'), 'w:x')", "P"],
  ["verifyError(t, @() error('w:x', 'No.'), ?MException)", "P"],
  ["verifyError(t, @() error('w:x', 'No.'), 'w:y')", "F"],
  ["verifyError(t, @() 5, 'w:y')", "F"],
  ["verifyWarning(t, @() warning('w:z', 'Hm.'), 'w:z')", "P"],
  ["verifyWarning(t, @() 5, 'w:z')", "F"],
  ["verifyWarningFree(t, @() 5)", "P"],
  ["verifyWarningFree(t, @() warning('w:z', 'Hm.'))", "F"],
  ["verifyReturnsTrue(t, @() true)", "P"],
  ["verifyReturnsTrue(t, @() 1)", "F"],
  ["m = containers.Map; verifySameHandle(t, m, m)", "P"],
  ["verifyNotSameHandle(t, containers.Map, containers.Map)", "P"],
  ["t.verifyLength(ones(2,9), 9)", "P"],
  ["verifyNumElements(t, ones(2,9), 9)", "F"],
  ["verifyFail(t)", "F"],
]));

test("a failure's text, and where a program's line is known", () => {
  const r = run(HEAD + `verifyEqual(t, [4 9 25], [4 8 25], 'squares')
verifySize(t, 6, [2 1])
`);
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, `Verification failed.
    ----------------
    Test Diagnostic:
    ----------------
    squares
    ---------------------
    Framework Diagnostic:
    ---------------------
    verifyEqual failed.
    --> The numeric values are not equal using "isequaln".
    --> Failure table:
            Index    Actual    Expected    Error    RelativeError
            _____    ______    ________    _____    _____________
                                                                 ${""}
              2        9          8          1          0.125    ${""}
    ${""}
    Actual Value:
         4     9    25
    Expected Value:
         4     8    25
    ------------------
    Stack Information:
    ------------------
    In DIR/prog.m (prog) at 3
Verification failed.
    ---------------------
    Framework Diagnostic:
    ---------------------
    verifySize failed.
    --> The value had an incorrect size.
        ${""}
        Actual Size:
             1     1
        Expected Size:
             2     1
    ${""}
    Actual Value:
         6
    ------------------
    Stack Information:
    ------------------
    In DIR/prog.m (prog) at 4
`);
});

test("a failure inside a cell array or a structure names the path to it", () => {
  const r = run(HEAD + `f = @() verifyEqual(t, struct('p', {{7, 'ab'}}), struct('p', {{7, 'cd'}}));
f()`);
  assert.equal(r.status, 0, r.err);
  assert.ok(r.out.includes(`
    verifyEqual failed.
    --> Path to failure: <Value>.p{2}
        --> The character arrays are not equal.
`), r.out);
});

test("assert and assume stop with an error, verify goes on", () => {
  const r = run(HEAD + `try, assertTrue(t, 2 < 1), catch e, disp(e.message), end
try, assumeEqual(t, 3, 4), catch e, disp(e.message), end
try, assumeTrue(t, 2 > 1), catch e, disp(e.message), end
try, fatalAssertTrue(t, 2 < 1), catch e, disp(e.message), end
assertTrue(t, 2 > 1)
`);
  assert.equal(r.status, 0, r.err);
  assert.match(r.out, /^Assertion failed\.\n[^]*\nAssertion failed\.\nAn assumption was not met\.\n[^]*\nAssumption failed\.\nThe assumption holds, but [^\n]*\nThe fatal assertion does not hold, but [^\n]*\nAssertion passed\.\n$/);
});

test("the language's part: ?Name, a wildcard import and an enumeration's members", () => {
  const r = run(`c = ?containers.Map; disp(c.Name)
f = @() ?double; disp(func2str(f))
import matlab.automation.*
import matlab.automation.diagnostics.Diagnostic
v = Verbosity.Terse; disp(class(v))
disp(class(HasNaNOf()))
function c = HasNaNOf()
import matlab.unittest.constraints.*
c = HasNaN;
end
`);
  assert.equal(r.err, "");
  assert.equal(r.out, "containers.Map\n@()?double\nmatlab.automation.Verbosity\nmatlab.unittest.constraints.HasNaN\n");
});

test("the framework's own objects: equal by their data, instances of their superclasses, negated when combined", () => {
  const N = "matlab.unittest.constraints.";
  const r = run(HEAD + `import matlab.unittest.Scope
disp([isequal(?double, ?single) isequal(?double, ?double) isequal({?double}, {?single}) isequal(Scope.TestClass, Scope.TestMethod) isequal(Scope.TestClass, Scope.TestClass)])
disp([isequal(IsEqualTo(1), IsEqualTo(2)) isequal(IsEqualTo(1), IsEqualTo(1)) isequal(~IsTrue, ~IsFalse) isequal(IsTrue & IsReal, IsTrue | IsReal) isequal(IsOfClass(?double), IsOfClass('double')) isequal(IsTrue, 1)])
disp([isequal(AbsoluteTolerance(1), AbsoluteTolerance(2)) isequal(AbsoluteTolerance(1), AbsoluteTolerance(1)) isequal(AbsoluteTolerance(1), RelativeTolerance(1)) isequal(NumericComparator, StringComparator)])
c = {@() verifyEqual(t, ?double, ?single), @() verifyEqual(t, IsEqualTo(1), IsEqualTo(2)), @() verifyLength(t, [1 2], 2+3i), @() verifyLength(t, [1 2], complex(2, 0)), @() verifyNumElements(t, [1 2], 2i), @() verifySize(t, [1 2], [1 2+3i]), @() verifySize(t, [1 2], [1; 2]), @() IsTrue & Throws('a:b')};
for k = 1:numel(c), try, c{k}(); disp('no error'), catch e, disp(e.message), end, end
verifyNotEqual(t, ?double, ?single), verifyEqual(t, Scope.TestClass, Scope.TestClass), verifyInstanceOf(t, IsTrue, ?${N}Constraint)
i = IsInstanceOf('${N}Constraint'); disp([i.satisfiedBy(IsTrue) i.satisfiedBy(IsTrue & IsReal) i.satisfiedBy(Throws('a:b')) i.satisfiedBy(1) i.satisfiedBy(AbsoluteTolerance(1))])
disp([isa(IsTrue, '${N}BooleanConstraint') isa(IsTrue, '${N}IsFalse') isa(AbsoluteTolerance(1), '${N}Tolerance') isa(?double, 'handle') isa(IsTrue, 'handle') isa(t, 'handle')])
c = ~(IsGreaterThan(0) & IsLessThan(2)); d = ~~IsTrue; f = ~(~IsTrue | ~IsReal); disp([c.satisfiedBy(1) c.satisfiedBy(3) d.satisfiedBy(true) d.satisfiedBy(1) f.satisfiedBy(1) f.satisfiedBy(true)])
verifyEqual(t, Scope.TestClass, Scope.TestMethod)
`);
  assert.equal(r.err, "");
  assert.match(r.out, new RegExp("^" + [
    "   0   1   0   0   1", "   0   1   0   0   1   0", "   0   1   0   0",
    "A comparison of matlab.metadata.Class objects failed, but.*", "A comparison of matlab.unittest.constraints.IsEqualTo objects failed, but.*",
    ".*must be a real nonnegative integer scalar\\.", ".*must be a real nonnegative integer scalar\\.", ".*must be a real nonnegative integer scalar\\.",
    ".*row vector of real nonnegative integers\\.", ".*row vector of real nonnegative integers\\.", "Throws with ~, & or \\| is not supported.*",
    "Verification passed\\.", "Verification passed\\.", "Verification passed\\.", "   1   1   1   0   0", "   1   0   1   1   0   1", "   0   1   1   0   0   1", "Verification failed\\.\n",
  ].join("\n")));
});

test("complex NaNs, sparse logicals, handles, HasField of other values, and numeric flags", () => {
  outcomes([
    ["verifyEqual(t, complex(1, NaN), complex(2, NaN))", "F"],
    ["verifyEqual(t, complex(NaN, 1), complex(NaN, 2))", "F"],
    ["verifyEqual(t, [complex(1, NaN) complex(NaN, 2) complex(NaN, NaN)], [complex(1, NaN) complex(NaN, 2) complex(NaN, NaN)])", "P"],
    ["verifyThat(t, complex(1, NaN), ~IsEqualTo(complex(2, NaN)))", "P"],
    ["verifyReturnsTrue(t, @() sparse(true))", "P"],
    ["verifyReturnsTrue(t, @() sparse(false))", "F"],
    ["verifyThat(t, 42, ~HasField('a'))", "P"],
    ["verifyThat(t, 42, IsOfClass('double') | HasField('a'))", "P"],
    ["verifyThat(t, AnyCellOf({struct('a', 1), 42}), HasField('a'))", "P"],
    ["verifyThat(t, 42, HasField('a'))", "R"],
    ["verifyThat(t, 'ABC', IsEqualTo('abc', 'IgnoringCase', int8(1)))", "P"],
    ["verifyThat(t, 'ABC', IsEqualTo('abc', 'IgnoringCase', single(0)))", "F"],
    ["IsEqualTo('abc', 'IgnoringCase', 2);", "E The value of 'IgnoringCase' must be true or false, or 1 or 0."],
    ["IsEqualTo('abc', 'IgnoringCase', [true true]);", "E The value of 'IgnoringCase' must be true or false, or 1 or 0."],
    ["verifyThat(t, ?double, IsValid)", "P"],
    ["verifyThat(t, optimoptions('fsolve'), ~IsValid)", "P"],
    ["verifyThat(t, optimoptions('fsolve'), IsValid)", "R"],
  ]);
  assert.equal(run(HEAD + "disp([isa(ReturnsTrue, 'handle') isa(Throws('a:b'), 'handle') isa(IssuesWarnings('a:b'), 'handle') isa(IssuesNoWarnings, 'handle') isa(IsTrue, 'handle')])").out.trim(), "1   1   1   1   0");
});
