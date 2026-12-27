// Magma rows: polynomials over two number fields in one tuple, sequence or membership (each value is Magma 2.18-5's).
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

const rows = (list: [string, string][]) => {
  const src = list.map(([stmt]) => `${stmt}\n"--";`).join("\n") + '\n"end";\n';
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stderr);
  const parts = r.stdout.split(/\n?^--\n/m);
  assert.equal(parts.length, list.length + 1, r.stdout);
  assert.equal(parts[list.length].trim(), "end");
  // (an error: its words, without the place shown before them)
  const said = (p: string) => p.replace(/^In file [^]*?\n\s*\^\n/gm, "").replace(/^>> .*\n\s*\^\n/gm, "").replace(/\s+/g, " ").trim();
  list.forEach(([stmt, out], i) => assert.equal(said(parts[i]), out, stmt));
};


test("a polynomial over one quadratic field goes into a tuple's or sequence's place over another by its coefficients, or not at all", () => {
  rows([
    ["K<a> := QuadraticField(2); L<b> := QuadraticField(3); P<x> := PolynomialRing(K); Q<y> := PolynomialRing(L); Z<z> := PolynomialRing(Rationals());", ""],
    ["t := <x>; t[1] := Q![b,1];", "Runtime error in :=: New component not in cartesian product"],
    ["t; t[1] := Q![1,1]; t; t[1] := Q![0,0,1/2]; t; Parent(t[1]) eq P;", "<x> <x + 1> <1/2*x^2> true"],
    ["t := <y>; t[1] := Q![b,1]; t; t[1] := x; t;", "<y + b> <y>"],
    ["S := [x]; S[1] := y; S; S[2] := z^2; S; S[1] := Q![b,1];", "[ x ] [ x, x^2 ] Runtime error in :=: Sequence mutation failed"],
    ["S; U := [[x]]; U[1] := [y]; U; U[1] := [1]; Type(U[1][1]);", "[ x, x^2 ] [ [ x ] ] RngUPolElt"],
  ]);
});

test("a sequence over polynomials with a number field's coefficients holds elements of that ring", () => {
  rows([
    ["K<a> := QuadraticField(2); L<b> := QuadraticField(3); P<x> := PolynomialRing(K); Q<y> := PolynomialRing(L); Z<z> := PolynomialRing(Rationals());", ""],
    ["S := [P|1,a,z,y]; S; Type(S[1]); [Parent(f) eq P : f in S];", "[ 1, a, x, x ] RngUPolElt [ true, true, true, true ]"],
    ["[P|Q![b,1]];", "Runtime error in [ ... ]: Coerce failed for sequence element"],
    ["[P|true];", "Runtime error in [ ... ]: Coerce failed for sequence element"],
    ["[P|\"a\"];", "Runtime error in [ ... ]: Coerce failed for sequence element"],
    ["T := [P|]; T[1] := 1; T; Type(T[1]);", "[ 1 ] RngUPolElt"],
  ]);
});

test("membership compares in one ring of polynomials", () => {
  rows([
    ["K<a> := QuadraticField(2); L<b> := QuadraticField(3); P<x> := PolynomialRing(K); Q<y> := PolynomialRing(L); Z<z> := PolynomialRing(Rationals());", ""],
    ["y in [x]; 1 in [x]; a in [P!a]; a in [x]; z in [x]; Q![1,1] in [x,P![1,1]]; y notin [x]; 1 in [P|1]; 1/2 in [x];", "true false true false true true false true false"],
    ["Q![b,1] in [x];", "Runtime error in 'in': No valid universe containing all elements"],
    ["b in [x];", "Runtime error in 'in': No valid universe containing all elements"],
    ["true in [x];", "Runtime error in 'in': No valid universe containing all elements"],
    ["<1,2> in [x];", "Runtime error in 'in': No valid universe containing all elements"],
    ["x in [z]; P![a,1] in [z]; x in [1,2]; P!1 in [1,2]; P!a in [a]; x in [a]; x in [Integers()|]; x in [K|1]; x in [1..3]; P!2 in [1..3];", "true false false true true false false false false true"],
    ["x in [b];", "Runtime error in 'in': No valid universe containing all elements"],
    ["<y,1> in [<x,1>]; <y,2> in [<x,1>]; [y] in [[x]]; [y] in [[P!1]]; <a,1> in [<P!a,1>]; Index([<x,1>],<y,1>);", "true false true false true 1"],
    ["<Q![b,1],1> in [<x,1>];", "Runtime error in 'in': No valid universe containing all elements"],
  ]);
});
