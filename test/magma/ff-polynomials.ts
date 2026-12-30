// Matrix and polynomial operations over finite fields.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, assert, CLI, WALL } from "./_shared";

test("finite field vector rows and evaluation preserve the matrix algebra", () => {
  const input = [
    "F := GF(5); A := Matrix(F,2,2,[1,2,3,4]); P<x> := PolynomialRing(F);",
    "Matrix(F,2,2,[A[2],A[1]]); Matrix([A[1],A[2]]) eq A;",
    "Evaluate(3*x^2+2*x+4,A) eq 3*A^2+2*A+4;",
    "Evaluate(P!0,A); Evaluate(P!2,A); A;",
    "G<a> := GF(4); R<y> := PolynomialRing(G); B := Matrix(G,2,2,[a,0,1,a+1]);",
    "Evaluate(a*y^2+y+1,B) eq a*B^2+B+1;",
    "H<b> := GF(16); T<z> := PolynomialRing(H);",
    "Resultant(y+a,z+b) eq a+b; Resultant(z+b,y+a) eq a+b;",
    "Parent(Resultant(R!0,z)) eq H;",
    "U<t> := PolynomialRing(GF(8)); Parent(Resultant(t,y+1)) eq GF(64);",
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "[3 4]\n[1 2]\ntrue\ntrue\n[0 0]\n[0 0]\n[2 0]\n[0 2]\n[1 2]\n[3 4]\n" + "true\n".repeat(5));
});

test("Matrix with a ring and vector rows requires both dimensions (Magma 2.18-5)", () => {
  const error = (stmt: string, msg: string) => [stmt, `\n>> ${stmt}\n         ^\nRuntime error in 'Matrix': ${msg}\n\n`];
  const bad = (stmt: string, types: string) => error(stmt, "Bad argument types\nArgument types given: " + types);
  const apart = (stmt: string) => [stmt, `\n>> ${stmt}\n   ^\nRuntime error in [ ... ]: No valid universe containing all elements\n\n`];
  const rows = [
    ["F := GF(5); A := Matrix(F,2,2,[1,2,3,4]);", ""],
    ["Matrix(F,2,2,[A[2],A[1]]);", "[3 4]\n[1 2]\n"],
    ["Matrix(2,2,[A[1],A[2]]);", "[1 2]\n[3 4]\n"],
    ["BaseRing(Matrix(2,2,[A[1],A[2]])) eq F;", "true\n"],
    ["Matrix([A[1],A[2]]) eq A;", "true\n"],
    ["Matrix(F,[[1,2],[3,4]]) eq A;", "true\n"],
    bad("Matrix(F,[A[1],A[2]]) eq A;", "FldFin, SeqEnum[ModTupFldElt[FldFin]]"),
    bad("Matrix(Integers(),[A[1],A[2]]);", "RngInt, SeqEnum[ModTupFldElt[FldFin]]"),
    bad("Matrix(F,2,[A[1],A[2]]);", "FldFin, RngIntElt, SeqEnum[ModTupFldElt[FldFin]]"),
    ["B := Matrix(Integers(),2,2,[1,2,3,4]);", ""],
    bad("Matrix(Integers(),[B[1],B[2]]);", "RngInt, SeqEnum[ModTupRngElt[RngInt]]"),
    bad("Matrix(2,[B[1],B[2]]);", "RngIntElt, SeqEnum[ModTupRngElt[RngInt]]"),
    bad("Matrix(Integers(),2,[B[1],B[2]]);", "RngInt, RngIntElt, SeqEnum[ModTupRngElt[RngInt]]"),
    ["Matrix(2,2,[B[1],B[2]]);", "[1 2]\n[3 4]\n"],
    ["Matrix(Integers(),2,2,[B[1],B[2]]);", "[1 2]\n[3 4]\n"],
    ["C := Matrix(Rationals(),2,2,[1,2,3,4]);", ""],
    bad("Matrix(Rationals(),[C[1],C[2]]);", "FldRat, SeqEnum[ModTupFldElt[FldRat]]"),
    ["BaseRing(Matrix([C[1],C[2]]));", "Rational Field\n"],
    ["Matrix(2,2,[C[1],C[2]]);", "[1 2]\n[3 4]\n"],
    ["BaseRing(Matrix(2,2,[C[1],C[2]])) eq Rationals();", "true\n"],
    ["Matrix(Rationals(),2,2,[C[1],C[2]]);", "[1 2]\n[3 4]\n"],
    error("Matrix(1,4,[A[1],A[2]]);", "Length of argument 3 is not 1"),
    error("Matrix(2,2,[A[1]]);", "Length of argument 3 is not 2"),
    error("Matrix(1,4,[B[1],B[2]]);", "Length of argument 3 is not 1"),
    error("Matrix(2,2,[C[1]]);", "Length of argument 3 is not 2"),
    error("Matrix(F,1,4,[A[1],A[2]]);", "Length of argument 4 is not 1"),
    error("Matrix(F,2,2,[A[1]]);", "Length of argument 4 is not 2"),
    ["V := VectorSpace(Rationals(),2); T := [V|];", ""],
    bad("Matrix(Rationals(),T);", "FldRat, SeqEnum[ModTupFldElt[FldRat]]"),
    ["Matrix(T);", "Matrix with 0 rows and 2 columns\n"],
    ["Matrix(Rationals(),0,2,T);", "Matrix with 0 rows and 2 columns\n"],
    ["Matrix(0,2,T);", "Matrix with 0 rows and 2 columns\n"],
    ["BaseRing(Matrix(T)); BaseRing(Matrix(0,2,T));", "Rational Field\nRational Field\n"],
    ["W := RSpace(Integers(),2);", ""],
    bad("Matrix(Integers(),[W|]);", "RngInt, SeqEnum[ModTupRngElt[RngInt]]"),
    // (integral and rational vectors have no common space: Magma refuses the literal itself)
    ["u := Vector([1,2]); w := Vector(Rationals(),[1/2,1/3]);", ""],
    apart("Matrix(2,2,[u,w]);"),
    apart("Matrix(2,2,[w,u]);"),
    apart("Matrix(Rationals(),2,2,[u,w]);"),
    apart("Matrix(Rationals(),2,2,[w,u]);"),
    apart("BaseRing(Matrix(2,2,[u,C[2]]));"),
    apart("BaseRing(Matrix([C[2],u]));"),
  ];
  const input = rows.map(([stmt]) => stmt).join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, rows.map(([, expected]) => expected).join(""));
});

test("finite field matrix rows share the vector coercion budget across entries and rows", (t) => {
  // Each descent costs 96096. Split the pair across rows too, and check
  // that the next constructor gets its own budget.
  const input = [
    "F<a> := GF(4); G<b> := GF(2,10);",
    "v := Matrix(G,1,2,[b^341,b^682])[1]; w := Matrix(G,1,1,[b^341])[1];",
    "Matrix(F,1,2,[v]);",
    "Matrix(F,2,1,[w,w]);",
    "Matrix(F,1,2,[b^341,b^682]);",
  ].join("\n") + "\n";
  const dir = mkdtempSync(join(tmpdir(), "sb-ff-matrix-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "limits.json");
  function run(limits: Record<string, number>) {
    writeFileSync(file, JSON.stringify(limits));
    const r = spawnSync(process.execPath, [CLI, "--magma", "--limits", file], { input, encoding: "utf8", timeout: WALL(60000) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.replace(/\s+/g, " ").trim();
  }
  const short = run({ "ff.work": 192191 });
  assert.equal(short.match(/within a bounded amount of work/g)?.length, 3, short);
  assert.equal(run({ "ff.work": 192192 }), "[ a a^2] [ a] [ a] [ a a^2]");
  const small = run({ "ff.embed_max": 256 });
  assert.equal(small.match(/fields of at most 2\^8 elements/g)?.length, 3, small);
});

test("the Resultant catalog entry includes finite fields among the supported cases", () => {
  const file = join(__dirname, "..", "..", "..", "catalog", "magma", "polynomials.json");
  const entries = JSON.parse(readFileSync(file, "utf8"));
  const entry = entries.find((e: { name: string }) => e.name === "Resultant");
  assert.ok(entry.examples.some((e: { code: string }) => e.code.includes("GF(")));
  assert.doesNotMatch(entry.differs.join(" "), /refused for polynomials over a finite field/i);
});

test("Roots and factorization selections retain their product universes (Magma 2.18-5)", () => {
  const input = [
    "R<t> := PolynomialRing(GF(7)); Universe(Roots(t^2+1));",
    "B := Factorization(t^2-1); Universe(B[[]]);",
    "Roots(t^2+1);",
    "P<x> := PolynomialRing(Rationals()); Universe(Roots(x^2+1)); Universe(Roots(x^2-2));",
    "Z<y> := PolynomialRing(Integers()); Universe(Roots(y^2+1));",
    "Universe(Roots(t^2+1, GF(49)));",
    "r := Roots(x^2+1); #r; r cat [<1,1>];",
    "Universe(Roots(t^2-1));",
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, [
    "Cartesian Product<Finite field of size 7, Integer Ring>",
    "Cartesian Product<Univariate Polynomial Ring in t over GF(7), Integer Ring>",
    "[]",
    "Cartesian Product<Rational Field, Integer Ring>",
    "Cartesian Product<Rational Field, Integer Ring>",
    "Cartesian Product<Integer Ring, Integer Ring>",
    "Cartesian Product<Finite field of size 7^2, Integer Ring>",
    "0",
    "[ <1, 1> ]",
    "Cartesian Product<Finite field of size 7, Integer Ring>",
  ].join("\n") + "\n");
});

test("empty ranges, units, Max and explicit root fields keep the same universe as full results", () => {
  const input = [
    "R<t> := PolynomialRing(GF(7)); B := Factorization(t^2-1); F,u := Factorization(R!1);",
    "Universe(B[2..1]) eq Universe(B) and Universe(B[[1]][[]]) eq Universe(F);",
    "Universe(Roots(t : Max := 0)) eq Universe(Roots(t^2+1));",
    "K := GF(49); S<s> := PolynomialRing(K); r := Roots(t^3-2,K);",
    "#r eq 0 and Universe(r) eq Universe(Roots(s^3-2));",
    "a := Roots(t^2+1,K); #a eq 2 and Parent(a[1][1]) eq K and Universe(a) eq Universe(r);",
    "a[1][1] ne a[2][1] and &and[z[1]^2+1 eq 0 and z[2] eq 1 : z in a];",
    "d := Roots((t^2+1)^3*(t-1)^2,K);",
    "#d eq 3 and #{z[1] : z in d} eq 3 and &and[(z[1] eq 1 and z[2] eq 2) or (z[1]^2+1 eq 0 and z[2] eq 3) : z in d];",
    "P<x> := PolynomialRing(Rationals()); Z<y> := PolynomialRing(Integers());",
    "Universe(Roots(x^2+1,Integers())) eq Universe(Roots(y));",
    "Universe(Roots(y^2+1,Rationals())) eq Universe(Roots(x : Max := 0));",
    "Universe(Factorization(x)[[]]) eq Universe(Factorization(P!1));",
    "Universe(Factorization(y)[2..1]) eq Universe(Factorization(Z!1));",
    "F := Factorization(12); Universe(F[[]]) eq Universe(Roots(y));",
    "q := Roots(x^2+1); Parent((q cat [<1,1>])[1][1]) eq Rationals() and #q eq 0;",
    "b := Roots(t^2+1); Append(~b,<9,1>); b[1][1] eq GF(7)!2 and Universe(b) eq Universe(Roots(t));",
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "true\n".repeat(13));
});

function productRows(rows: string[][]) {
  const input = rows.map(([stmt]) => stmt).join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, rows.map(([, expected]) => expected).join(""));
}

const incompatible = (s: string) => [s, `\n>> ${s}\n${" ".repeat(3 + s.indexOf("cat"))}^\nRuntime error in 'cat': Incompatible sequences\n\n`];

test("tuple concatenation promotes each coordinate separately (Magma 2.18-5)", () => {
  const fq = "Cartesian Product<Finite field of size 7, Rational Field>\n";
  productRows([
    ["F := GF(7);", ""],
    ["S := [<F!1,2>] cat [<F!2,1/2>]; S; Universe(S);", "[ <1, 2>, <2, 1/2> ]\n" + fq],
    ["T := [<1,2>] cat [<F!2,1/2>]; T; Universe(T);", "[ <1, 2>, <2, 1/2> ]\n" + fq],
    ["U := [<F!1,9>] cat [<F!3,1/2>]; U; Universe(U);", "[ <1, 9>, <3, 1/2> ]\n" + fq],
    ["V := [<1,2>] cat [<1/2,3>]; V; Universe(V);", "[ <1, 2>, <1/2, 3> ]\nCartesian Product<Rational Field, Integer Ring>\n"],
    incompatible("W := [<F!1,2>] cat [<1/2,3>];"),
    incompatible("X := [<1,2>] cat [<2,3,4>];"),
    incompatible("Y := [<F!1,2>] cat [<GF(5)!1,3>];"),
    ["Z := [<1,2>, <F!1, 1/3>]; Z; Universe(Z);", "[ <1, 2>, <1, 1/3> ]\n" + fq],
    ["Parent(T[1][1]) eq F and Parent(T[1][2]) eq Rationals();", "true\n"],
    ["Parent(V[1][1]) eq Rationals() and Parent(V[1][2]) eq Integers();", "true\n"],
    incompatible("A:=[]; A[1]:=<1,2,3>; Remove(~A,1); A cat [<1,2>];"),
    incompatible("S:=[1]; Remove(~S,1); S cat [<1,2>];"),
    ["#([<1,2>] cat [<1.5,3>]);", "2\n"],
    ["#([<1.5,3>] cat [<1,2>]);", "2\n"],
    ["K<w> := QuadraticField(5); #([<1,2>] cat [<w,3>]);", "2\n"],
    ["M := Parent(Matrix(Rationals(),2,2,[1,0,0,1])); #([<1,2>] cat [<M!1,3>]);", "2\n"],
    ["F:=GF(7); A:=[]; A[1]:=<1,2>; B:=[]; B[1]:=<F!2,1/2>; A cat B;", "[ <1, 2>, <2, 1/2> ]\n"],
    ["A2:=[<1,F!1>]; A2[1][2]:=9; T:=A2 cat [<2,F!1>]; print T[1][2],Parent(T[1][2]);", "2 Finite field of size 7\n"],
  ]);
});

test("tuple concatenation retains the product fixed by the first write (Magma 2.18-5)", () => {
  productRows([
    ["F:=GF(7); A:=Append([],<9,F!1>); A[1][2]:=9; B:=Append([],<F!1,10>); T:=A cat B; print T,Parent(T[1][2]);",
      "[ <2, 2>, <1, 3> ]\nFinite field of size 7\n"],
    ["A:=[]; A[3]:=<9,F!1>; A[3][2]:=9; B:=[]; B[1]:=<F!1,10>; T:=A cat B; print T[3],T[4],Parent(T[3][2]);",
      "<2, 2> <1, 3> Finite field of size 7\n"],
  ]);
});

test("product equality compares coordinate parents and arity (Magma 2.18-5)", () => {
  productRows([
    ["A:=[<1,2>]; B:=[<1.5,3>]; P:=A cat B; Q:=B cat A; print Parent(P[1][1]) eq Parent(Q[1][1]), Parent(P[1][2]) eq Parent(Q[1][2]), Universe(P) eq Universe(Q);",
      "true true true\n"],
    ["Universe(A cat B) eq Universe(A cat B);", "true\n"],
    ["U:=Universe(P); V:=Universe(Q); print U ne V, U ne Universe(A), Universe(A) ne Universe([<1,2,3>]);", "false true true\n"],
    ["M:=Parent(Matrix(Rationals(),2,2,[1,0,0,1])); B:=[<M!1,3>]; P:=A cat B; Q:=B cat A;", ""],
    ["U:=Universe(P); V:=Universe(Q); print U eq V, U ne V;", "true false\n"],
    ["print Universe(P cat Q) eq U, Universe(Append(P,Q[1])) eq V, Universe(Include(P,Q[1])) eq V;", "true true true\n"],
    ["print U in {V}, #Include({U},V), #Append([U],V), #Include([U],V);", "true 1 2 1\n"],
  ]);
});

test("root concatenation finds a common product even with empty operands (Magma 2.18-5)", () => {
  productRows([
    ["Z<y> := PolynomialRing(Integers()); Q<x> := PolynomialRing(Rationals());", ""],
    ["Roots(y-1) cat Roots(2*x-1);", "[ <1, 1>, <1/2, 1> ]\n"],
    ["Roots(2*x-1) cat Roots(y-1);", "[ <1/2, 1>, <1, 1> ]\n"],
    incompatible("R<t> := PolynomialRing(GF(7)); Roots(t-1) cat Roots(2*x-1);"),
    ["Roots(y^2+1) cat Roots(2*x-1);", "[ <1/2, 1> ]\n"],
    incompatible("Roots(2*x-1) cat Roots(t^2+1);"),
    incompatible("Roots(t^2+1) cat Roots(x^2+1);"),
    ["K := GF(49); A := Roots(t-1) cat Roots(t^3-2,K); Parent(A[1][1]) eq K;", "true\n"],
    ["M := [<K.1,1>]; A := Roots(t) cat M[[]]; Parent(A[1][1]) eq K;", "true\n"],
    ["A := M[[]] cat Roots(t); Parent(A[1][1]) eq K;", "true\n"],
    ["Remove(~M,1); A := Roots(t) cat M; Parent(A[1][1]) eq K;", "true\n"],
  ]);
});

test("nested assignment and Append accept roots and factors in empty products (Magma 2.18-5)", () => {
  productRows([
    ["R<t> := PolynomialRing(GF(7));", ""],
    ["S := [Roots(t^2+1)]; S[1] := Roots(t-1); #S[1];", "1\n"],
    ["B := Factorization(t^2-1); S := [B[[]]]; S[1] := B; #S[1];", "2\n"],
    ["S := [Roots(t^2+1)]; Append(~S, Roots(t-1)); #S[2];", "1\n"],
    ["S := [B[[]]]; Append(~S, B); #S[2];", "2\n"],
  ]);
});

test("declared root and factor products coerce both coordinates (Magma 2.18-5)", () => {
  const bad = (s: string) => [s, `\n>> ${s}\n   ^\nRuntime error in [ ... ]: Coerce failed for sequence element\n\n`];
  productRows([
    ["R<t> := PolynomialRing(GF(7));", ""],
    ["U := Universe(Roots(t^2+1)); S := [U | <9,1>]; S; Parent(S[1][1]);", "[ <2, 1> ]\nFinite field of size 7\n"],
    bad("[U | 1,2];"),
    bad("[U | <9,1/2>];"),
    ["[U | <i,1> : i in [8..9]];", "[ <1, 1>, <2, 1> ]\n"],
    bad("[U | i : i in [1..2]];"),
    ["U!<GF(7)!2,1>;", "<2, 1>\n"],
    ["B := Factorization(t^2-1); V := Universe(B[[]]); T := [V | <9,1>];", ""],
    ["Parent(T[1][1]) eq R and T[1][1] eq R!2;", "true\n"],
    ["T := [V | <i,1> : i in [8..9]]; Parent(T[2][1]) eq R and T[2][1] eq R!2;", "true\n"],
    bad("[V | 1,2];"),
    bad("[V | <i,1/2> : i in [1..2]];"),
  ]);
});

test("nested root promotion updates the product including empty sequences (Magma 2.18-5)", () => {
  productRows([
    ["R<t> := PolynomialRing(GF(7)); K := GF(49); S := [Roots(t-1),Roots(t^2+1,K)];", ""],
    ["Parent(S[1][1][1]) eq K; Universe(S[1]) eq Universe(S[2]);", "true\ntrue\n"],
    ["S := [Roots(t^2+1),Roots(t^2+1,K)]; Universe(S[1]) eq Universe(S[2]);", "true\n"],
    ["S := [Roots(t-1),Roots(t^3-2,K)]; Parent(S[1][1][1]) eq K;", "true\n"],
    ["S := [Roots(t^3-2),Roots(t^3-2,K)]; Universe(S[1]) eq Universe(S[2]); Universe(S[1]);",
      "true\nCartesian Product<Finite field of size 7^2, Integer Ring>\n"],
    ["S := [Roots(t^3-2,K),Roots(t^3-2)]; Universe(S[1]) eq Universe(S[2]); Universe(S[2]);",
      "true\nCartesian Product<Finite field of size 7^2, Integer Ring>\n"],
    ["M := [<K.1,1>]; S := [Roots(t),M[[]]]; Universe(S[1]) eq Universe(S[2]); Parent(S[1][1][1]) eq K;", "true\ntrue\n"],
    ["S := [M[[]],Roots(t)]; Universe(S[1]) eq Universe(S[2]); Parent(S[2][1][1]) eq K;", "true\ntrue\n"],
  ]);
});
