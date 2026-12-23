import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// The deviations that sage-tests/test_integer_functions.deviations.md records (Sage 10.10's answers are there).
const cli = join(__dirname, "..", "src", "cli.js");

test("integer functions: true values where Sage 10.10 has another or none", () => {
  const program = `
print(prime_range(5/2), prime_range(2, 5/2), prime_range(2.5, 7.5), prime_range(sqrt(50)), prime_range(pi, 10), lcm(float(4), 6))
print(sigma(6, -1), sigma(6, -2), sum(1/d for d in divisors(6)), sum(1/d^2 for d in divisors(6)))
print(power_mod(2, 0, -1), divmod(1r, QQ(2)))
print(RealField(3)(1/3).log(3).exact_rational())
print(conway_polynomial(110017, 1), primitive_root(110017))
print(pow(2r, -1r), ~2r, pow(2r, 3r, -5r), [~k for k in range(1, 3)])
`;
  const out = execFileSync("node", [cli, "--sage", "-c", program], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), [
    "[2] [2] [3, 5, 7] [2, 3, 5, 7] [5, 7] 12.0", "2 25/18 2 25/18", "0 (1/2, 0)", "-1", "x + 110012 5", "1/2 1/2 3 [1, 1/2]",
  ]);
});

test("numbers without a common ring have no lcm; a nonzero real is a unit, whose only divisor is 1; one rounding of a complex logarithm", () => {
  const program = `
for f in (lambda: lcm(6.0, Mod(3, 8)), lambda: gcd([6.0, Mod(3, 8)]), lambda: divisors(6.5)):
    try:
        print(f())
    except TypeError:
        print("TypeError")
print(divisors(6.0), RealField(30, rnd='RNDU')(2).log(-2))
`;
  const out = execFileSync("node", [cli, "--sage", "-c", program], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), ["TypeError", "TypeError", "[1.00000000000000]", "[1.00000000000000] 0.046420324 - 0.21039362*I"]);
});
