import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

function session(input: string, flags: string[] = [], timeout = WALL(60000)) {
  const r = spawnSync(process.execPath, [...flags, CLI, "--magma"], { input, encoding: "utf8", timeout });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  return r.stdout;
}

test("Magma loads the matrix helpers on the first Adjoint call", () => {
  const r = spawnSync(process.execPath, [CLI, "-c", `import sys, _magma as m
A = m.Matrix(m.Rationals(), 2, 2, [1, 2, 3, 4])
print("_magma_matrix" in sys.modules)
print(m.Sprint(m.Adjoint(A)))
print("_magma_matrix" in sys.modules)
`], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  assert.equal(r.stdout, "False\n[ 4 -2]\n[-3  1]\nTrue\n");
});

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

test("matrix algebra scalars, integer consistency and subfield diagonals (Magma 2.18-5)", () => {
  assert.equal(session(`F:=GF(5); M:=MatrixAlgebra(F,2); c:=F!3; c in M; M!c;
IsConsistent(Matrix(Integers(),2,1,[2,4]), Matrix(Integers(),1,1,[1]));
F<a>:=GF(4); K<b>:=GF(16); ScalarMatrix(K,2,a); DiagonalMatrix(K,[a,a]);
DiagonalMatrix(Integers(), [1,2]);
`), [
    "true", "[3 0]", "[0 3]", "false",
    "[ b^5    0]", "[   0  b^5]",
    "[ b^5    0]", "[   0  b^5]",
    "[1 0]", "[0 2]", "",
  ].join("\n"));
});

test("integer consistency checks all target rows before refusing nonunique solutions", () => {
  // The first lattice has equal coordinate parities. In the second, 3 - 2 = 1
  // even though setting the free variable to zero gives a fractional solution.
  const text = session(`Z := Integers();
IsConsistent(Matrix(Z,3,2,[1,1,1,-1,2,0]), Matrix(Z,2,2,[2,0,1,0]));
IsConsistent(Matrix(Z,2,1,[2,3]), Matrix(Z,1,1,[1]));
`);
  assert.match(text, /^false\n/);
  assert.match(text.replace(/\s+/g, " "), /Runtime error in 'IsConsistent': IsConsistent with nonunique solutions is not supported yet/);
});

test("DiagonalMatrix takes two positional arguments in intrinsic help and the index", () => {
  assert.match(session("DiagonalMatrix;\n"), /\n    \(R, Q\)\n/);
  const index = JSON.parse(spawnSync(process.execPath, [CLI, "-m", "_magma_docsearch", "--index"], { encoding: "utf8" }).stdout);
  assert.equal(index.find((e: { name: string }) => e.name === "DiagonalMatrix").signature, "(R, Q)");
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

test("adjoints of singular matrices and the number of minors (Magma 2.18-5)", () => {
  assert.equal(session(`Adjoint(Matrix(Rationals(),3,3,[1,1,1,1,1,1,1,1,1]));
Adjoint(Matrix(Integers(),3,3,[1,2,3,4,5,6,7,8,9]));
Adjoint(Matrix(Integers(),3,3,[2,0,0,0,3,0,0,0,0]));
Adjoint(Matrix(GF(5),2,2,[1,2,2,4]));
#Minors(Matrix(Integers(),4,4,[1..16]), 2);
`), [
    "[0 0 0]", "[0 0 0]", "[0 0 0]",
    "[ -3   6  -3]", "[  6 -12   6]", "[ -3   6  -3]",
    "[0 0 0]", "[0 0 0]", "[0 0 6]",
    "[4 3]", "[3 1]", "36", "",
  ].join("\n"));
});

test("integer and rational adjoints are the transposed signed cofactors and keep their ring", () => {
  const cases = [
    ["Integers()", "1,2,3,2,1,4,4,2,8"], // left kernel starts with zero, first cofactor used has odd sign
    ["Rationals()", "2/3,1,1/2,0,2,1,0,4,2"],
    ["Integers()", "2,3,5,1,4,7,2,0,6"],
    ["Rationals()", "1/2,1,2,3,2/3,0,1,1,1/4"],
  ];
  // Entry (i,j) omits row j and column i.
  const indices = [1, 2, 3];
  const entries = indices.flatMap(i => indices.map(j => {
    const [a, b] = indices.filter(r => r !== j);
    const [c, d] = indices.filter(s => s !== i);
    return `(-1)^${i + j}*(A[${a},${c}]*A[${b},${d}]-A[${a},${d}]*A[${b},${c}])`;
  }));
  const input = cases.map(([R, xs]) => `A := Matrix(${R},3,3,[${xs}]); B := Adjoint(A);
BaseRing(B) eq ${R} and B eq Matrix(${R},3,3,[${entries}]);
`).join("");
  assert.equal(session(input + "Adjoint(ZeroMatrix(1,1));\n"), "true\n".repeat(cases.length) + "[1]\n");
});

test("powers, products, sums, multiples and eq of matrices", () => {
  const input = `A := Matrix([[0,1],[1,0]]); C := Matrix([[1,2],[3,4]]); B := Matrix(Integers(),2,3,[1..6]);
Q := Matrix(Rationals(),2,2,[1/2,1,0,3]);
A^2;
C^3;
B*Transpose(B);
Matrix(Integers(),2,3,[1..6])*Transpose(B) eq B*Transpose(B);
C*Q;
Vector([1,2])*B;
B*Transpose(Matrix([[1,0,2]]));
3*C;
C*3;
1/2*Q;
V := C + A; V;
V - C eq A;
Q + C;
P := B*Transpose(B); P + P eq 2*P, P - P eq 0*P, P eq A, A ne C;
B + B eq 2*B, B eq B, C eq Matrix(Rationals(),C), C in {A, C};
D := C*1.5; IsZero(D - D), D - D eq 0, D + D eq 2*D;
`;
  assert.equal(session(input), [
    "[1 0]",
    "[0 1]",
    "[ 37  54]",
    "[ 81 118]",
    "[14 32]",
    "[32 77]",
    "true",
    "[1/2   7]",
    "[3/2  15]",
    "( 9 12 15)",
    "[ 7]",
    "[16]",
    "[ 3  6]",
    "[ 9 12]",
    "[ 3  6]",
    "[ 9 12]",
    "[1/4 1/2]",
    "[  0 3/2]",
    "[1 3]",
    "[4 4]",
    "true",
    "[3/2   3]",
    "[  3   7]",
    "true true false true",
    "true true true true",
    "true true true",
    "",
  ].join("\n"));
});

test("large exact adjoints finish within 30 seconds", () => {
  assert.equal(session(`A := Matrix(Rationals(),100,100,[1 : i in [1..10000]]);
Adjoint(A) eq ZeroMatrix(Rationals(),100,100);
A := Matrix(Integers(),60,60,[(i^3 + 13*i + 17) mod 97 - 48 : i in [1..3600]]);
d := Determinant(A); d ne 0;
A * Adjoint(A) eq ScalarMatrix(60,d);
`, [], WALL(30000)), "true\ntrue\ntrue\n");
});

test("exact adjoints and minors refuse excessive work even when the result fits", () => {
  // Only 400 minors, but 400 * 19^3 entry products. 126^3 also exceeds the work allowance.
  const text = session(`#Minors(IdentityMatrix(Integers(),20),19);
#Minors(IdentityMatrix(Rationals(),20),19);
B := Adjoint(IdentityMatrix(Integers(),126));
B := Adjoint(ZeroMatrix(Rationals(),126,126));
"end";
`);
  for (const name of ["Minors", "Adjoint"]) {
    const refusal = `Runtime error in '${name}': ${name} exceeds the matrix work limit of 2000000 entry products`;
    assert.equal(text.replace(/\s+/g, " ").split(refusal).length - 1, 2, text);
  }
  assert.match(text, /\nend\n$/);
});

test("matrices over a quadratic field beside rational ones", () => {
  assert.equal(session(`N<i> := QuadraticField(-1);
Q := Matrix(Rationals(),2,2,[1,2,3,1/2]); R := Q*i;
R + Q;
Q - R;
R*Q;
Matrix(2,2,[1,2,3,4])*R;
R + Q eq Q + R;
[R, Q];
`), `[      i + 1     2*i + 2]
[    3*i + 3 1/2*(i + 1)]
[      -i + 1     -2*i + 2]
[    -3*i + 3 1/2*(-i + 1)]
[       7*i        3*i]
[ 9/2*i 25/4*i]
[ 7*i  3*i]
[15*i  8*i]
true
[
    [      i     2*i]
    [    3*i 1/2*i],

    [  1   2]
    [  3 1/2]
]
`);
});
