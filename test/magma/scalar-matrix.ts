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
      "M := {*k,A,I*}; print #M, M eq {*A,I,I*}, Exclude(M,1) eq {*A,I*}, #Include(M,1);",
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

test("mixed literals refuse non-square matrices and incompatible permutations, then continue", () => {
  const out = session([
    "R := Matrix([[1,2]]);", "[1,R];", "#{R,1};", "1 in {R};",
    "F := Matrix(GF(3),[[1,2]]);", "#{F,1};",
    "p := Sym(3)!(1,2);", "#{p,1};", "#{@1,2,p@};", "#{*p,1*};", "[1,p];",
    '"continued";',
  ]).replace(/\s+/g, " ");
  assert.equal(out.match(/this mixture of integers and matrices is not supported yet/g)?.length, 2, out);
  assert.match(out, /'in': No valid universe containing all elements/);
  assert.match(out, /a set of matrices or vectors over a finite field is not supported yet/);
  assert.equal(out.match(/Cannot coerce argument 2 into the universe/g)?.length, 2, out);
  assert.match(out, /Cannot coerce argument 3 into the universe/);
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
