import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Audit B2034 (MATLAB fzero): a function that returns single only at the zero
// leaves the double x the zero was found at (fval is single); x is single
// when x0 is, or when the values the steps are made from are.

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
const runFiles = (files: Record<string, string>, main: string) => {
  const d = mkdtempSync(join(tmpdir(), "sb-cov-"));
  try {
    for (const [n, t] of Object.entries(files)) writeFileSync(join(d, n), t);
    return execFileSync(process.execPath, [__dirname + "/../src/cli.js", main],
      { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};

test("fzero: a single value only at the zero keeps the double x it was found at", () => {
  const out = lines(runFiles({
    "audit_mixed_zero.m": "function y = audit_mixed_zero(x)\ny = double(x) - 16777217;\nif y == 0\n  y = single(y);\nend\nend\n",
    "main.m": [
      "[x, fv, ef] = fzero(@audit_mixed_zero, [16777214 16777220]);",
      "fprintf('%.17g %s %g %s %g %g\\n', x, class(x), fv, class(fv), ef, audit_mixed_zero(x));",
      "[x, fv, ef] = fzero(@audit_mixed_zero, 16777210);",
      "fprintf('%.17g %s %g %s %g\\n', x, class(x), fv, class(fv), ef);",
      "[x, fv] = fzero(@(x) cosh(x) - 2*sinh(x), single(1)); fprintf('%s %s\\n', class(x), class(fv));",
      "[x, fv] = fzero(@(x) single(x - 1/3), [0 1]); fprintf('%s %s\\n', class(x), class(fv));",
      "[x, fv] = fzero(@(x) x - 1/3, [0 1]); fprintf('%s %s\\n', class(x), class(fv));",
    ].join("\n"),
  }, "main.m"));
  assert.deepEqual(out, [
    "16777217 double 0 single 1 0",
    "16777217 double 0 single 1",
    "single single",
    "single single",
    "double double",
  ]);
});
