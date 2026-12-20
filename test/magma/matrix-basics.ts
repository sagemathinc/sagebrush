import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

function session(input: string, flags: string[] = []) {
  const r = spawnSync(process.execPath, [...flags, CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("matrix basics including the three values of IsConsistent (Magma 2.18-5)", () => {
  const input = `IdentityMatrix(Rationals(), 2);
ZeroMatrix(Integers(), 2, 3);
DiagonalMatrix(Rationals(), [1,2,3]);
DiagonalMatrix([1,2]);
A := Matrix(Integers(),2,2,[1,2,3,4]); B := IdentityMatrix(Integers(),2);
HorizontalJoin(A, B);
VerticalJoin(A, B);
DirectSum(A, B);
InsertBlock(ZeroMatrix(Integers(),3,3), A, 2, 2);
MatrixRing(Rationals(), 2);
MatrixAlgebra(GF(5), 2);
M := MatrixRing(Rationals(), 2); M!3;
ScalarMatrix(2, 7);
Submatrix(Matrix(Integers(),3,3,[1..9]), 2, 2, 2, 2);
BlockMatrix(1, 2, [A, B]);
A3 := Matrix(Rationals(),3,3,[2,1,0, 1,3,1, 0,1,4]);
IsSymmetric(A3);
IsSymmetric(Matrix(Integers(),2,2,[1,2,3,4]));
Minors(Matrix(Integers(),2,3,[1,2,3,4,5,6]), 2);
NullspaceMatrix(Matrix(Rationals(),2,3,[1,2,3,2,4,6]));
B2 := Matrix(Rationals(),2,2,[1,2,3,4]);
Adjoint(B2);
IsConsistent(B2, Matrix(Rationals(),1,2,[1,1]));
b, X := IsConsistent(B2, Matrix(Rationals(),1,2,[1,1])); X;
`;
  assert.equal(session(input), [
    "[1 0]",
    "[0 1]",
    "[0 0 0]",
    "[0 0 0]",
    "[1 0 0]",
    "[0 2 0]",
    "[0 0 3]",
    "[1 0]",
    "[0 2]",
    "[1 2 1 0]",
    "[3 4 0 1]",
    "[1 2]",
    "[3 4]",
    "[1 0]",
    "[0 1]",
    "[1 2 0 0]",
    "[3 4 0 0]",
    "[0 0 1 0]",
    "[0 0 0 1]",
    "[0 0 0]",
    "[0 1 2]",
    "[0 3 4]",
    "Full Matrix Algebra of degree 2 over Rational Field",
    "Full Matrix Algebra of degree 2 over GF(5)",
    "[3 0]",
    "[0 3]",
    "[7 0]",
    "[0 7]",
    "[5 6]",
    "[8 9]",
    "[1 2 1 0]",
    "[3 4 0 1]",
    "true",
    "false",
    "[ -3, -6, -3 ]",
    "[ 2 -1]",
    "[ 4 -2]",
    "[-3  1]",
    "true ",
    "[-1/2  1/2]",
    "",
    "Vector space of degree 2, dimension 0 over Rational Field",
    "[-1/2  1/2]",
    "",
  ].join("\n"));
});

test("matrix blocks and scalar coercion preserve prime fields and one-based offsets", () => {
  const input = `F := GF(5); I := IdentityMatrix(F,2); I;
D := DiagonalMatrix(F,[6,7]); D;
M := MatrixAlgebra(F,2); M!7 eq ScalarMatrix(F,2,2);
A := Matrix(F,2,2,[1,2,3,4]);
C := BlockMatrix(2,2,[A,I,I,D]); C;
Submatrix(C,2,3,2,2);
InsertBlock(C,D,2,3); C[2,3];
Adjoint(A)*A eq ScalarMatrix(2,Determinant(A));
Minors(A,2); Nrows(NullspaceMatrix(I)), Ncols(NullspaceMatrix(I));
b, X, K := IsConsistent(A, I); b and X*A eq I and Dimension(K) eq 0;
`;
  assert.equal(session(input), [
    "[1 0]", "[0 1]", "[1 0]", "[0 2]", "true",
    "[1 2 1 0]", "[3 4 0 1]", "[1 0 1 0]", "[0 1 0 2]",
    "[0 1]", "[1 0]",
    "[1 2 1 0]", "[3 4 1 0]", "[1 0 0 2]", "[0 1 0 2]",
    "0", "true", "[ 3 ]", "0 2", "true", "",
  ].join("\n"));
});

test("matrix constructors infer rings, joins preserve rectangular shapes and adjoints include singular matrices", () => {
  const input = `IdentityMatrix(2) eq DiagonalMatrix([1,1]);
ZeroMatrix(2,3) eq ZeroMatrix(Integers(),2,3);
ScalarMatrix(2,1/2) eq DiagonalMatrix(Rationals(),[1/2,1/2]);
U := Matrix(Integers(),1,2,[1,2]); V := Matrix(Integers(),2,1,[3,4]);
DirectSum(U,V);
S := Matrix(Integers(),2,2,[1,2,3,6]); Adjoint(S);
N := NullspaceMatrix(S); N*S eq ZeroMatrix(1,2);
IsConsistent(S, Matrix(Integers(),1,2,[1,0]));
IsConsistent(ScalarMatrix(2,2),IdentityMatrix(2));
`;
  assert.equal(session(input), [
    "true", "true", "true", "[1 2 0]", "[0 0 3]", "[0 0 4]",
    "[ 6 -2]", "[-3  1]", "true", "false", "false", "",
  ].join("\n"));
});

test("matrix dimensions and minor counts are checked before allocation, incompatible blocks are refused", () => {
  const text = session(`IdentityMatrix(10^30);
ZeroMatrix(0,10^30);
ScalarMatrix(10^30,1);
DiagonalMatrix([1..10^30]);
MatrixAlgebra(GF(5),10^30);
MatrixRing(Rationals(),10^30);
Minors(IdentityMatrix(20),10);
U:=ZeroMatrix(1,1024); V:=ZeroMatrix(1024,1);
DirectSum(U,V);
InsertBlock(U,V,0,1);
HorizontalJoin(U,V);
VerticalJoin(U,V);
DirectSum(IdentityMatrix(2),IdentityMatrix(GF(5),2));
ScalarMatrix(Integers(),2,1/2);
Adjoint(U);
IsConsistent(ZeroMatrix(2,2),ZeroMatrix(1,2));
"end";
`, ["--max-old-space-size=96"]);
  assert.equal(text.match(/Not enough memory for this computation/g)?.length, 8, text);
  const refused = ["InsertBlock", "HorizontalJoin", "VerticalJoin", "DirectSum", "ScalarMatrix", "Adjoint", "IsConsistent"];
  for (const name of refused) {
    assert.ok(text.includes(`Runtime error in '${name}'`), text);
  }
  assert.equal(text.match(/not\s+supported\s+yet/g)?.length, refused.length, text);
  assert.match(text, /\nend\n$/);
});
