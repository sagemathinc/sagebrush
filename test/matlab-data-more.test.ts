import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// Weighted std and var, 'omitmissing' in the moving statistics, makima, and the functions of
// lib/_matlab_numeric_more.py from vecnorm on: the examples and rules of their MathWorks pages (#8614, #22260).

const CLI = join(__dirname, "..", "src", "cli.js");

/** each expression's value as class and mat2str, or its error, in one process */
function values(cases: [string, string][]): void {
  const code = cases.map(([c]) => {
    const [pre, ex] = c.includes(" :: ") ? c.split(" :: ") : ["", c];
    return `try, ${pre} x = ${ex}; if iscell(x), x = [x{:}]; end, c = class(x); if isstring(x), x = char(join(x, '|')); end, fprintf('@%s %s\\n', c, mat2str(x, 6)); catch e, fprintf('@! %s\\n', e.message); end`;
  });
  const got = execFileSync(process.execPath, [CLI, "--matlab", "-c", code.join("\n")], { encoding: "utf8" })
    .split(/^@/m).slice(1).map(s => s.trim());
  assert.deepEqual(got.map((g, i) => [cases[i][0], g]), cases);
}

test("std and var with a vector of weights: the weighted mean and deviations of the page's formulas", () => values([
  ["std([1 5; 3 7; -9 2], [1 1 0.5])", "double [4.48999 1.83303]"],
  ["[S, M] = std([1 5; 3 7; -9 2], [1 1 0.5]); :: M", "double [-0.2 5.2]"],
  // (weights as repetitions: 1 2 2 5, normalized by their number)
  ["[V, M] = var([1 2 5], [1 2 1]); :: [V, var([1 2 2 5], 1), M]", "double [2.25 2.25 2.5]"],
  ["var([1 5; 3 7; -9 2], [1 1], 2)", "double [4;4;30.25]"],
  ["var([1 NaN 3], [1 1 2])", "double NaN"],
  ["var([1 2 3], [1 NaN 2], 'omitnan')", "double 0.888889"],
  ["class(var(single([1 2]), [1 1]))", "char 'single'"],
  ["var([1 5; 3 7; -9 2], [1 1])", "! var: the weights must be as many as A's elements along the dimension, 3."],
  ["std([1 2 3], [-1 1 2])", "! std: the weights must be nonnegative and finite."],
]));

test("'omitmissing' and 'includemissing' in the moving statistics and smoothdata; strsplit's string array of delimiters", () => values([
  ["[V, M] = movvar([1 NaN 3], 3, 'omitmissing'); :: [V; M]", "double [0 2 0;1 2 3]"],
  ["movmean([1 NaN 3], 3, 'includemissing')", "double [NaN NaN NaN]"],
  ["smoothdata([1 NaN 3 4], 'movmean', 3, 'omitmissing')", "double [1 2 3.5 3.5]"],
  ["strjoin(strsplit('a,b;c', [\",\" \";\"]), '|')", "char 'a|b|c'"],
  ["fliplr(\"abc\")", "string 'abc'"],
]));

test("makima: the documented formula, by hand, and the same in interp1 and fillmissing", () => values([
  // (slopes 0 1 0 0 between, -2 -1 before and 0 0 after: derivatives -0.375 0.5 0 0 0 at the points)
  ["makima(1:5, [0 0 1 1 1], [1.5 2.5 3.5])", "double [-0.109375 0.5625 1]"],
  ["interp1(1:5, [0 0 1 1 1], [1.5 2.5 6], 'makima')", "double [-0.109375 0.5625 1]"],
  ["pp = makima(1:5, [0 0 1 1 1]); :: ppval(pp, 2.5)", "double 0.5625"],
  // (no overshoot beside a flat region)
  ["makima(0:5, [4 4 4 1 1 1], 0:0.5:5)", "double [4 4 4 4 4 2.5 1 1 1 1 1]"],
  ["makima([1 2 3 4], [1 2 3 4; 4 3 1 0], [1.5 2.5])", "double [1.5 2.5;3.625 2]"],
  ["makima([1 2], [3 5], 1.5)", "double 4"],
  ["round(fillmissing([0 0 NaN 4 5], 'makima') - [0 0 makima([1 2 4 5], [0 0 4 5], 3) 4 5], 12)", "double [0 0 0 0 0]"],
]));

test("vecnorm: norms by hand, and no overflow or underflow", () => values([
  ["vecnorm([1 -4 8])", "double 9"],
  ["vecnorm([1 -4 8], 1)", "double 13"],
  ["vecnorm([2 1 0; 0 -3 2; 5 1 1])", "double [5.38516 3.31662 2.23607]"],
  ["vecnorm([1e200 1e200; 1e-200 0], 2, 2)", "double [1.41421e+200;1e-200]"],
  ["vecnorm([3 -4], 2, 3)", "double [3 4]"],
  ["vecnorm([1 NaN 2; Inf 1 3], Inf)", "double [Inf NaN 3]"],
  ["vecnorm([1e200; 1e200], 3) / 1e200", "double 1.25992"],
  ["vecnorm([1 2], 0)", "! vecnorm: p must be a positive real scalar or Inf."],
]));

test("dec2base", () => values([
  ["dec2base(23, 12)", "char '1B'"],
  ["dec2base(23, 12, 6)", "char '00001B'"],
  ["dec2base([600 37 5], 8)", "char ['1130';'0045';'0005']"],
  ["dec2base(10.5, 8)", "! dec2base: D must be an array of nonnegative integers, each at most flintmax."],
]));

test("residue: real and complex poles, a quotient, a triple pole, a conjugate pair of double poles, and the way back", () => values([
  // (5/(s + 7) - 2/(s + 3))
  ["[r, p, k] = residue([3 1], [1 10 21]); :: [r p]", "double [5 -7;-2 -3]"],
  ["[b, a] = residue([5; -2], [-7; -3], []); :: {b, a}", "double [3 1 1 10 21]"],
  // (s^3 + 4s^2 + 9s + 10 = (s + 2)((s + 1)^2 + 4), and each residue is b(p)/a'(p))
  ["[r, p, k] = residue([3 0 1 0], [1 4 9 10]); :: round([r p [k; 0; 0]], 4)",
    "double [-3.4-1.2i -1+2i 3;-3.4+1.2i -1-2i 0;-5.2 -2 0]"],
  // (s^2 - 4, and (3s + 21)/(s^2 + 4))
  ["[r, p, k] = residue([1 0 0 3 5], [1 0 4]); :: {r.', p.', k}", "double [1.5-5.25i 1.5+5.25i 0+2i 0-2i 1 0 -4]"],
  // (2s^2 - 3s + 4 = 2(s - 2)^2 + 5(s - 2) + 6)
  ["[r, p, k] = residue([2 -3 4], [1 -6 12 -8]); :: round([r p], 5)", "double [2 2;5 2;6 2]"],
  ["[r, p, k] = residue([1 3], [1 0 8 0 16]); [b, a] = residue(r, p, k); :: round([b a], 6) + 0", "double [0 0 1 3 1 0 8 0 16]"],
  ["residue(1, 0)", "! residue: a must have a nonzero coefficient."],
]));

test("validatestring: matches and errors", () => values([
  ["validatestring(\"PLA\", [\"plow\" \"plate\" \"pine\"])", "string 'plate'"],
  ["validatestring(\"comp\", [\"computers\" \"compute\" \"computer\"])", "string 'compute'"],
  ["validatestring('t', {'circle', 'Triangle'})", "char 'Triangle'"],
  ["validatestring(\"open\", [\"openly\" \"open in\" \"opening\"])",
    "! Expected input to match one of these values:\n\n'openly', 'open in', 'opening'\n\nThe input, open, matched more than one valid value."],
  ["validatestring('oz', {'kg', 'g', 'lb'}, 'addWeight', 'mass', 2)",
    "! Expected input number 2, mass, to match one of these values:\n\n'kg', 'g', 'lb'\n\nThe input, 'oz', did not match any of the valid values."],
]));

test("isoutlier: each method's points and limits, NaN left out", () => values([
  ["find(isoutlier([31 28 30 74 29 33 30 32 210 27 31 29 34 30 28]))", "double [4 9]"],
  ["find(isoutlier([31 28 30 74 29 33 30 32 210 27 31 29 34 30 28], \"mean\"))", "double 9"],
  ["isequal(isoutlier(magic(5) + diag(200*ones(1, 5)), 2), logical(eye(5)))", "logical true"],
  ["x = -2*pi:0.1:2*pi; A = sin(x); A(47) = 0; :: find(isoutlier(A, 'movmedian', 5))", "double 47"],
  // (median 58, median deviation 2.5)
  ["[TF, L, U, C] = isoutlier([60 59 49 49 58 100 61 57 48 58]); :: [L U C]", "double [46.8805 69.1195 58]"],
  ["[TF, L, U, C] = isoutlier([1 2; NaN 3; 5 90]); :: C", "double [3 3]"],
  // (quartiles 1.75 and 15.5, so 20.625 beyond each)
  ["[TF, L, U] = isoutlier([1 2 3 4 50], 'quartiles'); :: [L U TF]", "double [-18.875 36.125 0 0 0 0 1]"],
  ["[TF, L, U] = isoutlier([1 2 3 4 50], 'percentiles', [30 70]); :: [L U TF]", "double [2 4 1 0 0 0 1]"],
  // (equal values are never outliers, however their mean rounds)
  ["isoutlier([0.1 0.1 0.1], 'mean')", "logical [false false false]"],
  ["isoutlier([1 2 3], 'gesd')", "! isoutlier: the 'gesd' method is not supported in Sagebrush."],
]));

test("rmoutliers: a vector, rows, columns, and places given", () => values([
  ["rmoutliers([31 28 30 74 29 33 30 32 210 27 31 29 34 30 28])", "double [31 28 30 29 33 30 32 27 31 29 34 30 28]"],
  // (medians 4, 5 and 5, each median deviation 1)
  ["[B, R, T] = rmoutliers([3 5 4; 4 6 900; 5 4 6; -700 5 5; 4 7 3]); :: {B(:)', R', find(T)'}", "double [3 5 4 5 4 7 4 6 3 0 1 0 1 0 4 12]"],
  ["rmoutliers([7 7 7 7; 7 -50 7 7; 7 7 7 60; 7 7 7 7; 7 7 7 7])", "double [7 7 7 7;7 7 7 7;7 7 7 7]"],
  ["rmoutliers([7 7 7 7; 7 -50 7 7; 7 7 7 60; 7 7 7 7; 7 7 7 7], 2)", "double [7 7;7 7;7 7;7 7;7 7]"],
  ["rmoutliers([8 3 5; 2 9 4], 'OutlierLocations', logical([0 1 0; 1 1 0]), 'MinNumOutliers', 2)", "double [8 3 5]"],
]));

test("paddata, trimdata and resize: patterns, sides, dimensions and fill values", () => values([
  ["resize([1 3 5; 2 4 6; 7 8 10], [2 9], Pattern=\"reflect\")", "double [1 3 5 3 1 3 5 3 1;2 4 6 4 2 4 6 4 2]"],
  ["trimdata([0.1 1 2 3 3 2 1 0 NaN], 6, Side=\"both\")", "double [1 2 3 3 2 1]"],
  ["paddata([1 2 3], 6, Side=\"both\")", "double [0 1 2 3 0 0]"],
  ["paddata([1 2 3], 8, Pattern=\"flip\")", "double [1 2 3 3 2 1 1 2]"],
  ["paddata([1 2 3], 8, Pattern=\"circular\", Side=\"leading\")", "double [2 3 1 2 3 1 2 3]"],
  ["paddata([1 2 3], 5, Pattern=\"edge\", Side=\"both\")", "double [1 1 2 3 3]"],
  ["paddata(magic(3), [4 6])", "double [8 1 6 0 0 0;3 5 7 0 0 0;4 9 2 0 0 0;0 0 0 0 0 0]"],
  ["size(paddata(magic(3), 2, Dimension=3))", "double [3 3 2]"],
  ["paddata(int8([1 2]), 4, FillValue=7)", "int8 [1 2 7 7]"],
  ["size(paddata({1, 2}, 4))", "double [1 4]"],
  ["paddata([1 2 3], 2)", "double [1 2 3]"],
  ["paddata([1 2], 4, FillValue=1, Pattern=\"edge\")", "! paddata: FillValue and Pattern can't be given together."],
]));

test("any and all of a 0-by-0 sparse matrix are scalars, as of a full one (#11695)", () => values([
  ["full(any(sparse(0, 0)))", "logical false"], ["full(all(sparse(0, 0)))", "logical true"], ["size(any(sparse(0, 0), 1))", "double [1 0]"],
]));

test("allfinite", () => values([["allfinite([1 NaN])", "logical false"], ["allfinite([])", "logical true"], ["allfinite(sparse([1 0 2]))", "logical true"]]));

test("weighted std and var: missing flags, elements of weight 0, and values and weights far from 1", () => values([
  ["[S, M] = std([1 NaN 3], [1 2 1], 'omitmissing'); :: [S M]", "double [1 2]"],
  ["std([1 NaN 3], [1 2 1], 'omitnan')", "double 1"],
  ["[std([1 NaN 3], [1 2 1], 'includemissing'), std([1 NaN 3], [1 2 1], 'includenan')]", "double [NaN NaN]"],
  ["std([1 2 3], [1 2 1], 'omit')", "! std: invalid option 'omit'."],
  ["[V, M] = var([1 1e200 3], [1 0 1]); :: [V M]", "double [1 2]"],
  ["var([1e200 NaN], [1 1], 'omitmissing')", "double 0"],
  ["[var([1 NaN 3], [1 0 1]), var([1 Inf 3], [1 1 1]), var([1 2], [0 0])]", "double [NaN NaN NaN]"],
  ["[V, M] = var([2 2], [1e308 1]); :: [V M]", "double [0 2]"],
  ["[std([1e200 0], [1 1]), std([1e-200 0], [1 1])]", "double [5e+199 5e-201]"],
  ["var([1e200 0], [1 1])", "double Inf"],
  ["[S, M] = std([1e200 0; 1 3; 1e-200 0], [1 1], 2); :: [S M]", "double [5e+199 5e+199;1 2;5e-201 5e-201]"],
  ["std([1e200+1e200i 0], [1 1])", "double 7.07107e+199"],
  // (weights 600 decades apart: M = 1e300 1e-600, V = 1e600 1e-600)
  ["[V, M] = var([0 1e300], [1e300 1e-300]); :: [V M]", "double [1 1e-300]"],
  ["[S, M] = std([0 3e300i], [1e300 1e-300]); :: [S M]", "double [3 0+3e-300i]"],
  // (equal values, or a single one that counts, don't vary)
  ["[var([0.1 0.1 0.1], [1 2 3]), var([0.7 1], [0.3 0]), var([0.1i 0.1i 0.1i], [1 2 3])]", "double [0 0 0]"],
  // (the same without weights)
  ["[std([1e200 0], 1), std([1e-200 0], 1), std([1e200 NaN 0], 1, 'omitnan'), std([1e200 1e200])]", "double [5e+199 5e-201 5e+199 0]"],
  ["std([1e200 1; 0 3])", "double [7.07107e+199 1.41421]"],
]));

test("isoutlier and rmoutliers: the extreme percentiles are the extreme values, and limits far from 1", () => values([
  ["isoutlier([-1 0.2], 'percentiles', [0 100])", "logical [false false]"],
  ["rmoutliers([-1 0.2], 'percentiles', [0 100])", "double [-1 0.2]"],
  ["[prctile([-1 0.2], 100) - 0.2, quantile([-1 0.2], 1) - 0.2, prctile([1 2 Inf Inf], 100)]", "double [0 0 Inf]"],
  ["[TF, L, U, C] = isoutlier([0 1e-200 2e-200], 'mean'); :: [TF L U C]", "double [0 0 0 -2e-200 4e-200 1e-200]"],
  ["isoutlier([0 1e-200 2e-200], 'movmean', 3)", "logical [false false false]"],
  ["[TF, L, U] = isoutlier([0 1e200 2e200], 'mean'); :: [TF L U]", "double [0 0 0 -2e+200 4e+200]"],
  ["[TF, L, U, C] = isoutlier([-1e308 1e308 1e308], 'ThresholdFactor', 0.1); :: [TF L U C]", "double [1 0 0 1e+308 1e+308 1e+308]"],
  ["[TF, L, U] = isoutlier([-1e308 1e308], 'quartiles', 'ThresholdFactor', 0); :: [TF L U]", "double [0 0 -1e+308 1e+308]"],
]));

test("makima, pchip and spline: N-D values, NaN values left out, the samples themselves at the data sites", () => values([
  ["makima(1:3, reshape(1:12, 2, 2, 3), 2)", "double [5 7;6 8]"],
  ["size(makima(1:3, reshape(1:12, 2, 2, 3), [1 2 2.5 3]))", "double [2 2 4]"],
  ["size(makima(1:3, reshape(1:12, 2, 2, 3), ones(5, 6)))", "double [2 2 5 6]"],
  ["size(makima(1:3, [1 2 3; 4 5 6], [1; 2; 3; 3]))", "double [2 4]"],
  ["pp = makima(1:3, reshape(1:12, 2, 2, 3)); :: {pp.dim, reshape(ppval(pp, 1.5), 1, 4), size(ppval(pp, [1 2 3]))}", "double [2 2 3 4 5 6 2 2 3]"],
  ["[pchip(1:3, reshape(1:12, 2, 2, 3), 1.5), spline(1:3, reshape(1:12, 2, 2, 3), 1.5)]", "double [3 5 3 5;4 6 4 6]"],
  ["pp = mkpp([0 1], [1 0; 2 0; 3 0; 4 0], [2 2]); :: ppval(pp, 2)", "double [2 6;4 8]"],
  ["makima(1:5, [1 2 NaN 4 5], 1:5)", "double [1 2 3 4 5]"],
  ["[pchip(1:5, [1 2 NaN 4 5], 3), spline(1:5, [1 2 NaN 4 5], 3)]", "double [3 3]"],
  ["makima(1:4, [1 NaN 3 4; 5 6 7 8], [2 3])", "double [2 3;6 7]"],
  ["makima(1:3, [NaN 2 NaN], 2)", "! There must be at least two data sites whose values are not NaN."],
  ["makima(1:4, [0 0 1e16 1], 4)", "double 1"],
  ["[pchip(1:4, [0 0 1e16 1], 4), spline(1:4, [0 0 1e16 1], 4), spline(1:4, [0 0 0 1e16 1 0], 4)]", "double [1 1 1]"],
  ["class(makima(single(1:3), [1 2 3], 2))", "char 'single'"],
  ["makima(int8(1:3), [1 2 3], 2)", "! makima: x, y and xq must be double or single, not int8."],
]));

test("vecnorm: complex NaN, and an exact norm for a small p", () => values([
  ["vecnorm([complex(Inf, NaN) 1])", "double NaN"],
  ["vecnorm([complex(Inf, NaN) 1; Inf 1], Inf, 2)", "double [NaN;Inf]"],
  ["vecnorm([2^-1000 2^-1000], 1/1024) == 16777216", "logical true"],
  ["vecnorm([1 1; 1 0], 1e-4, 2)", "double [Inf;1]"],
]));

test("residue: the way back takes close poles as one too; single values", () => values([
  ["[b, a] = residue([1 2], [1 1.0005], []); :: round([b; 0 0] * 1e10) / 1e10", "double [1 0.99975;0 0]"],
  ["[b, a] = residue([1 2], [1 1.0005], []); :: abs(a - [1 -2.0005 1.0005000625]) < 1e-15", "logical [true true true]"],
  ["[b, a] = residue([1 2], [1 1.0005], []); [r, p] = residue(b, a); :: round(r, 6)", "double [1;2]"],
  // (two conjugate pairs of close poles: real polynomials)
  ["[b, a] = residue([1 1 2 2], [1+2i 1-2i 1.0001+2i 1.0001-2i], []); :: isreal([b a])", "logical true"],
  ["residue(single([3 1]), single([1 10 21]))", "single [5;-2]"],
  ["[b, a] = residue(single([5; -2]), [-7; -3], []); :: {b, a}", "single [3 1 1 10 21]"],
]));

test("resize, paddata and trimdata: struct arrays, dimensions checked, a dimension cut before another grows", () => values([
  ["s = struct('v', {1, 2}); :: [numel(paddata(s, 3)), numel(trimdata(s, 1)), numel(resize(s, 3)), isempty(paddata(s, 3)(3).v)]", "double [3 1 3 1]"],
  ["s = paddata(struct('v', {1, 2}), 3, FillValue=struct('v', 7)); :: [s.v]", "double [1 2 7]"],
  ["paddata(struct('v', 1), 3, FillValue=struct('w', 7))", "! paddata: the fill value of a struct array must be one struct with the same fields."],
  ["resize(1, 2, Dimension='2')", "! resize: Dimension must be 'auto' or a vector of positive integers."],
  ["paddata([1 2], 3, Dimension=[1 2; 3 4])", "! paddata: Dimension must be 'auto' or a vector of positive integers."],
  ["paddata([1 2], 3, Dimension=[])", "! paddata: Dimension must be 'auto' or a vector of positive integers."],
  ["r = resize(zeros(1, 1024), [1024 1]); :: [size(r), any(r)]", "double [1024 1 0]"],
  // (each of the two dimensions cut to 1 before the other grows: neither order makes the 10^10 elements between)
  ["size(resize(zeros(1, 1e5), [1e5 1]))", "double [100000 1]"],
  ["size(resize(zeros(1e5, 1), [1 1e5]))", "double [1 100000]"],
]));

test("allfinite of dates, durations and a large sparse matrix; validatestring of a character matrix", () => values([
  ["[allfinite(hours(1)), allfinite(datetime(2024, 1, 1)), allfinite(NaT), allfinite([hours(1) hours(Inf)]), allfinite(calmonths(1))]",
    "logical [true true false false true]"],
  ["[allfinite(sparse(1e6, 1e4)), allfinite(sparse([1 0 NaN]))]", "logical [true false]"],
  ["validatestring(['ab';'cd'], {'abcd'})", "! validatestring: the text to check must be a character vector or string scalar."],
  ["validatestring('ab', {['ab';'cd']})", "! validatestring: the valid strings must be a cell array of character vectors or a string array."],
]));
