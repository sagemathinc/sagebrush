import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function run(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: input + "\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("RemoveRowColumn uses the original row and column indices and leaves A alone", () => {
  const src = "A := Matrix(3,4,[1..12]); B := RemoveRowColumn(A,2,3); B; A[2,3];";
  assert.equal(run(src), "[ 1  2  4]\n[ 9 10 12]\n7\n");
});

test("DiagonalJoin pads unequal rectangular blocks with field zeros", () => {
  const src = "F := GF(5); A := Matrix(F,1,2,[3,4]); B := Matrix(F,2,1,[6,2]); C := DiagonalJoin(A,B); C; BaseRing(C) eq F;";
  assert.equal(run(src), "[3 4 0]\n[0 0 1]\n[0 0 2]\ntrue\n");
});

test("Rows gives vectors while RowSequence gives entry sequences", () => {
  assert.equal(run("A := Matrix(2,2,[3,5,7,9]); Rows(A); RowSequence(A);"),
    "[\n    (3 5),\n    (7 9)\n]\n[\n    [ 3, 5 ],\n    [ 7, 9 ]\n]\n");
  assert.equal(run("F := GF(7); A := Matrix(F,2,2,[4,8,5,3]); v := Rows(A); s := RowSequence(A); v[2]*A; Universe(s[1]) eq F;"),
    "(0 0)\ntrue\n");
});

test("diagonal and row-major entries keep the rational ring and row reversal is an involution", () => {
  const src = "A := Matrix(Rationals(),2,2,[3/4,5,8,1/3]); Diagonal(A); ElementToSequence(ReverseRows(A)); ReverseRows(ReverseRows(A)) eq A;";
  assert.equal(run(src), "[ 3/4, 1/3 ]\n[ 8, 1/3, 3/4, 5 ]\ntrue\n");
});

test("matrix extraction diagnoses invalid indices, unsupported dimensions, rings and Row", () => {
  const out = run(`A := Matrix(2,2,[3,1,4,2]);
Row(A,1);
RemoveRowColumn(A,0,1);
RemoveRowColumn(A,1,3);
RemoveRowColumn(A,1,1/2);
DiagonalJoin(A,IdentityMatrix(GF(7),2));
Diagonal(Matrix(1,2,[3,4]));
RemoveRowColumn(Matrix(1,2,[3,4]),1,1);`);
  assert.match(out, /Runtime error in 'Row': Bad argument types/);
  assert.match(out, /Argument 2 is 0, expected 1 through 2/);
  assert.match(out, /Argument 3 is 3, expected 1 through 2/);
  assert.match(out, /Runtime error in 'RemoveRowColumn': Bad argument types/);
  assert.match(out, /different rings/);
  assert.match(out, /rectangular matrices/);
  assert.match(out, /last row or column/);
});

test("catch distinguishes Row's type error from unsupported matrix operations", () => {
  const out = run(`A := Matrix(2,2,[3,1,4,2]);
B := IdentityMatrix(GF(7),2);
try Row(A,1); catch e print 999; end try;
try Row(B,1); catch e print 990; end try;
try DiagonalJoin(A,B); catch e print 111; end try;
try Diagonal(Matrix(1,2,[3,4])); catch e print 222; end try;
try RemoveRowColumn(Matrix(1,2,[3,4]),1,1); catch e print 333; end try;
try ElementToSequence(A[1]); catch e print 555; end try;
try DiagonalJoin(B,[B]); catch e print 110; end try;
try Rows(B[1]); catch e print 120; end try;
try RemoveRowColumn(B,[1],1); catch e print 130; end try;
try Row([1,2],1); catch e print 140; end try;
try RemoveRowColumn(A,[1],[2]); catch e print 150; end try;
try ElementToSequence("abc"); catch e print 160; end try;`);
  assert.deepEqual(out.match(/^\d+$/gm), ["999", "990"]);
  assert.equal(out.match(/not\s+supported\s+yet/g)?.length, 10);
});

test("row and column slices distinguish prefix lengths, starting indices and row order", () => {
  const out = run(`A := Matrix(3,4,[1..12]);
RowSubmatrix(A,1);
RowSubmatrix(A,2,1);
RowSubmatrix(A,[3,2]);
ColumnSubmatrix(A,1);
ColumnSubmatrix(A,3,2);
Nrows(RowSubmatrix(A,0)); Ncols(RowSubmatrix(A,2,0));
Nrows(ColumnSubmatrix(A,0)); Ncols(ColumnSubmatrix(A,0));`);
  assert.equal(out, "[1 2 3 4]\n[5 6 7 8]\n[ 9 10 11 12]\n[ 5  6  7  8]\n[1]\n[5]\n[9]\n[ 3  4]\n[ 7  8]\n[11 12]\n0\n4\n3\n0\n");
});

test("interior block uses row and column counts and preserves the field", () => {
  const out = run(`F := GF(17); A := Matrix(F,5,6,[1..30]);
B := ExtractBlock(A,3,2,2,3); B; BaseRing(B) eq F;
B eq ColumnSubmatrix(RowSubmatrix(A,3,2),2,3);
C := ExtractBlock(Matrix(3,4,[1..12]),2,3,0,2); Nrows(C); Ncols(C);`);
  assert.equal(out, "[14 15 16]\n[ 3  4  5]\ntrue\ntrue\n0\n2\n");
});

for (const name of ["KroneckerProduct", "TensorProduct"]) {
  test(name + " places the second factor inside each block in both orders", () => {
    const out = run(`A := Matrix(2,2,[2,3,4,5]); B := Matrix(1,3,[6,7,8]);
ElementToSequence(${name}(A,B));
ElementToSequence(${name}(B,A));
F := GF(5); C := Matrix(F,2,1,[3,4]); D := Matrix(F,1,2,[1,2]);
${name}(C,D); BaseRing(${name}(D,C)) eq F;`);
    assert.equal(out, "[ 12, 14, 16, 18, 21, 24, 24, 28, 32, 30, 35, 40 ]\n" +
      "[ 12, 18, 14, 21, 16, 24, 24, 30, 28, 35, 32, 40 ]\n[3 1]\n[4 3]\ntrue\n");
  });
}

test("extraction and product errors distinguish ranges, bad types and unverified overloads", () => {
  const out = run(`A := Matrix(3,4,[1..12]);
RowSubmatrix(A,4);
ColumnSubmatrix(A,3,3);
ExtractBlock(A,2,2,3,1);
ExtractBlock(A,1,1,1);
RowSubmatrix(A,1/3);
KroneckerProduct(A,4);
KroneckerProduct(A,IdentityMatrix(Rationals(),2));
try ColumnSubmatrix(A,[2,1]); catch e print 971; end try;`);
  assert.match(out, /Argument 2 is 4, expected 0 through 3/);
  assert.match(out, /Argument 3 is 3, expected 0 through 2/);
  assert.match(out, /Argument 4 is 3, expected 0 through 2/);
  for (const name of ["ExtractBlock", "RowSubmatrix", "KroneckerProduct"]) {
    assert.ok(out.includes("Runtime error in '" + name + "': Bad argument types"), out);
  }
  assert.match(out, /matrix rings disagree/);
  assert.match(out, /not\s+supported\s+yet/);
  assert.doesNotMatch(out, /^971$/m);
});
