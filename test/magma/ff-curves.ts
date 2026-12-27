// Quadratic extensions beyond the Conway search and curves over their prime field.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, assert, CLI, WALL } from "./_shared";

function run(...lines: string[]) {
  const input = lines.join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("GF(p,2) and both forms of ChangeRing above 2^64 (Magma 2.18-5 and Sage 10.10)", () => {
  const out = run(
    "F := GF(18446744073709551629, 2); #F;",
    "E := ChangeRing(EllipticCurve([F|1,1]), F); #E;",
    "C := ChangeRing(EllipticCurve([1,1]), GF(18446744073709551629, 2)); #C;",
  );
  assert.equal(out, "340282366920938463942989953348216553641\n" +
    "340282366920938463923556394210204022916\n".repeat(2));
});

test("quadratic arithmetic and extension from GF(p) (Sage 10.10)", () => {
  const out = run(
    "p := 18446744073709551629; F := GF(p,2); F eq GF(p^2); PrimeField(F) eq GF(p);",
    "F!(-1); F![3,0]; (F!3)/2; (F!3)^2+4; Trace(F!3); Norm(F!3); Eltseq(F!3);",
    "#ChangeRing(EllipticCurve([GF(p)|0,1]),F);",
    // Here 2 is a square, so X^2 - 2 would not give a field.
    "p := 18446744073709551697; F := GF(p,2); #F;",
    "repeat x := Random(F); until x^p ne x;",
    "x^(p^2) eq x; x^p + x eq Trace(x); x*x^p eq Norm(x); (x+1)^2 eq x^2 + 2*x + 1;",
    "K<a> := GF(5,2); a; a^2; #EllipticCurve([K|1,0,1,0,1]);",
  );
  assert.equal(out, "true\ntrue\n18446744073709551628\n3\n9223372036854775816\n13\n6\n9\n[ 3, 0 ]\n" +
    "340282366920938463979883441495635656900\n340282366920938466451747147372715579809\n" +
    "true\n".repeat(4) + "a\na^2\n32\n");
});

test("a private quadratic modulus never supplies Magma's generator or a curve trace outside GF(p)", () => {
  const out = run(
    "p := 18446744073709551629; F := GF(p,2);",
    "repeat x := Random(F); until x^p ne x;",
    "x;", "Eltseq(x);", "F.1;", "Generator(F);", "PrimitiveElement(F);", "DefiningPolynomial(F);",
    "F![1,2];", "G<a> := GF(p,2);", "for z in F do print z; break; end for;", "Sqrt(F!3);",
    "Log(F!3);", "EllipticCurve([F|1,x]);", "EllipticCurve([F|0,0]);",
    "K<u> := GF(5,2); EllipticCurve([K|u,1]);",
  ).replace(/\s+/g, " ");
  for (const name of ["Sprint", "Eltseq", ".", "Generator", "PrimitiveElement", "DefiningPolynomial", "!", "AssignNames", "in", "Sqrt"]) {
    assert.ok(out.includes("Runtime error in '" + name + "': the choice of generator for this field is not supported yet"), out);
  }
  assert.ok(out.includes("Runtime error in 'Log': Log in this finite field is not supported yet"), out);
  // (the curve with the coefficient x is made, but shown only in words that name no generator)
  assert.ok(out.includes(">> EllipticCurve([F|1,x]); ^ Runtime error in 'Sprint': the choice of generator for this field is not supported yet"), out);
  assert.ok(out.includes(">> EllipticCurve([F|0,0]); ^ Runtime error in 'EllipticCurve': Curve is singular"), out);
  assert.ok(out.endsWith("Elliptic Curve defined by y^2 = x^3 + u*x + 1 over GF(5^2) "), out);
});

test("private quadratic coordinates cannot reveal the modulus through either coefficient intrinsic", () => {
  // With s = x - x^p, both quotients squared give 788 in Sage 10.10's
  // basis for GF(3163^2), but 2 in the private basis. Neither is promised.
  const out = run(
    "p := 3163; F := GF(p,2);",
    "repeat x := Random(F); until x^p ne x; s := x-x^p;",
    "(s/Coefficient(s,1))^2;",
    "(s/Coefficients(s)[2])^2;",
    "Coefficient(s,0);",
    "Index(F,s);",
    "Position(F,s);",
  ).replace(/\s+/g, " ");
  const errors = [...out.matchAll(/Runtime error in '(\w+)': the choice of generator for this field is not supported yet/g)];
  assert.deepEqual(errors.map(m => m[1]), ["Coefficient", "Coefficients", "Coefficient", "Index", "Position"], out);
});

test("Log refuses a private quadratic field in either argument, including scalar values", () => {
  const out = run(
    "F := GF(3163,2); P := GF(3163);",
    "Log(P!2,F!4);",
    "Log(2,F!4);",
    "Log(F!2,P!4);",
    "Log(F!2,F!4);",
    "Log(F!4);",
  ).replace(/\s+/g, " ");
  assert.equal(out.match(/Runtime error in 'Log': Log in this finite field is not supported yet/g)?.length, 5, out);
});

test("basis-independent quadratic operations and Conway coordinates still work (Sage 10.10)", () => {
  const out = run(
    "p := 3163; F := GF(p,2); P := GF(p);",
    "repeat x := Random(F); until x^p ne x; s := x-x^p;",
    "Coefficient(F!3,0); Coefficients(F!3); Eltseq(F!3); Coefficient(s,2);",
    "Trace(s); Norm(s) eq -s^2; Trace(x,P) eq x+x^p; Norm(x,P) eq x*x^p;",
    "MinimalPolynomial(x) eq CharacteristicPolynomial(x); Evaluate(MinimalPolynomial(x),x);",
    "Coefficients(MinimalPolynomial(F!3)); Coefficients(CharacteristicPolynomial(F!3));",
    "Order(F!2); IsSquare(F!0); Sqrt(F!0); Index([s],s); Position([s],s);",
    "R<t> := PolynomialRing(F); Coefficient(t+s,0) eq s; Coefficients(t+s)[1] eq s;",
    "K<a> := GF(5,2); Coefficients(a); Coefficient(a,1); Log(P!2,P!4); Log(a,a^2);",
  );
  assert.equal(out, "3\n[ 3, 0 ]\n[ 3, 0 ]\n0\n0\ntrue\ntrue\ntrue\ntrue\n0\n" +
    "[ 3160, 1 ]\n[ 9, 3157, 1 ]\n1054\ntrue 0\n0\n1\n1\ntrue\ntrue\n[ 0, 1 ]\n1\n2\n2\n");
});

test("the quadratic nonresidue search shares one ff.work budget across candidates", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sb-ff-quadratic-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "limits.json");
  // The first nonsquare is 7. Six powers at 2 * 255 * 9^2 each.
  const input = "p := 2^255 + 1073; #GF(p,2) eq p^2;\n";
  function check(work: number) {
    writeFileSync(file, JSON.stringify({ "ff.work": work }));
    const r = spawnSync(process.execPath, [CLI, "--magma", "--limits", file], { input, encoding: "utf8", timeout: WALL(60000) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.replace(/\s+/g, " ").trim();
  }
  assert.match(check(247859), /finding a quadratic nonresidue in this field is not supported yet \(work\)/);
  assert.equal(check(247860), "true");
});

test("curves over a field given by a polynomial, and points of two curves: counted and told apart, or refused in words (Magma 2.18-5)", () => {
  const out = run(
    "R<t> := PolynomialRing(GF(3)); F<a> := ext< GF(3) | t^2+1 >; E := EllipticCurve([F | a, 1]);",
    "#E; Points(E); Points(E, a+1); #{ E![0,1], -E![0,1] };",
    "E := EllipticCurve([GF(7) | 1, 3]); D := EllipticCurve([GF(7) | 0, 2]); P := E![4,1]; Q := D![0,3];",
    "[P, Q]; [P] cat [Q]; {P} join {Q}; &+[P, P];",
  ).replace(/\s+/g, " ");
  assert.equal(out.match(/the order of the points over a field given by this polynomial is not supported yet/g)?.length, 2, out);
  assert.equal(out.match(/points of different curves in one sequence or set are not supported yet/g)?.length, 3, out);
  assert.match(out, /^ ?13 /, out);
  assert.match(out, /\(6 : 6 : 1\) $/, out);
});

test("coefficients in the prime field go into any field of the characteristic, also from a field given by a polynomial (Sage 10.10)", () => {
  // (Magma 2.18-5 refuses these: it knows no embedding of such a field)
  const out = run(
    "R<t> := PolynomialRing(GF(2)); K<a> := ext<GF(2)|t^2+t+1>; E := EllipticCurve([K|1,0,0,0,1]);",
    "#ChangeRing(E,GF(16)); #ChangeRing(E,GF(4)); #BaseExtend(E,GF(16));",
    "R<t> := PolynomialRing(GF(3)); F<b> := ext<GF(3)|t^2+1>; E := EllipticCurve([F|1,1]); #ChangeRing(E,GF(81));",
    "#ChangeRing(EllipticCurve([GF(9)|1,2]),F);",
  );
  assert.equal(out, "16\n8\n16\n64\n16\n");
});
