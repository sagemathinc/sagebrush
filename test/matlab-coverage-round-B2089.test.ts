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

test("round(x, n): ties as round's page shows them, on the decimal value, half away from zero (Codex round 1 on #16547)", () => {
  const out = lines(run([
    "fprintf('%.17g ', round(1.015:5.015, 2)); fprintf('\\n');",
    "fprintf('%.17g ', round(-(1.015:5.015), 2)); fprintf('\\n');",
    "fprintf('%.17g ', round(1.5e-35, 35), round(-1.5e-35, 35), round(1.5e-35, 1, 'significant'), round(-1.5e-35, 1, 'significant')); fprintf('\\n');",
    "fprintf('%.17g ', round(2.05, 1), round(2.05 - eps(2.05), 1), round(112.05 - 110, 1), round(2.5, 0), round(-2.5, 0), round(0.125, 2), round(-0.125, 2)); fprintf('\\n');",
    "z = round(complex(1.015, -2.015), 2); fprintf('%.17g %.17g\\n', real(z), imag(z));",
    "z = round(complex(-1.5e-35, 2.015), 35); fprintf('%.17g %.17g\\n', real(z), imag(z));",
  ].join("\n")));
  assert.deepEqual(out, [
    "1.02 2.02 3.02 4.0199999999999996 5.0199999999999996",
    "-1.02 -2.02 -3.02 -4.0199999999999996 -5.0199999999999996",
    "2e-35 -2e-35 2e-35 -2e-35",
    "2.1000000000000001 2 2 3 -3 0.13 -0.13",
    "1.02 -2.02",
    "-2e-35 2.0150000000000001",
  ]);
});

test("round(x, n, 'significant'): n must be a positive integer (#16558)", () => {
  // (round's page: with 'significant', n must be a positive integer; n = 0 rounded 5.18 to 10 and n = -1 to 0, while
  // 'decimals' takes any integer, 0 and negative ones too)
  const out = lines(run([
    "for n = [0 -1 -3], try, round(5.18, n, 'significant'); disp('accepted'), catch e, disp(e.message), end, end",
    "fprintf('%g %g %g\\n', round(5.18, 1, 'significant'), round(5.18, 0), round(5.18, -1));",
  ].join("\n")));
  const msg = "round: with 'significant', the number of digits must be a positive integer.";
  assert.deepEqual(out, [msg, msg, msg, "5 5 10"]);
});
