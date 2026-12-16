import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Audit B1541 (MATLAB qr/chol): an unsuccessful sparse [R,p] = chol returns the
// partial factor MATLAB's chol page describes, q-by-n (n-by-q for 'lower'), q = p-1.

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

test("sparse [R,p] = chol of a non-positive-definite matrix: the q-by-n partial factor", () => {
  const out = lines(run([
    "S = sparse(diag([4 -1 9]));",
    "[R, p] = chol(S); fprintf('%d %d %d %d | ', p, size(R), issparse(R)); fprintf('%g ', full(R)); fprintf('\\n');",
    "[L, p] = chol(S, 'lower'); fprintf('%d %d %d %d | ', p, size(L), issparse(L)); fprintf('%g ', full(L)); fprintf('\\n');",
    "A = sparse([4 2 1 0; 2 5 3 1; 1 3 -9 2; 0 1 2 6]);",
    "[R, p] = chol(A); q = p - 1; D = full(R'*R - A); fprintf('%d %d %d %d\\n', p, size(R), max(max(abs(D(1:q, :)))) < 1e-12 && max(max(abs(D(:, 1:q)))) < 1e-12);",
    "fprintf('%g ', full(R)); fprintf('\\n');",
    "[L, p] = chol(A, 'lower'); D = full(L*L' - A); fprintf('%d %d %d %d\\n', p, size(L), max(max(abs(D(1:q, :)))) < 1e-12 && max(max(abs(D(:, 1:q)))) < 1e-12);",
    "[R, p] = chol(sparse([-1 2; 2 3])); fprintf('%d %d %d\\n', p, size(R));",
    "[L, p] = chol(sparse([-1 2; 2 3]), 'lower'); fprintf('%d %d %d\\n', p, size(L));",
    "[R, p] = chol(sparse([4 2; 2 3])); fprintf('%d %d %d\\n', p, size(R));",
    "[R, p] = chol([4 2 1; 2 5 3; 1 3 -9]); fprintf('%d %d %d\\n', p, size(R));",
  ].join("\n")));
  assert.deepEqual(out, [
    "2 1 3 1 | 2 0 0",
    "2 3 1 1 | 2 0 0",
    "3 2 4 1",
    "2 0 1 2 0.5 1.25 0 0.5",
    "3 4 2 1",
    "1 0 2",
    "1 2 0",
    "0 2 2",
    "3 2 2",
  ]);
});

test("sparse single [R,p] = chol: the partial factor is q-by-n, n-by-q for 'lower' (Codex round 1 on #16547)", () => {
  const out = lines(run([
    "S = sparse(single([4 2; 2 -1]));",
    "[R, p] = chol(S); fprintf('%d %d %d %s | ', p, size(R), class(R)); fprintf('%g ', full(R)); fprintf('\\n');",
    "[L, p] = chol(S, 'lower'); fprintf('%d %d %d %s | ', p, size(L), class(L)); fprintf('%g ', full(L)); fprintf('\\n');",
    "A = sparse(single([4 2 1 0; 2 5 3 1; 1 3 -9 2; 0 1 2 6]));",
    "[R, p] = chol(A); fprintf('%d %d %d | ', p, size(R)); fprintf('%g ', full(R)); fprintf('\\n');",
    "[L, p] = chol(A, 'lower'); fprintf('%d %d %d %d\\n', p, size(L), isequal(full(L), full(R)'));",
    "[R, p] = chol(sparse(single([-1 2 0; 2 3 1; 0 1 4]))); fprintf('%d %d %d\\n', p, size(R));",
  ].join("\n")));
  assert.deepEqual(out, [
    "2 1 2 single | 2 1",
    "2 2 1 single | 2 1",
    "3 2 4 | 2 0 1 2 0.5 1.25 0 0.5",
    "3 4 2 1",
    "1 0 3",
  ]);
});
