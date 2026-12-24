// Magma rows: division of polynomials over the integers, and polynomials where a sequence, a scalar or a number goes.
// Every expected output is Magma 2.18-5's.
import { test, assert, WALL, CLI } from "./_shared";

const runMagma = (src: string) => {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout as string;
};
const same = (rows: [string, string][], head = "") => {
  const out = runMagma(head + rows.map(([s]) => `"@@"; ${s}\n`).join("")).split("@@\n").slice(1).map((s) => s.trimEnd());
  assert.deepEqual(out.map((s, i) => [rows[i][0], s]), rows);
};
const HEAD = "P<x> := PolynomialRing(Integers()); Q<y> := PolynomialRing(Rationals()); S<t> := PolynomialRing(GF(7));\n";

test("div, mod and Quotrem of polynomials over the integers take the floor of each quotient coefficient", () => {
  same([
    ["Quotrem(-4*x^2 + x, 6*x + 2);", "-x\n2*x^2 + 3*x"],
    ["(-x + 3) div (2*x + 1);", "-1"],
    ["(6*x^3 + 6*x + 5) mod (6*x + 2);", "4*x^2 + 2*x + 3"],
    ["(x^2 - 3*x + 2) div (P!5); (x^2 - 3*x + 2) mod (P!5);", "-x\nx^2 + 2*x + 2"],
    ["f := x^4; f div:= -2*x + 1; f; f := x^4; f mod:= -2*x + 1; f;", "-x^3 - x^2 - x - 1\n-x^4 - x^3 - x^2 - x + 1"],
    // (exact steps, a monic divisor, a divisor of higher degree and one over the rationals: as before)
    ["Quotrem(6*x^2 + 5*x + 1, 2*x + 1);", "3*x + 1\n0"],
    ["Quotrem(-x^3 + 1, x^2 - 2);", "-x\n-2*x + 1"],
    ["Quotrem(x, x^2);", "0\nx"],
    ["Quotrem(x, 2*y + 1);", "1/2\n-1/2"],
  ], HEAD);
});

test("a long division over the integers with inexact steps keeps f = q*g + r, 0 <= r's high coefficients < g's leading one", () => {
  const out = runMagma(HEAD + `f := P![(-1)^i*(7^(i mod 50) + i) : i in [0..600]]; g := P![3^(i mod 9) - 40 : i in [0..60]] + 10*x^61;
q, r := Quotrem(f, g); f eq q*g + r; forall{i : i in [61..600] | Coefficient(r, i) in [0..9]}; Degree(q);\n`);
  assert.equal(out, "true\ntrue\n539\n");
});

test("Norm of a rational polynomial is that value, of a real its absolute value, of a vector its square length; no square of anything else", () => {
  same([
    ["Norm(y^2/2 + 1);", "1/2*y^2 + 1"],
    ["Norm(RealField(10)!-3);", "3.000000000"],
    ["Norm(Vector(Integers(), [1, -2])); Norm(Vector(Rationals(), [1/2, 2]));", "5\n17/4"],
  ], HEAD);
  assert.match(runMagma("Norm(Matrix(Integers(), 2, 2, [1, 2, 3, 4]));\n"), /Runtime error in 'Norm': Bad argument types/);
});

test("a polynomial is not the sequence of its coefficients", () => {
  const bad = ["(x^2 + 1)[1]", "#(x^2 + 1)", "Reverse(x^2 + 3)", "Sort(x^2)", "Append(x, 1)", "Include(x, 5)", "3 in x^2 + 3"];
  assert.equal(runMagma(HEAD + bad.map((s) => s + ";\n").join("")).split("Bad argument types\n").length - 1, bad.length);
  // (every argument is named, as Magma 2.18-5)
  for (const [s, types] of [
    ["Insert(x, 1, \"a\");", "RngUPolElt[RngInt], RngIntElt, MonStgElt"],
    ["Insert(x, 0, 1);", "RngUPolElt[RngInt], RngIntElt, RngIntElt"],
    ["Sort(x, func<a,b|a-b>);", "RngUPolElt[RngInt], UserProgram"],
    ["Sort(x);", "RngUPolElt[RngInt]"],
    ["Append(x, 1);", "RngUPolElt[RngInt], RngIntElt"],
  ]) assert.ok(runMagma(HEAD + s + "\n").includes(`Bad argument types\nArgument types given: ${types}\n`), s);
});

test("residues and polynomials over prime fields lift into Z[x] and integer matrices; booleans, strings, tuples and vectors do not go in", () => {
  same([
    ["P!(t^2 + 3); P!(GF(7)!3); P!(Integers(6)!5); P!(S!0);", "x^2 + 3\n3\n5\n0"],
    ["M := MatrixRing(Integers(), 2); M!(GF(7)!3); M!(Integers(6)!5); M!(S!4);", "[3 0]\n[0 3]\n[5 0]\n[0 5]\n[4 0]\n[0 4]"],
    ["P!3; Q!(1/2); Q!x; P![1, 2]; MatrixRing(Integers(), 2)![1, 2, 3, 4];", "3\n1/2\ny\n2*x + 1\n[1 2]\n[3 4]"],
  ], HEAD);
  const bad = ["P!true", "Q!false", "P!\"1\"", "P!<1, 2>", "P!Vector(Integers(), [1, 2])", "MatrixRing(Integers(), 2)!true",
    "Q!(GF(7)!3)", "Q!(Integers(6)!5)", "MatrixRing(Integers(), 2)!t", "MatrixRing(Rationals(), 2)!(Integers(6)!5)"];
  assert.equal(runMagma(HEAD + bad.map((s) => s + ";\n").join("")).split("Illegal coercion").length - 1, bad.length);
});
