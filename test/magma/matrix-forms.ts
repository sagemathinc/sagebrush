// Magma rows: Hermite and LLL transformations, KernelMatrix, Saturation.
import { test, assert, WALL, CLI } from "./_shared";

function magma(src: string): string {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.signal, null, r.stderr);
  return r.stdout.replace(/\s+/g, " ").trim();
}

test("HermiteForm's transformation T is unimodular with T * M = H, also for dependent rows; a plain call prints H alone", () => {
  assert.equal(magma(`
A := Matrix(Integers(), 3, 3, [4,2,6,-2,8,4,10,-6,14]); H, T := HermiteForm(A); T*A eq H, Abs(Determinant(T)), [H[i,i] : i in [1..3]];
B := Matrix(Integers(), 3, 2, [1,2,2,4,3,6]); H, T := HermiteForm(B); T*B eq H, Abs(Determinant(T)); H;
H, _ := HermiteForm(B); H eq HermiteForm(B);
f := function(M) return HermiteForm(M); end function; H, T := f(A); T*A eq H;
C := A; X := HermiteForm(C); A[1,1] := 5; X eq HermiteForm(C);
HermiteForm(Matrix(Integers(), 2, 2, [2, 4, 3, 1]));
`), "true 1 [ 2, 2, 68 ] true 1 [1 2] [0 0] [0 0] true true true [ 1 7] [ 0 10]");
});

test("LLL gives the reduced matrix, a unimodular T with T * M = B and the rank", () => {
  assert.equal(magma(`
M := Matrix(Integers(), 3, 4, [17,-4,9,230,5,31,-12,-77,-8,2,45,118]); B, T, r := LLL(M); T*M eq B, Abs(Determinant(T)), r;
D := Matrix(Integers(), 3, 3, [1,2,3,2,4,6,4,5,6]); B, T, r := LLL(D); T*D eq B, Abs(Determinant(T)), r, HermiteForm(B) eq HermiteForm(D);
ok := true;
for n in [2..6] do for s in [1..8] do
  Q := Matrix(Integers(), n, n+1, [ (i*i*s + 7*i + s^3) mod 101 - 50 : i in [1..n*(n+1)]]);
  B, T, r := LLL(Q); H, U := HermiteForm(Q);
  ok := ok and T*Q eq B and Abs(Determinant(T)) eq 1 and r eq Rank(Q) and U*Q eq H and Abs(Determinant(U)) eq 1;
end for; end for; ok;
`), "true 1 3 true 1 2 true true");
});

test("KernelMatrix is a saturated basis of the left kernel; Saturation has as many rows as the rank and elementary divisors 1", () => {
  assert.equal(magma(`
M := Matrix(Integers(), 3, 1, [2,4,6]); K := KernelMatrix(M); Nrows(K), IsZero(K*M), ElementaryDivisors(K);
KernelMatrix(Matrix(Rationals(), 2, 3, [1,2,3,2,4,6]));
KernelMatrix(Matrix(GF(5), 2, 1, [1,2]));
S := Saturation(Matrix(Integers(), 2, 3, [2,4,6,0,3,3])); S; ElementaryDivisors(S);
Saturation(Matrix(Integers(), 2, 3, [2,4,6,4,8,12]));
`), "2 true [ 1, 1 ] [ 2 -1] [1 2] [1 0 1] [0 1 1] [ 1, 1 ] [1 2 3]");
  assert.match(magma("Saturation(Matrix(Rationals(), 1, 2, [1/2, 1]));\n"), /Runtime error in 'Saturation'/);
});

test("Saturation and KernelMatrix give the lattices and shapes that Magma V2.18-5 gives", () => {
  // (Magma's own matrices, on the right; its basis may be another one, so Hermite forms are compared)
  assert.equal(magma(`
Z := Integers(); same := func<A, B | Nrows(A) eq Nrows(B) and Ncols(A) eq Ncols(B) and HermiteForm(A) eq HermiteForm(B)>;
same(Saturation(Matrix(Z, 2, 3, [2,4,6,4,8,12])), Matrix(Z, 1, 3, [1,2,3]));
same(Saturation(Matrix(Z, 3, 2, [2,0,0,3,2,3])), Matrix(Z, 2, 2, [1,0,0,1]));
same(Saturation(Matrix(Z, 3, 3, [2,4,6,1,1,1,3,5,7])), Matrix(Z, 2, 3, [1,2,3,1,1,1]));
S := Saturation(Matrix(Z, 2, 2, [0,0,0,0])); Nrows(S), Ncols(S);
same(KernelMatrix(Matrix(Z, 3, 2, [1,2,2,4,3,7])), Matrix(Z, 1, 3, [2,-1,0]));
same(KernelMatrix(Matrix(Z, 4, 2, [2,4,3,6,5,1,7,7])), Matrix(Z, 2, 4, [14,0,7,-9,-3,2,0,0]));
K := KernelMatrix(Matrix(Z, 2, 2, [1,2,3,4])); Nrows(K), Ncols(K);
`), "true true true 0 2 true true 0 2");
});
