import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// gallery (lib/_matlab_fn/arrays_gallery.py).  What is expected comes from the documentation's formulas and properties,
// worked out by hand, not from our output.
const CLI = __dirname + "/../src/cli.js";
const matlab = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\ndisp('done')\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const holds = (lines: string[]) => assert.equal(matlab(lines), "done\n");
const eq = (call: string, want: string) => `assert(isequal(full(gallery(${call})), ${want}), '${call.replace(/'/g, "")}')`;

test("gallery: families given entry by entry", () => {
  holds([
    eq('"cauchy", [1 3], [1 0]', "[1/2 1; 1/4 1/3]"),
    eq('"cauchy", 2', "[1/2 1/3; 1/3 1/4]"),
    eq('"chebvand", 3', "[1 1 1; 0 .5 1; -1 -.5 1]"),
    eq('"chebvand", 4, [2 -1]', "[1 1; 2 -1; 7 1; 26 -1]"),
    eq('"chow", 3, 2, 5', "[7 1 0; 4 7 1; 8 4 7]"),
    eq('"circul", [4 9 6]', "[4 9 6; 6 4 9; 9 6 4]"),
    eq('"clement", 4', "[0 1 0 0; 3 0 2 0; 0 2 0 3; 0 0 1 0]"),
    eq('"compar", [-3 2; 5 -4]', "[3 -2; -5 4]"),
    eq('"compar", [-3 2 1; 5 -4 0; 0 0 7], 1', "[3 -2 -2; -5 4 -5; 0 0 7]"),
    eq('"compar", [-3 0 0; 5 -4 0; 1 -2 7], 1', "[3 0 0; -5 4 0; -2 -2 7]"),
    eq('"fiedler", [2 7 3]', "[0 5 1; 5 0 4; 1 4 0]"),
    eq('"forsythe", 3, 8, 2', "[2 1 0; 0 2 1; 8 0 2]"),
    eq('"forsythe", 1, 8, 2', "8"),
    eq('"forsythe", 2', "[0 1; sqrt(eps) 0]"),
    eq('"frank", 4', "[4 3 2 1; 3 3 2 1; 0 2 2 1; 0 0 1 1]"),
    eq('"frank", 3, 1', "[1 1 1; 1 2 2; 0 2 3]"),
    eq('"gcdmat", 4', "[1 1 1 1; 1 2 1 2; 1 1 3 1; 1 2 1 4]"),
    eq('"gearmat", 4', "[0 1 0 1; 1 0 1 0; 0 1 0 1; -1 0 1 0]"),
    eq('"grcar", 4, 1', "[1 1 0 0; -1 1 1 0; 0 -1 1 1; 0 0 -1 1]"),
    eq('"hanowa", 4, 6', "[6 0 -1 0; 0 6 0 -2; 1 0 6 0; 0 2 0 6]"),
    eq('"invhess", [2 5 8], [1 3]', "[2 1 1; 2 5 3; 2 5 8]"),
    eq('"ipjfact", 2', "[2 6; 6 24]"),
    eq('"jordbloc", 3, 4', "[4 1 0; 0 4 1; 0 0 4]"),
    eq('"kms", 3', "[1 .5 .25; .5 1 .5; .25 .5 1]"),
    eq('"kms", 2, 2i', "[1 2i; -2i 1]"),
    eq('"krylov", [1 1; 0 2], [1; 1], 4', "[1 2 4 8; 1 2 4 8]"),
    eq('"lauchli", 2, 3', "[1 1; 3 0; 0 3]"),
    eq('"lehmer", 3', "[1 1/2 1/3; 1/2 1 2/3; 1/3 2/3 1]"),
    eq('"leslie", [0 2 3], [.5 .25]', "[0 2 3; .5 0 0; 0 .25 0]"),
    eq('"lesp", 3', "[-5 2 0; 1/2 -7 3; 0 1/3 -9]"),
    eq('"lotkin", 3', "[1 1 1; 1/2 1/3 1/4; 1/3 1/4 1/5]"),
    eq('"minij", 3', "[1 1 1; 1 2 2; 1 2 3]"),
    eq('"moler", 3', "[1 -1 -1; -1 2 0; -1 0 3]"),
    eq('"parter", 2', "[2 -2; 1/1.5 2]"),
    eq('"pei", 2, 5', "[6 1; 1 6]"),
    eq('"redheff", 4', "[1 1 1 1; 1 1 0 1; 1 0 1 0; 1 0 0 1]"),
    eq('"riemann", 3', "[1 -1 1; -1 2 -1; -1 -1 3]"),
    eq('"ris", 2', "[1/3 1; 1 -1]"),
    eq('"sampling", [1 3]', "[1.5 -.5; 1.5 -.5]"),
    eq('"triw", [2 4], 3, 1', "[1 3 0 0; 0 1 3 0]"),
    eq('"wilk", 21', "diag(abs(-10:10)) + diag(ones(20, 1), 1) + diag(ones(20, 1), -1)"),
    eq("3", "[-149 -50 -154; 537 180 546; -27 -9 -25]"),
    "assert(norm(gallery('wilk', 5) - 1.8144 ./ ((1:5)' + (1:5))) < 1e-15)",
    "assert(isequal(gallery(5)^5, zeros(5)))",
  ]);
});

test("gallery: sparse families", () => {
  holds([
    eq('"tridiag", 3', "[2 -1 0; -1 2 -1; 0 -1 2]"),
    eq('"tridiag", [1 2], [3 4 5], [6 7]', "[3 6 0; 1 4 7; 0 2 5]"),
    eq('"tridiag", 3, 7, 8, 9', "[8 9 0; 7 8 9; 0 7 8]"),
    eq('"toeppen", 4', "[0 10 1 0; -10 0 10 1; 1 -10 0 10; 0 1 -10 0]"),
    eq('"toeppen", 3, 1, 2, 3, 4, 5', "[3 4 5; 2 3 4; 1 2 3]"),
    eq('"poisson", 2', "[4 -1 -1 0; -1 4 0 -1; -1 0 4 -1; 0 -1 -1 4]"),
    eq('"neumann", 4', "[4 -2 -2 0; -2 4 0 -2; -2 0 4 -2; 0 -2 -2 4]"),
    "N = gallery('neumann', 16); assert(issparse(N)); assert(~any(N * ones(16, 1))); assert(rank(full(N)) == 15)",
    "W = gallery('wathen', 2, 3); n = 3*6 + 2*2 + 2*3 + 1;",
    "assert(issparse(W)); assert(isequal(size(W), [n n])); assert(isequal(W, W')); assert(min(eig(full(W))) > 0)",
    "e = real(eig(full(gallery('wathen', 2, 3, 1)))); assert(min(e) >= .25 - 1e-12); assert(max(e) <= 4.5 + 1e-12)",
  ]);
});

test("gallery: formulas with rounding: kahan, orthog, prolate, toeppd, house, ipjfact's determinant", () => {
  holds([
    "s = sin(.7); c = cos(.7); K = [1 -c -c; 0 s -s*c; 0 0 s^2];",
    "assert(norm(gallery('kahan', 3, .7, 0) - K) < 1e-15); assert(norm(gallery('kahan', 3, .7, 1e10) - K - 1e10*eps*diag([3 2 1])) < 1e-14)",
    "for n = [1 2 5 6], for k = [1 2 4 5 6], Q = gallery('orthog', n, k); assert(norm(Q*Q' - eye(n)) < 1e-14), end, end",
    "Q = gallery('orthog', 5, -2); D = Q*Q'; assert(norm(D - diag(diag(D))) < 1e-14)",
    "assert(isequal(gallery('orthog', 5, -1), [1 1 1 1 1; 1 cos(pi/4) 0 -cos(pi/4) -1; 1 0 -1 0 1; 1 -cos(pi/4) 0 cos(pi/4) -1; 1 -1 1 -1 1]))",
    "assert(norm(gallery('orthog', 3, 4) - [1 1 1; sqrt(1.5) -sqrt(1.5) 0; sqrt(.5) sqrt(.5) -sqrt(2)] / sqrt(3)) < 1e-15)",
    "P = gallery('prolate', 3); assert(P(1, 1) == .5 && P(1, 3) == 0 && abs(P(2, 3) - 1/pi) < 1e-16)",
    "assert(norm(gallery('toeppd', 3, 2, [2 5], [0 .5]) - [7 -3 7; -3 7 -3; 7 -3 7]) < 1e-14)",
    "for k = 0:2, x = [-5; 0; 12]; [v, b, s] = gallery('house', x, k); assert(norm(x - b*v*(v'*x) - [s; 0; 0]) < 1e-13); sg = [13 -13 13]; assert(s == sg(k + 1)), end",
    "x = [3+4i; 2; -1i]; [v, b, s] = gallery('house', x); assert(norm(x - b*v*(v'*x) - [s; 0; 0]) < 1e-14); assert(abs(s + (3+4i)/5*sqrt(30)) < 1e-14)",
    "[v, b, s] = gallery('house', [7; 0], 1); assert(isequal([v' b s], [0 0 1 7]))",
    "[v, b, s] = gallery('house', [0; 0]); assert(isequal([v' b s], [0 0 1 0]))",
    "[v, b] = gallery('house', [1; 1e-9], 1); assert(abs(v(1) / -5e-19 - 1) < 1e-12)",
    // 1/2! 1/3!; 1/3! 1/4!: 1/48 - 1/36 = -1/144;   2 6; 6 24: 12;   n = 3: 2!4!6! terms by hand: 2 (24*720 - 120^2) - 6 (6*720 - 24*120) + 24 (6*120 - 24^2) = 576
    "[~, d] = gallery('ipjfact', 2, 1); assert(d == -1/144); [~, d] = gallery('ipjfact', 3); assert(d == 576)",
  ]);
});

test("gallery: the random families' documented properties, repeated by rng", () => {
  holds([
    "s = svd(gallery('randsvd', 5, 16)); assert(norm(s' - 2.^-(0:4)) < 1e-14)",
    "s = svd(gallery('randsvd', [5 7], 5, 4)); assert(norm(s' - [1 .8 .6 .4 .2]) < 1e-14)",
    "s = svd(gallery('randsvd', 4, 9, 1)); assert(norm(s' - [1 1 1 1]/9 - [8/9 0 0 0]) < 1e-14); s = svd(gallery('randsvd', 4, 9, -2)); assert(norm(s' - [1 1 1 1/9]) < 1e-14)",
    "for b = [0 1; 1 0; 2 1; 1 3; 2 0]', B = gallery('randsvd', 7, 64, 3, b(1), b(2)); assert(isequal(B, tril(triu(B, -b(1)), b(2)))); assert(norm(svd(B)' - 2.^-(0:6)) < 1e-14), end",
    "S = gallery('randsvd', 4, -8); assert(isequal(S, S')); assert(norm(sort(eig(S))' - [1 2 4 8]/8) < 1e-14)",
    "x = [.2 .3 1.1 2.4]; C = gallery('randcorr', x); assert(isequal(C, C')); assert(all(diag(C) == 1)); assert(norm(sort(eig(C))' - x) < 1e-13)",
    "x = sqrt(x); C = gallery('randcolu', x, 6); assert(isequal(size(C), [6 4])); assert(norm(sum(C.^2) - 1) < 1e-14); assert(norm(sort(svd(C))' - x) < 1e-13)",
    "A = gallery('randjorth', 2, 3, 40); J = diag([1 1 -1 -1 -1]); assert(norm(A'*J*A - J) < 1e-12); assert(abs(cond(A) - 40) < 1e-10)",
    "A = gallery('randjorth', 3, 2, 40, 1); assert(isequal(A, A'))",
    "H = gallery('randhess', 5); assert(norm(H'*H - eye(5)) < 1e-14); assert(isequal(H, triu(H, -1)))",
    "for k = 1:3, w = {[0 1], [-1 1], [-1 0 1]}; R = gallery('rando', [6 50], k); assert(isequal(size(R), [6 50])); assert(isequal(unique(R)', w{k})), end",
    "rng(4); C = gallery('cycol', [3 5], 2); rng(4); R = randn(3, 2); assert(isequal(C, R(:, [1 2 1 2 1])))",
    "rng(4); A = gallery('randsvd', 4); rng(4); assert(isequal(A, gallery('randsvd', 4)))",
  ]);
});

test("gallery: classes, sizes of 0, outputs and errors", () => {
  holds([
    "assert(isa(gallery('minij', 3, 'single'), 'single')); assert(isa(gallery('minij', single(3)), 'double'))",
    "assert(isa(gallery('circul', single([1 2])), 'single')); assert(isa(gallery('circul', single([1 2]), 'double'), 'double')); assert(isa(gallery('circul', int8([1 2])), 'double'))",
    "assert(isequal(size(gallery('lehmer', 0)), [0 0])); assert(isequal(size(gallery('lauchli', 0)), [1 0])); assert(isequal(gallery('minij', 1), 1))",
    "A = gallery('circul', [NaN Inf]); assert(isnan(A(2, 2)) && A(2, 1) == Inf)",
  ]);
  const calls = ["'nosuch', 3", "4", "'dramadah', 5", "'normaldata', 3, 1", "'orthog', 4, 3", "'wilk', 3", "'lehmer', 2.5", "'lehmer', -1", "'lehmer', 3, 'int8'", "'neumann', 8",
    "'cauchy', 1:3, 1:2", "'house', [1 2]", "'house', [1e200; 1]", "'randcorr', [1 2]", "'randsvd', 3, .5", "'hanowa', 3"];
  const out = matlab(calls.map((c) => `try, gallery(${c}); disp('no error'), catch e, disp(e.message), end`)).trimEnd().split("\n");
  assert.equal(out.length, calls.length + 1);
  for (const [i, line] of out.slice(0, -1).entries()) assert.match(line, /^(gallery|Expected)/, calls[i]);
  assert.equal(matlab(["try, gallery('lehmer'), catch e, disp(e.identifier), end", "try, [a, b] = gallery('lehmer', 3); catch e, disp(e.identifier), end"]),
    "MATLAB:minrhs\nMATLAB:TooManyOutputs\ndone\n");
});
