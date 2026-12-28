import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/numeric_tests.py.  The expected values follow from the rules on each function's documentation page,
// worked out by hand; what a page leaves open must be refused.
const CLI = __dirname + "/../src/cli.js";
/** each expression's value as mat2str gives it, or "refused" */
const values = (exprs: string[]) => {
  const code = exprs.map((e) => `try, disp(mat2str(${e})), catch e, disp('refused'), end`).join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: code, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.trimEnd().split("\n");
};
const check = (table: [string, string][]) => {
  const got = values(table.map(([e]) => e));
  assert.deepEqual(table.map(([e], i) => [e, got[i]]), table);
};

test("isapprox: tolerance levels, options, classes, sizes, NaN and Inf", () => check([
  ["isapprox(1, 1 + 2*eps)", "true"],
  ["isapprox(1, 1 + 8*eps)", "false"],
  ["isapprox([8 8 8 8], 8 + [1e-12 1e-10 1e-6 1])", "[false false false false]"],
  ["isapprox([8 8 8 8], 8 + [1e-12 1e-10 1e-6 1], 'tight')", "[true false false false]"],
  ["isapprox([8 8 8 8], 8 + [1e-12 1e-10 1e-6 1], \"loose\")", "[true true false false]"],
  ["isapprox([8 8 8 8], 8 + [1e-12 1e-10 1e-6 1], 'veryloose')", "[true true true false]"],
  // (single: 5e-7 by default; 2^-21 is 4.8e-7, 2^-20 is 9.5e-7)
  ["isapprox(single(1), [1 + 2^-22, 1 + 2^-20])", "[true false]"],
  ["isapprox(single(1), 1 + 2^-20, 'tight')", "true"],
  ["isapprox(200, 210, RelativeTolerance=0.04)", "false"],
  ["isapprox(200, 210, RelativeTolerance=0.05)", "true"],
  ["isapprox([0 200], [2 210], 'RelativeTolerance', 0.05, 'AbsoluteTolerance', 2)", "[true true]"],
  // (one option: the other tolerance is 0)
  ["isapprox(0, 1e-300, RelativeTolerance=0.5)", "false"],
  ["isapprox([1 2; 3 4], [1; 4])", "[true false;false true]"],
  // (3/4 of the least double is not a double)
  ["isapprox(0, eps(0), RelativeTolerance=.75)", "false"],
  ["isapprox([4 8 3]*eps(0), [3 6 5]*eps(0), RelativeTolerance=.25)", "[true true false]"],
  ["isapprox(0, eps(0), AbsoluteTolerance=eps(0))", "true"],
  // (the true differences, not saturated ones)
  ["isapprox(int8(-100), int8(100), 'AbsoluteTolerance', 150)", "false"],
  ["isapprox([uint8(3) uint8(5)], [uint8(5) uint8(3)], 'AbsoluteTolerance', 1)", "[false false]"],
  ["isapprox(6+8i, 6+8.005i, 'veryloose')", "true"],
  ["isapprox(NaN, NaN)", "false"],
  ["isapprox([1.5e308 1.5e308], [-1.5e308 1.5e308])", "[false true]"],
  ["isapprox(1.5e308*(1+1i), 1.5e308 + 1.4e308i)", "false"],
  ["size(isapprox(zeros(0, 3), 1))", "[0 3]"],
  ["isapprox(Inf, 1, AbsoluteTolerance=3)", "false"],
  ...["Inf, Inf", "Inf, 1", "'a', 97", "true, 1", "1, 1, 'close'", "1, 1, RelativeTolerance=1", "1, 1, AbsoluteTolerance=-1", "1, 1, 'tight', 'AbsoluteTolerance', 1", "[1 2], [1 2 3]", "1"]
    .map((a): [string, string] => [`isapprox(${a})`, "refused"]),
]));

test("isuniform: round-off, short vectors, classes, and the step", () => {
  check([
    ["isuniform([2 5 8 11])", "true"],
    ["isuniform([2 5 8 12]')", "false"],
    ["isuniform((0:0.1:2)')", "true"],
    ["isuniform(single(0:0.1:2))", "true"],
    ["isuniform(7)", "false"],
    ["isuniform([7 -2])", "true"],
    ["isuniform([7 7 7])", "true"],
    ["isuniform([1 2 NaN])", "false"],
    ["isuniform([1 2 Inf])", "false"],
    ["isuniform(int8([-120 0 120]))", "true"],
    ["isuniform(int8([-128 0 127]))", "false"],
    ["isuniform(uint8([9 6 3]))", "true"],
    // (4*eps(8) is 2^-47: a step off by about half of it, and by twice it)
    ["isuniform([6 7+2^-48 8])", "true"],
    ["isuniform([6 7+2^-46 8])", "false"],
    ["isuniform([1 1+eps 1+3*eps])", "refused"],
    ...["[]", "[1 2; 3 4]", "[1 Inf]", "'abc'", "true", "[1 2i]"].map((a): [string, string] => [`isuniform(${a})`, "refused"]),
  ]);
  const r = spawnSync(process.execPath, [CLI, "--matlab"], {
    input: "[t, s] = isuniform(uint8([9 6 3])); disp(t), disp(s), disp(class(s))\n[t, s] = isuniform(single([1 1.5])); disp(s), disp(class(s))\n[t, s] = isuniform([1 2 4]); disp(s)\n[t, s] = isuniform(4); disp(s)\n",
    encoding: "utf8", timeout: 120000,
  });
  assert.equal(r.stdout, "   1\n    -3\ndouble\n    0.5000\nsingle\n   NaN\n   NaN\n");
});

test("allbetween: intervals, shapes of the bounds, NaN, text and dates", () => check([
  ["allbetween([3 5 9], 3, 9)", "true"],
  ["allbetween([3 5 9], 3, 9, 'open')", "false"],
  ["allbetween([3 5 9], 2, 9, \"openleft\")", "true"],
  ["allbetween([3 5 9], 3, 9, \"closedright\")", "false"],
  ["allbetween([3 5 9], 3, 10, \"openright\")", "true"],
  ["allbetween([3 5 9], 3, 9, \"closedleft\")", "false"],
  ["allbetween([1 20; 3 40], [1 20], [20; 40])", "true"],
  ["allbetween([1 20; 3 40], [1 21], 50)", "false"],
  ["allbetween([1 20; 3 40], [1 20; 4 40], 50)", "false"],
  ["allbetween([1 NaN], 0, 3)", "false"],
  ["allbetween(1, NaN, 3)", "false"],
  ["allbetween([-Inf 4], -Inf, 4)", "true"],
  ["allbetween(uint8(5), 4.5, 5.5)", "true"],
  ["allbetween([\"kiwi\" \"lime\"], \"fig\", 'plum')", "true"],
  ["allbetween([\"kiwi\" missing], \"fig\", \"plum\")", "false"],
  ["allbetween(datetime(2025, 3, 4:6), datetime(2025, 3, 4), datetime(2025, 3, 5))", "false"],
  ...["1:3, [1; 2], 5", "1:3, 0:1, 5", "1+2i, 0, 5", "1, 0", "1, 0, 5, 'half'", "1, 0, 5, DataVariables=1", "{1}, 0, 5"].map((a): [string, string] => [`allbetween(${a})`, "refused"]),
]));

test("allunique, numunique: elements and rows, missing values, classes", () => check([
  ["allunique([4 2 7])", "true"],
  ["allunique([4 2; 7 4])", "false"],
  ["allunique([4 2; 7 4], 'rows')", "true"],
  ["numunique([4 2 NaN 4 NaN])", "4"],
  ["numunique([0 -0])", "1"],
  ["numunique([])", "0"],
  ["allunique([])", "true"],
  ["numunique([1+2i 1-2i 1+2i])", "2"],
  ["numunique([5 NaN; 5 NaN; 6 1; 6 1; 5 1], \"rows\")", "4"],
  ["numunique(int16([5 5 6]))", "2"],
  ["numunique('banana')", "3"],
  ["numunique(['ab'; 'cd'; 'ab'], 'rows')", "2"],
  ["numunique([\"fig\" \"fig \" \"Fig\" missing missing \"fig\"])", "5"],
  ["numunique([\"a\" \"b\"; \"a\" \"b\"; \"b\" \"a\"], 'rows')", "2"],
  ["numunique({'x', 'y', 'x'})", "2"],
  ["numunique([datetime(2025, 1, [3 3 4]) NaT NaT])", "4"],
  ["numunique(mod(1:300000, 777))", "777"],
  ["numunique({'x'}, 'rows')", "refused"],
  ["numunique({'x', 1})", "refused"],
  ["numunique(1, 'stable')", "refused"],
  ["allunique(ones(2, 2, 2), 'rows')", "refused"],
]));

test("issortedrows: columns, directions, missing values, complex and text", () => check([
  ["issortedrows([1 5; 1 6; 2 0])", "true"],
  ["issortedrows([1 6; 1 5; 2 0])", "false"],
  ["issortedrows([1 6; 1 5; 2 0], 1)", "true"],
  ["issortedrows([1 6; 1 5; 2 0], [1 -2])", "true"],
  ["issortedrows([1 6; 1 5; 2 0], [1 2], {'ascend', 'descend'})", "true"],
  ["issortedrows([1 6; 1 5; 2 0], [1 2], [\"ascend\" \"ascend\"])", "false"],
  // (a list of one direction is for all columns where none are named, and for the one that is)
  ["issortedrows([1 2; 2 3], [1 2], {'ascend'})", "refused"],
  ["issortedrows([1 2; 2 3], [1 2 1], {'ascend', 'ascend'})", "refused"],
  ["issortedrows([1 2; 2 3], [1 2], 'ascend')", "true"],
  ["issortedrows([1 2; 2 3], {'ascend'})", "true"],
  ["issortedrows([1 2; 2 3], 2, {'descend'})", "false"],
  ["issortedrows([1 6; 1 5; 2 0], -2)", "true"],
  ["issortedrows([4 1; 3 9; 3 2], 'descend')", "true"],
  ["issortedrows([4 1; 3 9; 3 2], 'monotonic')", "true"],
  ["issortedrows([4 1; 3 2; 3 9], {'monotonic', 'monotonic'})", "true"],
  ["issortedrows([4 1; 3 2; 5 9], 'monotonic')", "false"],
  ["issortedrows([4 1; 3 2; 3 9], 'monotonic')", "refused"],
  ["issortedrows([1 5; 2 5], 'strictascend')", "true"],
  ["issortedrows([1 5; 1 5], 'strictascend')", "false"],
  ["issortedrows([1 5; 1 6], 'strictascend')", "refused"],
  ["issortedrows([1; NaN], 'strictascend')", "false"],
  ["issortedrows([1; NaN; NaN])", "true"],
  ["issortedrows([NaN; 1])", "false"],
  ["issortedrows([NaN; 1], 'descend')", "true"],
  ["issortedrows([NaN; 1], MissingPlacement='first')", "true"],
  ["issortedrows([1; NaN], 'descend', 'MissingPlacement', 'last')", "true"],
  // (magnitude, then angle: -i, 1, i, -1; by real part, then imaginary: -1, -i, i, 1)
  ["issortedrows([-1i; 1; 1i; -1])", "true"],
  ["issortedrows([-1; -1i; 1i; 1])", "false"],
  ["issortedrows([-1; -1i; 1i; 1], 'ComparisonMethod', 'real')", "true"],
  ["issortedrows([1; -2; 3], 'ComparisonMethod', 'abs')", "true"],
  ["issortedrows([-2; 2], 'ComparisonMethod', 'abs')", "false"],
  ["issortedrows(int8([127; -128]), -1)", "true"],
  ["issortedrows([\"B\" \"z\"; \"a\" \"c\"; \"a\" \"d\"])", "true"],
  ["issortedrows(['ba'; 'ab'])", "false"],
  ["issortedrows([])", "true"],
  ...["ones(2, 2, 2)", "[1; 2], 2", "[1; 2], 0", "[1; 2], 1.5", "[1; 2], 'up'", "[1; 2], [1 1], {'ascend', 'ascend', 'ascend'}", "{'a'; 'b'}", ""].map((a): [string, string] => [`issortedrows(${a})`, "refused"]),
]));

test("mustBeSorted, underlyingType, isUnderlyingType", () => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], {
    input: [
      "mustBeSorted([1 4 4 NaN]); mustBeSorted([9 2; 7 1], 2, 'descend'); mustBeSorted([\"B\" \"a\"]); mustBeSorted([])",
      "try, mustBeSorted([4 1]), catch e, disp(e.message), end",
      "try, mustBeSorted([4 4], 'strictascend'), catch e, disp(e.message), end",
      "try, mustBeSorted([1 2], 'rows'), catch e, disp('refused'), end",
      "disp(underlyingType(single(3))), disp(underlyingType({3})), disp(underlyingType(sparse(3)))",
      "disp([isUnderlyingType(int8(3), 'int8') isUnderlyingType(\"a\", 'char') isUnderlyingType(1, 'numeric')])",
      "try, isUnderlyingType(1, 2), catch e, disp('refused'), end",
    ].join("\n") + "\n", encoding: "utf8", timeout: 120000,
  });
  assert.equal(r.stdout, "Value must be sorted.\nValue must be sorted.\nrefused\nsingle\ncell\ndouble\n   1   0   0\nrefused\n");
});
