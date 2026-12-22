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
];

test("identities are zero (#22009)", () => {
  assert.deepEqual(answers(ZERO).map((a, i) => [ZERO[i], a]), ZERO.map((e) => [e, "True True False True"]));
});
test("identities Sage does not prove are zero too (a listed deviation)", () => {
  assert.deepEqual(answers(ZERO_NOT_IN_SAGE).map((a, i) => [ZERO_NOT_IN_SAGE[i], a]), ZERO_NOT_IN_SAGE.map((e) => [e, "True True False True"]));
});
test("what isn't zero is never called zero, and never proved zero", () => {
  answers(NOT_ZERO).forEach((a, i) => assert.match(a, /^False False True (False|None)$/, NOT_ZERO[i]));
});
