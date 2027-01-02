// Elliptic curves and abelian groups, compared with Magma 2.18-5 on programs of our own.
import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function magma(lines: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(30000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  return r.stdout.trimEnd().split("\n");
}
const errors = (out: string[]) => out.filter((l) => /^(Runtime error|Argument types)/.test(l));

test("the invariants of a curve over the rationals are rationals", () => {
  const out = magma([
    "E := EllipticCurve([0,0,1,-1,0]); x := Discriminant(E); x, Type(x), Parent(x); Type(jInvariant(E)), jInvariant(E); Denominator(jInvariant(E));",
    "{Type(c) : c in aInvariants(E) cat bInvariants(E) cat cInvariants(E)}; bInvariants(E); cInvariants(E); Type(Conductor(E)); x in Integers(); x eq 37;",
    "Discriminant(E) mod 5;", "Factorization(Discriminant(E));", "Factorization(Integers()!Discriminant(E));",
  ]);
  assert.deepEqual(out.slice(0, 10), ["37 FldRatElt Rational Field", "FldRatElt 110592/37", "37", "{ FldRatElt }", "[ 0, -2, 1, -1 ]", "[ 48, -216 ]", "RngIntElt", "true", "true", ""]);
  assert.deepEqual(errors(out), ["Runtime error in 'mod': Bad argument types", "Argument types given: FldRatElt, FldRatElt",
    "Runtime error in 'Factorization': Bad argument types", "Argument types given: FldRatElt"]);
  assert.equal(out.at(-1), "[ <37, 1> ]");
});

test("IsPoint and Points at a first coordinate, over the rationals", () => {
  const out = magma([
    "E := EllipticCurve([0,0,1,-1,0]); IsPoint(E,0); IsPoint(E,3); IsPoint(E,1/4); Points(E,0); Points(E,3); Points(E,1/4); IsPoint(E,2); IsPoint(E,[0,0]); IsPoint(E,[0,1]);",
    "F := EllipticCurve([0,8]); Points(F,-2); Points(F,46); [IsPoint(F,x) : x in [-3..3]]; Points(E,0)[1] + Points(E,0)[2];",
    "IsPoint(E,GF(5)!1);", "IsPoint(E,[1,2,3,4]);",
  ]);
  assert.deepEqual(out.slice(0, 13), [
    "true (0 : 0 : 1)", "false", "true (1/4 : -3/8 : 1)", "[ (0 : 0 : 1), (0 : -1 : 1) ]", "[]", "[ (1/4 : -3/8 : 1), (1/4 : -5/8 : 1) ]",
    "true (2 : 2 : 1)", "true (0 : 0 : 1)", "false", "[ (-2 : 0 : 1) ]", "[ (46 : 312 : 1), (46 : -312 : 1) ]",
    "[ false, true, false, false, true, true, false ]", "(0 : 1 : 0)",
  ]);
  assert.deepEqual(errors(out), ["Runtime error in 'IsPoint': The first coordinate isn't in the curve's field", "Runtime error in 'IsPoint': A point is given by 2 or 3 coordinates"]);
});

test("Points(E : Bound := b) lists the points of small height in Magma's order", () => {
  const xs = (a: string, b: number) => `E := EllipticCurve([${a}]); [P[1] : P in Points(E : Bound := ${b}) | P[3] ne 0];`;
  const out = magma([xs("0,0,1,-1,0", 60), xs("0,0,0,-4,4", 60), xs("0,0,0,-25,0", 60), xs("0,0,0,0,17", 60), xs("1,1,0,-8,8", 60),
    "[#RationalPoints(EllipticCurve([0,17]) : Bound := b) : b in [1,2,3,4,5,8,9,10]];",
    "RationalPoints(EllipticCurve([0,0,1,-1,0]) : Bound := 2);", "Points(E);", "Points(E : Bound := 0);", "Points(E : Bound := 5/2);"]);
  const pairs = (s: string) => `[ ${s.split(" ").map((x) => (x.endsWith("!") ? x.slice(0, -1) : `${x}, ${x}`)).join(", ")} ]`;
  assert.deepEqual(out.join(" ").split(/ (?=\[|\{@)/).slice(0, 7).map((s) => s.replace(/ >>.*/, "").replace(/ +/g, " ").trim()), [
    pairs("-1 0 1 2 1/4 6 -5/9 21/25 -20/49"), pairs("0 1 -2 2 6 -7/4 8 10/9 -6/25"), pairs("0! -4 -5! 5! -5/9 25/4 45"),
    pairs("-1 -2 2 4 1/4 8 -8/9 19/25 43 52"), pairs("1 -23/9"), "[ 3, 7, 7, 11, 11, 13, 15, 15 ]",
    "{@ (0 : 1 : 0), (-1 : 0 : 1), (-1 : -1 : 1), (0 : 0 : 1), (0 : -1 : 1), (1 : 0 : 1), (1 : -1 : 1), (2 : 2 : 1), (2 : -3 : 1) @}",
  ]);
  assert.equal(errors(out).length, 3);
});

test("Points with a large bound, and at the first coordinate of a large point", () => {
  const out = magma([
    "E := EllipticCurve([0,0,1,-1,0]); S := Points(E : Bound := 12000); #S, #[P : P in S | P[3] ne 0 and Abs(Numerator(P[1])) gt 10000], forall{P : P in S | P in E};",
    "for n in [40,400,800] do P := n*(E![0,0]); b, Q := IsPoint(E,P[1]); b, Q eq P or Q eq -P, #Points(E,P[1]), -P in Points(E,P[1]), IsPoint(E,P[1]+1); end for;",
  ]);
  assert.deepEqual(out, ["27 0 true", ...Array(3).fill("true true 2 true false")]);
});

test("a program catches the errors that Magma gives too, and no refusal of Sagebrush's own", () => {
  const caught = ["Points(E : Bound := 5/2)", "Points(E : Bound := 0)", "Points(E)", "IsPoint(E,[1,2,3,4])", "IsPoint(E,GF(5)!1)", "Points(EllipticCurve([GF(7)|1,3]),GF(5)!1)"];
  const out = magma(["E := EllipticCurve([0,0,1,-1,0]);", ...caught.map((c) => `try x := ${c}; "none"; catch e "caught"; end try;`),
    "try x := IsDivisibleBy(E![0,0],2); catch e \"caught\"; end try;"]);
  assert.deepEqual(out.slice(0, 6), Array(6).fill("caught"));
  assert.ok(!out.slice(6).includes("caught") && /not\s+supported yet/.test(out.join("\n")), out.join("\n"));
});

test("Eltseq, Coefficients, BaseField and BaseRing of a curve, FactoredOrder of one over a finite field", () => {
  const out = magma([
    "E := EllipticCurve([0,0,1,-1,0]); Eltseq(E); Coefficients(E); BaseField(E); BaseRing(E); CoefficientRing(E);",
    "G := EllipticCurve([GF(7)|1,3]); Eltseq(G); Coefficients(G); BaseField(G); BaseRing(G); FactoredOrder(G); T, b := QuadraticTwist(G); b, #G + #T;",
  ]);
  assert.deepEqual(out, ["[ 0, 0, 1, -1, 0 ]", "[ 0, 0, 1, -1, 0 ]", "Rational Field", "Rational Field", "Rational Field",
    "[ 0, 0, 0, 1, 3 ]", "[ 0, 0, 0, 1, 3 ]", "Finite field of size 7", "Finite field of size 7", "[ <2, 1>, <3, 1> ]", "true 16"]);
});

test("IsCyclic, Exponent and their like of an abelian group", () => {
  // (orders, IsCyclic, IsElementaryAbelian, Exponent, IsTrivial, FactoredOrder, IsSimple, IsPerfect: Magma's)
  const rows = [
    "[ 2, 4 ] false false 4 false [ <2, 3> ] false false", "[ 3, 4 ] true false 12 false [ <2, 2>, <3, 1> ] false false",
    "[ 2, 2 ] false true 2 false [ <2, 2> ] false false", "[ 7 ] true true 7 false [ <7, 1> ] true false",
    "[ 6 ] true false 6 false [ <2, 1>, <3, 1> ] false false", "[ 3, 3, 3 ] false true 3 false [ <3, 3> ] false false",
    "[ 2, 6 ] false false 6 false [ <2, 2>, <3, 1> ] false false", "[ 4 ] true false 4 false [ <2, 2> ] false false",
  ];
  const out = magma(["f := procedure(Q) A := AbelianGroup(Q); printf \"%o %o %o %o %o %o %o %o\\n\", Q, IsCyclic(A), IsElementaryAbelian(A), Exponent(A), IsTrivial(A), FactoredOrder(A), IsSimple(A), IsPerfect(A); end procedure;",
    ...rows.map((r) => `f(${r.slice(0, r.indexOf("]") + 1)});`), "A := AbelianGroup([2,4]); IsNilpotent(A), IsSoluble(A);", "IsCyclic(AbelianGroup(EllipticCurve([GF(13)|1,0]))); IsCyclic(AbelianGroup(EllipticCurve([GF(7)|1,3])));"]);
  assert.deepEqual(out, [...rows, "true true", "false", "true"]);
});

test("FactoredOrder of an infinite group is a refusal, which a program doesn't catch", () => {
  // (no comparison shows what Magma does there, and no input makes such a group yet: the function is asked directly)
  const code = `import _magma as m, _magma_constructors as c, types
try:
    c.abelian_question("FactoredOrder", types.SimpleNamespace(invs=[2, 0]))
except m.MagmaError as e:
    print(m._refuses(e), isinstance(e, m._Fault))`;
  const r = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.stdout, "True False\n", r.stderr);
});
