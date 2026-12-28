// Magma rows: arithmetic functions of a factorization (each value is Magma 2.18-5's).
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


test("the functions of an integer take its factorization", () => {
  rows([
    ["F := Factorization(720720); NumberOfDivisors(F); SumOfDivisors(F); EulerPhi(F); MoebiusMu(F); DivisorSigma(0,F); DivisorSigma(3,F); PrimeDivisors(F);", "240 3249792 138240 0 240 449671560269920128 [ 2, 3, 5, 7, 11, 13 ]"],
    ["IsPrimePower(F); IsSquare(F); IsPrime(F);", "false false false"],
    ["F := Factorization(1); NumberOfDivisors(F); SumOfDivisors(F); EulerPhi(F); MoebiusMu(F); DivisorSigma(2,F); PrimeDivisors(F); IsPrime(F); IsSquare(F);", "1 1 1 1 1 [] false true []"],
    ["F := Factorization(-12); NumberOfDivisors(F); EulerPhi(F); MoebiusMu(F); PrimeDivisors(F); MoebiusMu(Factorization(30));", "6 4 0 [ 2, 3 ] -1"],
    ["s, r := IsSquare(Factorization(-36)); s; r; Type(r); IsPrimePower(Factorization(32)); IsPrime(Factorization(-7)); IsPrime(Factorization(49));", "true [ <2, 1>, <3, 1> ] RngIntEltFact true true false"],
    ["F := Factorization(12); F[1] := <4,1>; NumberOfDivisors(F); SumOfDivisors(F); EulerPhi(F); MoebiusMu(F); DivisorSigma(2,F); PrimeDivisors(F);", "4 20 6 1 170 [ 4, 3 ]"],
    ["DivisorSigma(-1,F);", "Runtime error in 'DivisorSigma': Argument 1 (-1) should be >= 0"],
    ["DivisorSigma(F,2);", "Runtime error in 'DivisorSigma': Bad argument types Argument types given: RngIntEltFact[Tup], RngIntElt"],
    ["IsProbablePrime(F);", "Runtime error in 'IsProbablePrime': Bad argument types Argument types given: RngIntEltFact[Tup]"],
  ]);
});

test("EulerPhi alone takes a sequence that is a factorization", () => {
  rows([
    ["EulerPhi([<2,3>,<3,1>]); EulerPhi([]);", "8 1"],
    ["EulerPhi([<3,1>,<2,1>]);", "Runtime error in 'EulerPhi': Sequence not a factorization list (must be a sequence of ordered <prime, exponent> tuples)"],
    ["EulerPhi([<4,1>]);", "Runtime error in 'EulerPhi': Sequence not a factorization list (must be a sequence of ordered <prime, exponent> tuples)"],
    ["EulerPhi([<2,1/2>]);", "Runtime error in 'EulerPhi': Sequence not a factorization list (must be a sequence of ordered <prime, exponent> tuples)"],
    ["EulerPhi([1,2]);", "Runtime error in 'EulerPhi': Bad argument types Argument types given: SeqEnum[RngIntElt]"],
    ["NumberOfDivisors([<2,3>]);", "Runtime error in 'NumberOfDivisors': Bad argument types Argument types given: SeqEnum[Tup]"],
    ["MoebiusMu([<2,3>]);", "Runtime error in 'MoebiusMu': Bad argument types Argument types given: SeqEnum[Tup]"],
  ]);
});

test("no complex number is prime", () => {
  rows([
    ["C := ComplexField(); IsPrime(C!1); IsPrime(1.5); IsIrreducible(C!2);", "false false false"],
  ]);
});

test("an arithmetic function of a range is Magma's error", () => {
  rows([
    ["EulerPhi([1..2]);", "Runtime error in 'EulerPhi': Bad argument types Argument types given: SeqEnum[RngIntElt]"],
    ["MoebiusMu([1..2]);", "Runtime error in 'MoebiusMu': Bad argument types Argument types given: SeqEnum[RngIntElt]"],
    ["NumberOfDivisors([1..2]);", "Runtime error in 'NumberOfDivisors': Bad argument types Argument types given: SeqEnum[RngIntElt]"],
    ["SumOfDivisors([1..2]);", "Runtime error in 'SumOfDivisors': Bad argument types Argument types given: SeqEnum[RngIntElt]"],
    ["PrimeDivisors([1..2]);", "Runtime error in 'PrimeDivisors': Bad argument types Argument types given: SeqEnum[RngIntElt]"],
    ["IsPrime([1..2]);", "Runtime error in 'IsPrime': Bad argument types Argument types given: SeqEnum[RngIntElt]"],
    ["IsProbablePrime([1..2]);", "Runtime error in 'IsProbablePrime': Bad argument types Argument types given: SeqEnum[RngIntElt]"],
    ["DivisorSigma(1,[1..2]);", "Runtime error in 'DivisorSigma': Bad argument types Argument types given: RngIntElt, SeqEnum[RngIntElt]"],
    ["IsPrimePower([1..2]);", "Runtime error in 'IsPrimePower': Bad argument types Argument types given: SeqEnum[RngIntElt]"],
  ]);
});
