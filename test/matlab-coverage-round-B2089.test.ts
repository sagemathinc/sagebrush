import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Audit B2089 (MATLAB round with digits, a second pass): subnormals and digit
// counts beyond the doubles' powers of ten, the decade of a value just below a
// power of ten, and exact multiples kept unchanged.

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

test("round with digits: subnormals and digit counts past 10^308 return the input", () => {
  const out = lines(run([
    "fprintf('%d %d %d %d\\n', round(1e-310, 1, 'significant') == 1e-310, round(1, 310, 'significant') == 1, round(1, 309) == 1, round(-1e-310, 400) == -1e-310);",
    "fprintf('%.17g %.17g\\n', round(1.5e-310, 1, 'significant'), round(5, -400));",
  ].join("\n")));
  assert.deepEqual(out, ["1 1 1 1", "1.9999999999999939e-310 0"]);
});

test("round(x, n, 'significant'): the decade of a value just below a power of ten", () => {
  const out = lines(run([
    "fprintf('%.17g\\n', round(999999999999999.5, 16, 'significant'), round(999999999999999.5, 15, 'significant'), round(99.95, 3, 'significant'));",
  ].join("\n")));
  assert.deepEqual(out, ["999999999999999.5", "1000000000000000", "100"]);
});

test("round(x, n): an exact multiple of 10^-n is unchanged", () => {
  const out = lines(run([
    "fprintf('%.17g\\n', round(0.375, 27), round(2^50 - 0.5, 1), round(2^52 + 1, 3), round(1e308, 1), round(0.1, 30));",
    "fprintf('%d\\n', isequal(round([0.375 -0.625 2^-40], 40), [0.375 -0.625 2^-40]));",
  ].join("\n")));
  assert.deepEqual(out, ["0.375", "1125899906842623.5", "4503599627370497", "1e+308", "0.10000000000000001", "1"]);
});
