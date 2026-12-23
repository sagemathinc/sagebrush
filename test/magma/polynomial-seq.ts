import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, assert, WALL, CLI } from "./_shared";

function session(input: string, node: string[] = [], args: string[] = []) {
  const r = spawnSync(process.execPath, [...node, CLI, "--magma", ...args], { input, encoding: "utf8", timeout: WALL(60000) });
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
  const out = session("Polynomial([1..10^30]);\nPolynomial(Rationals(), [[1..10^30]]);\nP<x> := PolynomialRing(Rationals()); [1..10^30] cat [x];\nK<w> := NumberField(x^2+1); [w] cat [1..10^30];\n1;\n");
  assert.equal(out.match(/This computation is larger than Sagebrush allows/g)?.length, 4, out);
  assert.ok(out.endsWith("1\n"), out);
});

test("a set of polynomials over a number field or a polynomial ring is refused in words, not with Python's unhashable error", () => {
  const out = session(`P<x> := PolynomialRing(Rationals()); R<y> := PolynomialRing(Integers());
K<w> := NumberField(x^2+1);
{Polynomial([w,1])};
{Polynomial(R,[1,2])};
{Parent(Polynomial(R,[1,2]))};
1;
`);
  assert.equal(out.replace(/\s+/g, " ").split("a set of polynomials over a number field or a polynomial ring (or of their rings) is not supported yet").length - 1, 3, out);
  assert.doesNotMatch(out, /TypeError|unhashable/, out);
  assert.ok(out.endsWith("1\n"), out);
});

test("Polynomial predicates and parent coercion over polynomial rings and number fields (Magma 2.18-5)", () => {
  assert.equal(session(`R<y> := PolynomialRing(Integers()); a := Polynomial(R,[0,0]); b := Polynomial(R,[1,0]); IsZero(a), IsOne(b), IsUnit(b);
b := Polynomial(R,[1]); A := Parent(b); b eq 1; b in A; A!b;
P<x> := PolynomialRing(Rationals()); K<w> := NumberField(x^2+1); IsZero(Polynomial([K|0])), IsOne(Polynomial([K|1]));
`), "true true true\ntrue\ntrue\n1\ntrue true\n");
});

test("Polynomial uses the original universe after Remove, including an emptied sequence (Magma 2.18-5)", () => {
  const ring = "Univariate Polynomial Ring in y over Integer Ring\n";
  assert.equal(session(`R<y> := PolynomialRing(Integers());
Q := [y,1]; Remove(~Q,1); Universe(Q); BaseRing(Polynomial(Q)); Remove(~Q,1); BaseRing(Polynomial(Q));
Q := [1,y]; Remove(~Q,2); Append(~Q,y); Q eq [1,y], Universe(Q) eq R, Parent(Q[1]) eq R;
P<x> := PolynomialRing(Rationals()); U := [y] cat [x]; U eq [x,x], Universe(U) eq P;
F<a> := GF(4); Q := [1,a]; Remove(~Q,2); Universe(Q) eq F, BaseRing(Polynomial(Q)) eq F; Remove(~Q,1); BaseRing(Polynomial(Q)) eq F;
C<z> := CyclotomicField(5); Q := [1,z]; Remove(~Q,2); Universe(Q) eq C, BaseRing(Polynomial(Q)) eq C; Remove(~Q,1); BaseRing(Polynomial(Q)) eq C;
`), ring.repeat(3) + "true true true\ntrue true\n" + "true true\ntrue\n".repeat(2));
});

test("cat keeps inferred number fields through Remove (Magma 2.18-5)", () => {
  assert.equal(session(`P<x> := PolynomialRing(Rationals()); K<w> := NumberField(x^2+1);
Q := [w] cat [2]; Remove(~Q,1); BaseRing(Polynomial(Q)) eq K; IsUnit(Polynomial(Q));
Q := [2] cat [w]; Remove(~Q,2); BaseRing(Polynomial(Q)) eq K;
Universe([w] cat [w]) eq K;
C<z> := CyclotomicField(5); Q := [z] cat [2]; Remove(~Q,1); BaseRing(Polynomial(Q)) eq C;
`), "true\n".repeat(5));
});

test("cat takes both polynomial universes into account, including Append, Setseq and typed empties (Magma 2.18-5)", () => {
  const cases = [
    ["[y] cat [x]", 1], ["[x] cat [y]", 2],
    ["[y] cat Q", 1], ["Q cat [y]", 2],
    ["A cat [x]", 1], ["[x] cat A", 2], ["A cat Q", 1],
    ["[y] cat Setseq({2,x})", 1], ["[y] cat Setseq({x})", 1], ["Setseq({x}) cat [y]", 2],
    ["A cat [P|]", 1], ["[P|] cat A", 1], ["[R|] cat Q", 1],
  ] as const;
  const out = session(`R<y> := PolynomialRing(Integers()); P<x> := PolynomialRing(Rationals());
Q := []; Append(~Q,x); A := []; Append(~A,y);
` + cases.map(([expr, i]) => `U := ${expr}; U[${i}] div 2; U[${i}] mod 2; Universe(U) eq P, BaseRing(Polynomial(U)) eq P;\n`).join("") +
    "U := [y] cat Q; U; A[1] div 2; A[1] mod 2;\n");
  assert.equal(out, "1/2*x\n0\ntrue true\n".repeat(cases.length) + "[\n    x,\n    x\n]\n0\ny\n");
});

test("cat lifts constants into the polynomial ring even when the polynomial sequence is empty", () => {
  const cases = [
    ["[2] cat [x]", 1], ["[x] cat [2]", 2], ["[Integers()|2] cat [x]", 1],
    ["[P|] cat [2]", 1], ["[2] cat [P|]", 1], ["[1..2] cat [x]", 2],
  ] as const;
  assert.equal(session("P<x> := PolynomialRing(Rationals());\n" +
    cases.map(([expr, i]) => `V := ${expr}; Type(V[${i}]), V[${i}] div 3; V[${i}] mod 3; Universe(V) eq P;\n`).join("")),
    "RngUPolElt 2/3\n0\ntrue\n".repeat(cases.length));
});

// The mixed pairs recorded as V (a value) and F in magma-compare.json.
const mixed = `P<x> := PolynomialRing(Integers()); Q<y> := PolynomialRing(Rationals());
P2<z> := PolynomialRing(Integers()); K<a> := NumberField(x^2 - 2);
A22 := Matrix(Integers(),2,2,[1,2,3,4]); I22 := Matrix(Integers(),2,2,[1,0,0,1]);
Q22 := Matrix(Rationals(),2,2,[1,0,0,1]); A11 := Matrix(Integers(),1,1,[1]);
`;

test("cat accepts reals and compatible square matrices with polynomials in either order (Magma 2.18-5)", () => {
  const pairs = ["x", "y", "x^2", "z"].flatMap(p =>
    ["1.5", "A22", "I22", "A11"].map(q => [p, q]));
  pairs.push(["y", "Q22"]);
  const rows = pairs.map(([p, q]) => `#([${p}] cat [${q}]), #([${q}] cat [${p}]);\n`);
  assert.equal(session(mixed + rows.join("")), "2 2\n".repeat(rows.length));
  // A mixed result must not acquire the first element's polynomial ring.
  assert.equal(session(mixed + "#([x] cat [1.5] cat [x]), #([x] cat [I22] cat [x]);\n"), "3 3\n");
});

test("identity matrices are absent from a sequence of number field ones (Magma 2.18-5)", () => {
  assert.equal(session(mixed + `I22 in [K!1], Q22 in [K!1], A11 in [K!1];
U := [K!1] cat [K!1]; I22 in U, Q22 in U, A11 in U;
`), "false false false\n".repeat(2));
});

test("Polynomial accepts explicit cyclotomic and quadratic fields (Magma 2.18-5)", () => {
  assert.equal(session(`C<z> := CyclotomicField(5); Polynomial([z,1]); Polynomial(C,[z,1]);
D := Parent(Polynomial(C,[])); IsZero(D!0), IsUnit(D!z), z eq (D!z), (D!z) ne 0, z in D;
L<u> := QuadraticField(2); Polynomial(L,[u,1]) eq Polynomial([u,1]);
`), "$.1 + z\n$.1 + z\ntrue true true true true\ntrue\n");
});

test("outer polynomials compare as constants and keep their units, coefficients and parents", () => {
  assert.equal(session(`R<y> := PolynomialRing(Integers()); A := Parent(Polynomial(R,[])); f := A![y,1,0];
IsMinusOne(A!(-1)), IsOne(A!1), IsZero(A![]), IsUnit(A!(-1)), IsUnit(A!2), IsUnit(A!y), IsUnit(f);
(A!y) eq y, y eq (A!y), (A!1) eq 1, 1 eq (A!1), (A!1) ne 2, y ne f, f eq (A!f), 1 in A, y in A, f in A;
Degree(f), Degree(A!0), LeadingCoefficient(f) eq 1, Coefficient(f,0) eq y, Coefficient(f,9) eq 0;
Coefficients(f) eq [y,1], Eltseq(f) eq [y,1], Parent(f) eq A, BaseRing(A) eq R, BaseRing(f) eq R, Universe(Coefficients(A!0)) eq R;
P<x> := PolynomialRing(Rationals()); K<w> := NumberField(x^2+1); B := Parent(Polynomial([w,1]));
IsUnit(B!w), IsOne(B!1), IsMinusOne(B!(-1)), IsUnit(B!0), IsUnit(B![1,1]), w in B, w eq (B!w), (B!w) ne 1;
S<t> := PolynomialRing(GF(7)); H := Parent(Polynomial(S,[]));
IsZero(H!7), IsOne(H!8), IsMinusOne(H!6), IsUnit(H!3), IsUnit(H!t), t in H, (H!t) eq t, t ne (H!1), (H!7) eq 0;
h := H![t,2,0]; LeadingCoefficient(h) eq S!2, Polynomial(Coefficients(h)) eq h, Universe(Eltseq(h)) eq S;
R1 := Parent(Polynomial(P,[])); IsUnit(R1!2), IsUnit(R1!x);
`), [
    "true true true true false false false",
    "true true true true true true true true true true",
    "1 -1 true true true",
    "true true true true true true",
    "true true true false false true true true",
    "true true true true false true true true true",
    "true true true",
    "true false",
    "",
  ].join("\n"));
});

test("unsupported operations on outer polynomials and their parents refuse in words", () => {
  const ops = ["Evaluate(f,2)", "f+f", "f-1", "1*f", "f^2", "-f", "Derivative(f)", "Roots(f)", "Factorization(f)"];
  const rings = ["IsZero(A)", "IsOne(A)", "IsMinusOne(A)", "IsUnit(A)", "Degree(A)", "LeadingCoefficient(A)",
    "Coefficients(A)", "Coefficient(A,1)", "Eltseq(A)", "Parent(A)", "A+1", "A-1", "A*2", "A^2", "-A",
    "Evaluate(A,1)", "Derivative(A)", "Roots(A)", "Factorization(A)"];
  const out = session("R<y> := PolynomialRing(Integers()); f := Polynomial(R,[y,1]); A := Parent(f);\n" +
    [...ops, ...rings].join(";\n") + ";\n1;\n");
  assert.equal(out.replace(/\s+/g, " ").match(/is not supported yet/g)?.length, ops.length + rings.length, out);
  assert.doesNotMatch(out, /TypeError|AttributeError|Bad argument types/, out);
  assert.ok(out.endsWith("1\n"), out);
});

test("Polynomial and parent coercion admit all nested ranges before expansion at 96 MiB", () => {
  const out = session(`S<t> := PolynomialRing(GF(7)); A := Parent(Polynomial(S,[]));
Polynomial(S,[[1..66000]]); Degree(Coefficient(A![[1..66000]],0));
Degree(S![1..66000]); Polynomial(S,[[[1..66000]]]); A![[[1..66000]]];
Degree(Coefficient(A![[1..3]],0));
`, ["--max-old-space-size=96"]);
  assert.equal(out.replace(/\s+/g, " ").match(/Not enough memory for this computation\. A collection of more than \d+ elements/g)?.length, 5, out);
  assert.ok(out.endsWith("2\n"), out);
});

test("Polynomial and parent coercion share one finite-field budget across coefficients and nested lists", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sb-poly-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "limits.json");
  function run(limits: Record<string, number>) {
    writeFileSync(file, JSON.stringify(limits));
    return session(`F<a> := GF(4); G<b> := GF(2,10); Polynomial(F,[b^341,b^682]);
[F | b^341,b^682]; T := PolynomialRing(F); T![b^341,b^682];
A := Parent(Polynomial(T,[])); A![[b^341],[b^682]]; Polynomial(T,[[b^341],[b^682]]);
`, [], ["--limits", file]).replace(/\s+/g, " ").trim();
  }
  // Each descent costs 96096. A new construction starts with a fresh budget.
  const short = run({ "ff.work": 192191 });
  assert.equal(short.match(/within a bounded amount of work/g)?.length, 5, short);
  assert.equal(run({ "ff.work": 192192 }), "a^2*$.1 + a [ a, a^2 ] a^2*T.1 + a a^2*A.1 + a a^2*A.1 + a");
  const small = run({ "ff.embed_max": 256 });
  assert.equal(small.match(/fields of at most 2\^8 elements/g)?.length, 5, small);
});
