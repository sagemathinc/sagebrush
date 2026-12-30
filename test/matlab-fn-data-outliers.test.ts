import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/data_outliers.py: filloutliers, movmad, lscov, isoutlier's 'grubbs' and 'gesd' and sample points, and detrend's pieces.
// On data made here, with values worked out by hand.  (The kernels against their definitions: test/packs/resistant_base_stats.py.)
const CLI = __dirname + "/../src/cli.js";

/** the lines a program prints, the empty ones left out */
function lines(program: string): string[] {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: program, encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.split("\n").map((l) => l.trim()).filter((l) => l);
}

test("isoutlier, rmoutliers: Grubbs' and the generalized ESD test, and windows over sample points", () => {
  assert.deepEqual(lines(`
x = [3 5 4 6 90 5 4 5 3 6];
disp(find(isoutlier(x, 'grubbs'))), disp(find(isoutlier(x, 'gesd'))), disp(mat2str(rmoutliers(x, 'gesd')))
% (at level 0 nothing is significant; two large values, of which one may be taken; NaN isn't an outlier)
disp(any(isoutlier(x, 'grubbs', 'ThresholdFactor', 0)))
y = [x 95 NaN]; disp(mat2str(find(isoutlier(y, 'gesd', 'MaxNumOutliers', 2)))), disp(nnz(isoutlier(y, 'gesd', 'MaxNumOutliers', 1)) <= 1)
disp(mat2str(find(isoutlier([x' 2*x'], 'gesd'))'))
% (the window holds 6 and 90, whose median 48 is 42 from each; then all but the first and last two values)
disp(any(isoutlier(x, 'movmedian', 4, 'SamplePoints', 0:2:18))), disp(find(isoutlier(x, 'movmedian', 10, 'SamplePoints', 0:2:18)))
disp(find(isoutlier(x, 'movmedian', hours(10), 'SamplePoints', hours(0:2:18))))
`), ["5", "5", "[3 5 4 6 5 4 5 3 6]", "0", "[5 11]", "1", "[5 15]", "0", "5", "5"]);
});

test("isoutlier: a long window finds with the kernel what a short program finds", () => {
  assert.deepEqual(lines(`
rng(4); x = randn(1, 600); x([50 300 555]) = [9 -8 7];
[TF, L, U, C] = isoutlier(x, 'movmedian', 101); c = -1/(sqrt(2)*erfcinv(3/2)); w = 0;
for i = 1:600
  v = x(max(i - 50, 1):min(i + 50, 600)); m = median(v); d = 3*c*median(abs(v - m));
  w = max([w abs(C(i) - m) abs(L(i) - (m - d)) abs(U(i) - (m + d))]);
end
disp(w < 1e-13), disp(isequal(TF, x < L | x > U)), disp(all(TF([50 300 555])))
`), ["1", "1", "1"]);
});

test("filloutliers: every way to fill, each output, given places, dimensions and classes", () => {
  assert.deepEqual(lines(`
x = [3 5 4 6 90 5 4 5 3 6]; k = @(b) disp(mat2str(b(5), 6));
[B, TF, L, U, C] = filloutliers(x, 'linear'); k(B), disp(isequal(B([1:4 6:10]), x([1:4 6:10]))), disp(find(TF)), disp(C)
% (the median 5, and 1 from it: 5 +- 3*1.4826)
disp(mat2str([L U], 6)), k(filloutliers(x, 'clip')), k(filloutliers(x, 'center')), k(filloutliers(x, -1)), k(filloutliers(x, NaN))
k(filloutliers(x, 'previous', 'grubbs')), k(filloutliers(x, 'next', 'gesd', 'MaxNumOutliers', 1)), k(filloutliers(x, 'nearest', 'mean', 'ThresholdFactor', 2))
k(filloutliers(x, 'linear', 'SamplePoints', [1 2 3 4 5 8 9 10 11 12])), k(filloutliers(x, 'nearest', 'SamplePoints', [1 2 3 4 5 8 9 10 11 12]))
% (curves through points of a line, and beyond the ends)
z = 2*(1:9); z([1 5]) = [70 -80]; w = false(1, 9); w([1 5]) = true;
for m = ["linear" "spline" "pchip" "makima"], disp(max(abs(filloutliers(z, m, 'OutlierLocations', w) - 2*(1:9))) < 1e-13), end
M = [x; 2*x]; disp(isequal(filloutliers(M, 0, 'median', 2), M .* (M < 80))), disp(isequal(filloutliers(M', 0), (M .* (M < 80))'))
disp(class(filloutliers(single(x), 'spline'))), disp(mat2str(size(filloutliers(zeros(0, 3), 'linear'))))
`), ["5.5", "1", "5", "5", "[0.552193 9.44781]", "9.44781", "5", "-1", "NaN", "6", "5", "5", "5.75", "6",
    "1", "1", "1", "1", "1", "1", "single", "[0 3]"]);
});

test("movmad: windows, ends, NaN, dimensions and sample points", () => {
  assert.deepEqual(lines(`
s = @(a) disp(mat2str(a)); x = [1 2 4 8 16 3];
s(movmad(x, 3)), s(movmad(x, [2 0])), s(movmad(x, 4, 'Endpoints', 'discard')), s(movmad(x, 3, 'Endpoints', 'fill')), s(movmad(x, 3, 'Endpoints', 4))
s(movmad([1 NaN 4 8], 3)), s(movmad([1 NaN 4 8], 3, 'omitnan')), s(movmad([1 2 4 8; 1 3 9 27], 3, 2)), s(movmad([1 2 4 8]', 2, 'SamplePoints', [0 1 5 6])')
s(movmad([1 2 4 8], hours(2), 'SamplePoints', hours([0 1 5 6]))), s(movmad(int8([1 2 4]), 3)), s(movmad(x, 1e300) == median(abs(x - 3.5)))
s(class(movmad(single(x), 3))), s(size(movmad(zeros(0, 2), 3)))
`), ["[0.5 1 2 4 5 6.5]", "[0 0.5 1 2 4 5]", "[1.5 3 2.5]", "[NaN 1 2 4 5 NaN]", "[1 1 2 4 5 1]", "[NaN NaN NaN 2]", "[0 1.5 2 2]",
    "[0.5 1 2 2;1 2 6 9]", "[0 0.5 0 2]", "[0 0.5 0 2]", "[0.5 1 1]", "[true true true true true true]", "'single'", "[0 2]"]);
});

test("detrend: pieces that meet or not, NaN left out, sample points and complex data", () => {
  assert.deepEqual(lines(`
z = @(a) disp(max(abs(a(:))) < 1e-13);
z(detrend([0 1 2 3 2 1 0], 1, 4)), z(detrend([0 1 2 3 2 1 0]', 1, logical([0 0 0 1 0 0 0]))), z(detrend([1 2 3 10 20 30], 1, 3.5, 'Continuous', false))
z(detrend([1 2 3 10 20 30], 1, 3.5)), z(detrend([0 1 9 16], 2, 'SamplePoints', [0 1 3 4])), z(detrend([0 1 5 9], 1, 'SamplePoints', hours([0 1 5 9])))
% (the line through (1, 1), (3, 3), (4, 6) has slope 11/7: rests 2/7, -6/7, 4/7)
d = detrend([1 NaN 3 6], 'omitnan'); z(d([1 3 4])*7 - [2 -6 4]), disp(mat2str(isnan(d))), disp(all(isnan(detrend([1 NaN 3 6], 1, 2))))
z(detrend([1+1i 2+3i 3+5i 4+3i 5+1i], 1, 3))
% (columns by themselves; a breakpoint before the first point or after the last does nothing)
A = [1 5; 2 3; 4 4; 9 1]; z(detrend(A, 1, [0 9]) - detrend(A)), z(detrend(A, 1, 2.5) - [detrend(A(:, 1), 1, 2.5) detrend(A(:, 2), 1, 2.5)])
`), ["1", "1", "1", "0", "1", "1", "1", "[false true false false]", "1", "1", "1", "1"]);
});

test("lscov: weights and covariances, each output, and dependent columns", () => {
  assert.deepEqual(lines(`
z = @(a) disp(max(abs(a(:))) < 1e-12);
% (a line through (0, 1), (1, 3), (2, 2), (3, 5): 1.1 + 1.1 t, rests -0.1, 0.8, -1.3, 0.6 with squares 2.7 in all, over 4 - 2)
A = [1 0; 1 1; 1 2; 1 3]; b = [1; 3; 2; 5];
[x, s, m, S] = lscov(A, b); z(x - [1.1; 1.1]), z(m - 1.35), z(S - 1.35*[0.7 -0.3; -0.3 0.2]), z(s - sqrt(diag(S)))
% (a weight of 2 is the row twice, one of 0 no row; a diagonal covariance is the weights' reciprocals)
z(lscov(A, b, [2; 1; 0; 1]) - lscov(A([1 1 2 4], :), b([1 1 2 4]))), z(lscov(A, [b 2*b], diag([1 2 4 1])) - lscov(A, b, 1./[1; 2; 4; 1])*[1 2])
C = [2 1 0 0; 1 2 0 0; 0 0 1 0; 0 0 0 1]; z(lscov(A, b, C) - (A'*(C\\A))\\(A'*(C\\b))), z(lscov(A, b, C, 'orth') - lscov(A, b, C))
% (a singular covariance: the first two errors are the same, so b(1) - b(2) is exact)
x = lscov([1 0; 0 1; 1 1], [1; 3; 5], [1 1 0; 1 1 0; 0 0 1]); z(x(1) - x(2) + 2)
z(lscov([1 1; 0 1], [2; 1]) - 1)
[x, s] = lscov([1 2; 2 4; 3 6], [1; 2; 4]); disp(lastwarn), z(x - [0; 34/56]), disp(s(1))
disp(class(lscov(single(A), b)))
`).filter((l) => !l.startsWith("Warning")), ["1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "A is rank deficient to within machine precision.", "1", "0", "single"]);
});

test("outliers, movmad, detrend, lscov: what they refuse, in words", () => {
  const want: [string, RegExp][] = [
    ["[TF, L] = isoutlier(1:9, 'grubbs')", /thresholds and the center of the 'grubbs' method are not supported/],
    ["filloutliers(1:9, 'clip', 'gesd')", /thresholds and the center of the 'gesd' method are not supported/],
    ["filloutliers(1:9, 'center', 'quartiles')", /center value C of the 'quartiles' method is not supported/],
    ["isoutlier(1:9, 'gesd', 'ThresholdFactor', 2)", /between 0 and 1/],
    ["isoutlier(1:9, 'mean', 'MaxNumOutliers', 2)", /only for the 'gesd' method/],
    ["isoutlier([1 NaN 3], 'movmean', 3, 'SamplePoints', [1 2 4])", /data with NaN is not supported/],
    ["filloutliers(1:9)", /Not enough input arguments/],
    ["filloutliers(1:9, 'cubic')", /the fill method must be/],
    ["filloutliers(1:3, 'clip', 'OutlierLocations', logical([0 1 0]))", /no thresholds and no center/],
    ["filloutliers(1:3, 0, 'mean', 'OutlierLocations', logical([0 1 0]))", /not used with a detection method/],
    ["filloutliers(int8(1:3), 0)", /double or single/],
    ["movmad([1 2 3], 0)", /positive scalar/],
    ["movmad([1 2 3], 2.5)", /whole numbers/],
    ["movmad([1 2 3], 2, 'SamplePoints', [1 2 2])", /sorted vector of unique values/],
    ["movmad([1 2 3], 2, 'SamplePoints', [1 2 4], 'Endpoints', 'fill')", /must be 'shrink'/],
    ["movmad([1 2i], 2)", /complex/],
    ["detrend(1:4, 1, 2, 'Pieces', 3)", /the options are/],
    ["detrend(1:4, 1, logical([0 1]))", /as many as the sample points/],
    ["lscov([1; 1], [1; 2], [1 1; 1 1])", /no solution/],
    ["lscov([1; 1], [1; 2], [1 2; 2 1])", /positive semidefinite/],
    ["lscov([1; 1], [1; 2], [1; -1])", /nonnegative/],
    ["lscov([1; 1], [1; 2; 3])", /same number of rows/],
    ["[x, s, m, S] = lscov([1; 1], [1 2; 2 3])", /one right-hand side/],
    ["lscov([1; NaN], [1; 2])", /finite/],
  ];
  const got = lines(want.map(([s]) => `try, ${s}; disp('|'), catch e, disp(['|' e.message]), end`).join("\n")).map((l) => l.slice(1));
  assert.equal(got.length, want.length);
  want.forEach(([s, message], k) => assert.match(got[k], message, s));
});
