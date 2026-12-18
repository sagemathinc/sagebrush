import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

function session(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("Polynomial(Q) and Polynomial(R, Q) share the session's polynomial rings (Magma 2.18-5)", () => {
  const input = `f := Polynomial([1,2,3]); f; Parent(f);
P<x> := PolynomialRing(Rationals());
g := Polynomial(Rationals(),[1,2,3]); g; Parent(g) eq P;
Polynomial([1/2,1]); Parent(Polynomial([1/2,1])) eq P;
Polynomial([]);
Polynomial(Integers(),[]);
Polynomial([GF(7)|1,2]);
Polynomial([0,0]);
R<y> := PolynomialRing(Integers()); Polynomial([1,2]);
Polynomial(R,[1,2]);
Polynomial(Integers(),[1/2]);
K<w> := NumberField(x^2+1); Polynomial([w,1]); Parent(Polynomial([w,1]));
`;
  assert.equal(session(input), [
    "3*$.1^2 + 2*$.1 + 1",
    "Univariate Polynomial Ring over Integer Ring",
    "3*x^2 + 2*x + 1",
    "true",
    "x + 1/2",
    "true",
    "",
    ">> Polynomial([]);",
    "             ^",
    "Runtime error in 'Polynomial': Argument 1 must be non-null",
    "",
    "0",
    "2*$.1 + 1",
    "0",
    "2*y + 1",
    "2*$.1 + 1",
    "",
    ">> Polynomial(Integers(),[1/2]);",
    "             ^",
    "Runtime error in 'Polynomial': Argument 2 is not coercible to a polynomial over ",
    "argument 1",
    "",
    "$.1 + w",
    "Univariate Polynomial Ring over K",
    "",
  ].join("\n"));
});

test("Polynomial keeps typed zeros, coerces coefficients and creates a distinct outer variable", () => {
  assert.equal(session(`P<x> := PolynomialRing(Rationals()); R<y> := PolynomialRing(Integers());
F := GF(7); S<t> := PolynomialRing(F);
Parent(Polynomial([Rationals()|])) eq P; Parent(Polynomial([F|])) eq S;
Polynomial([1..3]) eq 3*y^2 + 2*y + 1; Polynomial([0,0,F!1]) eq t^2;
Polynomial(F,[1,1/2]) eq 4*t + 1; Polynomial(Integers(),[Rationals()|1,2]) eq 2*y + 1;
h := Polynomial(R,[y,1,0]); BaseRing(h) eq R; Degree(h); Coefficient(h,0) eq y;
K<w> := NumberField(x^2+1); b := Polynomial([w,1]); BaseRing(b) eq K;
Parent(b) eq Parent(Polynomial(K,[])); Polynomial(Coefficients(b)) eq b;
`), "true\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\n1\ntrue\ntrue\ntrue\ntrue\n");
});

test("Polynomial checks lazy ranges before expanding coefficients", () => {
  const out = session("Polynomial([1..10^30]);\nPolynomial(Rationals(), [[1..10^30]]);\n1;\n");
  assert.equal(out.match(/This computation is larger than Sagebrush allows/g)?.length, 2, out);
  assert.ok(out.endsWith("1\n"), out);
});

test("a set of polynomials over a number field or a polynomial ring is refused in words, not with Python's unhashable error", () => {
  const out = session(`P<x> := PolynomialRing(Rationals()); R<y> := PolynomialRing(Integers());
K<w> := NumberField(x^2+1);
{Polynomial([w,1])};
{Polynomial(R,[1,2])};
1;
`);
  assert.equal(out.split("a set of polynomials over a number field or a polynomial ring (or of their rings) is not supported yet").length - 1, 2, out);
  assert.doesNotMatch(out, /TypeError|unhashable/, out);
  assert.ok(out.endsWith("1\n"), out);
});
