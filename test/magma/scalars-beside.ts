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

test("a real or complex number in collections of several rings, and scalars of a larger field beside large matrices (Magma 2.18-5)", () => {
  const list: [string, string][] = [
    ["S := [[1],[C!2]]; S[2] in S, S[2] in Reverse(S), S[1] in S;", "true true true"],
    ["S := [x,1.0]; S[2] in S, S[2] in Reverse(S);", "true true"],
    ["S := [[1/1],[2.0]]; S[2] in S, [2.0] in S, [1.0] in S, [1/1] in S;", "true true true true"],
    ["S := [[1],[1/2]]; [1.0] in S, [1.0] in Reverse(S);", "false false"],
    ["S := {[1/2],[1.0]}; [1.0] in S, [0.5] in S;", "true true"],
    ["S := [<1/2,1.0>,<1/3,2.0>]; <0.5,1.0> in S, <1/2,1> in S, <1/2,1.0> in S;", "false true true"],
    ["A := IdentityMatrix(GF(2),63); A *:= GF(4)!1; IsOne(A); #BaseRing(A);", "true 4"],
    ["A := IdentityMatrix(GF(2),63); A /:= GF(4)!1; IsOne(A); #BaseRing(A);", "true 4"],
    ["A := IdentityMatrix(GF(2),63); A +:= GF(4)!1; IsZero(A); #BaseRing(A);", "true 4"],
    ["A := IdentityMatrix(GF(2),100); A *:= GF(4).1; A eq GF(4).1*IdentityMatrix(GF(4),100); #BaseRing(A);", "true 4"],
    ["A := IdentityMatrix(GF(4),70); A /:= GF(8).1; #BaseRing(A); IsOne(A);", "64 false"],
    ["A := Matrix(2,2,[GF(4)|1,GF(4).1,0,1]); B := A; B *:= GF(8).1; B; A; B/GF(8).1 eq A;", "[ $.1^9 $.1^30] [ 0 $.1^9] [ 1 $.1] [ 0 1] true"],
    ["A := Matrix(2,2,[GF(3)|1,2,0,1]); A /:= GF(9).1; A; A*GF(9).1;", "[$.1^7 $.1^3] [ 0 $.1^7] [ 1 2] [ 0 1]"],
    ["A := Matrix(2,2,[GF(3)|1,2,0,1]); A -:= GF(9).1; A;", "[$.1^3 2] [ 0 $.1^3]"],
    ["[1..1] eq [1], [C!1] in [[1..1]], [C!1] in [[1]];", "true false false"],
    ["[1.0] in [[1..1]], [1.0] in [[1..3]], <1.0> in [<1>], [C!1] in {[1..1]};", "true false true false"],
    ["S := {{},{Q|1}}; T := {{Q|1},{}}; S eq T, {1.0} in S, {1.0} in T;", "true false false"],
    ["S := [[],[Q|1]]; [1.0] in S, [1.0] in Reverse(S);", "false false"],
    ["S := [[],[1]]; [1.0] in S, [C!1] in S;", "true false"],
    ["M := Matrix(1,2,[0.0,0.0]); V := Parent(M); 0 in [M], 0 in [V|M], 0 in {M}, 0 in {V|M};", "true true true true"],
    ["M := Matrix(1,2,[0.0,1.0]); V := Parent(M); 0 in [M], 0 in [V|M], 0 in [V|], 0 in {V|};", "false false false false"],
    ["M := Matrix(1,2,[1/2,0]); V := Parent(M); 0 in [V|M], 0 in [V|M,M-M], 0 in {V|M-M};", "false true true"],
    ["M := Matrix(1,2,[Integers(6)|0,0]); V := Parent(M); 0 in [V|M], 0 in {V|M};", "true true"],
    ["M := Matrix(2,2,[0.0,0,0,0]); V := Parent(M); 0 in [M], 0 in [V|M];", "true true"],
    ["1.0 in ({1/1} diff {1/1}), 1.0 in [y : y in [1/1] | y ne 1], C!1 in ({1} diff {1});", "false false false"],
    ["1.0 in [P|1], 1.0 in [x^0,x], C!1 in [z^0,z], C!1 in [P|1];", "false false false false"],
    ["{1.0} in [[1/1]];", "Runtime error in 'in': No valid universe containing all elements"],
    ["[1.0] in {{1/1}};", "Runtime error in 'in': No valid universe containing all elements"],
    ["[1.0] in [{1/1}];", "Runtime error in 'in': No valid universe containing all elements"],
    ["[C!1] in {{1}};", "Runtime error in 'in': No valid universe containing all elements"],
    ["[[1.0]] in [[[1/1]]], [[1.0]] in [[[1]]], [{1.0}] in [[{1/1}]];", "false true false"],
    ["[1.0] in [[z^0],[z]], [2.0] in [[x],[2.0]];", "true true"],
    // (a real or complex number first, in the middle and last, with polynomials and integers: the order never counts)
    ["S := [1.0,x,0]; 1.0 in S, 1.0 in Reverse(S), 1.0 in {1.0,x,0}, 1.0 in {@1.0,x,0@}, 2.0 in S;", "true true true true false"],
    ["S := [x,1.0,0]; 1.0 in S, 1.0 in Reverse(S), 1.0 in {x,1.0,0}, 1.0 in {@x,1.0,0@}, 2.0 in S;", "true true true true false"],
    ["S := [x,0,1.0]; 1.0 in S, 1.0 in Reverse(S), 1.0 in {x,0,1.0}, 1.0 in {@x,0,1.0@}, 2.0 in S;", "true true true true false"],
    ["S := [0,1.0,x]; 1.0 in S, 1.0 in Reverse(S), 1.0 in {0,1.0,x}, 1.0 in {@0,1.0,x@}, 2.0 in S;", "true true true true false"],
    ["S := [0,x,1.0]; 1.0 in S, 1.0 in Reverse(S), 1.0 in {0,x,1.0}, 1.0 in {@0,x,1.0@}, 2.0 in S;", "true true true true false"],
    ["1.0 in {1,1.0,x}, 1.0 in {x,1,1.0}, 1.0 in {@1,x,1.0@}, 1.0 in {*1,1.0,x*}, [1.0] in {[1],[1.0],[x]}, #{1,1.0,x};", "true true true true true 2"],
    ["C!1 in [x,0,1.0], C!2 in {z,0,1.0}, C.1 in [x,0,1.0], [C!1] in [[x],[1.0]], <C!1> in [<x>,<1.0>], <C.1> in [<x>,<1.0>];", "true false false true true false"],
    ["S := [1/1,x,1/2]; 1.0 in S, C!1 in S, 1/2 in S; S := {1,x}; 1.0 in S, C!1 in S, 1 in S;", "false false true false false true"],
    ["T := {x,0,1.0}; U := {x,1.0,0}; T eq U, 1.0 in T, 1.0 in U;", "true true true"],
    ["S := [[x],[0],[1.0]]; S[3] in S, S[3] in Reverse(S), [1.0] in {[x],[0],[1.0]}, [1.0] in {[1.0],[0],[x]};", "true true true true"],
    ["S := [<x,1>,<0,1>,<1.0,1>]; S[3] in S, S[3] in Reverse(S);", "true true"],
    ["1.0 in [z^0,z,1], 1.0 in {1,z}, 1.0 in {z,1}, C!1 in [1,z], C!1 in [z,1];", "true true true false false"],
    ["S := [0,x]; T := [x,0]; 1.0 in S, 1.0 in T, 1.0 in {0,x}, 1.0 in {x,0}, C!1 in {0,z};", "false false false false false"],
    ["S := [z,0,1.0]; 1.0 in S, 1.0 in Reverse(S), 1.0 in [0,z,1], 1.0 in [1,0,z];", "true true true true"],
    ["S := [GF(5)|1,0]; 1 in S, 1.0 in [GF(5)!1,0,1];", "Runtime error in 'in': No valid universe containing all elements"],
    ["S := [x,0,GF(5)!1];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["A := {{},{1.0}}; B := {{1.0},{}}; T := {{},{Q|1}}; A eq B, A in [T], B in [T], A in {T}, B in {T};", "true false false false false"],
    ["A := {{},{1.0}}; B := {{1.0},{}}; A in [{{},{1}}], B in [{{},{1}}], A in [{{1},{}}], B in [{{1},{}}];", "true true true true"],
    ["A := [[],[1.0]]; B := [[1.0],[]]; A in [[[],[Q|1]]], B in [[[Q|1],[]]], A in [[[],[1]]], B in [[[1],[]]];", "false false true true"],
  ];
  const first = "C := ComplexField(10); Q := Rationals(); PZ<z> := PolynomialRing(Integers()); P<x> := PolynomialRing(Q);\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: first + list.map(([s]) => `${s}\n"--";\n`).join(""), encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stderr);
  const parts = r.stdout.split(/^--$/m).map((p) => p.replace(/^>> .*\n\s*\^\n/gm, "").replace(/\s+/g, " ").trim());
  list.forEach(([s, out], k) => assert.equal(parts[k], out, s));
});
