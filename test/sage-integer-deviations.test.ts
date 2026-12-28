import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// The deviations that sage-tests/test_integer_functions.deviations.md records (Sage 10.10's answers are there).
const cli = join(__dirname, "..", "src", "cli.js");

test("integer functions: true values where Sage 10.10 has another or none", () => {
  const program = `
print(sigma(6, -1), sigma(6, -2), sum(1/d for d in divisors(6)), sum(1/d^2 for d in divisors(6)))
print(divmod(1r, QQ(2)))
print(RealField(3)(1/3).log(3).exact_rational())
print(conway_polynomial(110017, 1), primitive_root(110017))
print(pow(2r, -1r), ~2r, pow(2r, 3r, -5r))
def inverse(n): return ~n
print(inverse(3))
`;
  const out = execFileSync("node", [cli, "--sage", "-c", program], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), [
    "2 25/18 2 25/18", "(1/2, 0)", "-1", "x + 110012 5", "1/2 -3 3", "-4",
  ]);
});

test("a real number and a residue without a common ring have no gcd in a list; a nonzero real is a unit, whose only divisor is 1; one rounding of a complex logarithm", () => {
  const program = `
for f in (lambda: lcm(6.0, Mod(3, 8)), lambda: gcd([6.0, Mod(3, 8)]), lambda: divisors(6.5)):
    try:
        print(f())
    except TypeError:
        print("TypeError")
print(divisors(6.0), RealField(30, rnd='RNDU')(2).log(-2))
`;
  const out = execFileSync("node", [cli, "--sage", "-c", program], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), ["6", "TypeError", "[1.00000000000000]", "[1.00000000000000] 0.046420324 - 0.21039362*I"]);
});

// (Sage 10.10's answers. In the CPython package an Integer before one of these gives the wider type, so the shared
// sage-tests/test_integer_names_numpy.sage compares only the values: design/sage-deviations.md)
test("an Integer before a NumPy number of a small float type keeps that type, after it the type is float64, by a literal or a name", () => {
  const program = `
import numpy as np
for T in (np.float32, np.float64, np.complex64):
    print(T.__name__, *(type(x).__name__ for x in (2 + T(1), T(1) + 2, 2*T(1), 2 - T(1), 2/T(1))))
def fold(L):
    s = 1
    for x in L: s += x
    p = 1
    for x in L: p = p*x
    return type(s).__name__, type(p).__name__
print(fold(np.array([1, 2], dtype='float32')))
`;
  const out = execFileSync("node", [cli, "--sage", "-c", program], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), [
    "float32 float32 float64 float32 float32 float32", "float64 float64 float64 float64 float64 float64",
    "complex64 complex64 complex128 complex64 complex64 complex64", "('float32', 'float32')",
  ]);
});
