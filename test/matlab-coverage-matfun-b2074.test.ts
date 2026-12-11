import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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

test("B2074 P2: second outputs, funm's options and the documented warnings", () => {
  const out = run([
    "[L, k] = logm(1); [X, r] = sqrtm(1); [F, e] = funm(0, @exp); fprintf('%g %g %g %g %g %g\\n', L, k, X, r, F, e);",
    "fprintf('%g\\n', funm(0, @exp, struct('Display', 'off')));",
    "lastwarn(''); L = logm(-1); [~, id] = lastwarn; fprintf('%s %g\\n', id, imag(L));",
    "lastwarn(''); X = sqrtm(diag([1 0])); [~, id] = lastwarn; fprintf('%s\\n', id);",
    "lastwarn(''); [X, r] = sqrtm(diag([1 0])); [~, id] = lastwarn; fprintf('[%s] %g\\n', id, r);",
  ].join("\n"));
  assert.deepEqual(lines(out), ["0 0 1 0 1 0", "1", "MATLAB:logm:nonPosRealEig 3.14159", "MATLAB:sqrtm:SingularMatrix", "[] 0"]);
});
