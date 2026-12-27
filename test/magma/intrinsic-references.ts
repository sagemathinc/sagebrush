// Magma rows: an intrinsic given a variable by reference (each value is Magma 2.18-5's).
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


test("an intrinsic that changes no argument refuses a reference and leaves the variable", () => {
  rows([
    ["a := GF(7)!3; IsPrime(~a);", "Runtime error in 'IsPrime': Bad argument types Argument types given: FldFinElt ~"],
    ["a; Type(a); a := 5; Factorial(~a);", "3 FldFinElt Runtime error in 'Factorial': Bad argument types Argument types given: RngIntElt ~"],
    ["a; a := [3,1]; Max(~a);", "5 Runtime error in 'Max': Bad argument types Argument types given: SeqEnum[RngIntElt] ~"],
    ["a; a := <2,3>; Seqint(~a);", "[ 3, 1 ] Runtime error in 'Seqint': Bad argument types Argument types given: Tup ~"],
    ["a; b := 7; a := 5; Gcd(a,~b);", "<2, 3> Runtime error in 'Gcd': Bad argument types Argument types given: RngIntElt, RngIntElt ~"],
    ["b; a := 5; Factorization(~a);", "7 Runtime error in 'Factorization': Bad argument types Argument types given: RngIntElt ~"],
    ["a; a := [[1,2]]; Append(~a[1],3); a; Factorial(~a[1][1]);", "5 [ [ 1, 2, 3 ] ] Runtime error in 'Factorial': Bad argument types Argument types given: RngIntElt ~"],
    ["a;", "[ [ 1, 2, 3 ] ]"],
  ]);
});

test("one that changes its first argument takes that one alone by reference", () => {
  rows([
    ["a := [1,2]; b := 3; Append(a,~b);", "Runtime error in 'Append': Bad argument types Argument types given: SeqEnum[RngIntElt], RngIntElt ~"],
    ["a; b; Append(~a,~b);", "[ 1, 2 ] 3 Runtime error in 'Append': Bad argument types Argument types given: SeqEnum[RngIntElt] ~, RngIntElt ~"],
    ["a := [1,2]; Append(~a,3); a; Include(~a,1); a; Exclude(~a,1); a; Remove(~a,1); a; Insert(~a,1,7); a; Reverse(~a); a; Sort(~a); a; Sort(~a, func<x,y|y-x>); a;", "[ 1, 2, 3 ] [ 1, 2, 3 ] [ 2, 3 ] [ 3 ] [ 7, 3 ] [ 3, 7 ] [ 3, 7 ] [ 7, 3 ]"],
  ]);
});

test("jInvariant, aInvariants and qExpansion change nothing", () => {
  rows([
    ["E := EllipticCurve([0,0,0,-1,0]); jInvariant(~E);", "Runtime error in 'jInvariant': Bad argument types Argument types given: CrvEll[FldRat] ~"],
    ["E; aInvariants(~E);", "Elliptic Curve defined by y^2 = x^3 - x over Rational Field Runtime error in 'aInvariants': Bad argument types Argument types given: CrvEll[FldRat] ~"],
    ["E; jInvariant(E); aInvariants(E); g := jInvariant; g(E); f := Newforms(CuspForms(11,2))[1][1]; g := qExpansion(f,3); f;", "Elliptic Curve defined by y^2 = x^3 - x over Rational Field 1728 [ 0, 0, 0, -1, 0 ] 1728 q - 2*q^2 - q^3 + 2*q^4 + q^5 + 2*q^6 - 2*q^7 - 2*q^9 - 2*q^10 + q^11 + O(q^12)"],
  ]);
});

test("InsertBlock changes its first argument by reference, and that one alone", () => {
  rows([
    ["M := ZeroMatrix(Integers(),2,2); K := M; InsertBlock(~M,Matrix(1,[9]),1,1); M; K;", "[9 0] [0 0] [0 0] [0 0]"],
    ["S := [M]; InsertBlock(~S[1],Matrix(1,[7]),2,2); S[1]; M;", "[9 0] [0 7] [9 0] [0 0]"],
    ["P := ZeroMatrix(GF(5),2,2); InsertBlock(~P,Matrix(GF(5),1,[3]),1,2); P;", "[0 3] [0 0]"],
    ["procedure q(~A) InsertBlock(~A,Matrix(1,[8]),1,1); end procedure; q(~M); M; InsertBlock(M,Matrix(1,[5]),2,1); M;", "[8 0] [0 0] [8 0] [5 0] [8 0] [0 0]"],
    ["B := Matrix(1,[4]); InsertBlock(M,~B,1,1); B;", "Runtime error in 'InsertBlock': Bad argument types Argument types given: AlgMatElt[RngInt], AlgMatElt[RngInt] ~, RngIntElt, RngIntElt [4]"],
    ["InsertBlock(~M,~B,1,1); M;", "Runtime error in 'InsertBlock': Bad argument types Argument types given: AlgMatElt[RngInt] ~, AlgMatElt[RngInt] ~, RngIntElt, RngIntElt [8 0] [0 0]"],
  ]);
});
