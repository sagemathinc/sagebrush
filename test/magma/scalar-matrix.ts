// Magma rows: integer scalars in collections of square matrices.
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

function session(lines: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], {
    input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}

test("scalar matrices and failed coercions in one Magma 2.18-5 session", () => {
  const out = session([
    "A:=Matrix([[0,1],[1,0]]); #{1,A,A^2};",
    "A3:=Matrix([[-1]]); A3 in [1,A3]; 1 in {Matrix([[1]])};",
    "1/2 in Parent(Matrix(GF(3),[[1]]));",
    "#{1,Sym(2)!(1,2)};",
    "1 in Parent(Matrix(GF(3),[[1]]));",
  ]);
  assert.equal(out, [
    "2", "true", "true", "",
    ">> 1/2 in Parent(Matrix(GF(3),[[1]]));",
    "       ^",
    "Runtime error in 'in': Bad argument types", "", "",
    ">> #{1,Sym(2)!(1,2)};",
    "    ^",
    "Runtime error in { ... }: Cannot coerce argument 2 into the universe", "",
    "true", "",
  ].join("\n"));
});

test("integers enter the matrix algebra before lookup, counting and comparison in either order", () => {
  const lines: string[] = [];
  for (const ring of ["Integers()", "Rationals()", "GF(3)"]) {
    // In GF(3), both 4 and -2 must become the identity.
    lines.push(
      `A := Matrix(${ring}, [[0,1],[1,0]]); I := A^2; k := ${ring === "GF(3)" ? 4 : 1};`,
      "S := [k,A]; T := [A,k]; U := Parent(A);",
      "print Universe(S) eq U, Universe(T) eq U, Parent(S[1]) eq U, Parent(T[2]) eq U;",
      "print S eq [I,A], T eq [A,I], S eq T, A in S, k in T, k notin [A];",
      "print Index(S,I), Position(T,I), Index(T,k), Position(S,A);",
      "print #Include(S,I), Exclude(T,1) eq [A], #Include({k,A},I), Exclude({A,k},I) eq {A};",
      "print #{k,A,I}, {I,A} eq {A,k}, k in {I}, 0 notin {I}, Universe({k,A}) eq U;",
      "J := {@A,k,I@}; print #J, Index(J,1), Position(J,I), J[2] eq I, k in J;",
      "M := {*I,A,I*}; print #M, M eq {*A,I,I*}, Exclude(M,1) eq {*A,I*}, #Include(M,1);",
      "print {k} eq {I}, [I] eq [k], {*I,I*} eq {*k,1*}, {k,1} eq {I};",
    );
  }
  lines.push(
    "print #{-2,4,I}, -2 in {I}, 3 in {0*A}, #Exclude({I},4);",
    "B := Matrix(Rationals(),[[1/2]]); print #{1,B,2*B}, Type([1,B][1][1,1]), 1/2 in Parent(B);",
  );
  const expected = [
    "true true true true", "true true false true true true", "1 2 2 2",
    "2 true 2 true", "2 true true true true", "2 2 2 true true", "3 true true 4", "true true true true",
  ].join("\n") + "\n";
  assert.equal(session(lines), expected.repeat(3) + "1 true true 0\n2 FldRatElt true\n");
});

test("Magma 2.18-5 counts a scalar and its matrix once but keeps homogeneous repetitions", () => {
  const out = session([
    "A:=Matrix([[0,1],[1,0]]); I:=A^2;",
    "M := {*1,I*}; M; Universe(M); #M; Multiplicity(M, I); Multiplicity(M, 1);",
    "N := {*I,I*}; N; M eq N;",
    "{*1,A*} eq {*I,A*};",
    "{* 1, 1 *} eq {* I, I *};",
    "print Multiplicity(N,I), Multiplicity({*1,1*},1), #Include(M,1), #Exclude(M,I);",
  ]);
  assert.equal(out, [
    "{*", "    [1 0]", "    [0 1]", "*}",
    "Full Matrix Algebra of degree 2 over Integer Ring", "1", "1", "1",
    "{*", "    [1 0]", "    [0 1]^^2", "*}",
    "false", "true", "true", "2 2 2 0", "",
  ].join("\n"));
});

test("mixed matrix multisets refuse unverified orders, longer mixtures and other rings", () => {
  const out = session([
    "A:=Matrix([[0,1],[1,0]]); I:=A^2;",
    "#{*I,1*};", "#{*1,A,I*};", "#{*1,1,I*};",
    "#{*1,Matrix(Rationals(),[[1]])*};", "#{*1,Matrix(GF(3),[[1]])*};",
    '"continued";',
  ]).replace(/\s+/g, " ");
  assert.equal(out.match(/this mixture of integers and matrices in a multiset is not supported yet/g)?.length, 5, out);
  assert.match(out, /continued $/);
});

test("Magma 2.18-5 points to the set when a rectangular matrix cannot share an integer universe", () => {
  const out = session(["R:=Matrix([[1,2]]); #{1,R};", "#{R,R};"]);
  assert.equal(out, [
    "", ">> R:=Matrix([[1,2]]); #{1,R};",
    "                        ^",
    "Runtime error in { ... }: Cannot coerce argument 2 into the universe", "",
    "1", "",
  ].join("\n"));
});

test("mixed literals refuse non-square matrices and incompatible permutations, then continue", () => {
  const out = session([
    "R := Matrix([[1,2]]);", "[1,R];", "#{R,1};", "#{1,2,R};", "1 in {R};",
    "F := Matrix(GF(3),[[1,2]]);", "#{F,1};",
    "p := Sym(3)!(1,2);", "#{p,1};", "#{@1,2,p@};", "#{*p,1*};", "[1,p];",
    '"continued";',
  ]).replace(/\s+/g, " ");
  assert.match(out, /this mixture of integers and matrices is not supported yet/);
  assert.match(out, /'in': No valid universe containing all elements/);
  assert.equal(out.match(/Cannot coerce argument 2 into the universe/g)?.length, 4, out);
  assert.equal(out.match(/Cannot coerce argument 3 into the universe/g)?.length, 2, out);
  assert.match(out, /No valid universe containing all elements continued /);
});

test("scalar promotion checks the total dense entries before materializing matrices", () => {
  const out = session([
    "A := Matrix(Integers(),32,32,[0 : i in [1..1024]]);",
    "S := [i eq 1 select A else i : i in [1..1000]];",
    "C := Matrix(GF(3),32,32,[0 : i in [1..1024]]);",
    "T := {i eq 1 select C else i : i in [1..1000]};",
    '"continued";',
  ]).replace(/\s+/g, " ");
  assert.equal(out.match(/A collection of more than \d+ elements/g)?.length, 2, out);
  assert.match(out, /continued $/);
});

test("Magma 2.18-5 preserves matrix universes, multiplicities and comparison lengths", () => {
  const out = session([
    "I:=Matrix([[1]]); 1 in Seqset([1,I]);",
    "M:={*1,I*}; N:={*I,I*}; print M eq N, #{M,N}, {M} eq {N};",
    "A:=Matrix(Integers(),32,32,[0:i in [1..1024]]); [A] eq [i:i in [1..1000]];",
    "print {1..1} eq {I}, Seqset([1]) eq {I}, {1} eq {I};",
    "[1..1] eq [Matrix(GF(3),[[1]])];",
    "F:=GF(3); J:=Matrix(F,[[1]]); #{1,F!1,J}; #{1,J,F!1};",
    "K:=Include({@1,J@}[[]],4); print Type(K[1]), 4 in K;",
    "Multiplicity({*J,J*},1);",
  ]);
  assert.equal(out, "true\nfalse 2 false\nfalse\ntrue true true\ntrue\n1\n1\nAlgMatElt true\n2\n");
});

test("matrix collection comparisons handle other orders, integer results and collisions modulo p", () => {
  const out = session([
    "F:=GF(3); J:=Matrix(F,[[1]]);",
    "print #{F!1,J,1}, #{F!1,1,J}, #{J,1,F!1}, #{J,F!1,1};",
    "print [J] eq [1..1], Divisors(1) eq [J], {J} eq Seqset([4]), {J} eq {1,4};",
    "print 4 in Seqset([J]), F!1 in {J}, Multiplicity({*J,J*},4), Multiplicity({*J,J*},2);",
    "print #{ {*1,2,1*}, {*2,1,2*}, {*2,1,1*} };",
  ]);
  assert.equal(out, "1 1 1 1\ntrue true true true\ntrue true 2 0\n2\n");
});

test("multiset hashes use the same counted keys as nested sets", () => {
  const py = [
    "import _magma as m",
    "for s in (m._mset([1]), m._mset([1,1]), m._mset([1,2,1])):",
    "    print(hash(s) == hash(m._key(s)))",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, "True\nTrue\nTrue\n");
});
