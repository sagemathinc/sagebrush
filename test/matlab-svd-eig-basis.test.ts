// The free choices of eig, svd and null that LAPACK's documentation settles: eigenvalues of a symmetric 2-by-2 matrix,
// the scaling of generalized eigenvectors, and the columns of U (or V) past the singular values
// (lib/_matlab_linalg.py: _eig2, _ggev_scaled, _svd_full).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = join(__dirname, "..", "src", "cli.js");

/** each line is an expression that must be true */
function allTrue(setup: string[], checks: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-basis-"));
  try {
    const f = join(dir, "t.m");
    writeFileSync(f, [...setup, ...checks.map((c) => `fprintf('%d\\n', all(${c}));`)].join("\n") + "\n");
    const out = execFileSync("node", [cli, "--matlab", f], { encoding: "utf8" }).trim().split("\n");
    assert.deepEqual(checks.filter((_, i) => out[i] !== "1"), []);
    assert.equal(out.length, checks.length);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("eig of a symmetric 2-by-2 matrix: whole eigenvalues exactly, orthonormal vectors", () => {
  allTrue(["r = 1/sqrt(2);"], [
    // (trace and determinant: 0 and -9; 10 and 9; 5 and 0; -5 and 0; 6 and -7)
    "isequal(eig([0 3; 3 0]), [-3; 3])",
    "isequal(eig([5 4; 4 5]), [1; 9])",
    "isequal(eig([1 2; 2 4]), [0; 5])",
    "isequal(eig([-1 2; 2 -4]), [-5; 0])",
    "isequal(eig([3 4; 4 3]), [-1; 7])",
    "isequal(eig([4 0; 0 -2]), [-2; 4])",
    "isequal(eig(zeros(2)), [0; 0])",
    // (eigenvalues 1 and 1e16 + ..., the smaller one from the determinant 1e16 - 1 = lambda1 * lambda2)
    "abs(eig([1e16 1; 1 1]) - [1; 1e16]) <= [eps; 4]",
    "isequal(class(eig(single([0 3; 3 0]))), 'single')",
  ]);
  allTrue(["ok = true; o = true;", "for a = -3:3, for b = -3:3, for c = -3:3, A = [a b; b c]; [V, D, W] = eig(A);",
    "ok = ok && norm(A*V - V*D) <= 8*eps*max(norm(A), 1) && D(1,1) <= D(2,2) && isequal(V, W);",
    "o = o && norm(V'*V - eye(2)) <= 4*eps; end, end, end"], ["ok", "o"]);
});

test("eig(A, B) without the Cholesky path: each vector's largest abs(real) + abs(imag) is 1", () => {
  allTrue([
    "m = @(V) max(abs(real(V)) + abs(imag(V)));",
    "A = [1 2 0; -3 1 4; 2 0 5]; B = [2 1 0; 0 3 1; 1 0 1]; [V, D, W] = eig(A, B);",
    "C = [1 5; 2 3]; [X, E] = eig(C, [2 0; 1 1]);",
    "S = [0 3; 3 0]; [P, F] = eig(S, [2 1; 1 2]);",
    "[Y, G] = eig(zeros(0), zeros(0));",
  ], [
    "abs(m(V) - 1) <= 4*eps", "abs(m(W) - 1) <= 4*eps", "abs(m(X) - 1) <= 4*eps",
    "norm(A*V - B*V*D) < 1e-13", "norm(W'*A - D*W'*B) < 1e-13", "norm(C*X - [2 0; 1 1]*X*E) < 1e-13",
    // (symmetric with a positive definite B: normalized by B, as before)
    "norm(P'*[2 1; 1 2]*P - eye(2)) < 1e-14",
    "isequal(size(Y), [0 0])",
  ]);
});

test("svd's and null's extra columns are those of the QR factorization's Q", () => {
  allTrue([
    "A = [2 1; 0 3; 1 1; 4 0; 1 5]; [U, S, V] = svd(A); [Q, R] = qr(A);",
    "[U2, S2, V2] = svd(A'); N = null(A');",
    // (rank 1: the vectors of the zero singular value must still be orthogonal to the rest)
    "B = [1 2; 2 4; 3 6; 4 8]; [K, L, M] = svd(B); Z = null(B');",
    "[c, d, e] = svd([3; 4; 0]); [f, g, h] = svd(zeros(3, 1)); [i1, i2, i3] = svd([1 NaN; 2 3; 4 5]);",
    "[s, t] = size(svd(zeros(3, 0)));",
  ], [
    "isequal(U(:, 3:5), Q(:, 3:5))", "isequal(V2(:, 3:5), Q(:, 3:5))", "isequal(N, Q(:, 3:5))",
    "norm(U*S*V' - A) < 1e-14", "norm(U'*U - eye(5)) < 1e-14", "norm(U2*S2*V2' - A') < 1e-14",
    "isequal(size(S), [5 2]) && isequal(size(S2), [2 5])", "abs(diag(S) - svd(A)) < 1e-14",
    "norm(K'*K - eye(4)) < 1e-14", "norm(K*L*M' - B) < 1e-13", "isequal(size(Z), [4 3])",
    "norm(B'*Z) < 1e-13", "norm(Z'*Z - eye(3)) < 1e-14",
    "abs(d - [5; 0; 0]) <= 8*eps", "norm(c*d*e' - [3; 4; 0]) < 1e-14", "norm(f'*f - eye(3)) < 1e-15 && isequal(g, zeros(3, 1))",
    "all(isnan(i1(:))) && all(isnan(i3(:)))", "s == 0 && t == 1",
  ]);
});

test("eig of symmetric 2-by-2 matrices of whole numbers with whole eigenvalues: exact, those up to 30 in steps", () => {
  allTrue([
    "bad = 0; n = 0;",
    "for a = -30:12:30, for c = a:30, for b = 1:30, r = sqrt((a-c)^2 + 4*b^2); if r == fix(r), n = n + 1; bad = bad + ~isequal(eig([a b; b c]), [a+c-r; a+c+r]/2); end, end, end, end",
  ], ["isequal(eig([48 84; 84 -47]), [-96; 97])", "bad == 0 && n > 100"]);
});

test("qr's column permutation where the norms' squares leave the double range", () => {
  allTrue([
    "[Q, R, p] = qr(diag([1e200 1 2]), 'vector'); [~, ~, q] = qr(diag([1 1e-200 2e-200]), 'vector'); [~, ~, t] = qr(diag([1e300 1e-300 2e-300 1e-5]), 'vector');",
    "[~, ~, u] = qr([3e-320 0; 0 4e-320], 'vector'); A = [1e200 1 2 0; 0 3 1 5; 0 1 1 1]; [Q2, R2, p2] = qr(A, 'vector'); [~, ~, w] = qr([1 1; 1 1]*1e-250, 'vector');",
    "[Q3, R3, p3] = qr([1e308 1e308; 1e308 -1e308], 'vector');",
  ], [
    "isequal(p, [1 3 2])", "isequal(abs(diag(R))', [1e200 2 1])", "isequal(q, [1 3 2])", "isequal(t, [1 4 3 2])", "isequal(u, [2 1])", "isequal(w, [1 2])",
    "isequal(p2(1:2), [1 4])", "all(abs(Q2*R2 - A(:, p2)) <= 1e-12*[1e200 1 1 1])", "all(diff(abs(diag(R2(:, 1:3)))) < 0)", "all(isfinite(R3(:))) && isequal(p3, [1 2])",
  ]);
});
