import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Wrong answers found by running external MATLAB code (the coverage corpora),
// each fixed to what the function's documentation page shows, or to Octave's
// value where the page shows none (asin and acos beyond 1).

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

// Audit B1576: rank, null, orth and cond against their MathWorks pages.

test("rank: the default cutoff max(size(A))*eps(norm(A)) in A's class, and an explicit single tol", () => {
  const out = run([
    "fprintf('%d ', rank(single(diag([1 2^-24]))), rank(diag([1.75 5*2^-53])), rank(2^1023*eye(2)), rank(magic(4)), rank(single(magic(4)))); fprintf('\\n');",
    "fprintf('%d ', rank(single([1 1]), single(sqrt(2))), sum(svd(single([1 1])) > single(sqrt(2))), rank([1 1], single(sqrt(2))), rank([1 1], sqrt(2))); fprintf('\\n');",
    "fprintf('%d ', rank(diag([1 1e-15 1 1])), rank(diag([1 1e-15 1 1]), 1e-14)); fprintf('\\n');",
  ].join("\n"));
  assert.deepEqual(lines(out), ["1 2 2 3 3", "0 0 1 0", "4 3"]);
});

test("null and orth: the explicit tolerance of the pages' hilb(7) examples", () => {
  const out = run([
    "fprintf('%d ', size(null(hilb(7), 1e-4)), size(orth(hilb(7), 1e-4)), size(null(hilb(7))), size(orth(hilb(7)))); fprintf('\\n');",
    "fprintf('%d ', size(null(single([1 1]), single(sqrt(2)))), size(orth(single([1 1]), single(sqrt(2))))); fprintf('\\n');",
  ].join("\n"));
  assert.deepEqual(lines(out), ["7 3 7 4 7 0 7 7", "2 2 1 0"]);
});

test("cond: Frobenius at extreme scales, singular, empty, nonfinite and sparse inputs", () => {
  const out = run([
    "fprintf('%.17g ', cond(2^540, 'fro'), cond(2^-540, 'fro'), norm(2^540, 'fro'), cond(2^-1030*[1 2;3 4], 1)/cond([1 2;3 4], 1), cond([1e308 1e308;-1e308 1e308], 1)); fprintf('\\n');",
    "fprintf('%g ', cond(0, 1), cond(0, 'fro'), cond(0, Inf), cond(0)); fprintf('\\n');",
    "fprintf('%g ', cond([]), cond([], 1), cond([], 'fro'), cond(zeros(0, 3))); fprintf('\\n');",
    "fprintf('%g ', cond([1 0;0 Inf]), cond([1 0;0 NaN], 1), cond([1 0;0 Inf], 'fro'), cond([NaN 1;2 3], Inf)); fprintf('\\n');",
    "S = sparse([1 1;0 1]); c = condest(S); fprintf('%d ', cond(S) == c, cond(S, 1) == c, cond(S, 2) == c, cond(S, 'fro') == c, cond(S, Inf) == c); fprintf('\\n');",
    "fprintf('%.17g ', cond(magic(3), 1), cond(magic(3), Inf), cond([2 0;0 0.5]), cond([2 0;0 0.5], 'fro')); fprintf('\\n');",
  ].join("\n"));
  assert.deepEqual(lines(out), [
    "1 1 3.5991310356345571e+162 1 2",
    "Inf Inf Inf Inf",
    "0 0 0 0",
    "NaN NaN NaN NaN",
    "1 1 1 1 1",
    "5.333333333333333 5.333333333333333 4 4.25",
  ]);
});
