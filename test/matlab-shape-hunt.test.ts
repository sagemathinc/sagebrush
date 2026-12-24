import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Dimensions, character codes, missing strings and small functions: the rules are MathWorks' pages', and where a page is
// silent Octave's results.

const cli = join(__dirname, "..", "src", "cli.js");

/** the conditions that do not hold, by their text; refused: the calls that must be errors and are not */
function check(conditions: string[], refused: string[] = [], setup: string[] = [], after: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "sb-shape-"));
  writeFileSync(join(dir, "main.m"), [...setup,
    ...conditions.map((c, i) => `if ~(${c}), fprintf('F%d\\n', ${i}); end`),
    ...refused.map((c, i) => `try, x = ${c}; fprintf('A%d\\n', ${i}); catch, end`), ...after].join("\n") + "\n");
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout.trim().split("\n").filter(Boolean).map((l) => (l[0] === "F" ? conditions : refused)[Number(l.slice(1))] ?? l);
  assert.deepEqual(out, []);
}

test("a dimension is a positive integer, an order a permutation, a shift an integer", () => {
  check([
    "isequal(size(size(ones(2,3,4), [])), [1 0]) && isequal(size(ones(2,3,4), [3 1]), [4 2]) && size(ones(2,3), 5) == 1", "isequal(circshift(1:4, [0 1]), [4 1 2 3]) && isequal(size(permute(ones(2,3), [3 1 2])), [1 2 3])",
  ], [
    "size(ones(2,3,4), 0)", "size(ones(2,3,4), -1)", "size(ones(2,3,4), [1 0])", "size(ones(2,3), 1.5)", "permute(magic(3), [1 1])", "permute(magic(3), 1)",
    "permute(magic(3), [0 1])", "flip(1:3, 0)", "circshift(1:3, 1, 0)", "circshift(1:3, 1.5)", "cat(-1, 1, 2)",
  ]);
});

test("numbers in a character array are whole codes from 0 to 65535", () => {
  check(["isequal(double(a), [97 66 99]) && isequal(double(['a' 66.7 -1 70000]), [97 66 0 65535]) && isequal(double(['a' int8(66)]), [97 66]) && strcmp(['a' 66.7], 'aB')"],
    ["['a' NaN]"], ["a = 'abc'; a(2) = 66.7;"]);
});

test("missing and empty strings as patterns, string arrays of names and delimiters, %s with a precision", () => {
  check([
    "~contains(\"a\", string(missing)) && ~startsWith(\"a\", string(missing)) && ismissing(strrep(string(missing), \"a\", \"b\")) && count(\"Hello, world\", \"\") == 13",
    "isequal(strsplit(\"a,b;c\", [\",\" \";\"]), [\"a\" \"b\" \"c\"])",
    "isequal(mat2str([\"a\" \"b\";\"d\" \"e\"]), '[\"a\" \"b\";\"d\" \"e\"]') && isequal(sprintf('%.3s|%10.2s', pi, pi), '3.142e+00|  3.14e+00')",
    "isequal(bsxfun(@rdivide, int8([10 20]), 3), int8([3 7])) && isequal(bsxfun(@(a,b) a+b, [1 2], [1;2]), [2 3;3 4])",
  ], ["strrep(\"abc\", \"b\", string(missing))", "strsplit(string(missing))", "strsplit(\"a\", string(missing))"]);
});

test("matches, strjust, isStringScalar and the conversions of arguments", () => {
  check([
    "isequal(matches([\"Mercury\" \"Venus\" \"Earth\"], [\"Venus\" \"Earth\"]), [false true true]) && matches('abc', 'ABC', IgnoreCase=true) && isequal(matches({'a','ab'}, 'a'), [true false])",
    "isequal(strjust([\"Skylab\";\"Mir   \"]), [\"Skylab\";\"   Mir\"]) && isequal(strjust({'Euler    ';'    Gauss'}, 'center'), {'  Euler  ';'  Gauss  '}) && isequal(strjust(['a  ';'bb '], 'right'), ['  a';' bb']) && isequal(strjust('  a', 'left'), 'a  ')",
    "isStringScalar(\"a\") && ~isStringScalar('a') && ~isStringScalar([\"a\" \"b\"]) && ischar(p) && isequal(q, {'p','q'}) && isequal(convertCharsToStrings({'a','b'}), [\"a\" \"b\"]) && isequal(convertCharsToStrings(['ab';'cd']), \"acbd\") && convertCharsToStrings(5) == 5",
  ], ["strjust('a', 'up')"], [
    "[p, q] = convertStringsToChars(\"x\", [\"p\" \"q\"]);",
  ]);
});

test("ipermute, shiftdim, height and width; an error names the function called", () => {
  check([
    "isequal(ipermute(permute(A, [3 1 2]), [3 1 2]), A) && isequal(size(shiftdim(A, 2)), [4 2 3]) && isequal(size(shiftdim(A, -2)), [1 1 2 3 4]) && isequal(shiftdim(A, 1), permute(A, [2 3 1]))",
    "isequal(size(B), [3 2 4]) && m == 2 && isequal(size(shiftdim(1:3)), [3 1]) && isequal(shiftdim({1,2}), {1;2})",
    "height(ones(2,3)) == 2 && width(ones(2,3)) == 3 && contains(named, \"'int2str'\")",
  ], ["ipermute(1:3, [1 3])"], [
    "A = reshape(1:24, 2, 3, 4); [B, m] = shiftdim(rand(1,1,3,2,4)); try, int2str({1}); catch e, named = e.message; end",
  ]);
});

test("size's and permute's dimensions: vectors of real numbers; an error keeps a program's own words", () => {
  check([
    "isequal(size(size(ones(2,3), zeros(0,1))), [1 0]) && isequal(size(size(ones(2,3), zeros(1,0))), [1 0]) && isequal(size(ones(2,3), [2;1]), [3 2])",
    "strcmp(own, \"Cannot run 'the operation' twice\") && contains(named, \"'cumsum'\") && contains(again, \"'cumsum'\")",
  ], [
    "size(ones(2,3), zeros(0,2))", "size(ones(2,3), [1 2+1i])", "size(ones(2,3), 2i)", "size(ones(2,3), '1')", "size(ones(2,3), '12')", "size(ones(2,3), [1 2;3 4])",
    "cat('1', 1, 2)", "permute(ones(2,3), [1 3;2 4])", "permute(ones(2,3), [1 2+1i])", "permute(ones(2,3), {1,2})",
  ], [
    "try, error(\"Cannot run 'the operation' twice\"); catch e, own = e.message; end",
    "try, cumsum({1}); catch e, named = e.message; end; try, rethrow(e); catch e, again = e.message; end",
  ]);
});

test("height, width and the string functions of maps, sparse matrices and strings however made", () => {
  check([
    "height(M) == 2 && width(M) == 1 && height(containers.Map()) == 0 && isequal([height(S) width(S)], [1000000 100000]) && ~isStringScalar(S)",
    "issparse(convertCharsToStrings(speye(3))) && issparse(convertStringsToChars(speye(3)))",
    "isStringScalar(s) && ischar(convertStringsToChars(s)) && isStringScalar(j) && isStringScalar(g) && isStringScalar(d) && isStringScalar([\"a\" strings(1,0)])",
    "iscell(convertCharsToStrings({C})) && isequal(convertCharsToStrings({'a', ''}), [\"a\" \"\"])",
    "contains(split, 'missing string')",
    "isequal(cat(3, strings(0), \"red\"), \"red\") && isStringScalar(cat(3, strings(0), \"red\")) && isStringScalar(cat(4, \"red\")) && isequal(size(labels), [1 1 2]) && labels(2) == \"blue\"",
  ], ["matches(C, \"abcd\")", "contains(C, 'a')"], [
    "M = containers.Map({'a','b'}, [1 2]); S = sparse(1000000, 100000); C = reshape('abcd', 1, 2, 2);",
    "s = \"abc\"; s([]) = []; j = [strings(0,1); \"x\"]; g = strings(0); g(1) = \"y\"; d = [\"p\" \"q\"]; d(1) = [];",
    "try, strsplit(\"a\", string(missing)); catch e, split = e.message; end",
    "labels = strings(0); for label = [\"red\" \"blue\"], labels = cat(3, labels, label); end",
  ]);
});
