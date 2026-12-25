import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

// CPython 3.14.10, SciPy 1.18.1, NumPy 2.5.1 (test/numpy-oracle.ts), Matplotlib 3.11.1 with Agg.
for (const suite of ["cases", "examples"]) {
  test(`scipy.fft ${suite} match SciPy 1.18.1`, () => {
    const file = join(__dirname, "../../test/scipy_fft_" + suite);
    const got = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), file + ".py"], { encoding: "utf8" });
    // The CLI reports each saved figure. Agg has no corresponding terminal output.
    assert.equal(got.match(/^<Figure .*$/gm)?.length ?? 0, suite === "examples" ? 10 : 0);
    assert.equal(got.replace(/^(?:<Figure |Saved .*figure-\d+\.svg |\(figures are removed).*\n/gm, ""),
      readFileSync(file + ".out", "utf8"));
  });
}
