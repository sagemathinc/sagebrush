import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const root = join(__dirname, "../..");

test("the Gauss-Legendre table of lib/_sage_ec.py is the rule computed from its definition", () => {
  const out = execFileSync("python3", ["-I", join(root, "scripts/gen-gauss-legendre.py"), "--check"], { encoding: "utf8" });
  assert.equal(out.trim(), "lib/_sage_ec.py has the rule");
});

test("the rule integrates polynomials up to degree 39, and not degree 40", () => {
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", `
from _sage_ec import _gauss_legendre
def error(k):  # relative, over [0, 1], where the integral of (k+1) t^k is 1
    return abs(_gauss_legendre(lambda t: (k + 1) * t ** k, 0.0, 1.0) - 1)
print(max(error(k) for k in range(40)) < 1e-14)
# over [-1, 1] the error in t^40 is 2^41 20!^4/(41 40!^2), about 2.8e-12
print(abs(_gauss_legendre(lambda t: t ** 40, -1.0, 1.0) - 2 / 41))
`], { encoding: "utf8" }).trim().split("\n");
  assert.equal(out[0], "True");
  const missed = Number(out[1]), f = (n: number): number => (n < 2 ? 1 : n * f(n - 1));
  const exact = (2 ** 41 * f(20) ** 4) / (41 * f(40) ** 2);
  assert.ok(Math.abs(missed / exact - 1) < 1e-3, `${missed}, not ${exact}`);
});
