import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function run(source: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], {
    input: source + "\n", encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  return r.stdout;
}

test("Zero row removal keeps repeated rows, order, width and the original matrix", () => {
  for (const ring of ["Integers()", "Rationals()", "GF(5)", "GF(4)"]) {
    assert.equal(run(`K := ${ring};
A := Matrix(K,5,2,[0,0,1,1,0,0,0,1,1,1]);
B := RemoveZeroRows(A);
print B eq Matrix(K,3,2,[1,1,0,1,1,1]), BaseRing(B) eq K, Nrows(A);`), "true true 5\n");
  }
});

test("Count entries after coercion into the coefficient ring", () => {
  assert.equal(run(`A := Matrix(GF(5),2,3,[5,-10,7,1,0,-4]);
print NumberOfNonZeroEntries(A), NumberOfNonZeroEntries(ZeroMatrix(Integers(),2,3));`), "3 0\n");
});

test("The Pfaffian uses the alternating signs of the three pairings in dimension four", () => {
  // 0*9 - 2*7 + 3*5 = 1. The first pivot requires a swap.
  for (const ring of ["Integers()", "Rationals()", "GF(7)", "GF(4)"]) {
    assert.equal(run(`K := ${ring};
A := Matrix(K,4,4,[0,0,2,3,0,0,5,7,-2,-5,0,9,-3,-7,-9,0]);
v := Pfaffian(A); print v eq K!1, Parent(v) eq K;`), "true true\n");
  }
  assert.equal(run("Pfaffian(Matrix(Rationals(),2,2,[0,-3/7,3/7,0]));"), "-3/7\n");
});

test("Pfaffian preserves large integers and vanishes on a zero pair", () => {
  assert.equal(run(`n := 2^95+1;
A := Matrix(4,4,[0,n,1,0,-n,0,0,1,-1,0,0,3,0,-1,-3,0]);
print Pfaffian(A) eq 3*n-1, Pfaffian(ZeroMatrix(GF(5),4,4));`), "true 0\n");
});

test("A rectangular matrix cannot have a Pfaffian", () => {
  assert.match(run("Pfaffian(Matrix(1,2,[0,2]));"), /Runtime error in 'Pfaffian'/);
});
