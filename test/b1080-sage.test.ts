// Audit B1080, Sage mode: divisors, is_prime of field elements, factorial, inverse_of_unit, matrix indices.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const cli = __dirname + "/../src/cli.js";
type Row = [string, string[]];

function python(item: number, args: string[], setup: string, rows: Row[]) {
  test(`B1080 #${item} ${setup}`, () => {
    const source = setup + "\nimport warnings, json\n" + rows.map(([expr]) => [
      "with warnings.catch_warnings(record=True) as recorded:",
      "    warnings.simplefilter('always')",
      "    try:",
      `        result = ['ok', repr(${expr})]`,
      "    except Exception as err:",
      "        result = [type(err).__name__, str(err)]",
      "    result.extend(w.category.__name__ + ': ' + str(w.message) for w in recorded)",
      "print(json.dumps(result))",
    ].join("\n")).join("\n");
    const run = spawnSync(process.execPath, [cli, ...args, "-c", source], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(run.stdout.trimEnd().split("\n").map((line) => JSON.parse(line)), rows.map(([, expected]) => expected));
  });
}

// Sage 10.10
python(4, ["--sage"], "from sage.all import *", [
  ["divisors(3/2)", ["ok", "[1, 3]"]],
  ["divisors(-12/5)", ["ok", "[1, 2, 3, 4, 6, 12]"]],
  ["divisors(1/6)", ["ok", "[1]"]],
]);
const fieldWarning = (parent: string) =>
  `UserWarning: Testing primality in ${parent}, which is a field, hence the result will always be False. Using n.is_prime() instead will silence this warning.`;
python(5, ["--sage"], "from sage.all import *", [
  ["is_prime(2.0)", ["ok", "False", fieldWarning("Real Field with 53 bits of precision")]],
  ["is_prime(RDF(2))", ["ok", "False", fieldWarning("Real Double Field")]],
  ["is_prime(CC(2))", ["ok", "False", fieldWarning("Complex Field with 53 bits of precision")]],
  ["is_prime(float(2))", ["ok", "True"]],
]);
python(6, ["--sage"], "from sage.all import *", [
  ["factorial(SR(-1))", ["ValueError", "factorial only defined for nonnegative integers"]],
  ["factorial(SR(20))", ["ok", "2432902008176640000"]],
]);

// Sage 10.10 (rings of residues and prime fields use distinct error paths).
python(15, ["--sage"], "from sage.all import *", [
  ["Mod(0,2).inverse_of_unit()", ["ArithmeticError", "element is not a unit"]],
  ["Mod(2,6).inverse_of_unit()", ["ArithmeticError", "element is not a unit"]],
  ["GF(5)(0).inverse_of_unit()", ["ZeroDivisionError", "inverse of Mod(0, 5) does not exist"]],
  ["Mod(2,6)^(-1)", ["ZeroDivisionError", "inverse of Mod(2, 6) does not exist"]],
  ["Mod(5,12).inverse_of_unit()", ["ok", "5"]],
  ["Mod(0,1).inverse_of_unit()", ["ok", "0"]],
]);
python(16, ["--sage"], "from sage.all import *", [
  ["factorial(1/2)", ["ok", "1/2*sqrt(pi)"]],
  ["factorial(-1/2)", ["ok", "sqrt(pi)"]],
  ["factorial(1/3)", ["ok", "gamma(4/3)"]],
  ["factorial(QQ(-4))", ["ok", "Infinity"]],
]);
python(17, ["--sage"], "from sage.all import *", [
  ["matrix([[0]])[1/2,0]", ["ok", "0"]],
  ["matrix([[7,8],[9,10]])[-3/2,0]", ["ok", "9"]],
  ["matrix([[7,8],[9,10]])[0,1/2]", ["ok", "7"]],
  ["matrix(GF(5),[[7,8],[9,10]])[1/2,0]", ["ok", "2"]],
  ["matrix([[7,8],[9,10]])[1.5,0]", ["TypeError", "index must be an integer"]],
  ["matrix([[7,8],[9,10]])[[1/2],0]", ["TypeError", "unable to convert rational 1/2 to an integer"]],
  ["matrix([[7,8],[9,10]]).row(1/2)", ["TypeError", "unable to convert rational 1/2 to an integer"]],
  ["matrix([[7,8],[9,10]]).column(-3/2)", ["TypeError", "unable to convert rational -3/2 to an integer"]],
  ["matrix([[7,8],[9,10]]).__setitem__((1/2,0),3)", ["TypeError", "unable to convert rational 1/2 to an integer"]],
  ["matrix(GF(5),[[7,8],[9,10]]).__setitem__((1/2,0),3)", ["TypeError", "unable to convert rational 1/2 to an integer"]],
]);

python(28, ["--sage"], "from sage.all import *", [
  ["divisors(0)", ["ValueError", "n must be nonzero"]],
  ["divisors(QQ(0))", ["ArithmeticError", "factorization of 0 is not defined"]],
]);

// (the review's rows, Sage 10.10)
const rifWarning = "UserWarning: Testing primality in Real Interval Field with 53 bits of precision, which is a field, hence the result will always be False. Using n.is_prime() instead will silence this warning.";
python(5, ["--sage"], "from sage.all import *\nK = QuadraticField(2, 'a')\na = K.gen()\nx = polygen(QQ)\nL = NumberField(x^3 - 2, 'b')", [
  ["is_prime(a)", ["ok", "True"]],
  ["is_prime(K(3))", ["ok", "True"]],
  ["is_prime(K(7))", ["ok", "False"]],
  ["is_prime(K(0))", ["ok", "False"]],
  ["is_prime(K(1))", ["ok", "False"]],
  ["is_prime(1 + a)", ["ok", "False"]],
  ["is_prime(K(1/2))", ["ok", "False"]],
  ["is_prime(3 + a)", ["ok", "True"]],
  ["is_prime(L.gen())", ["ok", "True"]],
  ["is_prime(L(5))", ["ok", "False"]],
  ["is_prime(RIF(3))", ["ok", "False", rifWarning]],
  ["is_prime(GF(5)(2))", ["ok", "False", fieldWarning("Finite Field of size 5")]],
]);
python(6, ["--sage"], "from sage.all import *\nfrom fractions import Fraction", [
  ["factorial(SR(ZZ(-3)))", ["ValueError", "factorial only defined for nonnegative integers"]],
  ["factorial(SR(QQ(3)))", ["ok", "6"]],
  ["factorial(Fraction('1/2'))", ["TypeError", "cannot coerce arguments: no canonical coercion from <class 'fractions.Fraction'> to Symbolic Ring"]],
]);
python(28, ["--sage"], "from sage.all import *\nfrom fractions import Fraction", [
  ["divisors(Fraction('9/4'))", ["AttributeError", "'sage.rings.rational.Rational' object has no attribute 'divisors'"]],
  ["divisors(Mod(0,7))", ["TypeError", "unable to factor 0"]],
  ["divisors(Mod(3,7))", ["TypeError", "unable to factor 3"]],
  ["divisors(QQ(9)/4)", ["ok", "[1, 3, 9]"]],
  ["divisors(GF(5)(1))", ["ok", "[1]"]],
  ["divisors(GF(5)(0))", ["ArithmeticError", "factorization of 0 is not defined"]],
  ["divisors(GF(5)(4))", ["ok", "[1]"]],
  ["(divisors(GF(5)(4))[0] * int(5), divisors(GF(5)(4))[0].parent())", ["ok", "(0, Finite Field of size 5)"]],
  ["divisors(ZZ(0))", ["ValueError", "n must be nonzero"]],
]);
python(17, ["--sage"], "from sage.all import *\nA = matrix(ZZ, [[7,8],[9,10]])\nB = matrix(GF(5), [[7,8],[9,10]])", [
  ["A[QQ(2)**100 + QQ(1)/2, 0]", ["OverflowError", "Python int too large to convert to C long"]],
  ["B[QQ(2)**100 + QQ(1)/2, 0]", ["OverflowError", "Python int too large to convert to C long"]],
  ["A[QQ(2)**63 - QQ(1)/2, 0]", ["OverflowError", "value too large to convert to int"]],
  ["A[-QQ(2)**63 - QQ(1)/2, 0]", ["OverflowError", "value too large to convert to int"]],
  ["B[3, QQ(2)**100 + QQ(1)/2]", ["IndexError", "matrix index out of range"]],
  ["A[3, QQ(2)**100 + QQ(1)/2]", ["IndexError", "matrix index out of range"]],
  ["B[3, 0]", ["IndexError", "matrix index out of range"]],
  ["B[0, 2]", ["IndexError", "matrix index out of range"]],
  ["B[-2, -1]", ["ok", "3"]],
  ["B[0, 0, 99]", ["IndexError", "index must be an integer or pair of integers"]],
  ["B[float(1.5), 2]", ["TypeError", "index must be an integer"]],
  ["B[1, float(1.5)]", ["TypeError", "index must be an integer"]],
  ["B[0, 0]", ["ok", "2"]],
  ["B[0:0, []].dimensions()", ["ok", "(0, 0)"]],
  ["B[slice(None, None, 0), float(1.5)]", ["ValueError", "slice step cannot be zero"]],
  ["B[0:2, 1]", ["ok", "[3]\n[0]"]],
]);
