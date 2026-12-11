import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Audit B2070 (MATLAB round with digits): significant-digit rounding of tiny
// and exact values, complex parts rounded as the real path rounds them, and a
// rounding type that is one text.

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

test("round(x, n, 'significant'): a tiny double is not NaN, an exact result stays exact", () => {
  const out = lines(run([
    "fprintf('%.17g\\n', round(1e-300, 10, 'significant'), round(1e-300, 9, 'significant'), round(100000, 1, 'significant'));",
    "fprintf('%.17g\\n', round(123456, 2, 'significant'), round(-0.000123456, 3, 'significant'), round(5e-324, 1, 'significant'));",
    "fprintf('%d\\n', round(100000, 1, 'significant') == 100000);",
  ].join("\n")));
  assert.deepEqual(out, ["1e-300", "1e-300", "100000",
    "120000", "-0.00012300000000000001", "4.9406564584124654e-324", "1"]);
});

test("complex round with digits: each part rounded as the real path rounds it", () => {
  const out = lines(run([
    "fprintf('%d %d\\n', imag(round(complex(0, 0.351), 2)) == round(0.351, 2), real(round(complex(0.351, 7), 2)) == round(0.351, 2));",
    "z = round(complex(12.34, 0.05678), 2, 'significant'); fprintf('%.17g %.17g\\n', real(z), imag(z));",
    "z = round(complex(1, 100), 1, 'significant'); fprintf('%g %g\\n', real(z), imag(z));",
    "z = round(complex(1.26, Inf), 1); fprintf('%g %g\\n', real(z), imag(z));",
    "z = round(single(complex(0.351, -2.449)), 2); fprintf('%s %d %d\\n', class(z), real(z) == single(0.35), imag(z) == single(-2.45));",
  ].join("\n")));
  assert.deepEqual(out, ["1 1", "12 0.057000000000000002", "1 100", "1.3 Inf", "single 1 1"]);
});

test("round's rounding type: a character matrix is refused", () => {
  const out = lines(run([
    "try, round(2.56, 1, ['deci'; 'mals']), disp('accepted'), catch e, disp('refused'), end",
    "fprintf('%g %g\\n', round(2.56, 1, 'decimals'), round(2.56, 1, \"significant\"));",
  ].join("\n")));
  assert.deepEqual(out, ["refused", "2.6 3"]);
});
