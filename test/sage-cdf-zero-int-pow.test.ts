import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// A zero CDF base to a negative integer power past a double's range is +infinity,
// as Sage 10.10's for an Integer exponent. Sage raises OverflowError for a Python
// int there; Sagebrush's Integer is Python's int, so it gives Sage's Integer result
// for both (a known difference, sage-tests/test_aa_zero_pow_b1876.deviations.md).
test("CDF(-0.0)^-(2^1024+1) is +infinity for an Integer and a Python int exponent", () => {
  const src = [
    "for b in [CDF(-0.0), CDF(-0.0, -0.0)]:",
    "    for k in [2**1024 - 1, 2**1024 + 1]:",
    "        for e in [Integer(-k), int(-k)]:",
    "            z = b**e",
    "            print(float(z.real()), float(z.imag()))",
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--sage"], { input: src, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "inf 0.0\n".repeat(8));
});
