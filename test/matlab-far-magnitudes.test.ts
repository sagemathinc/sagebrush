import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Statistics, interpolation and matrix functions of data far from 1, whose squares, sums or quotients leave the range of a
// double (or a single) on the way to a result that is an ordinary number.
const cli = join(__dirname, "..", "src", "cli.js");

/** rows of statements and a condition that is true after them */
function checks(rows: [string, string][]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-far-"));
  try {
    writeFileSync(join(dir, "main.m"), "near = @(A, B, t) isequal(size(A), size(B)) && all(all((A == B) | abs(A - B) <= t * max(abs(B(:)))));\n" + rows.map(([s, c], i) =>
      `try, ${s}\nr = ${c}; catch e, r = false; disp(e.message), end, if ~isequal(r, true), disp('row ${i}: ${(s + c).replace(/'/g, "''")}'), end`).join("\n") + "\n");
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, "", ""]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("normalize and zscore don't change with the data's unit", () => {
  const rows: [string, string][] = [];
  for (const c of ["2^600", "2^-600", "2^1020", "2^-1000"])
    for (const f of ["normalize(A)", "normalize(A, 2)", "normalize(A, 'norm')", "normalize(A, 'norm', 3)", "normalize(A, 'scale')", "normalize(A, 'zscore', 'robust')", "zscore(A)", "zscore(A, 1, 2)", "zscore(A, 0, 'all')"])
      rows.push([`A = [1 2 7;3 -1 4;8 5 5]; w = ${f}; A = A * ${c}; g = ${f};`, "near(g, w, 1e-14)"]);
  checks([...rows,
    ["", "isequal(normalize([1e200 2e200 3e200]), [-1 0 1])"],
    ["", "near(normalize([-1.7e308 1.7e308 1.7e308 1.7e308]), [-1.5 .5 .5 .5], 1e-14)"],
    ["", "near(normalize(single([1e30 2e30 3e30])), single([-1 0 1]), 1e-6)"],
    ["", "near(normalize(single([3e30 4e30]), 'norm'), single([.6 .8]), 1e-6)"],
    ["[z, m, s] = zscore([1e200 2e200 3e200]);", "isequal(z, [-1 0 1]) && near(m, 2e200, 1e-14) && near(s, 1e200, 1e-14)"],
    ["[n, c, s] = normalize([1e200 2e200 3e200]);", "isequal(n, [-1 0 1]) && near(c, 2e200, 1e-14) && near(s, 1e200, 1e-14)"],
    // (a column of ordinary numbers beside a far one)
    ["", "near(normalize([1e200 1;3e200 2]), [-1 -1;1 1] / sqrt(2), 1e-14)"],
    ["", "all(isnan(normalize([1 Inf 3])))"],
  ]);
});

test("corrcoef and movstd don't change with the data's unit", () => {
  checks([
    ["w = corrcoef([1 2 3], [1 2 3.5]);", "near(corrcoef([1e160 2e160 3e160], [1 2 3.5]), w, 1e-14)"],
    ["w = corrcoef([1 2 3], [1 2 3.5]);", "near(corrcoef([1e-170 2e-170 3e-170], [1e300 2e300 3.5e300]), w, 1e-14)"],
    ["A = [1 2;3 4;5 9];", "near(corrcoef(A * 1e200), corrcoef(A), 1e-14)"],
    ["R = corrcoef([1 1e200;2 3e200;4 Inf]);", "R(1, 1) == 1 && all(isnan(R([2 3 4])))"],
    ["A = [1 3 5 2 9];", "near(movstd(A * 2^600, 3), movstd(A, 3) * 2^600, 1e-14) && near(movstd(A * 2^-600, 3), movstd(A, 3) * 2^-600, 1e-14)"],
    // (small values beside large ones keep their own windows' results)
    ["s = movstd([1e200 3e200 1 2 3 4 5], 3);", "isequal(s(4:6), [1 1 1]) && near(s(1), sqrt(2) * 1e200, 1e-14)"],
    ["s = movstd([1e200 3e200 5e200], 3, 'Endpoints', 'fill');", "isequal(isnan(s), [true false true]) && near(s(2), 2e200, 1e-14)"],
  ]);
});

test("interpolation with points or values far from 1", () => {
  const rows: [string, string][] = [];
  for (const c of ["2^600", "2^-600", "2^1020"]) {
    for (const m of ["linear", "pchip", "spline", "makima", "cubic"])
      rows.push([`x = [0 1 2 3]; y = [0 1 4 3]; q = [.5 1 1.5 2.75];`, `near(interp1(x * ${c}, y, q * ${c}, '${m}'), interp1(x, y, q, '${m}'), 1e-14)`]);
    for (const f of ["spline", "pchip", "makima"])
      rows.push([`x = [0 1 2.5 3]; y = [0 1 4 3]; q = [.5 1 1.5 2.75 3.5];`, `near(${f}(x * ${c}, y, q * ${c}), ${f}(x, y, q), 1e-14)`]);
  }
  checks([...rows,
    ["", "isequal(interp1([1 2 3], [1e308 -1e308 0], [1.5 1 2 1.25 2.5]), [0 1e308 -1e308 5e307 -5e307])"],
    ["", "isequal(interp1([-1e308 1e308], [0 4], [-5e307 0 1e308]), [1 2 4])"],
    ["", "near(interp1([-1e308 1e308], [-1e308 1e308], [-5e307 0 1e308]), [-5e307 0 1e308], 1e-15)"],
    ["", "isnan(interp1([1 2], [-Inf 3], 1.5))"],
    ["", "near(spline([1 2 4] * 1e300, [0 1 4], 3e300), 7 / 3, 1e-14)"],
    // (end slopes are in the unit of the points)
    ["", "near(spline([0 1 2] * 2^300, [1 0 1 4 4] .* [2^-300 1 1 1 2^-300], 1.5 * 2^300), spline([0 1 2], [1 0 1 4 4], 1.5), 1e-14)"],
    // (the two parts of complex values apart: 1e-15 is no rounding of 1)
    ["", "near(imag(spline(0:2, [0 1 2 + 1e-15i], .5)), -1.25e-16, 1e-14)"],
    ["m = ''; try, polyint([1 2], [3 4]); catch e, m = e.message; end", "contains(m, 'must be a scalar')"],
  ]);
});

test("normest, rref and linprog", () => {
  checks([
    ["[a, k] = normest(zeros(0, 3));", "a == 0 && k == 0 && normest(zeros(3, 0)) == 0 && normest(sparse(0, 3)) == 0"],
    // (the start vector of ones belongs to the smaller singular value)
    ["", "near(normest([1 -.999;-.999 1]), 1.999, 1e-6)"],
    ["", "near(normest(sparse([1 -.999;-.999 1])), 1.999, 1e-6)"],
    ["", "near(normest([1 -1 0 0;0 0 3 -3] * 1e200), 3 * sqrt(2) * 1e200, 1e-6)"],
    ["", "near(normest([0 1 -1;0 0 0;0 0 0]), sqrt(2), 1e-6)"],
    ["[n, k] = normest(zeros(3));", "n == 0"],
    ["[n, k] = normest(magic(4));", "near(n, 34, 1e-12) && k >= 1"],
    ["", "isequal(rref([1e300 0;0 1e-310], 0), eye(2))"],
    ["", "isequal(rref([1 2;3 4] * 1e300), eye(2)) && isequal(rref([1 2;2 4] * 1e-310), [1 2;0 0])"],
    // (one row's right side of 1e12 left 4e-5 in the others)
    ["x = linprog([5 0 3], [4 -5 2], 999999999995, [-4 4 -3], -4, [3 -3 -Inf], [Inf Inf Inf], optimset('Display', 'off'));", "near(x, [3; -3; -20 / 3], 1e-12)"],
  ]);
});

test("values, points and entries of very different sizes keep the small ones", () => {
  checks([
    ["", "isequal(rref([1e308 1e308;1e-310 1e308]), eye(2))"],
    ["", "isequal(rref([1e308 1e308 0;1e308 -1e308 1e-310], 0), [1 0 0;0 1 0])"],
    ["[R, p] = rref([1e200 1e-200;1e200 2e-200], 0);", "isequal(R, eye(2)) && isequal(p, [1 2])"],
    ["", "near(rref([1e308 1e308 0;1i*1e308 -1e308 1e-310], 0), [1 0 0;0 1 0], 1e-15)"],
    ["", "isequal(rref([1e308 1e308;1e308 1e308;1e-310 1e-310]), [1 1;0 0;0 0])"],
    ["", "abs(normest([0 0 1 -2 1 0]) - sqrt(6)) < 1e-5 && abs(normest(sparse([0 0 1 -2 1 0])) - sqrt(6)) < 1e-5"],
    ["", "abs(normest([10 -10 -10 10;1 -1 1 -1]) - 20) < 1e-4 && abs(normest(1e250 * [10 -10 -10 10;1 -1 1 -1]) / 1e250 - 20) < 1e-4"],
    ["E = expm([710 1e4;1e-4 710]);", "abs(E(2, 1) / 2.625393315787248e304 - 1) < 1e-12 && all(isinf(E([1 3 4])))"],
    ["E = expm([0 1e200 1e-200;1e-200 0 0;0 0 600]);", "abs(E(1, 3) / 6.288384635951666e57 - 1) < 1e-12 && abs(E(1, 1) - cosh(1)) < 1e-12 && E(3, 1) == 0"],
    ["A = [1i 1e200;1e-200 2]; w = expm([1i 1;1 2]); E = expm(A);", "near(E .* [1 1e-200;1e200 1], w, 1e-13)"],
    ["", "isequal(funm([1000 0;0 1i], @cosh), [Inf 0;0 cos(1)]) && funm(1000, @cosh) == Inf && funm(-1000, @sinh) == -Inf"],
  ]);
});

test("statistics of equal values, and of small deviations beside large ones", () => {
  checks([
    ["", "isequal(zscore(1e200 * ones(1, 6)), zeros(1, 6)) && isequal(zscore([.1 .1 .1]), zeros(1, 3))"],
    ["", "isequaln(corrcoef(1e-200 * ones(1, 7), 1:7), [1 NaN;NaN 1])"],
    ["[z, m, s] = zscore([1e140 -1e140 1e-200]);", "abs(m / 3.333333333333334e-201 - 1) < 1e-14 && near(z, [1 -1 0], 1e-14) && near(s, 1e140, 1e-14)"],
    ["x = [1e-200 2e-200 3e-200] + 1i; [z, m, s] = zscore(x); R = corrcoef(x, [1 2 3]);", "near(z, [-1 0 1], 1e-14) && near(R, ones(2), 1e-14) && near(s, 1e-200, 1e-14) && near(m, 2e-200 + 1i, 1e-15)"],
    ["", "near(normalize([1e-200 2e-200 3e-200] + 1i), [-1 0 1], 1e-14)"],
    ["", "near(normalize([-1.5e308 1.5e308]), [-1 1] / sqrt(2), 1e-15) && near(normalize([-1.5e308 1.5e308], 'norm'), [-1 1] / sqrt(2), 1e-15)"],
    ["", "near(normalize(single([-3e38 3e38])), single([-1 1] / sqrt(2)), 1e-6)"],
    ["", "near(normalize([-1.7e308 1.7e308 1.7e308 1.7e308] + 1i), [-1.5 .5 .5 .5], 1e-14)"],
    ["[n, c, s] = normalize([-1e308 1e308 1.5e308]);", "near(c, 5e307, 1e-14) && near(s, 1.3228756555322954e308, 1e-14)"],
    ["", "near(movstd([1e200 3e200 5e200], 3, 'Endpoints', 0), [1.5275252316519467e200 2e200 2.516611478423583e200], 1e-14)"],
    ["s = movstd([1e-200 3e-200 5e-200 1], 3);", "near(s(1:2), [sqrt(2) 2] * 1e-200, 1e-14) && near(s(3:4), [1 / sqrt(3), 1 / sqrt(2)], 1e-14)"],
    ["", "near(movstd([1e-200 3e-200 5e-200] + 1i, 3), [sqrt(2) 2 sqrt(2)] * 1e-200, 1e-14)"],
    ["", "isequal(del2([-1e308 1e308 -1e308], 2), [-2.5e307 -2.5e307 -2.5e307])"],
  ]);
});

test("cubic interpolation whose slopes or their products leave the range", () => {
  checks([
    ["y = [0 1 1]; x = [0 1 1e200];", "near([pchip(x, y, .5) makima(x, y, .5)], [.625 .615625], 1e-15) && near([interp1(x, y, .5, 'pchip') interp1(x, y, .5, 'makima')], [.625 .615625], 1e-15)"],
    ["", "near(spline([0 1 2 1e110], [0 1 4 9], .5), .25, 1e-14)"],
    ["", "isequal(spline([0 1 2] * 1e300, [0 1 4], [-Inf Inf]), [Inf Inf]) && near(pchip([0 1 3] * 1e300, [0 1 1], [5e299 Inf]), [2/3 1], 1e-14) && pchip([0 1 3] * 1e300, [0 1 1], -Inf) == Inf"],
    // (a step between two far longer ones)
    ["", "near([spline([-1e200 0 1 1e200], [0 0 1 4], .5) spline([-1e20 0 1 1e20], [0 0 1 4], .5)], [.5 .5], 1e-14)"],
    ["", "near(interp1([-1e106 -1e24 0], [1e186 0 1e257], -5e23, 'spline'), 5e256, 1e-12)"],
    ["", "near([spline([0 1e300], [0 1.6e308], 5e299) pchip([0 1e300], [0 1.6e308], 5e299)], [8e307 8e307], 1e-15)"],
    ["", "near(interp1([0 1 1e200], [0 1e120 1e120], .5, 'spline'), 5e119, 1e-14)"],
    ["a = []; for m = {'spline', 'pchip', 'makima'}, a = [a interp1([0 1e300 2e300], [0 1 4], -1e-30, m{1}, 42)]; end", "isequal(a, [42 42 42])"],
    ["", "near(spline([0 1e300 2e300], [0 0 1 4 4e-300], 1.5e300), 2.25, 1e-14)"],
    ["", "near(interp1([0 1e-300 2e-300], [0 1 4], [1.5e-300 1e100], 'spline', 42), [2.25 42], 1e-14)"],
    ["", "near(spline([0 1 2], [0 1 4], [1e150 -1e150]), [1e300 1e300], 1e-13)"],
    ["", "near(spline([0 1 2] * 1e300, [0 1 4;0 1i 4i], [5e299 3e300]), [.25 9;.25i 9i], 1e-13)"],
    ["", "interp1(single([-3e38 3e38]), single([0 4]), single(0)) == 2 && interp1(single([0 1]), single([-3e38 3e38]), single(.5)) == 0"],
    // (each part by itself: the middle of -3e38 and 3e38 is 0, and an end beyond single's range is Inf beside the other part)
    ["f = @(x, a, q) interp1(x, single(complex(a, [1 2])), q, 'linear', 'extrap');", "isequal(f([0 2], [-3e38 3e38], 1), single(1.5i)) && isequal(f([0 2], [-3e38 3e38], 4), complex(Inf, 3))"],
    ["", "isequal(f([0 1e-10], [0 3e38], 5e-11), complex(single(3e38) / 2, 1.5))"],
    ["", "isequal([interp1([-1e308 0], [0 1], 1e308, 'linear', 'extrap') interp1([-1e308 -5e307 1e308], [0 1 4], 0, 'linear')], [2 2])"],
  ]);
});

test("linprog's point satisfies equations that repeat others", () => {
  checks([
    ["[x, f, flag, out] = linprog([5 0 3], [4 -5 2], 999999999995, [-4 4 -3;-4 4 -3], [-4;-4], [3 -3 -Inf], [Inf Inf Inf], optimset('Display', 'off'));", "near(x, [3;-3;-20/3], 1e-14) && flag == 1 && out.constrviolation < 1e-14"],
  ]);
});

test("movstd of far magnitudes over windows of sample points", () => {
  checks([
    // (3 wide about 1, 2, 3, 10 and 11: the values 1 2, 1 2 5, 2 5, 1 2 and 1 2)
    ["", "near(movstd([1e200 2e200 5e200 1 2], 3, 'SamplePoints', [1 2 3 10 11]), [sqrt(1/2)*1e200 sqrt(13/3)*1e200 sqrt(9/2)*1e200 sqrt(1/2) sqrt(1/2)], 1e-14)"],
  ]);
});
