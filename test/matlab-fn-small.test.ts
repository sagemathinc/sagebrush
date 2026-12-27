import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/numeric_small.py: clip, mape, pow2, sech, csch, coth, hex2num and rats, from their documentation pages.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.split("\n").filter((s) => s !== "");
};
const show = (e: string) => `x = ${e}; disp([class(x) ' ' mat2str(x, 6)])`;
const msg = (e: string) => `try, x = ${e}; disp('ran'), catch err, disp(err.message), end`;

test("clip: scalar, row, column and full bounds; X's class and NaN stay", () => {
  assert.deepEqual(run([
    show("clip([5 NaN -3; 9 0 2], [0 1 2], 4)"), show("clip([1 9; 9 1], [2; 3], [8; 7])"), show("clip([1 9; 9 1], [2 3; 4 5], Inf)"),
    show("clip(int8([-100 5 100]), -50, Inf)"), show("clip(single([1 5]), 0, 0.5)"), show("clip([true false], 0, 0)"), show("clip([], 0, 1)"),
    show("size(clip(zeros(0, 3), [1 2 3], 4))"), show("clip(-Inf, -2, 2)"), show("reshape(clip(cat(3, [1 2], [3 4]), 2, 3), 1, 4)"),
    msg("clip(int8(1), 2.5, 3)"), msg("clip(int8(1), 0.5, 300)"), msg("clip(int8(1), int16(0), int16(3))"), msg("clip(1, 3, 2)"), msg("clip(1, NaN, 2)"),
    msg("clip([1 2 3], [1 2], 4)"), msg("clip(1i, 0, 1)"), msg("clip(1, 2)"),
  ]), [
    "double [4 NaN 2;4 1 2]", "double [2 8;7 3]", "double [2 9;9 5]", "int8 [-50 5 100]", "single [0.5 0.5]", "logical [false false]", "double []",
    "double [0 3]", "double -2", "double [2 2 3 3]",
    "clip: a bound that class int8 doesn't have is not supported in Sagebrush.", "ran",
    "clip: int16 bounds for int8 values are not supported in Sagebrush; give them as double or int8.",
    "clip: a lower bound is greater than its upper bound.", "clip: a NaN bound is not supported in Sagebrush; -Inf and Inf stand for no bound.",
    "clip: the lower bound must be a scalar, a row with an element for each column of X, a column with one for each row, or as large as X.",
    "clip: X and its bounds must be real.", "Not enough input arguments."]);
});

test("mape: dimensions, missing values, zeros and weights", () => {
  const FA = "[2 4; 3 8], [1 5; 4 10]";
  assert.deepEqual(run([
    show(`mape(${FA})`), show(`mape(${FA}, 2)`), show(`mape(${FA}, 'all')`), show(`mape(${FA}, [1 2])`), show("mape([2 4], [1 5], 3)"),
    show("mape([1 NaN 3], [2 2 2])"), show("mape([1 NaN 3], [2 2 2], 'omitmissing')"), show("mape([NaN NaN], [1 2], 'omitnan')"),
    show("mape([1 5], [2 0])"), show("mape([1 5], [2 0], 'omitzero')"), show("mape([1 5], [0 1e-320], 'omitzero')"), show("mape(3+4i, 5)"), show("mape(single(1), 2)"),
    show("mape([1 5; 2 7], [2 2; 4 5], Weights=[3 1])"), show("mape([1 5; 2 7], [2 2; 4 5], 2, Weights=[3 1; 0 1])"),
    show("mape([1 5; 2 7], [2 2; 4 5], 1, 'omitnan', Weights=[NaN 1])"), show("mape([1; 2], [2 4], Weights=[1; 3])"), show("mape([], [])"), show("mape(zeros(0, 2), zeros(0, 2))"),
    show("[mape(0, 0, 'includezero') mape(0, 0) mape([1 0], [2 0]) mape([1 0], [2 0], 'omitzero')]"), show("mape(single([0 1; 0 1]), [0 2; 1 2])"), msg("mape([1 2], [3 4], 'all', Weights=[1 2])"), msg("mape([1 2], [3 4], Weights=[1 2 3])"), msg("mape([1 2], [3 4], 'most')"), msg("mape(int8(1), 2)"),
  ]), [
    "double [62.5 20]", "double [60;22.5]", "double 41.25", "double 41.25", "double [100 20]",
    "double NaN", "double 50", "double NaN", "double Inf", "double 50", "double NaN", "double 89.4427", "single 50",
    "double [50 122.5]", "double [75;40]", "double [50 40]", "double [12.5 56.25]", "double NaN", "double [NaN NaN]",
    "double [Inf Inf Inf 50]", "single [Inf 50]",
    "mape: Weights goes with one dimension, not with 'all' or a vector of dimensions.",
    "mape: Weights must be as large as F, A or F - A, or a vector as long as the dimension.", "mape: invalid option 'most'.",
    "mape: the inputs must be full double or single arrays, not int8."]);
});

test("pow2: 2.^E, and X scaled by whole powers, exact to the ends of the range", () => {
  assert.deepEqual(run([
    show("pow2([0 1.5 -1 Inf -Inf NaN])"), show("pow2(single(3))"), show("pow2([3 -3], [2.9 -2.9])"), show("pow2(single(1.5), 4)"), show("pow2([])"),
    show("[pow2(1, -1074) == 2^-1074, pow2(2^-1074, 2097) == 2^1023, pow2(3, -1075) == 2^-1073, pow2(2 - eps, 1023) == realmax, pow2(1, 1024) == Inf]"),
    // (rounded once: 1 + 2^-52 less a half of the last place there is)
    show("pow2(1 + 2^-52, -1074) == 2^-1074"), show("pow2([0 1 Inf 1], [Inf Inf -Inf NaN])"),
    msg("pow2([1 2], 3)"), msg("pow2(1i, 2)"), msg("pow2(int8(2))"),
  ]), [
    "double [1 2.82843 0.5 Inf 0 NaN]", "single 8", "double [12 -0.75]", "single 24", "double []", "logical [true true true true true]",
    "logical true", "double [NaN Inf NaN NaN]",
    "pow2: X and E must have the same size.", "pow2: the inputs must be real.", "pow2: the inputs must be full double or single arrays, not int8."]);
});

test("sech, csch and coth: real and complex, at 0 and Inf, where cosh is past the range, and sparse", () => {
  assert.deepEqual(run([
    show("sech([0 1 -1 Inf NaN])"), show("csch([0 1 -1 Inf])"), show("coth([0 1 -1 Inf -Inf])"), show("class(coth(single(2)))"),
    "x = 720; r = 2*exp(-x + 700)*exp(-700); disp(abs([sech(x) csch(x) -csch(-x)]/r - 1) < 1e-6)",
    "z = [1+2i -0.5+3i 2-1i]; disp([norm(sech(z).*cosh(z) - 1) norm(csch(z).*sinh(z) - 1) norm(coth(z).*sinh(z) - cosh(z))] < 1e-14)",
    show("csch([0 1i])"), show("coth(complex(0, 0))"), show("coth(800+1i)"), "s = sech(sparse([0 1; 2 0])); disp(issparse(s) && isequal(full(s), sech([0 1; 2 0])))", show("sech([])"), msg("sech(int8(1))"), msg("coth('a')"),
  ]), [
    "double [1 0.648054 0.648054 0 NaN]", "double [Inf 0.850918 -0.850918 0]", "double [Inf 1.31304 -1.31304 1 -1]", "char 'single'",
    "   1   1   1", "   1   1   1",
    "double [Inf+0i 0-1.1884i]", "double Inf", "double 1", "   1", "double []",
    "Undefined function 'sech' for input arguments of type 'int8'.", "Undefined function 'coth' for input arguments of type 'char'."]);
});

test("hex2num: the bits of a double, zeros on the right; num2hex gives them back", () => {
  const bits = ["3ff0000000000001", "fff8000000000000", "7ff8000000000000", "0000000000000001", "8000000000000000", "7ff8000000000001"];
  assert.deepEqual(run([
    show("hex2num('3FF')"), show("hex2num(['401'; 'c01'; 'c00'])"), show("hex2num({'4'; '7ff'})"), show("hex2num([\"400\" \"3ff\"; \"0\" \"7ff8\"])"), show("size(hex2num(''))"),
    ...bits.map((b) => `disp(num2hex(hex2num('${b}')))`),
    msg("hex2num('12g')"), msg("hex2num('00000000000000000')"), msg("hex2num({'1', '2'})"), msg("hex2num(3)"),
  ]), [
    "double 1", "double [4;-4;-2]", "double [2;Inf]", "double [2 1;0 NaN]", "double [0 0]", ...bits,
    "hex2num: the text must be 1 to 16 hexadecimal digits, not '12g'.", "hex2num: the text must be 1 to 16 hexadecimal digits, not '00000000000000000'.",
    "hex2num of a cell array other than a column is not supported in Sagebrush: the size of its result is not documented; use a string array or C(:).",
    "hex2num: the input must be text, a cell array of character vectors or a string array, not double."]);
});

test("rats: ratios with the slash in the middle of strlen + 1 characters; what isn't documented is refused", () => {
  const q = (e: string) => `disp(['[' ${e} ']'])`;
  const place = "rats of integers of more than one character, here %, is not supported in Sagebrush: where they are placed in the text is not documented.";
  const fit = (t: string) => `rats: ${t} does not fit into a text of 13 characters, for which MATLAB writes an asterisk; that is not supported in Sagebrush. A longer strlen may do.`;
  assert.deepEqual(run([
    q("rats(0.7)"), q("rats([0 1/2])"), q("rats(-3/4)"), q("rats([1 1e-9])"), q("rats(0.6, 3)"), q("rats(sqrt(2), 20)"), show("size(rats(ones(3, 2)))"),
    msg("rats(12)"), msg("rats(-1)"), msg("rats(1e13)"), msg("rats(0.000999)"), msg("rats([1 NaN])"), msg("rats(1i)"), msg("rats([])"), msg("rats(1, 2.5)"),
  ]), [
    "[      7/10    ]", "[       0            1/2     ]", "[     -3/4     ]", "[       1             0      ]", "[ 3/5]", "[     47321/33461     ]", "double [3 28]",
    place.replace("%", "12"), place.replace("%", "-1"), fit("10000000000000"), fit("999/1000000"),
    "rats of NaN and Inf is not supported in Sagebrush: their text is not documented.", "rats of complex values is not supported in Sagebrush.",
    "rats of an empty array is not supported in Sagebrush.", "rats: strlen must be a positive integer."]);
});

test("rat with one output: the continued fraction as text, a row for each element", () => {
  assert.deepEqual(run([
    "disp(rat(0.3))", "disp(rat(-0.3))", "disp(rat(2.5))", "disp(rat(4))", "disp(rat([1/3; 1/7]))", "disp(rat(sqrt(2), 0.01))", "[n, d] = rat([2.5 0.5 -0.5 1.5]); disp([n; d])",
    msg("rat([0.3 1])"), msg("rat(NaN)"),
  ]), [
    "0 + 1/(3 + 1/(3))", "0 + 1/(-3 + 1/(-3))", "3 + 1/(-2)", "4", "0 + 1/(3)", "0 + 1/(7)", "1 + 1/(2 + 1/(2 + 1/(2)))", "     5     1    -1     3", "     2     2     2     2",
    "rat with one output is not supported in Sagebrush for elements whose texts differ in length: how the rows are padded is not documented. Take the elements one by one, or [N, D] = rat(X).",
    "rat with one output (the continued fraction as text) takes finite double values in Sagebrush, at least one."]);
});
