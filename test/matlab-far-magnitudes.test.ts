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
