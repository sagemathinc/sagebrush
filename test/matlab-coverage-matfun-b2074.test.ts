import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Audit B2074: MATLAB's expm, logm, sqrtm and funm on defective and singular matrices, each value from the
// function's documentation page (or exact in closed form): triangular matrices exactly, the rest by the complex
// Schur form (Schur-Parlett, Bjorck-Hammarling, inverse scaling and squaring).

const run = (code: string, env: Record<string, string> = {}) => {
  const d = mkdtempSync(join(tmpdir(), "sb-cov-"));
  try {
    return execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--matlab", "-c", code],
      { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
// (the CLI's notes of the figures it draws are not MATLAB's output)
const lines = (s: string) => s.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() !== "" && !/^(Plot: |Saved |\(figures are removed )/.test(l.trim()));

test("B2074 P1: sqrtm of a singular non-diagonalizable matrix and of a tiny one, exactly", () => {
  const out = run([
    "fprintf('%d\\n', isequal(sqrtm([4 0 0; 1 4 0; 0 0 0]), [2 0 0; 0.25 2 0; 0 0 0]));",
    "fprintf('%d\\n', isequal(sqrtm(2^-240*[1 0; 1 1])/2^-120, [1 0; 0.5 1]));",
    "fprintf('%d\\n', isequal(sqrtm(diag([-1 1e32])), diag([1i 1e16])));",
    // (not triangular: a rotation of the first, through the complex Schur form)
    "G = [0.6 -0.8 0; 0.8 0.6 0; 0 0 1]; X = sqrtm(G*[4 0 0; 1 4 0; 0 0 0]*G'); E = G*[2 0 0; 0.25 2 0; 0 0 0]*G';",
    "fprintf('%d %d\\n', isreal(X), norm(X - E, 1) < 1e-14);",
  ].join("\n"));
  assert.deepEqual(lines(out), ["1", "1", "1", "1 1"]);
});

test("B2074 P1: expm keeps the diagonal exponentials of a triangular matrix, and 2^1023 in range", () => {
  const out = run([
    "E = expm([0 1e16; 0 1]); fprintf('%d %d %d %d\\n', E(1, 1) == 1, E(2, 1) == 0, abs(E(1, 2) - 1.7182818284590452e16) <= 2, abs(E(2, 2) - exp(1)) <= eps(exp(1)));",
    "fprintf('%d\\n', isequal(expm([0 2^1023; 0 0]), [1 2^1023; 0 1]));",
    "fprintf('%d\\n', isequal(expm([0 0; 2^1023 0]), [1 0; 2^1023 1]));",
    "E = expm([-2000 2; 0 -2]); fprintf('%d\\n', abs(E(1, 2) - 2*(exp(-2) - exp(-2000))/1998) < 1e-19);",
  ].join("\n"));
  assert.deepEqual(lines(out), ["1 1 1 1", "1", "1", "1"]);
});

test("B2074 P1: logm of a defective matrix keeps its diagonal", () => {
  const out = run([
    "fprintf('%d\\n', isequal(logm([2 2^50; 0 2]), [log(2) 2^49; 0 log(2)]));",
    // (log(2 I + N) = log(2) I + N/2 - N^2/8 for the nilpotent N)
    "L = logm([2 2^50 3; 0 2 2^50; 0 0 2]); fprintf('%d %d\\n', L(1, 2) == 2^49, abs(L(1, 3) - (1.5 - 2^97)) <= 2^97*1e-14);",
    "V = [1 2 0; 0 1 3; 1 0 1]; A = V*[2 1 0; 0 2 0; 0 0 3]/V; L = logm(A); fprintf('%d %d\\n', isreal(L), norm(expm(L) - A, 1) < 1e-13);",
  ].join("\n"));
  assert.deepEqual(lines(out), ["1", "1 1", "1 1"]);
});

test("B2074 P1: funm calls fun(x, k) with k = 0 for f itself, and sinh's diagonal does not cancel", () => {
  const out = run([
    "fprintf('%g\\n', funm(0, @f));",
    "fprintf('%d\\n', isequal(funm([1e-20 1e-20; 0 1e-20], @sinh), [1e-20 1e-20; 0 1e-20]));",
    "F = funm([1 1; 0 1], @g); fprintf('%d\\n', norm(F - exp(2)*[1 2; 0 1], 1) < 1e-14);",
    "V = [1 2 0; 0 1 3; 1 0 1]; A = V*[2 1 0; 0 2 0; 0 0 3]/V; S = funm(A, @sin);",
    "fprintf('%d %d\\n', isreal(S), norm(S - real((expm(1i*A) - expm(-1i*A))/2i), 1) < 1e-13);",
    "function y = f(x, k)",
    "if nargin < 2, y = 2*ones(size(x)); elseif k == 0, y = 3*ones(size(x)); else, y = zeros(size(x)); end",
    "end",
    "function y = g(x, k)",
    "y = exp(2*x) * 2^k;",
    "end",
  ].join("\n"));
  assert.deepEqual(lines(out), ["3", "1", "1", "1 1"]);
});

test("B2074 P2: second outputs, funm's options and the warnings", () => {
  const out = run([
    "[L, k] = logm(1); [X, r] = sqrtm(1); [F, e] = funm(0, @exp); fprintf('%g %g %g %g %g %g\\n', L, k, X, r, F, e);",
    "fprintf('%g\\n', funm(0, @exp, struct('Display', 'off')));",
    "lastwarn(''); L = logm(-1); [~, id] = lastwarn; fprintf('%s %g\\n', id, imag(L));",
    "lastwarn(''); X = sqrtm(diag([1 0])); [~, id] = lastwarn; fprintf('%s\\n', id);",
    "lastwarn(''); [X, r] = sqrtm(diag([1 0])); [~, id] = lastwarn; fprintf('[%s] %g\\n', id, r);",
  ].join("\n"));
  assert.deepEqual(lines(out), ["0 0 1 0 1 0", "1", "MATLAB:logm:nonPosRealEig 3.14159", "MATLAB:sqrtm:SingularMatrix", "[] 0"]);
});

test("warning('off', id) with MATLAB's identifiers silences sqrtm's singular and logm's negative-eigenvalue warning", () => {
  const calls = "X = sqrtm(diag([1 0])); L = logm(-1);";
  // (warnings go to stderr)
  const warnings = (code: string) => {
    const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", "--matlab", "-c", code], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stderr;
  };
  const loud = warnings(calls);
  assert.match(loud, /sqrtm found an eigenvalue/);
  assert.match(loud, /logm found an eigenvalue/);
  const one = warnings("warning('off', 'MATLAB:sqrtm:SingularMatrix'); " + calls);
  assert.doesNotMatch(one, /sqrtm found/);
  assert.match(one, /logm found an eigenvalue/);
  const other = warnings("warning('off', 'MATLAB:logm:nonPosRealEig'); " + calls);
  assert.match(other, /sqrtm found an eigenvalue/);
  assert.doesNotMatch(other, /logm found/);
});

// Codex round 1 on #16548: each row failed before its fix.
test("B2074 round 1: logm with opposite eigenvalues, and a Schur form that keeps a large coupling", () => {
  const out = run([
    // (#1: (log 1 - log(-1)) / (1 - (-1)) has b + a = 0 in the atanh form)
    "lastwarn(''); L = logm(diag([-1 1])); [~, id] = lastwarn; fprintf('%d %s\\n', isequal(L, diag([pi*1i 0])), id);",
    "fprintf('%d\\n', isequal(funm(diag([-1 1]), @log), diag([pi*1i 0])));",
    "L = logm([1i 1; 0 -1i]); fprintf('%d\\n', norm(L - [pi*1i/2 pi/2; 0 -pi*1i/2], 1) < 1e-15);",
    // (#3: 1e-16 against 1e16 is not negligible: (A + I)/sqrt(5) is A's root, A^2 = 3 A - I)
    "A = [1 1e16; 1e-16 2]; X = sqrtm(A); E = (A + eye(2))/sqrt(5); fprintf('%d\\n', max(max(abs(X - E)./abs(E))) < 1e-12);",
    // (log(I + N) with N^2 = -I: log(sqrt(2)) I + (pi/4) N)
    "L = logm([1 1e16; -1e-16 1]); fprintf('%d\\n', abs(L(1, 2) - pi*1e16/4) < 1e16*1e-12);",
    // (#13: a permutation of a triangular matrix, (A - I)^3 = 0)
    "A = [1 0 0; 0 1 1; 1e16 0 1]; E = expm(A); F = funm(A, @exp);",
    "fprintf('%d %d %d\\n', abs(E(3, 1) - exp(1)*1e16) <= 1e16*4*eps, abs(E(1, 1) - exp(1)) <= 4*eps, norm(F - E, 1) <= 1e16*1e-14);",
  ].join("\n"));
  assert.deepEqual(lines(out), ["1 MATLAB:logm:nonPosRealEig", "1", "1", "1", "1", "1 1 1"]);
});

test("B2074 round 1: funm's unary callbacks, Taylor termination and complex results", () => {
  const out = run([
    // (#4: a diagonal matrix needs no derivatives, also with close eigenvalues)
    "fprintf('%d\\n', isequal(funm(diag([1 1.01]), @(x) x.^2), diag([1 1.01].^2)));",
    // (#6: f(0) = f'(0) = f''(0) = 0 does not end the series: J^3)
    "J = diag(ones(3, 1), 1); f = @(x, k) (k == 0)*x.^3 + 3*(k == 1)*x.^2 + 6*(k == 2)*x + 6*(k == 3);",
    "[F, k] = funm(J, f); fprintf('%d %d %g\\n', isequal(F, J^3), F(1, 4), k);",
    // (#7: a complex f's tiny imaginary part is its value, not rounding)
    "[F, k] = funm([0 1; 0 0], @(x, k) 1e-20i*exp(x)); fprintf('%d %g\\n', isequal(F, 1e-20i*[1 1; 0 1]), k);",
  ].join("\n"));
  assert.deepEqual(lines(out), ["1", "1 1 0", "1 0"]);
});

test("B2074 round 1: sqrtm's 1-norm residual in range, and a singular matrix's finite root", () => {
  const out = run([
    // (#8: norm(A - X^2, 1)/norm(A, 1) with the returned X)
    "A = diag([2 1]); [X, r] = sqrtm(A); fprintf('%d\\n', r == norm(A - X^2, 1)/norm(A, 1));",
    "[X, r] = sqrtm(3e200); fprintf('%d %d\\n', isfinite(r), r == abs(3e200 - X^2)/3e200);",
    // (#12: A^2 = 2 A, a semisimple zero eigenvalue: the principal root A/sqrt(2))
    "A = [0 1 1; 0 2 2; 0 0 0]; [X, r] = sqrtm(A); fprintf('%d %d\\n', norm(X - A/sqrt(2), 1) < 1e-15, r < 1e-15);",
    "lastwarn(''); X = sqrtm(A); [~, id] = lastwarn; fprintf('%d %s\\n', all(isfinite(X(:))), id);",
    // (a Jordan block of 0 has no square root: Inf, and the warning)
    "lastwarn(''); X = sqrtm([0 1; 0 0]); [~, id] = lastwarn; fprintf('%d %s\\n', isinf(X(1, 2)), id);",
  ].join("\n"));
  assert.deepEqual(lines(out), ["1", "1 1", "1 1", "1 MATLAB:sqrtm:SingularMatrix", "1 MATLAB:sqrtm:SingularMatrix"]);
});

test("B2074 final round: funm never returns a silently wrong result on close, strongly coupled eigenvalues (Codex rounds 2-6 on #16548)", () => {
  // (Davies-Higham at the given TolBlk, as MATLAB: a block or scalar Parlett recurrence that compounds rounding
  // errors gives an inaccurate result, which the forward error estimate catches and funm returns with exitflag 1
  // and a warning, never with 0; each row prints whether the result is accurate or flagged, then the flags.
  // There is no retry with a wider TolBlk, since merging blocks can cross a branch cut of f (round 6, ruling))
  const out = run([
    // (eigenvalues 1 and 1.1 alternating, superdiagonal 3: 1.1 - 1 rounds just above the default TolBlk; the
    // reference -0.002207961145796794 is an independent 85-digit sine series, Codex rounds 2-3)
    "T = diag(repmat([1 1.1], 1, 6)) + 3*diag(ones(11, 1), 1); p = [2:12 1]; A = T(p, p);",
    "[F, k] = funm(A, @sin); fprintf('%d %d\\n', abs(F(12, 11) + 0.002207961145796794) < 1e-12 || k == 1, k);",
    "lastwarn(''); G = funm(T, @sin); msg = lastwarn; fprintf('%d\\n', abs(G(1, 12) + 0.002207961145796794) < 1e-12 || ~isempty(msg));",
    // (an upper bidiagonal matrix, eigenvalues 1:0.25:2 four times each and couplings 4, Codex round 4; the
    // references come from (expm(iB) - expm(-iB))/(2i) and its cosine)
    "B = diag(kron(1:0.25:2, ones(1, 4))) + 4*diag(ones(19, 1), 1); [F, k] = funm(B, @sin); [G, j] = funm(B, @cos);",
    "S = (expm(1i*B) - expm(-1i*B))/(2i); C = (expm(1i*B) + expm(-1i*B))/2; fprintf('%d %d %d\\n', abs(F(1, 20) - real(S(1, 20))) < 1e-12 || k == 1, abs(G(1, 20) - real(C(1, 20))) < 1e-12 || j == 1, k + j);",
    // (two 17-by-17 blocks, the product 289 taking the iterative sep estimate, whose adjoint solve was wrong;
    // 85-digit references from Codex, round 5)
    "I = eye(17); J = I + 3*diag(ones(16, 1), 1); A = [J I; zeros(17) 1.25*I]; [F, k] = funm(A, @sin); [G, j] = funm(A, @cos);",
    "fprintf('%d %d %d\\n', abs(F(1, 34) - 6.396342004682763e-8) < 1e-15 || k == 1, abs(G(1, 34) + 1.027276288525536e-7) < 1e-15 || j == 1, k + j);",
    "A = A + diag(repmat(0:16, 1, 2))/1024; [F, k] = funm(A, @sin); [G, j] = funm(A, @cos);",
    "fprintf('%d %d %d\\n', abs(F(1, 34) - 6.311373319531415e-8) < 1e-15 || k == 1, abs(G(1, 34) + 1.032509778842327e-7) < 1e-15 || j == 1, k + j);",
    // (eigenvalues 0.125 apart, every block 1-by-1: Parlett's scalar recurrence bypassed the estimate and gave
    // 0.306 against 1.29e-6 with flag 0 on every earlier revision, Codex round 5)
    "B = diag(1:0.125:3.375) + 4*diag(ones(19, 1), 1); [F, k] = funm(B, @sin); [G, j] = funm(B, @cos);",
    "fprintf('%d %d %d\\n', abs(F(1, 20) - 1.290810593e-6) < 1e-14 || k == 1, abs(G(1, 20) - 1.820750316e-6) < 1e-14 || j == 1, k + j);",
    // (f = sign(real(x)) x across 0: the retry merged the blocks either side of the branch cut and returned +5 for
    // -5 with flag 0, Codex round 6; now exactly -5.  The result is exact only because 1/8 and 5 make every step
    // exact: on T perturbed by 8 ulps the recurrence is off by 0.038, so it is flagged)
    "A = diag((-1.5:17.5)/8) + 5*diag([1 0 ones(1, 17)], 1); f = @(x, k) sign(real(x)).*((k == 0)*x + (k == 1));",
    "[F, k] = funm(A, f); fprintf('%d %d\\n', F(1, 2) == -5, k);",
    // (exp(-x) at eigenvalues near 22, entries about e^-22: the error check measured against an absolute floor
    // of 1 accepted a result 117% off with flag 0 on every earlier revision; it is now relative, Codex round 6)
    "B = diag(22 + (0:19)/8) - 5*diag(ones(19, 1), 1); [F, k] = funm(B, @(x, k) (-1)^k*exp(-x)); E = expm(-B);",
    "fprintf('%d %d\\n', norm(F - E, 1) / norm(E, 1) < 1e-8 || k == 1, k);",
    // (a nilpotent block of 13 next to 0.125, with a callback scaled by h = 1e-4: cos(h A) and cosh(h A) are about
    // 1e-60, but the block Parlett step's rounding gives 1809 and 2286, and a recomputation on a perturbed T moves by
    // only 8e-10, so it accepted them with flag 0; master refuses this input.  The forward error bound alone flags
    // them now, Codex round 7; the 85-digit references -9.622359e-61 and 9.622359e-61 are Codex's)
    "A = 4*diag(ones(13, 1), 1); A(14, 14) = 0.125; h = 1e-4; f = @(x, k) h^k*cos(h*x + k*pi/2);",
    "g = @(x, k) h^k*((mod(k, 2) == 0)*cosh(h*x) + (mod(k, 2) == 1)*sinh(h*x)); [F, k] = funm(A, f); [G, j] = funm(A, g);",
    "fprintf('%d %d %d\\n', abs(F(1, 14) + 9.622359e-61) < 1e-66 || k == 1, abs(G(1, 14) - 9.622359e-61) < 1e-66 || j == 1, k + j);",
    // (sign-type callbacks, analytic on each half-plane, on 2-by-2 matrices: eigenvalues straddling 0 within the
    // default TolBlk make one Taylor block about their mean, whose series isn't f at either eigenvalue; that gave
    // F(1,2) = 1 for 1/3 with flag 0, master's divided difference being right.  Now the 6 straddling cases are
    // flagged, and the other 12 exact with flag 0, Codex round 8)
    "fa = @(x, k) sign(real(x)).*((k == 0)*x + (k == 1)); fs = @(x, k) (k == 0)*sign(real(x)) + 0*x;",
    "P = [-0.01 0.02; -0.04 0.05; 0.03 -0.02; -0.2 0.3; 0.01 0.05; -0.05 -0.01; 1 1.05; -1 1; 0.5 0.52]; good = true; nf = 0; nx = 0;",
    "for r = 1:9, a = P(r, 1); b = P(r, 2); for c = {fa, fs}, f = c{1}; [F, k] = funm([a 1; 0 b], f); e = (f(b, 0) - f(a, 0))/(b - a); ok = abs(F(1, 2) - e) <= 1e-12*max(1, abs(e)); good = good && (ok || k == 1); nf = nf + k; nx = nx + (ok && k == 0); end, end",
    "fprintf('%d %d %d\\n', good, nf, nx);",
    // (numeric review's family on #16548: callbacks analytic on each side of 0, abs, sign, max(x,0), x|x| and
    // exp(x) for x > 0 (1 otherwise), eigenvalues straddling 0 inside one block at scales 1e-14 to 3e-2, couplings
    // 1e-3 to 1e3, 2-by-2 and 3-by-3: each result is the divided difference or flagged.  Comparing the series'
    // diagonal alone let funm([-1e-6 1000; 0 3e-6], abs) give 1000 for 500 with flag 0; the pairwise divided
    // differences and the series' derivatives at the eigenvalues now decide it)
    "fr = @(x, k) (real(x) > 0).*((k == 0)*x + (k == 1)); fq = @(x, k) sign(real(x)).*((k == 0)*x.^2 + (k == 1)*2*x + (k == 2)*2);",
    "fe = @(x, k) (real(x) > 0).*exp(x) + (real(x) <= 0).*(k == 0); C = {fa, fs, fr, fq, fe}; nw = 0;",
    "for s = [1e-14 1e-10 1e-6 1e-3 3e-2], for ab = [1 1; 1 3; 3 1; 1 1e-2; 1e-6 1]', for j = 1:5, f = C{j}; for c = [1 1e-3 1e3], a = -s*ab(1); b = s*ab(2); [F, k] = funm([a c; 0 b], f); e = c*(f(b, 0) - f(a, 0))/(b - a); nw = nw + (k == 0 && abs(F(1, 2) - e) > 1e-8*max(abs(e), max(abs([f(a, 0) f(b, 0)])))); end, end, end, end",
    "for s = [1e-10 1e-3 1e-2], for tr = [-1 2 3; -2 1 -3; 1 -1 2]', for j = 1:5, f = C{j}; v = s*tr'; [F, k] = funm([v(1) 1 0; 0 v(2) 1; 0 0 v(3)], f); d1 = @(p, q) (f(q, 0) - f(p, 0))/(q - p); e = (d1(v(2), v(3)) - d1(v(1), v(2)))/(v(3) - v(1)); sc = max(abs([e d1(v(1), v(2)) d1(v(2), v(3)) f(v, 0)])); nw = nw + (k == 0 && (abs(F(1, 3) - e) > 1e-8*sc || abs(F(1, 2) - d1(v(1), v(2))) > 1e-8*sc)); end, end, end",
    "[F, k] = funm([-1e-6 1000; 0 3e-6], fa); [G, j] = funm([-1e-9 1; 0 3e-9], fa); [H, i] = funm([-1e-16 1; 0 1e-14], fe);",
    "fprintf('%d %d %d %d %d %d %d\\n', nw, abs(F(1, 2) - 500) < 1e-9 || k == 1, abs(G(1, 2) - 0.5) < 1e-12 || j == 1, k, j, i, abs(H(1, 2) - 1) > 1e-3 || i == 1);",
    // (and analytic callbacks stay unflagged: x^3 on a conjugate pair on the imaginary axis, whose series at s = 0
    // starts with zero terms, and cos(x + k*pi/2), whose f'(0) is cos(pi/2) = 6e-17, at spreads 1e-14 and 1e-10;
    // numeric review's an.m on #16548 found them flagged by the derivative check)
    "fp = @(x, k) (k == 0)*x.^3 + (k == 1)*3*x.^2 + (k == 2)*6*x + (k == 3)*6 + 0*x; fc = @(x, k) cos(x + k*pi/2); nk = 0; ne = 0;",
    "for M = {[0.01i 1; 0 -0.01i], [1e-6i 1; 0 -1e-6i], [0 1; 0 1e-14], [0 1e3; 0 1e-10], [-1e-10 1 0; 0 1e-10 1; 0 0 3e-10]}, A = M{1}; [F, k] = funm(A, fp); [G, j] = funm(A, fc); C = (expm(1i*A) + expm(-1i*A))/2; nk = nk + k + j; ne = ne + (norm(F - A^3, 1) > 1e-12*max(norm(A^3, 1), 1e-300)) + (norm(G - C, 1) > 1e-12*norm(C, 1)); end",
    "fprintf('%d %d\\n', nk, ne);",
    // (x^p cut to 0 for |x| <= 0.001, on a Jordan chain of 4 at 0 beside an eigenvalue at 0.02..0.08: one Taylor
    // block, whose series is x^p's; for p = 3 its third derivative at 0 is 6 where f's is 0, so f(A) is not A^3 and
    // the result must be flagged, Codex on #16548 (orders 0..2 let it through with flag 0); for p = 4 and 5, f(A) is
    // A^p, exact, but the cut callback is not one analytic function across the block, and checking orders 0..m+1
    // at every eigenvalue flags it too: a false flag 1, which the ruling accepts; no case is wrong with flag 0)
    "nb = 0; n3 = 0; n45 = 0; for p = 3:5, for e = [0.02 0.05 0.08], for c = [0.5 1 2], A = c*diag(ones(4, 1), 1); A(5, 5) = e;",
    "  f = @(x, k) (abs(x) > 0.001).*(prod(p - k + 1:p)*x.^max(p - k, 0)*(k <= p)); [F, k] = funm(A, f); good = norm(F - A^p, 1) <= 1e-12*norm(A^p, 1);",
    "  nb = nb + (k == 0 && ~(good && p > 3)); n3 = n3 + (p == 3 && k == 1); n45 = n45 + (p > 3 && (k == 1 || good)); end, end, end",
    "fprintf('%d %d %d\\n', nb, n3, n45);",
    // (1 + x plus x^d for x > 0 only, on a d-fold eigenvalue at -e beside e: the branch shows only in derivatives at
    // the simple eigenvalue, so every order the block needs is checked there, and the rounding floor is not scaled
    // by r^-k, which hid it with flag 0, Codex on #16548; reference c^d e^d / (2e)^d)
    "nw = 0; for d = 2:7, for c = [1 2 4], for e = [1e-3 1e-2], n = d + 1; A = e*diag([-ones(1, d) 1]) + c*diag(ones(n - 1, 1), 1);",
    "  f = @(x, k) (k == 0)*(1 + x) + (k == 1) + (real(x) > 0).*(prod(d - k + 1:d)*x.^max(d - k, 0)*(k <= d)); [F, k] = funm(A, f);",
    "  x = c^d*e^d/(2*e)^d; nw = nw + (k == 0 && abs(F(1, n) - x) > 1e-8*max(1, abs(x))); end, end, end",
    "fprintf('%d\\n', nw);",
    // (x^q plus x^d for x > 0 only, on Jordan chains of 6..8 split between -0.002 and a repeated 0.001: the
    // branch's mismatch hides at low orders behind the x^q term and shows at higher ones, so orders 0..m+1 are
    // checked at every eigenvalue; Codex's spline5, q = 2, d = 5 on 4 + 2, gave 0 for 11 with flag 0 on #16548)
    "nw = 0; for n = 6:8, for na = 2:n - 2, for q = 0:3, for d = q + [1 2 4], A = diag([-0.002*ones(1, na) 0.001*ones(1, n - na)]) + 3*diag(ones(n - 1, 1), 1);",
    "  f = @(x, k) prod(q - k + 1:q)*x.^max(q - k, 0)*(k <= q) + (real(x) > 0).*(prod(d - k + 1:d)*x.^max(d - k, 0)*(k <= d));",
    "  g = @(x, k) prod(q - k + 1:q)*x.^max(q - k, 0)*(k <= q) + prod(d - k + 1:d)*x.^max(d - k, 0)*(k <= d); [F, k] = funm(A, f); [G, j] = funm(A, g);",
    "  nw = nw + (k == 0) + (j ~= 0) + (norm(G - (A^q + A^d), 1) > 1e-12*norm(A^q + A^d, 1)); end, end, end, end",
    "fprintf('%d\\n', nw);",
    // (a branch jump of relative 1e-9 between two analytic pieces, amplified by close eigenvalues and couplings:
    // the exact F(1,5) is -1 and F(1,9) about -5e14, Codex round 12 on #16548, and a relative sqrt(eps) tolerance
    // let both through as 0 and 256 with flag 0; the series is now held to rounding of its own sum; and jumps from
    // 1e-6 down to 1e-12 with flag 0 must be exact, against the analytic twin)
    "A = 0.001*diag([-1 -1 -1 1 1]) + 2*diag(ones(4, 1), 1); f = @(x, k) (1 + 1e-9*(real(x) > 0)).*((k == 0)*x + (k == 1)); [F, k] = funm(A, f);",
    "A = 0.01*diag([-ones(1, 5) ones(1, 4)]) + 2*diag(ones(8, 1), 1); g = @(x, k) prod(9 - k:8)*(10 + x).^max(8 - k, 0)*(k <= 8) + (real(x) > 0).*((k == 0)*x + (k == 1)); [G, j] = funm(A, g);",
    "nw = 0; for dl = [1e-6 1e-9 1e-12], for n = [5 7], A = 1e-3*diag([-ones(1, n - 2) 1 1]) + 2*diag(ones(n - 1, 1), 1);",
    "  h = @(x, k) (1 + dl*(real(x) > 0)).*((k == 0)*x + (k == 1)); [H, i] = funm(A, h); nw = nw + (i == 0); end, end",
    "fprintf('%d %d %d\\n', k, j, nw);",
    // (well-separated eigenvalues stay in their own blocks: a zero block next to 50, A^2 = 50 A, so sin(A) and
    // cos(A) have the entries sin(50) and cos(50)-1, exactly and unflagged, Codex round 3)
    "ok = true; for n = 8:12, A = zeros(n); A(:, n) = 50; [F, k] = funm(A, @sin); [G, j] = funm(A, @cos); ok = ok && abs(F(1, n) - sin(50)) < 1e-13 && abs(G(1, n) - (cos(50) - 1)) < 1e-13 && k == 0 && j == 0; end; fprintf('%d\\n', ok);",
    // (a strongly coupled, well separated matrix whose error bound is pessimistic stays unflagged and accurate)
    "C = diag(1:20) + 10*triu(ones(20), 1); [F, k] = funm(C, @exp); fprintf('%d %d\\n', norm(F - expm(C), 1) / norm(F, 1) < 1e-10, k);",
  ].join("\n"));
  assert.deepEqual(lines(out), ["1 1", "1", "1 1 2", "1 1 2", "1 1 2", "1 1 2", "1 1", "1 1", "1 1 2", "1 6 12", "0 1 1 1 1 1 1", "0 0", "0 9 18", "0", "0", "1 1 0", "1", "1 0"]);
});

test("B2074 round 5: the adjoint Sylvester solve against the dense Kronecker system (Codex round 5 on #16548)", () => {
  const r = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", [
    "import numpy as np, _matlab_matfun as mf",
    "m, k = 6, 5",
    "A = np.triu(np.arange(1, m * m + 1).reshape((m, m)) % 7 - 3.0) + 1j * np.triu(np.arange(m * m).reshape((m, m)) % 5 - 2.0) + 4 * np.eye(m)",
    "B = np.triu(np.arange(k * k).reshape((k, k)) % 3 - 1.0) + 0.5 * np.eye(k)",
    "C = (np.arange(m * k).reshape((m, k)) % 11 - 5.0) + 1j * (np.arange(m * k).reshape((m, k)) % 4)",
    "Y = mf._sylvester_adj(A, B, C)",
    "K = np.kron(np.eye(k), A) - np.kron(B.T, np.eye(m))",
    "r = np.conj(K.T) @ Y.T.reshape(-1) - C.T.reshape(-1)",
    "print(float(np.linalg.norm(r)) < 1e-12 * float(np.linalg.norm(C)), float(np.linalg.norm(Y)) > 0)",
  ].join("\n")], { encoding: "utf8" });
  assert.equal(r.trim(), "True True");
});
