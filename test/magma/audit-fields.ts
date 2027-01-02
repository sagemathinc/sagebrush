// Finite fields and the integers modulo m, compared with Magma 2.18-5 on programs of our own.
import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function magma(lines: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(30000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  return r.stdout.trimEnd().split("\n");
}
// (a ring Z/m and the map onto it, as the older tests of this mode have them: their kind and the modulus)
const ring = magma(["R := Integers(3); R;"])[0], RING = (m: number) => ring.replace("3", String(m));
const MAP = (m: number) => magma([`R, f := Integers(${m}); printf "%o", f;`]).map((l) => l.replace(/^modulo \d+$/, "$& ").replace(/RngIntRes: R/, `IntegerRing(${m})`));
const errors = (out: string[]) => out.filter((l) => /^(Runtime error|Argument types)/.test(l));

test("Integers(m) returns the map from the integers too, and prints it", () => {
  const out = magma(["Integers(10);", "R, m := Integers(10); m(23); 3@@m; (R!7)@@m; m([1,12]); Codomain(m);",
    "#Integers(6); Integers(6)!7; [* Integers(4), 1 *]; Integers(4), 1; Integers(4) eq Integers(4);"]);
  assert.deepEqual(out, [
    RING(10), ...MAP(10),
    "3", "3", "7", "[ 1, 2 ]", RING(10),
    "6", "1", "[*", `    ${RING(4)},`, "    1", "*]", RING(4), ...MAP(4), "1", "true",
  ]);
});

test("the square root in GF(p), p = 5 modulo 8, is Magma's", () => {
  const roots = (p: string, n: number) => `F := GF(${p}); [Integers()|Sqrt(F!x^2) : x in [1..${n}]];`;
  const out = magma([roots("13", 12), roots("29", 12), roots("101", 12), "F := GF(13); IsSquare(F!-1); IsSquare(F!2);", "F := GF(1267650600228229401496703205653); Sqrt(F!4) eq -2, Sqrt(F!9);"]);
  assert.deepEqual(out, [
    "[ 1, 11, 3, 9, 8, 7, 7, 8, 9, 3, 11, 1 ]", "[ 1, 27, 26, 25, 24, 23, 7, 8, 20, 10, 18, 12 ]",
    "[ 1, 99, 98, 97, 5, 95, 94, 8, 92, 91, 90, 12 ]", "true 8", "false", "true 3",
  ]);
});

test("BaseField, meet, subset and notsubset of finite fields", () => {
  const out = magma([
    "BaseField(GF(7)); BaseField(GF(2,12)); K := ext<GF(4)|3>; BaseField(K);",
    "P<x> := PolynomialRing(GF(7)); L := ext<GF(7)|x^2+1>; BaseField(L); BaseField(ext<L|2>);",
    "GF(4) subset GF(16); GF(4) subset GF(8); GF(8) subset GF(4); GF(3) subset GF(3); GF(4) notsubset GF(16);",
    "GF(4) meet GF(16); GF(64) meet GF(16); GF(3) meet GF(3); GF(2^6) meet GF(2^9); GF(8) meet GF(4);",
  ]);
  const F = (q: string) => `Finite field of size ${q}`;
  assert.deepEqual(out, [F("7"), F("2"), F("2"), F("7"), F("7^2"), "true", "false", "false", "true", "false", F("2^2"), F("2^2"), F("3"), F("2^3"), F("2")]);
  assert.deepEqual(errors(magma(["GF(2) subset GF(3);", "GF(4) meet GF(9);"])),
    ["Runtime error in 'subset': Arguments have no covering field", "Runtime error in 'meet': Arguments have no covering field"]);
});

test("a set of numbers or of field elements is a subset of a ring by its values", () => {
  const out = magma([
    "{1,2} subset Integers(); {1,1/2} subset Integers(); {1,1/2} subset Rationals(); {} subset GF(2); {2/1} subset Integers();",
    "{GF(4).1} subset GF(2); {GF(4)!1} subset GF(2); {GF(4).1} subset GF(16); {GF(4).1} subset GF(8); {GF(16).1^5} subset GF(4);",
    "{GF(4)!1} subset GF(8); {GF(4).1} subset Integers(); {GF(4)!1} subset Integers(); {1/2} notsubset Integers(); {1,2} subset GF(2);",
  ]);
  assert.deepEqual(out, ["true", "false", "true", "true", "true", "false", "true", "true", "false", "true", "false", "false", "true", "true", "true"]);
  assert.deepEqual(errors(magma(["{GF(4).1} subset GF(3);", "{1/2} subset GF(3);"])), Array(2).fill("Runtime error in 'subset': Bad argument types"));
});

test("IsNormal of an element of a finite field", () => {
  const out = magma([
    "F<w> := GF(8); IsNormal(w); IsNormal(w^3); IsNormal(F!0); IsNormal(F!1); [x : x in F | IsNormal(x)]; IsNormal(w,F);",
    "IsNormal(GF(7)!0); IsNormal(GF(7)!3); K<z> := GF(16); [x : x in K | IsNormal(x)]; #[x : x in K | IsNormal(x,GF(4))]; [x : x in K | not IsNormal(x,GF(4))];",
    "IsNormal(w,GF(4));",
  ]);
  assert.deepEqual(out.slice(0, 11), ["false", "true", "false", "false", "[ w^3, w^5, w^6 ]", "true", "false", "true",
    "[ z^3, z^6, z^7, z^9, z^11, z^12, z^13, z^14 ]", "12", "[ 1, z^5, z^10, 0 ]"]);
  assert.deepEqual(errors(out), ["Runtime error in 'IsNormal': Argument 2 is not a subfield of the parent of "]);
});

test("Factorization(f, K) factors f over K", () => {
  const out = magma([
    "K<a> := GF(4); P<x> := PolynomialRing(GF(2)); Q<y> := PolynomialRing(K); Factorization(x^4+x+1,K); Factorization(x^2+1);",
    "S<t> := PolynomialRing(GF(7)); R<u> := PolynomialRing(Integers()); Factorization(u^2-2,GF(7)); Factorization(7*u^2+1,GF(7));",
    "T<v> := PolynomialRing(Rationals()); Factorization(2*u^2-2,Rationals()); Factorization(v/2+1,GF(7)); f, c := Factorization(3*u^2-3,GF(7)); #f, c;",
  ]);
  assert.deepEqual(out, [
    "[", "    <y^2 + y + a, 1>,", "    <y^2 + y + a^2, 1>", "]", "1", "[", "    <x + 1, 2>", "]",
    "[", "    <t + 3, 1>,", "    <t + 4, 1>", "]", "1", "[]", "1",
    "[", "    <v - 1, 1>,", "    <v + 1, 1>", "]", "2", "[", "    <t + 2, 1>", "]", "4", "2 3",
  ]);
  assert.deepEqual(errors(magma(["P<x> := PolynomialRing(Rationals()); Factorization(x/7+1,GF(7));", "P<x> := PolynomialRing(GF(2)); Factorization(x^4+x+1,GF(3));"])),
    Array(2).fill("Runtime error in 'ChangeRing': Polynomial is not coercible"));
});

test("GCD and LCM of polynomials over two finite fields", () => {
  const out = magma([
    "K<a> := GF(4); L<b> := GF(16); P<x> := PolynomialRing(GF(2)); Q<y> := PolynomialRing(K); R<z> := PolynomialRing(L);",
    "GCD(y+a,z+b^5); GCD(y+a,x^2+x+1); LCM(y+a,x^2+x+1); GCD(y+a,Polynomial([GF(8).1,1])); Parent(GCD(x,y+a)) eq Q;",
  ]);
  assert.deepEqual(out, ["z + b^5", "y + a", "y^2 + y + 1", "1", "true"]);
  assert.match(magma(["GCD(PolynomialRing(GF(2)).1,PolynomialRing(GF(3)).1);"]).join("\n"), /Runtime error in 'GCD': Arguments are not compatible/);
});

test("GCD, LCM and div of residues modulo m", () => {
  // (a div b in Integers(m): m, a, b, Magma's answer)
  const div = [[12, 7, 2, 3], [12, 7, 5, 11], [12, 6, 4, 1], [6, 2, 4, 5], [6, 5, 4, 4], [8, 2, 6, 7], [8, 7, 6, 5], [9, 8, 6, 7], [12, 2, 10, 11], [12, 4, 8, 11]];
  const out = magma([
    "R := Integers(12); GCD(R!8,R!6); GCD(R!5,R!0); GCD(R!0,R!0); LCM(R!8,R!6); GCD(R!10,4); GCD([R|8,6,10]); LCM({R|8,6});",
    "R := Integers(6); LCM(R!1,R!4); LCM(R!2,R!5); LCM(R!5,R!1);",
    ...div.map(([m, a, b]) => `(Integers(${m})!${a}) div (Integers(${m})!${b});`),
  ]);
  assert.deepEqual(out.map(Number), [2, 1, 0, 0, 2, 2, 0, 2, 2, 1, ...div.map((d) => d[3])]);
  assert.deepEqual(errors(magma(["R := Integers(12); (R!7) div (R!0);", "R := Integers(12); (R!7) mod 3;"])), [
    "Runtime error in 'div': Division by zero", "Runtime error in 'mod': Bad argument types", "Argument types given: RngIntResElt, RngIntResElt"]);
  // (the types are named in the order of the call, also where the residue comes second)
  assert.deepEqual(errors(magma(["Matrix(Integers(),2,2,[1,2,3,4]) div (Integers(5)!2);", "Matrix(Integers(),2,2,[1,2,3,4]) mod (Integers(5)!2);"])), [
    "Runtime error in 'div': Bad argument types", "Argument types given: AlgMatElt[RngInt], RngIntResElt",
    "Runtime error in 'mod': Bad argument types", "Argument types given: AlgMatElt[RngInt], RngIntResElt"]);
});

test("Solution of linear congruences", () => {
  const out = magma([
    "Solution(3,1,101); Solution(2,4,10); Solution(2,3,10); Solution(-3,1,7); Solution(0,0,5); Solution(1,1,1);",
    "Solution([2,3],[1,1],[5,7]); Solution([2,4],[2,4],[6,10]); Solution([1,1],[1,2],[4,6]); Solution([1,1],[1,3],[4,6]); Solution([2,2],[1,1],[4,7]);",
    "x, m := Solution(6,4,10); x, m;",
  ]);
  assert.deepEqual(out, ["34 101", "2 5", "-1", "2 7", "0 1", "0 1", "33", "1", "-1", "9", "-1", "4 5"]);
  assert.deepEqual(errors(magma(["Solution(1,1,0);", "Solution([1,2],[1],[5,7]);"])), [
    "Runtime error in 'Solution': The modulus must be a positive integer, not 0", "Runtime error in 'Solution': Lengths of sequence arguments should be the same"]);
});
