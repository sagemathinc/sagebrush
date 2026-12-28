import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Matrix functions, transforms and quadrature at the ends of the double range and at coincident values: a result that
// is finite without scaling is kept, and eig, svd, rank and pinv lose what LAPACK's own scaling loses.
const cli = join(__dirname, "..", "src", "cli.js");

/** a script's output and warnings */
function run(lines: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-edges-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.join("\n") + SECOND);
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** a script of one check a line; the checks that were not true, and the script's errors */
function checks(lines: string[]) {
  assert.equal(run(lines.map((l) =>
    `try, r = ${l}; catch e, r = false; disp(e.message), end, if ~isequal(r, true), disp('${l.replace(/'/g, "''")}'), end`)).stdout, "");
}

// (the k-th output of a call; the second column; a function 1/h on the open interval (a, a + h), whose integral is 1)
const SECOND = "\nfunction r = out(k, n, f)\nc = cell(1, n); [c{:}] = f(); r = c{k};\nend\nfunction r = col(k, X)\nr = X(:, k);\nend\n" +
  "function r = near(a, b, t)\nr = isequal(size(a), size(b)) && all(abs(a(:) - b(:)) <= t);\nend\n" +
  "function f = pulse(a, h)\nf = @(x) ((x > a) & (x < a + h))./h;\nend\n";

test("mldivide and inv: a finite solution is kept, one spoiled by overflow is computed again, scaled, by itself", () => {
  checks([
    "isequal([0 2^1023; 2^-1052 0]\\[2^1023; 2^-1052], [1; 1])",
    "isequal(col(2, [1 1; 1 -1]\\[2^1023 2^-1060; 0 0]), 2^-1061*[1; 1])",
    "isequal(2^1023*[1 1; 0 1]\\[2^1023; -2^1023], [2; -1])",
    "isequal(2^1023*[1 1; 0 1]\\[2^1023 2^-1040; -2^1023 0], [2 0; -1 0])",
    "isequal(2^1023*[1 1; 1 -1]\\[2^1023 2^-1030; 0 0], [.5 0; .5 0])",
    "near(inv(2^1023*[1 1; 1 -1])*2^1023, [.5 .5; .5 -.5], 1e-15)",
  ]);
});

test("det: overflow in the elimination, and complex pivots whose square underflows", () => {
  checks([
    "det([2^1023 2^1023 0; 2^1023 -2^1023 0; 0 0 2^-1040]) == -2^1007",
    "det(diag([complex(2^-1030, 2^-1030) complex(2^1023, 2^1023)])) == 0.015625i",
    "det(diag([complex(2^1023, 2^1023) complex(2^-1030, 2^-1030)])) == 0.015625i",
  ]);
});

test("eig, svd, rank and pinv: scaled as LAPACK scales, past 2^459 (a symmetric eig 2^485)", () => {
  // (LAPACK 3, through NumPy, gives these 0s and these values)
  checks([
    "isequal(eig(diag([2^900 2^-700])), [0; 2^900]) && eigs(diag([2^900 2^-700]), 1, 'smallestreal') == 0",
    "isequal(eig(diag([2^470 2^-1070])), [2^-1070; 2^470]) && isequal(eig([2^450 0; 1 2^-1070]), [2^450; 2^-1070]) + isequal(eig([2^450 0; 1 2^-1070]), [2^-1070; 2^450]) == 1",
    "isequal(svd(diag([2^900 2^-700])), [2^900; 0]) && isequal(svd(diag([2^450 2^-1070])), [2^450; 2^-1070])",
    "rank(diag([2^900 2^-700]), 0) == 1 && isequal(pinv(diag([2^900 2^-700]), 0), diag([2^-900 0]))",
    "isequal(eig(2^-1023*eye(2), 2^-1024*eye(2)), [2; 2]) && eigs(2^-1023*eye(2), 2^-1024*eye(2), 1) == 2",
    "isequal(abs(out(1, 2, @() eig(2^-1023*eye(2), 2^-1024*eye(2)))), 2^512*eye(2))",
  ]);
});

test("norm with a small p, fft, filter and cubic interpolation at the ends of the range", () => {
  checks([
    "norm([1 1], 2^-10) == Inf",
    "isequal(col(2, fft([realmax 2^-1074; realmax 0])), 2^-1074*[1; 1])",
    "isequal(filter(2^128, 2^128, single([1 2])), single([1 2])) && isequal(filter(2^-150, 2^-150, single([1 2])), single([1 2]))",
    "interp1(0:3, 2^1022*ones(1, 4), .5, 'cubic') == 2^1022",
  ]);
});

test("interp1 at a sample point is the sample, beside a NaN too", () => {
  checks([
    "isequal(interp1(0:3, single([7 NaN 2 3]), [0 2]), single([7 2]))",
    "isequal(interp1(0:3, [7 NaN 2 3], [0 2 3], 'cubic'), [7 2 3]) && isequal(interp1(0:3, [7 NaN 2 3], [0 2 3], 'makima'), [7 2 3])",
  ]);
});

test("eigs: repeated eigenvalues with a sparse B, one just above another, and the nearest to a large shift", () => {
  checks([
    "near(eigs(diag([1:19 20 20]), speye(21), 2), [20; 20], 1e-12)",
    "near(diag(out(2, 3, @() eigs(diag([1:18 20-1e-8 20 20]), 2))), [20; 20], 1e-12) && out(3, 3, @() eigs(diag([1:18 20-1e-8 20 20]), 2)) == 0",
    "near(eigs(diag([1 1 1 4:30]), 2, 'smallestreal'), [1; 1], 1e-12) && near(eigs(diag([1 1 1 1 1 4:30]), 6, 'smallestreal'), [1; 1; 1; 1; 1; 4], 1e-12)",
    "eigs(diag([1 2 3]), 1, 1e17) == 3 && isequal(eigs(diag([1 2 3]), 2, -1e17), [1; 2])",
  ]);
});

test("expint beside its cut", () => {
  // (far from the axis' limit value: its distance times the derivative -e^-x/x)
  checks([
    "imag(expint(complex(-701, -0.0))) == pi && imag(expint(complex(-701, 0))) == -pi",
    "abs(imag(expint(complex(-701, 1e-200)))/3.93290808020948e101 - 1) < 1e-13 && abs(imag(expint(complex(-701, 1e-9)))/3.93290808020948e292 - 1) < 1e-13",
  ]);
});

test("condest and cond of singular matrices, find of a sparse zero, discretize's one string value", () => {
  checks([
    "condest(zeros(2)) == Inf && condest(0) == Inf && condest(sparse(3, 3)) == Inf && cond(sparse(2, 2)) == Inf",
    "out(1, 2, @() condest(zeros(2))) == Inf && isequal(out(2, 2, @() condest(zeros(2))), [.5; .5])",
    "out(1, 2, @() condest(diag([1i 0]))) == Inf && isequal(abs(out(2, 2, @() condest(diag([1i 0])))), [0; 1])",
    "isequal(size(out(1, 3, @() find(sparse(0)))), size(out(2, 3, @() find(sparse(0)))), size(out(3, 3, @() find(sparse(0)))), [0 0])",
    "isequal(discretize([0 1], [0 1], \"low\"), [\"low\" \"low\"]) && isequal(discretize([0 1], [0 1 2], \"IncludedEdge\", \"right\"), [1 1])",
  ]);
});

test("quadgk between waypoints that are close together", () => {
  checks([
    "near(quadgk(pulse(1, 2^-46), 0, 2, 'Waypoints', [1 1+2^-46]), 1, 1e-12) && near(quadgk(pulse(1, 2^-40), 0, 2, 'Waypoints', [1 1+2^-40]), 1, 1e-12)",
    "near(quadgk(pulse(0, 1e-18), -Inf, 1, 'Waypoints', [0 1e-18]), 1, 1e-12) && near(quadgk(pulse(0, 1e-18), 0, Inf, 'Waypoints', 1e-18), 1, 1e-12)",
    "near(quadgk(pulse(0, 1e-18), -Inf, Inf, 'Waypoints', [0 1e-18]), 1, 1e-12) && near(quadgk(pulse(0, 1e-18), Inf, -Inf, 'Waypoints', [0 1e-18]), -1, 1e-12)",
    "near(quadgk(@(x) exp(-x.^2), -1e100, 1e100, 'Waypoints', [-1 1]), sqrt(pi), 1e-9) && near(quadgk(@(x) exp(-x.^2), -Inf, Inf, 'Waypoints', [0 1e-9]), sqrt(pi), 1e-9)",
  ]);
});

test("quadgk and integral that are exactly 0: one finite waypoint on a line, and contours", () => {
  const r = run([
    "f = @(x) max(1-abs(x), 0); g = @(x) f(x).*f(x-2);",
    "[q, e] = quadgk(g, -Inf, Inf, 'Waypoints', 0); disp([q e integral(g, -Inf, Inf, 'Waypoints', 0) quadgk(g, Inf, -Inf, 'Waypoints', 0)])",
    "z = @(x) 0*x; disp([integral(z, 0, 1+1i, 'Waypoints', .5) quadgk(z, 1+1i, 0, 'Waypoints', [1 1i]) quadgk(z, 0, 1, 'Waypoints', [1 1i])])",
    "disp(integral(@(x) [0 0]*x, -Inf, Inf, 'Waypoints', 1, 'ArrayValued', true))",
  ]);
  assert.deepEqual(r.stdout.trim().split(/\s+/), Array(9).fill("0"));
  assert.doesNotMatch(r.stderr + r.stdout, /[Ww]arning/);
});

test("quadgk with waypoints 2^-46 apart, and of a function that is 0", () => {
  const r = run([
    // (the 63 doubles inside the pulse are each sampled and the integral is exact, so a bound of 0 is right; the bound asked
    // for before, above 0, came from our own earlier code)
    "h = 2^-46; [q, e] = quadgk(pulse(1, h), 0, 2, 'Waypoints', [1 1+h]); disp([abs(q - 1) <= e, abs(q - 1) < 1e-14])",
    "disp([quadgk(@(x) 0*x, 0, 2, 'Waypoints', [1 1+1e-9]), quadgk(@(x) 0*x, 0, 2, 'Waypoints', 1)])",
  ]);
  assert.deepEqual((r.stdout + r.stderr).trim().split(/\s+/), ["1", "1", "0", "0"]);
});

test("a singular matrix of large values gives its warning once", () => {
  const r = run(["x = 2^1010*[1 1; 1 1]\\[1 1; 2 2];", "y = inv(2^1010*[1 1; 1 1]);"]);
  assert.equal((r.stdout + r.stderr).match(/Matrix is singular to working precision/g)?.length, 2);
});
