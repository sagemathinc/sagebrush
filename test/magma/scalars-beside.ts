// Numbers and scalars beside collections and matrices over another ring: what x in S finds, and the ring of A +:= c.
import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

test("real and complex numbers in collections, 0 among matrices, and a matrix changed by a scalar of a larger field (Magma 2.18-5)", () => {
  // (a complex 1 was in {1} and 1.0 in {1/1}; 0 was in no sequence of real matrices; A +:= GF(4)!1 stayed over GF(2))
  const input = `C := ComplexField(10); Q := Rationals(); P<x> := PolynomialRing(Q);
C!1 in [1], C!1 in [1..1], C!1 in {1,2}, C!1 in {Q|1}, C!1 in {@1@}, C!1 in {*1*}, C!1 in [1.0], C!1 notin [1];
1.0 in [1], 1.0 in {1..2}, 1.0 in {*1*}, 1.5 in [1], 1.0 in [Q|1], 1.0 in {1/2,1}, 0.5 in [1/2], 1.0 in {@Q|1@}, 1.0 in [P|1], C!1 in [P|1];
<C!1> in [<1>], [C!1] in [[1]], <1.0> in [<1>], [1.0] in [[1]], [1.0] in [[Q|1]], <1.0,1> in [<1/1,1>], {1.0} in {{Q|1}};
1 in [C!1], 1/2 in [C!0.5], 1 in [1.0], 1.0 in [C!1], <1> in [<1.0>], [1] in [[1/1]], {1} in {{1.0}};
0 in [Matrix(1,2,[0.0,0.0])], 0 in {Matrix(1,2,[0.0,0.0])}, 0 in [Matrix(1,2,[0.0,1.0])], 0 in [Matrix(1,2,[Integers(6)|0,0])], 0 in [Matrix(1,2,[1/2,0])], 0 in [Matrix(1,2,[GF(5)|0,0])];
X := Matrix(1,2,[0,0]); E := Remove([X],1); 0 in E, X in E;
1 in E;
1 in [Matrix(1,2,[0.0,0.0])];
A := IdentityMatrix(GF(2),2); A +:= GF(4)!1; #BaseRing(A);
A := IdentityMatrix(GF(2),2); A -:= GF(4)!1; #BaseRing(A);
A := IdentityMatrix(GF(2),2); A *:= GF(4)!1; #BaseRing(A);
A := IdentityMatrix(GF(2),2); A /:= GF(4)!1; #BaseRing(A);
A := IdentityMatrix(GF(2),2); A /:= GF(4).1; A;
A := IdentityMatrix(GF(4),2); A /:= GF(8)!1; #BaseRing(A);
A := IdentityMatrix(GF(4),2); A +:= GF(2)!1; #BaseRing(A);
A := IdentityMatrix(GF(2),2); #BaseRing(A + GF(4)!1), #BaseRing(A*GF(4)!1);
A := Matrix(1,2,[GF(2)|1,1]); A *:= GF(4)!1; #BaseRing(A);
A := IdentityMatrix(GF(2),2); A /:= GF(4)!0;
A /:= 2;
A/2;
A := IdentityMatrix(Integers(),2); A /:= 2;
A := IdentityMatrix(Q,2); A /:= 0;
A/0;
IdentityMatrix(GF(3),1)/(1/3);
IdentityMatrix(GF(3),1)/(3/2);
Matrix(1,2,[GF(2)|1,1])/2;
`;
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  // (without the echoed line of an error and its caret)
  const out = r.stdout.split("\n").filter((l) => !/^>>|^\s*\^?\s*$/.test(l)).map((l) => l.replace(/ +/g, " ")).join("\n");
  assert.equal(out, `false false false false false false true true
true true true false false false false false false false
false false true true false false false
true true true true true true true
true true false true false true
false false
Runtime error in 'in': No valid universe containing all elements
Runtime error in 'in': No valid universe containing all elements
4
4
4
4
[$.1^2 0]
[ 0 $.1^2]
64
4
2 2
2
Runtime error in '/:=': Argument 1 is not invertible
Runtime error in '/:=': Argument 1 is not invertible
Runtime error in '/': Argument 2 is not a unit
Runtime error in '/:=': Argument 1 is not invertible
Runtime error in '/:=': Argument 1 is not invertible
Runtime error in '/': Argument 2 is not a unit
Runtime error in '/': Arguments are not compatible
Argument types given: AlgMatElt[FldFin], FldRatElt
Runtime error in '/': Argument 2 is not a unit
Runtime error in '/': Argument 2 is not a unit`);
});
