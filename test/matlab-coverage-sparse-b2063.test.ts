import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

test("sparse (audit B2063): a single solve that rounds to zero stores no entry; empty logical triplets stay logical; singular warning identifier; spdiags validation", () => {
  const out = run([
    "A = sparse(single(2^100*eye(2))); B = sparse(single([2^-100; 0])); X = A\\B;",
    "[i, j, v] = find(X); fprintf('%d %d %s\\n', nnz(X), numel(i), class(X));",
    "Y = sparse([], [], false(0, 1), 1, 1); fprintf('%s %d %d\\n', class(Y), islogical(Y), nnz(Y));",
    "warning('off', 'MATLAB:singularMatrix'); lastwarn('', ''); X = sparse([1 0; 0 0])\\[1; 1]; [msg, id] = lastwarn; fprintf('[%s]\\n', id);",
    "try, spdiags(1, 0, -1, 2); disp('accepted'), catch e, disp(e.message), end",
    "try, spdiags(1, 0, -0.5, 2); disp('accepted'), catch e, disp(e.message), end",
    "try, spdiags(1, 0, 2, -0.5); disp('accepted'), catch e, disp(e.message), end",
    "try, spdiags(1, 0, 1.5, 2); disp('accepted'), catch e, disp(e.message), end",
    "try, spdiags(1, 0, 2, 1.5); disp('accepted'), catch e, disp(e.message), end",
    "fprintf('%d ', size(spdiags(1, 0, 0, 2)), size(spdiags(1, 0, 2, 0))); fprintf('\\n');",
    "try, spdiags(1, 0, 1, 1, 2); disp('accepted'), catch e, disp(e.message), end",
    "S = spdiags([1 2 3]', 0, 3, 3); fprintf('%g ', full(diag(S))); fprintf('\\n');",
  ].join("\n"));
  assert.deepEqual(lines(out), [
    "0 0 single",
    "logical 1 0",
    "[MATLAB:singularMatrix]",
    "Size inputs must be nonnegative integers.",
    "Size inputs must be nonnegative integers.",
    "Size inputs must be nonnegative integers.",
    "Size inputs must be nonnegative integers.",
    "Size inputs must be nonnegative integers.",
    "0 2 2 0",
    "Too many input arguments.",
    "1 2 3",
  ]);
});

test("spdiags(B, d, m, n): complex and empty sizes refused, huge sizes beyond the maximum array size (#16736)", () => {
  // (3+1i was read as its real part, 3; [] raised an index error; 1e20 overflowed with "Python int too large to convert
  // to C long")
  const out = run([
    "for s = {3+1i, []}, try, spdiags(1, 0, s{1}, 3); disp('accepted'), catch e, disp(e.identifier), end, end",
    "try, spdiags(1, 0, 3, 3+1i); disp('accepted'), catch e, disp(e.identifier), end",
    "for s = {\"3\", '3', sparse(1, 1, 3+1i, 2^40, 1), sparse([3 3])}, try, spdiags(1, 0, s{1}, 3); disp('accepted'), catch e, disp(e.identifier), end, end",
    "try, spdiags(1, 0, 3, sparse(1, 1, 3+1i, 2^40, 1)); disp('accepted'), catch e, disp(e.identifier), end",
    "fprintf('%d %d\\n', size(spdiags(1, 0, sparse(3), 2)));",
    "try, spdiags(1, 0, 1e20, 3); disp('accepted'), catch e, disp(e.message), end",
    "try, spdiags(1, 0, 3, 1e20); disp('accepted'), catch e, disp(e.message), end",
    "try, spdiags(1, 0, 1e20, 0); disp('accepted'), catch e, disp(e.message), end",
    "fprintf('%d %d\\n', size(spdiags(1, 0, 3, 4)));",
  ].join("\n"));
  assert.deepEqual(lines(out), [
    "MATLAB:spdiags:InvalidSize",
    "MATLAB:spdiags:InvalidSize",
    "MATLAB:spdiags:InvalidSize",
    "MATLAB:spdiags:InvalidSize",
    "MATLAB:spdiags:InvalidSize",
    "MATLAB:spdiags:InvalidSize",
    "MATLAB:spdiags:InvalidSize",
    "MATLAB:spdiags:InvalidSize",
    "3 2",
    "Requested 1e+20x3 sparse matrix exceeds the maximum allowed size.",
    "Requested 3x1e+20 sparse matrix exceeds the maximum allowed size.",
    "Requested 1e+20x0 sparse matrix exceeds the maximum allowed size.",
    "3 4",
  ]);
});
