import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function session(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("triangular and scalar tests use the field, including entries reduced to zero", () => {
  assert.equal(session(`A := Matrix(GF(5),2,2,[1,3,5,1]); B := A;
IsDiagonal(A); IsUpperTriangular(A); IsLowerTriangular(A); IsScalar(A);
IsLowerTriangular(Transpose(A)); Weight(A[2]); Weight(ZeroMatrix(GF(5),2,2)[1]);
DotProduct(A[1],A[2]); IsSingular(A); HasFiniteOrder(A);
ok, C := IsInvertible(A); ok; A*C eq IdentityMatrix(GF(5),2); A eq B;
S := ScalarMatrix(Rationals(),1,3); IsScalar(S); IsDiagonal(S);
IsPositiveDefinite(Matrix(Rationals(),2,2,[4,3,3,2]));
IsUnipotent(ScalarMatrix(GF(7),2,3)); IsUnipotent(IdentityMatrix(GF(7),1));
`), "false\ntrue\nfalse\nfalse\ntrue\n1\n0\n3\nfalse\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\nfalse\nfalse\ntrue 1\n");
});

test("characteristic multiplicity includes a defective block and scalar form has independent storage", () => {
  assert.equal(session(`F := GF(9); A := Matrix(F,2,2,[2,1,0,2]); E := Eigenvalues(A);
#E; for pair in E do pair[2]; end for; P := FactoredCharacteristicPolynomial(A); #P; P[1][2];
S := ScalarMatrix(F,2,2); Dimension(Eigenspace(S,2)); Dimension(Eigenspace(S,1));
J := JordanForm(S); J eq S; J[1,1] := 0; S eq ScalarMatrix(F,2,2);
Z := ZeroMatrix(GF(7),2,2); IsSingular(Z); IsInvertible(Z);
`), "1\n2\n1\n2\n2\n0\ntrue\ntrue\ntrue\nfalse\n");
});

test("unsupported shapes, fields and further results do not yield partial answers", () => {
  for (const input of [
    "IsScalar(ZeroMatrix(GF(5),2,3));",
    "IsUnipotent(IdentityMatrix(GF(7),2));",
    "Density(ZeroMatrix(Integers(),2,2));",
    "Density(ZeroMatrix(Rationals(),0,2));",
    "SetDefaultRealField(RealField(18)); Density(IdentityMatrix(GF(5),2));",
    "IsScalar(ZeroMatrix(Rationals(),0,0));",
    "Eigenvalues(DiagonalMatrix(GF(9),[1,2]));",
    "J, T := JordanForm(ScalarMatrix(GF(7),2,3));",
    "DotProduct(IdentityMatrix(GF(5),2)[1],IdentityMatrix(GF(5),3)[1]);",
    "DotProduct(IdentityMatrix(GF(5),2)[1],IdentityMatrix(GF(7),2)[1]);",
  ]) assert.match(session(input + "\n"), /not\s+supported\s+yet/, input);
  assert.match(session("IsDiagonal(7);\n"), /Bad argument types/);
  assert.match(session("IsDiagonal(ZeroMatrix(Integers(),2,3));\n"), /diagonal\s+matrix\s+must\s+be\s+square/);
});

test("InnerProduct dispatches independently for vectors and characters", () => {
  assert.equal(session(`F := GF(7); A := Matrix(F,2,2,[2,3,4,1]);
InnerProduct(A[1],A[2]); InnerProduct(A[2],A[1]);
T := CharacterTable(Sym(3)); InnerProduct(T[1],T[1]);
`), "4\n4\n1\n");
});

test("Vector(F, Q) coerces each coordinate in F and leaves Q alone", () => {
  assert.equal(session(`F := GF(5); L := [-1,5,7]; v := Vector(F,L); v; Weight(v); L;
w := Vector(F,[1/2,2/3,0]); w; DotProduct(v,w);
E := GF(9); a := E.1; t := Vector(E,[a,E!0,E!1]); Weight(t);
InnerProduct(t,t) eq a*a + 1; Vector(GF(3),[1..3]);
Vector(Rationals(),[2,3]); Vector([4,5]);
`), "(4 0 2)\n2\n[ -1, 5, 7 ]\n(3 4 0)\n2\n2\ntrue\n(1 2 0)\n(2 3)\n(4 5)\n");
  assert.match(session("Vector(GF(5),[1/5]);\n"), /entry 1[^]*not\s+supported\s+yet/);
});

test("integer matrix predicates and vector weight use exact entries", () => {
  assert.equal(session(`A := Matrix(2,2,[1,2,3,4]); B := A;
IsSingular(A); IsUpperTriangular(A); IsLowerTriangular(A);
U := Matrix(2,2,[0,-3,0,4]); IsSingular(U); IsUpperTriangular(U);
IsLowerTriangular(Transpose(U)); IsDiagonal(U); IsScalar(U);
D := Matrix(2,2,[-2,0,0,3]); IsDiagonal(D); IsScalar(D);
IsScalar(IdentityMatrix(1)); IsScalar(ZeroMatrix(Integers(),2,2));
Weight(Vector(Integers(),[0,-9,0,13,0,4])); Weight(Vector([0,0]));
A eq B;
`), "false\nfalse\nfalse\ntrue\ntrue\ntrue\nfalse\nfalse\ntrue\nfalse\ntrue\ntrue\n3\n0\ntrue\n");
});

test("density counts nonzero entries in the coefficient field and rounds once", () => {
  assert.equal(session(`A := Matrix(GF(7),2,4,[0,7,2,-7,4,0,3,0]); B := A;
Density(A); A eq B; Density(ZeroMatrix(GF(9),3,2));
Density(Matrix(Rationals(),1,7,[0,1/3,0,0,0,0,-2/5]));
`), "0.375000000000000000000000000000\ntrue\n0.000000000000000000000000000000\n0.285714285714285714285714285714\n");
});
