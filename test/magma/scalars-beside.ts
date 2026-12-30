// Numbers and scalars beside collections and matrices over another ring: what x in S finds, and the ring of A +:= c.
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
    ["1.0 in [P|1], 1.0 in {P|1,x}, C!1 in [PZ|1,z], C!1 in [P|1];", "false false false false"],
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
    ["T := Exclude({x,1,1.0},1); #T, 1 in T, 1.0 in T, T eq {x}; T := {x,1,1.0}; Exclude(~T,1); #T, 1 in T, 1.0 in T, T eq {x};", "1 false false true 1 false false true"],
    ["M := Exclude(Exclude({*x,1,1.0*},1),1); M eq {*x*}, 1 in M, 1.0 in M, Multiplicity(M,1);", "true false false 0"],
    ["<C!1,{*2,2*},x> in [<1.0,{*2*},x>], <C!1,{*2,2*},x> in [<1.0,{*2,2*},x>];", "false true"],
    ["S := Exclude({x,1,1.0},1); 1 in S, 1.0 in S, #S; S := Include(S,1); 1.0 in S, 1 in S, #S;", "false false 1 true true 2"],
    ["C!1 in [x,0,1.0], C!2 in {z,0,1.0}, C.1 in [x,0,1.0], [C!1] in [[x],[1.0]], <C!1> in [<x>,<1.0>], <C.1> in [<x>,<1.0>];", "true false false true true false"],
    ["S := [P|1/1,x,1/2]; 1.0 in S, C!1 in S, 1/2 in S; S := {P|1,x}; 1.0 in S, C!1 in S, 1 in S;", "false false true false false true"],
    ["T := {x,0,1.0}; U := {x,1.0,0}; T eq U, 1.0 in T, 1.0 in U;", "true true true"],
    ["S := [[x],[0],[1.0]]; S[3] in S, S[3] in Reverse(S), [1.0] in {[x],[0],[1.0]}, [1.0] in {[1.0],[0],[x]};", "true true true true"],
    ["S := [<x,1>,<0,1>,<1.0,1>]; S[3] in S, S[3] in Reverse(S);", "true true"],
    ["1.0 in [z^0,z,1], 1.0 in {1,z}, 1.0 in {z,1}, C!1 in [PZ|1,z], C!1 in {PZ|z,1};", "true true true false false"],
    ["S := [0,x]; T := [x,0]; 1.0 in S, 1.0 in T, 1.0 in {0,x}, 1.0 in {x,0};", "false false false false"],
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

test("a set of real numbers, or of tuples and sequences with one, takes steps in proportion to its elements when many are equal", () => {
  // (the keys made for 200 and for 400 elements, each value four times: once, each real number went through the whole set)
  const f = join(mkdtempSync(join(tmpdir(), "magma-real-sets-")), "check.py");
  writeFileSync(f, [
    "import _magma as _m",
    "key, n = _m._key, [0]",
    "def spy(x):",
    "    n[0] += 1",
    "    return key(x)",
    "_m._key = spy",
    "real = lambda i: _m.MReal(i, 0, 30)",
    "x = _m.PolynomialRing(_m.Rationals()).gen()",
    "def steps(make, item, size):",
    "    n[0] = 0",
    "    s = make([item(i, size) for i in range(size)])",
    "    return n[0], len(s.items)",
    "items = [(\"reals\", lambda i, m: real(i % (m // 4))), (\"tuples\", lambda i, m: _m.MTuple([i % (m // 4), real(3)])),",
    "         (\"sequences\", lambda i, m: _m._seq([real(i % (m // 4)), real(1)])),",
    "         (\"mixed\", lambda i, m: x if i == 0 else i % (m // 4) if i % 2 else real(i % (m // 4)))]",
    "for kind, make in (\"set\", _m._set), (\"indexed\", _m._iset), (\"multi\", _m._mset):",
    "    for name, item in items:",
    "        a, b = steps(make, item, 200), steps(make, item, 400)",
    "        print(kind, name, a[1], b[1], \"in proportion\" if b[0] <= 2.2 * a[0] else \"steps %d and %d\" % (a[0], b[0]))",
  ].join("\n") + "\n");
  const r = spawnSync(process.execPath, [CLI, f], { encoding: "utf8", timeout: WALL(120000) });
  const want = ["set", "indexed", "multi"].flatMap((kind) =>
    ["reals 50 100", "tuples 50 100", "sequences 50 100", "mixed 51 101"].map((s) => `${kind} ${s} in proportion`));
  assert.deepEqual(r.stdout.trim().split("\n"), want, r.stderr);
});

test("a set with equal numbers of two rings keeps its count, its list and its elements in step through Include, Exclude, join, meet, diff, sdiff and Remove", () => {
  // (a repair that put 1.0 in the place of 1 in the finished set left the list and the keys apart: # and Exclude were wrong)
  const sets = ["1,1.0,x", "x,1,1.0", "1.0,x,1", "2,1,1.0,x,2.0", "<1,2>,<1.0,2>,<x,3>", "[1],[1.0],[x]"];
  const kinds = [["{", "}"], ["{@", "@}"], ["{*", "*}"]];
  const lines: string[] = [];
  // (its count is that of its list, each member of the list is in it, and it is the set made anew from the list)
  const check = (T: string, o: string, c: string) => `L := [y : y in ${T}]; #${T} eq #L, forall{y : y in L | y in ${T}}, ${T} eq ${o} y : y in L ${c};`;
  for (const e of sets) for (const [o, c] of kinds) {
    const one = e.startsWith("<") ? "<1,2>" : e.startsWith("[") ? "[1]" : "1";
    const poly = e.startsWith("<") ? "<x,3>" : e.startsWith("[") ? "[x]" : "x";
    const ops = [`S`, `Include(S,${one})`, `Exclude(S,${one})`, `Include(Exclude(S,${one}),${one})`, `S join ${o}${one}${c}`, `S meet ${o}${one}${c}`, `S diff ${o}${one}${c}`,
      `S diff ${o}${poly}${c}`, `S sdiff ${o}${one}${c}`, `S join S`, `S meet S`, `S diff S`];
    for (const op of ops) {
      // (Magma has no Exclude for an indexed set and no sdiff for a multiset)
      if (o === "{@" && op.includes("Exclude") || o === "{*" && op.includes("sdiff")) continue;
      lines.push(`S := ${o}${e}${c}; T := ${op}; ${check("T", o, c)}`);
    }
    lines.push(`S := ${o}${e}${c}; R := Remove([y : y in S],1); T := ${o} y : y in R ${c}; ${check("T", o, c)}`);
  }
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: "P<x> := PolynomialRing(Rationals());\n" + lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stderr);
  const got = r.stdout.trim().split("\n");
  lines.forEach((s, k) => assert.equal(got[k], "true true true", s));
  assert.equal(got.length, lines.length);
});

test("sets of 4,000 real numbers with one repeat, and of tuples and sequences with one, are made in about the time of 4,000 numbers", () => {
  // (each took half a minute and more when every real number went through the whole set)
  const input = `L := [i + 0.5 : i in [1..4000]] cat [1.5];
#Seqset(L), #{x : x in L}, #{@ x : x in L @}, #{* x : x in L *}, #SequenceToSet(L);
#{<1.0*(i mod 2000),2> : i in [1..4000]}, #{[1.0*(i mod 2000)] : i in [1..4000]}, #{@ [1.0*(i mod 2000)] : i in [1..4000] @}, #{* <1.0*(i mod 2000),i> : i in [1..4000] *};
`;
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "4000 4000 4000 4001 4000\n2000 2000 2000 4000\n");
});

test("a real or complex number among rings that are themselves the elements is refused, among numbers of a ring it is false", () => {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: [
    "1.5 in [Rationals()];",
    "1.5 notin [Rationals()];",
    "1.5 in {PolynomialRing(Rationals())};",
    "C<i> := ComplexField(); i in [Integers()];",
    "[1.5] in [[Rationals()]];",
    "1.5 in [Rationals()|1/2]; 1.5 in [Rationals()|]; i in [Integers()|1]; <1.5,1> in [<1/2,1>];",
  ].join("\n") + "\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.stdout, [
    "",
    ">> 1.5 in [Rationals()];",
    "       ^",
    "Runtime error in 'in': No valid universe containing all elements",
    "",
    "",
    ">> 1.5 notin [Rationals()];",
    "       ^",
    "Runtime error in 'notin': No valid universe containing all elements",
    "",
    "",
    ">> 1.5 in {PolynomialRing(Rationals())};",
    "          ^",
    "Runtime error in { ... }: Invalid set universe (no hashing algorithm)",
    "",
    "",
    ">> C<i> := ComplexField(); i in [Integers()];",
    "                             ^",
    "Runtime error in 'in': No valid universe containing all elements",
    "",
    "",
    ">> [1.5] in [[Rationals()]];",
    "         ^",
    "Runtime error in 'in': No valid universe containing all elements",
    "",
    "false",
    "false",
    "false",
    "false",
    "",
  ].join("\n"));
});
