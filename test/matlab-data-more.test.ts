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
    return `try, ${pre} x = ${ex}; if iscell(x), x = [x{:}]; end, if isstring(x), x = char(join(x, '|')); end, fprintf('@%s %s\\n', class(x), mat2str(x, 6)); catch e, fprintf('@! %s\\n', e.message); end`;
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
  ["fliplr(\"abc\")", "char 'abc'"],
]));

test("makima: the page's formula, by hand, and the same in interp1 and fillmissing", () => values([
  // (slopes 0 1 0 0 between, -2 -1 before and 0 0 after: derivatives -0.375 0.5 0 0 0 at the points)
  ["makima(1:5, [0 0 1 1 1], [1.5 2.5 3.5])", "double [-0.109375 0.5625 1]"],
  ["interp1(1:5, [0 0 1 1 1], [1.5 2.5 6], 'makima')", "double [-0.109375 0.5625 1]"],
  ["pp = makima(1:5, [0 0 1 1 1]); :: ppval(pp, 2.5)", "double 0.5625"],
  // (no overshoot beside a flat region)
  ["makima(-3:3, [-1 -1 -1 0 1 1 1], -3:0.5:3)", "double [-1 -1 -1 -1 -1 -0.625 0 0.625 1 1 1 1 1]"],
  ["makima([1 2 3 4], [1 2 3 4; 4 3 1 0], [1.5 2.5])", "double [1.5 2.5;3.625 2]"],
  ["makima([1 2], [3 5], 1.5)", "double 4"],
  ["round(fillmissing([0 0 NaN 4 5], 'makima') - [0 0 makima([1 2 4 5], [0 0 4 5], 3) 4 5], 12)", "double [0 0 0 0 0]"],
]));

test("vecnorm: the page's examples, and no overflow or underflow", () => values([
  ["vecnorm([2 2 2])", "double 3.4641"],
  ["vecnorm([2 2 2], 1)", "double 6"],
  ["vecnorm([2 0 1; -1 1 0; -3 3 0])", "double [3.74166 3.16228 1]"],
  ["vecnorm([1e200 1e200; 1e-200 0], 2, 2)", "double [1.41421e+200;1e-200]"],
  ["vecnorm([3 -4], 2, 3)", "double [3 4]"],
  ["vecnorm([1 NaN 2; Inf 1 3], Inf)", "double [Inf NaN 3]"],
  ["vecnorm([1e200; 1e200], 3) / 1e200", "double 1.25992"],
  ["vecnorm([1 2], 0)", "! vecnorm: p must be a positive real scalar or Inf."],
]));

test("dec2base", () => values([
  ["dec2base(23, 12)", "char '1B'"],
  ["dec2base(23, 12, 6)", "char '00001B'"],
  ["dec2base([1023 122 14], 8)", "char ['1777';'0172';'0016']"],
  ["dec2base(10.5, 8)", "! dec2base: D must be an array of nonnegative integers, each at most flintmax."],
]));

test("residue: the page's examples, a triple pole, a conjugate pair of double poles, and the way back", () => values([
  ["[r, p, k] = residue([-4 8], [1 6 8]); :: [r p]", "double [-12 -4;8 -2]"],
  ["[b, a] = residue([-12; 8], [-4; -2], []); :: {b, a}", "double [-4 8 1 6 8]"],
  ["[r, p, k] = residue([2 1 0 0], [1 0 1 1]); :: round([r p [k; 0; 0]], 4)",
    "double [0.5354+1.039i 0.3412+1.1615i 2+0i;0.5354-1.039i 0.3412-1.1615i 0+0i;-0.0708+0i -0.6823+0i 0+0i]"],
  ["[r, p, k] = residue([2 0 0 1 0], [1 0 1]); :: {r.', p.', k}", "double [0.5-1i 0.5+1i 0+1i 0-1i 2+0i 0+0i -2+0i]"],
  // (s^2 + 2s + 3 = (s + 1)^2 + 2)
  ["[r, p, k] = residue([1 2 3], [1 3 3 1]); :: round([r p], 6)", "double [1 -1;0 -1;2 -1]"],
  ["[r, p, k] = residue([1 0], [1 0 2 0 1]); [b, a] = residue(r, p, k); :: round([b a], 6) + 0", "double [0 0 1 0 1 0 2 0 1]"],
  ["residue(1, 0)", "! residue: a must have a nonzero coefficient."],
]));

test("validatestring: the page's matches and errors", () => values([
  ["validatestring(\"WON\", [\"wind\" \"wonder\" \"when\"])", "char 'wonder'"],
  ["validatestring(\"rig\", [\"righteously\" \"right\" \"righteous\"])", "char 'right'"],
  ["validatestring('r', {'square', 'Rectangle'})", "char 'Rectangle'"],
  ["validatestring(\"show\", [\"showcase\" \"show up\" \"showtimes\"])",
    "! Expected input to match one of these values:\n\n'showcase', 'show up', 'showtimes'\n\nThe input, show, matched more than one valid value."],
  ["validatestring('mi', {'cm', 'm', 'in'}, 'findArea', 'units', 4)",
    "! Expected input number 4, units, to match one of these values:\n\n'cm', 'm', 'in'\n\nThe input, 'mi', did not match any of the valid values."],
]));

test("isoutlier: the page's examples, each method's limits, NaN left out", () => values([
  ["find(isoutlier([57 59 60 100 59 58 57 58 300 61 62 60 62 58 57]))", "double [4 9]"],
  ["find(isoutlier([57 59 60 100 59 58 57 58 300 61 62 60 62 58 57], \"mean\"))", "double 9"],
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

test("rmoutliers: the page's examples", () => values([
  ["rmoutliers([57 59 60 100 59 58 57 58 300 61 62 60 62 58 57])", "double [57 59 60 59 58 57 58 61 62 60 62 58 57]"],
  ["[B, R, T] = rmoutliers([2 290 1 2; 1 0 323 1; 0 2 3 2; 1 1 2 3]); :: {B(:)', R', find(T)'}", "double [0 1 2 1 3 2 2 3 1 1 0 0 5 10]"],
  ["rmoutliers([1 1 1; 1 100 1; 1 100 1; 1 1 100; 1 1 1])", "double [1 1 1;1 1 1]"],
  ["rmoutliers([1 1 1; 1 100 1; 1 100 1; 1 1 100; 1 1 1], 2)", "double [1;1;1;1;1]"],
  ["rmoutliers([1 2 3; 4 5 6], 'OutlierLocations', logical([0 1 0; 1 1 0]), 'MinNumOutliers', 2)", "double [1 2 3]"],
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
