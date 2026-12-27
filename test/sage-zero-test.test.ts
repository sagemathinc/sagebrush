// is_zero() and bool(== 0) of symbolic expressions (#22009): multiple-angle and addition formulas are proved zero, and
// what isn't zero is never called zero.  The engine's own rows: engine/sym/tests/zero_test.rs.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const CLI = __dirname + "/../src/cli.js";
function sage(src: string): string[] {
  const r = spawnSync(process.execPath, [CLI, "--sage", "-c", 'var("x y z a b")\n' + src], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trimEnd().split("\n");
}
const answers = (rows: string[]) =>
  sage(rows.map((e) => `f = ${e}; print(f.is_zero(), bool(f == 0), bool(f != 0), f._zero_status())`).join("\n"));

// Sage 10.10: True for each, from is_zero() and from bool(== 0)
const ZERO = [
  "exp(x+I*pi) + exp(x)",
  "exp(x+I*pi/2) - I*exp(x)",
  "exp(x*y+I*pi) + exp(x*y)",
  "exp(x+I*pi/3) - (1/2+I*sqrt(3)/2)*exp(x)",
  "exp(x+I*pi/4) - (1+I)/sqrt(2)*exp(x)",
  "sin(2*x) - 2*sin(x)*cos(x)",
  "cos(2*x) - cos(x)^2 + sin(x)^2",
  "cos(2*x) - 2*cos(x)^2 + 1",
  "cos(2*x) - 1 + 2*sin(x)^2",
  "sin(3*x) - 3*sin(x) + 4*sin(x)^3",
  "cos(3*x) - 4*cos(x)^3 + 3*cos(x)",
  "cos(5*x) - 16*cos(x)^5 + 20*cos(x)^3 - 5*cos(x)",
  "sin(4*x) - 4*sin(x)*cos(x)*cos(2*x)",
  "sin(10*x) - 2*sin(5*x)*cos(5*x)",
  "sin(x+y) - sin(x)*cos(y) - cos(x)*sin(y)",
  "cos(x-y) - cos(x)*cos(y) - sin(x)*sin(y)",
  "sin(x+y+z) - sin(x+y)*cos(z) - cos(x+y)*sin(z)",
  "2*sin(x)*cos(y) - sin(x+y) - sin(x-y)",
  "tan(2*x) - 2*tan(x)/(1 - tan(x)^2)",
  "tan(x+y) - (tan(x)+tan(y))/(1 - tan(x)*tan(y))",
  "sec(x)^2 - 1 - tan(x)^2",
  "cot(x) - tan(x) - 2*cot(2*x)",
  "csc(2*x) - 1/(2*sin(x)*cos(x))",
  "sin(3*x)/sin(x) - 2*cos(2*x) - 1",
  "a*sin(2*x) - 2*a*sin(x)*cos(x)",
  "(x+1)*(cos(2*x) - 2*cos(x)^2 + 1)",
  "sin(2*x*y) - 2*sin(x*y)*cos(x*y)",
  "cos(2*x^2) - 1 + 2*sin(x^2)^2",
  "sin(2*sqrt(x)) - 2*sin(sqrt(x))*cos(sqrt(x))",
  "sin(x+pi/3) - sin(x)/2 - sqrt(3)/2*cos(x)",
  "sin(x+pi/4) - (sin(x)+cos(x))/sqrt(2)",
  "sin(x+pi/7) - sin(x)*cos(pi/7) - cos(x)*sin(pi/7)",
  "sin(x) + sin(x+2*pi/3) + sin(x+4*pi/3)",
  "sin(x)^4 - (3 - 4*cos(2*x) + cos(4*x))/8",
  "sin(x)^4 + cos(x)^4 - 1 + sin(2*x)^2/2",
  "sinh(2*x) - 2*sinh(x)*cosh(x)",
  "cosh(2*x) - cosh(x)^2 - sinh(x)^2",
  "sinh(x+y) - sinh(x)*cosh(y) - cosh(x)*sinh(y)",
  "tanh(2*x) - 2*tanh(x)/(1 + tanh(x)^2)",
  "exp(I*x) - cos(x) - I*sin(x)",
  "cos(x) - (exp(I*x) + exp(-I*x))/2",
  "sin(x)^2 + cos(x)^2 - 1",
  "sqrt(2) + sqrt(3) - sqrt(5+2*sqrt(6))",
  "exp(2*x) - exp(x)^2",
  "(x+1)^8 - expand((x+1)^8)",
  "log(sin(2*x)) - log(2*sin(x)*cos(x))",
  "sqrt(sin(2*x)) - sqrt(2*sin(x)*cos(x))",
  // a denominator that is proved not to be zero by its value at a point
  "tan(2*sqrt(x)) - 2*tan(sqrt(x))/(1 - tan(sqrt(x))^2)",
  "tanh(2*sqrt(x)) - 2*tanh(sqrt(x))/(1 + tanh(sqrt(x))^2)",
  "tan(2*log(x)) - 2*tan(log(x))/(1 - tan(log(x))^2)",
  "tan(2*exp(x)) - 2*tan(exp(x))/(1 - tan(exp(x))^2)",
  "tan(2/x) - 2*tan(1/x)/(1 - tan(1/x)^2)",
  "sin(2*sqrt(x))/sin(sqrt(x)) - 2*cos(sqrt(x))",
  "(sin(2*x) - 2*sin(x)*cos(x))/(x + pi)",
  "(sin(2*x) - 2*sin(x)*cos(x))/sin(1)",
  "(sin(2*x) - 2*sin(x)*cos(x))/(x + sqrt(2))",
  "tan(x+pi/4) - (tan(x)+1)/(1 - tan(x))",
  "tan(x+pi/3) - (tan(x)+sqrt(3))/(1 - sqrt(3)*tan(x))",
];
// zero, where Sage 10.10 answers False: design/sage-deviations.md, "Trigonometric identities Sage does not prove"
const ZERO_NOT_IN_SAGE = [
  "sin(x) - 2*sin(x/2)*cos(x/2)",
  "cos(x) - 1 + 2*sin(x/2)^2",
  "sin(x) - 3*sin(x/3) + 4*sin(x/3)^3",
  "cos(x/2)*sin(x/3) - (sin(5*x/6) - sin(x/6))/2",
  "tan(x/2) - sin(x)/(1 + cos(x))",
  "sin(2*x+y) - 2*sin(x)*cos(x)*cos(y) - cos(2*x)*sin(y)",
  "sin(2*(x+y)) - 2*sin(x+y)*cos(x+y)",
  "cos(a*x+b)^2 - (1 + cos(2*a*x+2*b))/2",
  "sin(2) - 2*sin(1)*cos(1)",
  "cos(4) - 2*cos(2)^2 + 1",
  "cosh(x) + sinh(x) - exp(x)",
  "cot(x+pi/4) - (cot(x)-1)/(cot(x)+1)",
];
// not zero: False in Sage 10.10 too
const NOT_ZERO = [
  "sin(2*x) - 2*sin(x)*cos(x) + 1/10^50",
  "cos(2*x) - 2*cos(x)^2 + 1 + x/10^50",
  "sin(x)",
  "sin(2*x) + 2*sin(x)*cos(x)",
  "cos(3*x) - 4*cos(x)^3 + 2*cos(x)",
  "sin(x+y) - sin(x) - sin(y)",
  "cos(2*x) - 2*cos(x)^2 + 1 + a",
  "sin(x) - 2*sin(x/2)",
  "sin(x+pi/3) - sin(x)",
  "sin(2) - 2*sin(1)",
  "tan(2*x) - 2*tan(x)/(1 + tan(x)^2)",
  "cosh(x) - cos(x)",
  "sin(100*x) - 100*sin(x)",
  "exp(I*x) - cos(x) + I*sin(x)",
  "cos(10^20*x) - 1",
  "sqrt(1 - cos(x)^2) - sin(x)",
  "sqrt(x^2) - x",
  "tan(2*sqrt(x)) - 2*tan(sqrt(x))/(1 + tan(sqrt(x))^2)",
  "tan(x+pi/4) - (tan(x)+1)/(1 + tan(x))",
  "1 + 1/(x + pi)",
  // a denominator that is zero only once it is rewritten
  "1 + 1/(sinh(x)/x + cosh(x)/x - exp(x)/x)",
  "(sin(x)^2 + cos(x)^2 - 1)/(cos(2*x) - 2*cos(x)^2 + 1)",
  // zero for the decimals, not for the doubles: 0.3 is not 3 times 0.1
  "sgn(0.29*x - 29) - sgn(29*x/100 - 29)",
  "sin(0.3*x) - 3*sin(0.1*x) + 4*sin(0.1*x)^3",
  // the last term is 1, and a rounded sum absorbs it
  "1e20*sin(2*x)^2 + 1e20*cos(2*x)^2 - 1e20 + 1/(sin(x)^2 + cos(x)^2)",
];
// not zero, where Sage 10.10 answers True (design/sage-deviations.md)
const NOT_ZERO_BUT_IN_SAGE = [
  "(sin(2*x) - 2*sin(x)*cos(x))/(sin(x)^2 + cos(x)^2 - 1)",
  "1e20*sin(x)^2 + 1e20*cos(x)^2 - 1e20 + tan(x)*cot(x)",
];

test("identities are zero (#22009)", () => {
  assert.deepEqual(answers(ZERO).map((a, i) => [ZERO[i], a]), ZERO.map((e) => [e, "True True False True"]));
});
test("identities Sage does not prove are zero too (a listed deviation)", () => {
  assert.deepEqual(answers(ZERO_NOT_IN_SAGE).map((a, i) => [ZERO_NOT_IN_SAGE[i], a]), ZERO_NOT_IN_SAGE.map((e) => [e, "True True False True"]));
});
test("what isn't zero is never called zero, and never proved zero", () => {
  const rows = [...NOT_ZERO, ...NOT_ZERO_BUT_IN_SAGE];
  answers(rows).forEach((a, i) => assert.match(a, /^False False True (False|None)$/, rows[i]));
});
test("floating-point coefficients: zero, but not proved", () => {
  const rows = ["0.1*sin(x)^2 + 0.1*cos(x)^2 - 0.1", "0.3*exp(x)*cosh(x) - 0.3*exp(x)*sinh(x) - 0.3", "1.0*sin(x)^2 + cos(x)^2 - 1", "0.1*sin(2*x) - 0.2*sin(x)*cos(x)", "(x^2 - 0.3^2)/(x - 0.3) - x - 0.3", "(x^2 - 3.3^2)/(x - 3.3) - x - 3.3"];
  assert.deepEqual(answers(rows), rows.map(() => "True True False None"));
});
// Sage 10.10: 2 for both; here a pivot has to be proved nonzero, and rounding errors prove nothing
test("rows that differ by a double's rounding: the rank is refused", () => {
  for (const row of ["sgn(0.29*x - 29), sgn(29*x/100 - 29)", "sin(0.3*x), 3*sin(0.1*x) - 4*sin(0.1*x)^3"]) {
    assert.deepEqual(sage(`try:\n    print(matrix(SR, [[${row}], [1, 1]]).rank())\nexcept NotImplementedError as e:\n    print(e)`), ["cannot decide whether an entry in column 1 is zero; the rank is at least 1"], row);
  }
});
// Sage 10.10 raises an error here too
test("a denominator that expands to zero is a division by zero", () => {
  for (const more of ["", " + 2/y"]) {
    const src = `try:\n    print((1/(1/(1+1/x) + 1/(1+x) - 1)${more}).simplify_full())\nexcept ZeroDivisionError as e:\n    print(e)`;
    assert.deepEqual(sage(src), ["symbolic division by zero"], more);
  }
});
// Sage 10.10: rank 1 and ZeroDivisionError
test("a matrix with equal rows in disguise is singular", () => {
  for (const t of ["tan(2*sqrt(x)), 2*tan(sqrt(x))/(1 - tan(sqrt(x))^2)", "tanh(2*sqrt(x)), 2*tanh(sqrt(x))/(1 + tanh(sqrt(x))^2)"]) {
    assert.deepEqual(sage(`M = matrix(SR, [[${t}], [1, 1]]); print(M.rank())\ntry:\n    print(M.inverse())\nexcept ZeroDivisionError:\n    print("singular")`), ["1", "singular"], t);
  }
});
