import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/linalg_pages.py: pageeig, pageinv, pagelsqminnorm, pagemldivide, pagemrdivide, pagenorm, pagepinv, pagesvd.
// The expected numbers are exact ones, worked out by hand from the definitions, or defining equations that the results satisfy.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r;
};
/** each line an expression that is true; none gives a warning */
const holds = (setup: string[], checks: string[]) => {
  const r = run([...setup, ...checks.map((c, i) => `if ~(${c}), disp('false: ${i}'), end`), "disp('done')"]);
  assert.equal(r.stdout + r.stderr, "done\n", checks.join("\n"));
};
const refuses = (calls: [string, RegExp][]) => {
  const out = run(calls.map(([c]) => `try, ${c}; disp('no error'), catch e, disp(e.message), end`)).stdout.trimEnd().split("\n");
  assert.equal(out.length, calls.length, out.join("\n"));
  calls.forEach(([c, re], i) => assert.match(out[i], re, c));
};

test("pagenorm: exact norms, NaN pages, vectors and matrices, sizes and classes", () => {
  holds(["V = cat(3, [3 4], [5 12], [8 15]);", "M = cat(3, [1 -2; 3 4], [0 5; 0 0]);"], [
    "isequal(pagenorm(V), cat(3, 5, 13, 17))",
    "isequal(pagenorm(V, 1), cat(3, 7, 17, 23))",
    "isequal(pagenorm(V, Inf), cat(3, 4, 12, 15))",
    "isequal(pagenorm(M, 1), cat(3, 6, 5))",
    "isequal(pagenorm(M, Inf), cat(3, 7, 5))",
    "isequal(pagenorm(M, 'fro'), cat(3, sqrt(30), 5))",
    // (a magic square's 2-norm is its row sum)
    "isequal(pagenorm(cat(3, magic(3), 2*magic(3), -magic(3))), cat(3, 15, 30, 15))",
    "pagenorm(magic(4)) == 34 && pagenorm([3 4i]) == 5 && pagenorm([3 4]*2^600) == 5*2^600",
    "isequaln(pagenorm(cat(3, [NaN Inf], [Inf 1])), cat(3, NaN, Inf))",
    "strcmp(class(pagenorm(single(V))), 'single')",
    "isequal(size(pagenorm(ones(2, 3, 4, 5))), [1 1 4 5])",
    "isequal(size(pagenorm(ones(2, 3, 0))), [1 1 0]) && isequal(pagenorm(zeros(0, 3, 2)), zeros(1, 1, 2))",
  ]);
});

test("pagesvd and pageeig: values, forms, sizes and the defining equations", () => {
  holds([
    "X = cat(3, [2 0; 0 7; 0 0], [1 2; 3 4; 5 6]);", "[U, S, V] = pagesvd(X);", "[u, s, v] = pagesvd(X, 'econ');", "[~, t, ~] = pagesvd(X, 'econ', 'vector');",
    "A = cat(3, [0 1; -1 0], [1 2; 4 3]);", "[P, D, W] = pageeig(A);", "[~, d] = pageeig(A, 'nobalance', 'vector');",
  ], [
    "isequal(size(pagesvd(X)), [2 1 2]) && isequal(size(pagesvd(X, 'matrix')), [3 2 2])",
    "isequal(size(U), [3 3 2]) && isequal(size(S), [3 2 2]) && isequal(size(V), [2 2 2])",
    "isequal(size(u), [3 2 2]) && isequal(size(s), [2 2 2]) && isequal(size(v), [2 2 2]) && isequal(size(t), [2 1 2])",
    "max(abs(pagemtimes(pagemtimes(U, S), 'none', V, 'ctranspose') - X), [], 'all') < 1e-14",
    "max(abs(pagemtimes(pagemtimes(u, s), 'none', v, 'ctranspose') - X), [], 'all') < 1e-14",
    "isequal(t(:, :, 1), [7; 2])",
    // (the eigenvalues are i, -i; -1, 5: a complex page makes the array complex)
    "isequal(size(D), [2 2 2]) && isequal(size(d), [2 1 2]) && isequal(size(pageeig(A)), [2 1 2])",
    "norm(sort(real(d(:, :, 2))) - [-1; 5]) < 1e-14 && norm(sort(imag(d(:, :, 1))) - [-1; 1]) < 1e-14",
    "max(abs(pagemtimes(A, P) - pagemtimes(P, D)), [], 'all') < 1e-14",
    "max(abs(pagemtimes(W, 'ctranspose', A, 'none') - pagemtimes(D, 'none', W, 'ctranspose')), [], 'all') < 1e-14",
    "strcmp(class(pageeig(single(A))), 'single')",
    "isequal(size(pageeig(zeros(2, 2, 0))), [2 1 0]) && isequal(size(pagesvd(zeros(3, 0, 2))), [0 1 2])",
  ]);
});

test("pagesvd and svd of complex pages: the defining equations, for every form, shape and rank", () => {
  holds([
    "[U, S, V] = pagesvd([1 1i; 1i 1]);",
    "A = [1+2i 3 -1i; 2 1i 4-1i; 0 5 1; 1i 1 1; 2-2i 0 3];",
    "u = [1; 2i; 1-1i; 0; 3];",
    "% (of rank 3, 1 and 0; twice the same singular values; singular values far apart)",
    "T = cat(3, A, u*[1 -1i 2+1i], zeros(5, 3), [eye(3)*1i; zeros(2, 3)], A*diag([1 1e-9 1e5]));",
    "W = pagectranspose(T);",
    "c = @(X, U, S, V) max(abs(pagemtimes(pagemtimes(U, S), 'none', V, 'ctranspose') - X), [], 'all') < 1e-14*max(abs(X), [], 'all');",
    "o = @(Q) max(abs(pagemtimes(Q, 'ctranspose', Q, 'none') - eye(size(Q, 2))), [], 'all') < 1e-13;",
    "[U1, S1, V1] = pagesvd(T); [U2, S2, V2] = pagesvd(T, 'econ'); [U3, s3, V3] = pagesvd(W); [U4, s4, V4] = pagesvd(W, 'econ', 'vector');",
    "[a, b, d] = svd(single(A)); [e, f, g] = pagesvd(A*2^900); [h, j, k] = pagesvd(cat(3, eye(2), [1 1i; 1i 1]));",
  ], [
    "norm(S - sqrt(2)*eye(2)) < 1e-15 && norm(U*S*V' - [1 1i; 1i 1]) < 1e-15 && isreal(S)",
    "c(T, U1, S1, V1) && o(U1) && o(V1) && isequal(size(U1), [5 5 5]) && isequal(size(S1), [5 3 5]) && isequal(size(V1), [3 3 5])",
    "c(T, U2, S2, V2) && o(U2) && o(V2) && isequal(size(U2), [5 3 5]) && isequal(size(S2), [3 3 5])",
    "c(W, U3, s3, V3) && o(U3) && o(V3) && isequal(size(s3), [3 5 5]) && isequal(size(V3), [5 5 5])",
    "o(U4) && o(V4) && isequal(size(s4), [3 1 5]) && isequal(size(V4), [5 3 5]) && c(W(:,:,1), U4(:,:,1), diag(s4(:,:,1)), V4(:,:,1))",
    "isequal(s4(:, :, 4), [1; 1; 1]) && nnz(s4(:, :, 3)) == 0 && all(diff(s4) <= 0, 'all') && max(abs(s4 - pagesvd(W)), [], 'all') < 1e-9",
    "strcmp(class(a), 'single') && norm(a*b*d' - A) < 1e-5 && c(A*2^900, e, f, g)",
    "c(cat(3, eye(2), [1 1i; 1i 1]), h, j, k)",
  ]);
});

test("pageinv and pagepinv: values, RC without a warning, a tolerance for each page", () => {
  holds(["[Y, RC] = pageinv(cat(3, [2 0; 0 4], [1 1; 1 1], [1 1; 0 1]));", "B = cat(3, [2 1; 1 2], [2 1; 1 2]);", "C = [8 7i; -7i 8];"], [
    "isequal(Y, cat(3, [0.5 0; 0 0.25], [Inf Inf; Inf Inf], [1 -1; 0 1]))",
    // (1/(norm(A, 1) norm(inv(A), 1)) is 0.5, 0 and 0.25; an estimate of norm(inv(A), 1) is never above it, so RC never below)
    "isequal(RC(1:2), [0.5 0]) && RC(3) >= 0.25 && RC(3) <= 1 && isequal(size(RC), [1 1 3])",
    // (the singular values are 3 and 1: 1 is left out by a tolerance of 1, and the rest is ones(2)/6)
    "norm(pagepinv(B(:, :, 1), 1) - ones(2)/6) < 1e-15",
    "max(abs(pagepinv(B, cat(3, 1, 0.5)) - cat(3, ones(2)/6, [2 -1; -1 2]/3)), [], 'all') < 1e-15",
    // (complex: 15 and 1, the 1 left out by 1 at every scale and shape, and kept by a tolerance just below it)
    "abs(pagenorm(pagepinv(C, 1)) - 1/15) < 1e-16 && abs(pagenorm(pagepinv(C.', 1)) - 1/15) < 1e-16",
    "abs(pagenorm(pagepinv([C; 0 0], 1)) - 1/15) < 1e-16 && abs(pagenorm(pagepinv(single(C), 1)) - 1/15) < 1e-8",
    "abs(pagenorm(pagepinv(C*2^600, 2^600))*2^600 - 1/15) < 1e-16 && abs(pagenorm(pagepinv(C, 1 - 1e-12)) - 1) < 1e-14",
    "abs(pagenorm(pagepinv(B(:, :, 1)*2^-700, 2^-700))*2^-700 - 1/3) < 1e-15",
    "isequal(size(pagepinv(ones(2, 3, 4))), [3 2 4])",
    "strcmp(class(pageinv(single(B))), 'single')",
  ]);
});

test("pagemldivide and pagemrdivide: expansion, transpositions, singular pages, rcondA", () => {
  holds([
    "A = cat(3, [2 1; 1 1], [1 2; 3 4]);", "b = [1; 2];", "Z = cat(3, [1 2; 3 4i], [2 1i; 1 5]);",
    "[X, r] = pagemldivide(cat(3, diag([2 4]), diag([1 0])), b);", "[Q, q] = pagemrdivide([1 1 1], diag([1 0 2]));",
  ], [
    "max(abs(pagemldivide(A, b) - cat(3, [-1; 3], [0; 0.5])), [], 'all') < 1e-14",
    "max(abs(pagemldivide(A, 'transpose', b) - cat(3, [-1; 3], [1; 0])), [], 'all') < 1e-14",
    "max(abs(pagemrdivide(b.', A) - cat(3, [-1 3], [1 0])), [], 'all') < 1e-14",
    "max(abs(pagemrdivide(b.', A, 'transpose') - cat(3, [-1 3], [0 0.5])), [], 'all') < 1e-14",
    "max(abs(pagemtimes(Z, 'ctranspose', pagemldivide(Z, 'ctranspose', b), 'none') - b), [], 'all') < 1e-14",
    "max(abs(pagemtimes(Z, 'transpose', pagemldivide(Z, 'transpose', b), 'none') - b), [], 'all') < 1e-14",
    "max(abs(pagemtimes(pagemrdivide(b.', Z, 'ctranspose'), 'none', Z, 'ctranspose') - b.'), [], 'all') < 1e-14",
    "isequal(X, cat(3, [0.5; 0.5], [1; Inf])) && isequal(r, cat(3, 0.5, 0))",
    "isequaln(Q, [NaN Inf 0.5]) && q == 0",
    "isequal(size(pagemldivide(ones(3, 2, 2), ones(3, 4, 1, 5))), [2 4 2 5])",
    "isequal(pagemldivide(cat(3, 2, 4), [2 4]), cat(3, [1 2], [0.5 1]))",
    "strcmp(class(pagemldivide(single(A), b)), 'single')",
    "isequal(size(pagemldivide(zeros(2, 2, 0), b)), [2 1 0])",
  ]);
});

test("pagelsqminnorm: least norm, tolerance, RegularizationFactor", () => {
  holds(["A = [1 2i 3; 3 4 5i];", "b = [1; 2];", "T = [1 2; 2 4; 3 6];"], [
    "max(abs(pagelsqminnorm(cat(3, [1 1; 1 1], eye(2)), [2; 4]) - cat(3, [1.5; 1.5], [2; 4])), [], 'all') < 1e-14",
    // (T is [1; 2; 3]*[1 2], whose pseudoinverse is its transpose over 14*5)
    "norm(pagelsqminnorm(T, [1; 2; 5]) - T.'*[1; 2; 5]/70) < 1e-14",
    "norm(pagelsqminnorm(T*2^500, [1; 2; 5])*2^500 - T.'*[1; 2; 5]/70) < 1e-14",
    "norm(A*pagelsqminnorm(A, b) - b) < 1e-14 && norm(pagelsqminnorm(A, b) - pagepinv(A)*b) < 1e-14",
    "isequal(pagelsqminnorm(cat(3, diag([4 1]), diag([4 3])), [4; 3], cat(3, 2, 1)), cat(3, [1; 0], [1; 1]))",
    // (a x = b with alpha: x = a b/(a^2 + alpha^2))
    "norm(squeeze(pagelsqminnorm(1, 5, RegularizationFactor=cat(3, 2)) - 1)) < 1e-15",
    "norm(squeeze(pagelsqminnorm(3, ones(1, 1, 2)*10, RegularizationFactor=cat(3, 1, 4))) - [3; 1.2]) < 1e-14",
    "norm(pagelsqminnorm([1 1], 3, RegularizationFactor=1) - [1; 1]) < 1e-14",
    "isequal(size(pagelsqminnorm(zeros(4, 3, 2), ones(4, 5))), [3 5 2])",
    "strcmp(class(pagelsqminnorm(single(T), b([1 1 2]))), 'single')",
    // (a dependent column is one for the tolerance 0 too, real, complex, wide or scaled)
    "norm(pagelsqminnorm(T, [1; 2; 5], 0) - [2; 4]/7) < 1e-15 && norm(pagelsqminnorm(single(T), [1; 2; 5], 0) - [2; 4]/7) < 1e-6",
    "norm(pagelsqminnorm(T*1i, [1; 2; 5], 0) + 1i*[2; 4]/7) < 1e-15 && norm(pagelsqminnorm(T.', [1; 1], 0) - [1; 2; 3]*3/70) < 1e-15",
    "norm(pagelsqminnorm(magic(4), 34*ones(4, 1), 0) - ones(4, 1)) < 1e-14 && norm(pagelsqminnorm(magic(4), 34*ones(4, 1), 1e-30) - ones(4, 1)) < 1e-14",
    "norm(pagelsqminnorm(ones(2), [2; 4], 0, RegularizationFactor=1) - 1.2) < 1e-15",
    "norm(pagelsqminnorm(ones(2), [2; 4], 0, RegularizationFactor=1e-10) - 1.5) < 1e-14",
    // ((T'*T + I) x = T'*[1; 2; 5], T'*T being 14*[1 2]'*[1 2], so x = [1; 2]*20/71)
    "norm(pagelsqminnorm(T, [1; 2; 5], 0, RegularizationFactor=1) - [1; 2]*20/71) < 1e-15",
    // (columns that are independent, if only just: solved exactly, or regularized as if they were not)
    "norm(pagelsqminnorm([1 1; 0 1e-17], [1; 1], 0)./[1 - 1e17; 1e17] - 1) < 1e-15",
    "norm(pagelsqminnorm([.1 .3; .2 .6; .3 .9], [1; 2; 5], 0, RegularizationFactor=1) - [1; 3]*2/2.4) < 1e-14",
    // (a diagonal element of R equal to tol, 2 and 1: the 1 is left out)
    "isequal(pagelsqminnorm([0 2; 1 0], [2; 1], 1), [0; 1]) && norm(pagelsqminnorm([0 2; 1 0], [2; 1], 1 - eps) - 1) < 1e-15",
    "isequal(pagelsqminnorm([1; 1], [realmax; realmax]), realmax) && isequal(pagelsqminnorm([1; 1], [realmax 1; realmax 1]), [realmax 1])",
    "isequal(pagelsqminnorm(1e-300, realmax), Inf) && norm(pagelsqminnorm([2 2], realmax)/realmax - 0.25) < 1e-15",
  ]);
});

test("pagewise functions: what they refuse", () => {
  refuses([
    ["pageeig(ones(2, 3))", /square/], ["pageeig(int8(1))", /double or single/], ["pageeig(sparse(1))", /full/], ["pageeig(eye(2), 'vector', 'balance')", /options/],
    ["pagesvd(1, 0)", /options/], ["pageinv(ones(2, 3, 2))", /square/], ["pagenorm(eye(2), 3)", /1, 2, Inf/], ["pagenorm([1 2], 0)", /positive/],
    ["pagepinv(ones(2, 2, 2), [1 2])", /size \[1 1/], ["pagepinv(1, -1)", /negative/], ["pagemldivide(eye(2), [1 2 3])", /rows/],
    ["pagemldivide(ones(2, 2, 2), ones(2, 2, 3))", /compatible/], ["pagemldivide(1)", /give A and B/], ["pagemrdivide(1, 2, 'x')", /transposition/],
    ["[a, b] = pagemldivide(ones(3, 2), ones(3, 1))", /not square/], ["pagemldivide(diag([1 0]), 'transpose', [1; 1])", /diagonal page/],
    ["pagelsqminnorm([1 0; 0 6e-16], [1; 2])", /give the tolerance/], ["pagelsqminnorm(1, 2, RegularizationFactor=-1)", /negative/],
  ]);
});
