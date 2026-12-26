import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Reductions, sorting and set functions whose results were silently wrong (audits #2886, #2922, #2932): each expected
// value is MathWorks' documentation's.
const cli = join(__dirname, "..", "src", "cli.js");

/** a script of one check a line; the checks that were not true, and the script's errors */
function checks(lines: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-sets-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.map((l) =>
      `try, r = ${l}; catch e, r = false; disp(e.message), end, if ~isequal(r, true), disp('${l.replace(/'/g, "''")}'), end`).join("\n") + SECOND);
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** each statement stops with an error whose message contains the text */
function errors(rows: [string, string][]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-sets-"));
  try {
    writeFileSync(join(dir, "main.m"), rows.map(([l]) => `try, r = ${l}; disp('no error'), catch e, disp(e.message), end`).join("\n") + SECOND);
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const out = r.stdout.trimEnd().split("\n");
    assert.equal(out.length, rows.length, r.stdout);
    rows.forEach(([l, text], i) => assert.ok(out[i].includes(text), `${l}: ${out[i]}`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// (a script's local functions: the second output of a call; x after a write into its 0th difference; whether mustBeMember accepts v)
const SECOND = "\nfunction r = second(f)\n[~, r] = f();\nend\nfunction x = zeroth(x)\ny = diff(x, 0); y(1) = 9;\nend\nfunction r = elem(a, k)\nr = a(k);\nend\nfunction s = gap()\ns = \"b\"; s(3) = \"a\";\nend\nfunction [i, c, a] = last(a, varargin)\n[c, i] = unique(a, 'last', varargin{:});\nend\nfunction r = member(v, s)\ntry, mustBeMember(v, s); r = true; catch e, if ~strcmp(e.identifier, 'MATLAB:validators:mustBeMember'), rethrow(e), end, r = false; end\nend\n";

test("max and min: linear order of ties, complex values with a NaN part, dimensions past the array's", () => {
  checks([
    "isequal(second(@() max([0 1; 1 0], [], 'all', 'linear')), 2)",
    "isequal(second(@() min([3 1; 1 3], [], [1 2], 'linear')), 2)",
    "isequal(second(@() max(cat(3, [1 2; 3 3], [4 0; 4 4]), [], [1 2], 'linear')), cat(3, 2, 5))",
    "max([complex(Inf, NaN) 1]) == 1 && isequal(second(@() max([complex(NaN, 1) 2 -3i])), 3) && min([complex(NaN, -Inf) 5]) == 5",
    "isequal(max([3 4], [], 7), [3 4]) && max([1 5; 2 3], [], [1 2 9]) == 5",
  ]);
});

test("cummax and cummin of complex numbers: by magnitude, then phase angle, a NaN part skipped", () => {
  checks([
    "isequal(cummax([1i -2 1]), [1i -2 -2]) && isequal(cummin([2i complex(NaN, 1) -1 3]), [2i 2i -1 -1])",
    "isequal(cummax([1 1i -1]), [1 1i -1]) && isequal(cummax([3i; 1; 4], 'reverse'), [4; 4; 4])",
    "isequal(isnan(cummax([1i complex(NaN, 1) 2], 'includenan')), logical([0 1 1])) && isequal(isnan(cummax([complex(NaN, 1) 1i])), [true false])",
  ]);
});

test("sum: exact in 64-bit integers with 'native', vectors of dimensions past the array's, no extra dimension", () => {
  checks([
    "sum(int64([9007199254740991 2 -9007199254740991]), 'native') == int64(2)",
    "isequal(sum(int64([9007199254740991 1; 2 2; -9007199254740991 3]), 1, 'native'), int64([2 6]))",
    "sum([1; 2], [1 65]) == 3 && isequal(sum(ones(2, 3, 2), [1 3]), [4 4 4]) && isequal(sum([1 2], [3 4]), [1 2])",
  ]);
  errors([
    ["sum([1 2], 1, 2)", "Too many input arguments"],
    ["sum([1 2], 'all', 1)", "Too many input arguments"],
  ]);
});

test("diff keeps to one dimension at every order", () => {
  checks([
    "isequal(size(diff([0 0; 0 1], 2)), [0 2]) && isequal(size(diff(ones(1, 1, 2), 2, 3)), [1 1 0])",
    "isequal(diff([1 4 9 16], 2), [2 2]) && isequal(diff([0 1], []), 1) && isequal(diff([1 2; 4 8], 1, 2), [1; 4])",
    "isequal(size(diff(ones(2, 2), 1, 3)), [2 2 0]) && isequal(diff(uint8([3 1 5])), uint8([0 4]))",
  ]);
  // (the 0th difference is a copy: writing into it leaves the input alone)
  checks([
    "isequal(diff([1 2], 0), [1 2]) && isequal(diff(int8([3; 5]), 0, 2), int8([3; 5]))",
    "isequal(zeroth([1 2]), [1 2])",
  ]);
  errors([
    ["diff(1, -1)", "positive integers"],
  ]);
});

test("sort: text in UTF-16 order, missing strings, dimensions, and arguments", () => {
  checks([
    "isequal(sort([\"\ue000\" \"\u{10000}\"]), [\"\u{10000}\" \"\ue000\"]) && isequal(sort([\"z\" \"\u{1f600}\"]), [\"z\" \"\u{1f600}\"])",
    "isequal(sort([\"b\" \"a\" \"B\"]), [\"B\" \"a\" \"b\"]) && isequal(sort([\"z\" \"a\"], 3), [\"z\" \"a\"])",
    "isequal(isnan(sort([complex(Inf, NaN) 2 Inf])), logical([0 0 1]))",
    // (gap() is "b", a missing string, "a")
    "isequaln(sort(gap()), [elem(gap(), 3) elem(gap(), 1:2)]) && isequal(second(@() sort(gap())), [3 1 2]) && isequal(second(@() sort(gap(), 'descend')), [2 1 3])",
    "isequaln(unique([gap() gap()]), [elem(gap(), 3) elem(gap(), [1 2 2])]) && numel(sort(gap())) == 3 && ~isequal(sort(gap()), sort(gap()))",
  ]);
  errors([
    ["sort({'a', 'b'}, 'descend')", "ascending order"],
    ["sort([], 0)", "positive integer"],
  ]);
});

test("sortrows of string arrays and cell columns", () => {
  checks([
    "isequal(sortrows([\"b\" \"x\"; \"a\" \"z\"; \"a\" \"y\"]), [\"a\" \"y\"; \"a\" \"z\"; \"b\" \"x\"])",
    "isequal(sortrows([\"b\" \"x\"; \"a\" \"z\"; \"a\" \"y\"], [1 -2]), [\"a\" \"z\"; \"a\" \"y\"; \"b\" \"x\"])",
    "isequal(sortrows({'pear'; 'apple'}), {'apple'; 'pear'}) && isequal(second(@() sortrows({'pear'; 'apple'})), [2; 1])",
  ]);
});

test("set functions: NaN in its place, each distinct; complex values with a NaN part", () => {
  checks([
    "isequaln(union(NaN, 1, 'stable'), [NaN 1]) && isequaln(setdiff([NaN 1], [], 'stable'), [NaN 1]) && isequaln(union([3 NaN 1], [NaN 2]), [1 2 3 NaN NaN])",
    "isequal(second(@() union([3 NaN 1], [NaN 2])), [3; 1; 2])",
    "numel(unique([complex(NaN, 1) complex(NaN, 1)], 'TreatMissingAsDistinct', false)) == 1 && numel(unique([complex(NaN, 1) complex(NaN, 1)])) == 2",
    "isequal(unique([1i 1 -1 1i 0]), [0 1 1i -1]) && isequal(union(0, 1i, 'stable'), [0 1i]) && isequal(unique([1i; 1i], 'rows'), 1i)",
    // (a real input with a complex one)
    "isequal(intersect([1 2], [2 1i]), 2) && isequal(setdiff([1 2], [2 1i]), 1) && isequal(setdiff([2 1i], [1 2]), 1i) && isequal(union([1 2], [1 1i]), [1 1i 2])",
    "isequal(union([1 2; 3 4], [1 2; 1i 1], 'rows'), [1 2; 1i 1; 3 4])",
  ]);
});

test("set functions: classes", () => {
  checks([
    "isequal(union(true, 2), [1 2]) && isa(union(true, 2), 'double') && isa(unique(true, 'rows'), 'logical')",
    "isequal(union([1 2], int8(3)), int8([1 2 3])) && isa(union([1 2], int8(3)), 'int8') && isequal(union(int8([1 3]), 2.5), int8([1 3]))",
    "isa(intersect(single(1), 1), 'single') && isequal(union({'a'}, \"b\"), [\"a\" \"b\"]) && isequal(unique('hello'), 'ehlo')",
    "isequal(union({'b', 'a'}, 'c'), {'a', 'b', 'c'}) && isequal(setdiff({'b', 'a', 'c'}, {'a'}), {'b', 'c'})",
  ]);
  errors([
    ["union(single(1), int8(1))", "don't combine"],
    ["intersect({'a'}, 1)", "don't combine"],
  ]);
});

test("set functions with 'rows': string arrays, NaN, legacy, and refused cell arrays", () => {
  checks([
    "isequal(unique([\"a\" \"b\"; \"a\" \"a\"], 'rows'), [\"a\" \"a\"; \"a\" \"b\"])",
    "isequal(ismember([\"a\" \"b\"; \"b\" \"a\"], [\"b\" \"a\"], 'rows'), [false; true]) && isequal(second(@() ismember([\"a\" \"b\"; \"b\" \"a\"], [\"b\" \"a\"], 'rows')), [0; 1])",
    "ismember(NaN, NaN, 'rows') == false && second(@() ismember(1, [1; 1], 'rows', 'legacy')) == 2 && second(@() ismember(1, [1; 1], 'rows')) == 1",
    "isequal(intersect([1 2 3; 4 5 6], [4 5 6; 7 8 9], 'rows'), [4 5 6]) && isequal(size(unique(zeros(0, 3), 'rows')), [0 3])",
    "isequaln(unique([2 1; NaN 1; 1 NaN; 1 5], 'rows'), [1 5; 1 NaN; 2 1; NaN 1])",
    "isequal(second(@() union([5 7 1], [3 1 1], 'legacy')), [1 2]) && isequal(second(@() union([5 7 1], [3 1 1])), [3; 1; 2])",
  ]);
  errors([
    ["union({'a'}, {'b'}, 'rows')", "does not support cell arrays"],
    ["ismember({'a'}, {'b'}, 'rows')", "does not support cell arrays"],
    ["union([1 2], [1 2 3], 'rows')", "same number of columns"],
  ]);
});

test("ismember: complex values, text, empty inputs", () => {
  checks([
    "ismember(1i, [1i 2]) && ismember(2, [1i 2]) && ismember('a', {'a', 'b'}) && isequal(ismember({'a', 'z'}, {'a', 'b'}), [true false])",
    "isequal(ismember('abc', 'cb'), [false true true]) && ~ismember(1, []) && isempty(ismember([], 1)) && ~ismember(NaN, NaN)",
  ]);
  errors([
    ["ismember(1, 1, 'stable')", "'rows' and 'legacy'"],
  ]);
});

test("mustBeMember checks numbers and text against a set", () => {
  checks([
    "member(2, [1 2])", "member('b', {'a', 'b'})", "member([\"a\" \"b\"], [\"b\" \"a\"])", "member([], [1 2])",
    "~member(3, [1 2])", "~member({'a', 'z'}, {'a', 'b'})",
  ]);
});

test("setdiff keeps its first input's class, values and order", () => {
  checks([
    "isa(setdiff([1.25 1.49 300], int8(0)), 'double') && isequal(setdiff([1.25 1.49 300], int8(0)), [1.25 1.49 300])",
    "isa(setdiff([1.5 -2.5 NaN 3], int8([100 3])), 'double') && isequaln(setdiff([1.5 -2.5 NaN 3], int8([100 3])), [-2.5 1.5 NaN])",
    "isa(setdiff([1 pi], single(1)), 'double') && setdiff([1 pi], single(1)) == pi && isa(setdiff(single([1 2]), 1), 'single')",
    "isa(setdiff([72 101], char(104)), 'double') && isequal(setdiff([72 101], char(104)), [72 101]) && strcmp(setdiff('abc', 97), 'bc')",
    "islogical(setdiff([true false], 1)) && setdiff([true false], 1) == false && isa(setdiff(int8([1 2 3]), 2.5), 'int8')",
    "isequal(setdiff([1.5 -2.5 0 3], [2i 1]), [-2.5 0 1.5 3]) && isequal(setdiff([1.5 -2.5; 0 3; -1 0], [2i 1; 0 3], 'rows'), [-1 0; 1.5 -2.5])",
    "isequal(setdiff([2i 1 -3], [1 2]), [2i -3])",
  ]);
});

test("sets of complex numbers: 0 and -0 are one element, and a modulus past realmax is ordered", () => {
  checks([
    "isequal(ismember(complex([0 -0 1], [0 0 1]), 0), [true true false]) && numel(unique(complex([0 -0 1], [0 0 1]))) == 2",
    "numel(unique([1i 0 -[1i 0]])) == 3 && ismember(0, -[1i 0]) && numel(union([1i 0], -[1i 0])) == 3",
    "numel(intersect([1i 0], -[1i 0])) == 1 && numel(setdiff([1i 0], -[1i 0])) == 1",
    "ismember(complex(realmax, realmax), complex(realmax, realmax))",
    "isequal(cummax([complex(realmax, realmax) 1i]), [complex(realmax, realmax) complex(realmax, realmax)])",
    "isequal(cummin([complex(realmax, realmax) 1i]), [complex(realmax, realmax) 1i])",
    "isequal(unique([complex(0, Inf) complex(realmax, realmax) 1]), [1 complex(realmax, realmax) complex(0, Inf)])",
  ]);
});

test("sets: the ends of int64, the last of equal elements, and rows of different widths", () => {
  checks([
    "isa(unique(intmin('int64')), 'int64') && unique(intmin('int64')) == intmin('int64') && isequal(union(intmin('int64'), int64(5)), [intmin('int64') 5])",
    "last([0 -0]) == 2 && isequal(1./second(@() last([0 -0])), -Inf)",
    "last(complex(NaN, [1 2]), 'TreatMissingAsDistinct', false) == 2 && imag(second(@() last(complex(NaN, [1 2]), 'TreatMissingAsDistinct', false))) == 2",
    "isequal(union([], [1 2 3], 'rows'), [1 2 3]) && isequal(union(zeros(0, 3), [1 2 3], 'rows'), [1 2 3])",
  ]);
  errors([
    ["union(zeros(0, 2), [1 2 3], 'rows')", "same number of columns"],
    ["ismember(zeros(0, 2), [1 2 3], 'rows')", "same number of columns"],
  ]);
});

test("the Frobenius norm of a sparse matrix is NaN with a NaN in either part, Inf with an Inf", () => {
  checks(["isnan(norm(sparse([complex(Inf, NaN) 1; 0 1]), 'fro'))", "norm(sparse([Inf 1; 0 1]), 'fro') == Inf"]);
});
