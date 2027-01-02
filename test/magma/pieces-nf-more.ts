import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function session(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], {
    input: input + "\n", encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("absolute invariants use the field of the order", () => {
  // The integral bases (1,sqrt(3)) and (1,(1+sqrt(13))/2) give 12 and 13.
  const out = session(`K<a> := QuadraticField(3); O := MaximalOrder(K);
[AbsoluteDegree(K), AbsoluteDegree(O), AbsoluteDiscriminant(K), AbsoluteDiscriminant(O)];
AbsoluteDiscriminant(MaximalOrder(QuadraticField(13)));
P<x> := PolynomialRing(Rationals()); L<b> := NumberField(x^3-2);
AbsoluteDegree(L);
[IsTotallyReal(K), IsTotallyReal(O), IsTotallyReal(L), IsTotallyReal(QuadraticField(-1))];`);
  assert.equal(out, "[ 2, 2, 12, 12 ]\n13\n3\n[ true, true, false, false ]\n");
});

test("a maximal equation order has the power basis", () => {
  const out = session(`P<x> := PolynomialRing(Rationals()); K<a> := NumberField(x^3-2);
E := EquationOrder(K); B := [E![1,0,0], E![0,1,0], E![0,0,1]];
[ K!B[i] eq a^(i-1) : i in [1..3] ];
Discriminant(E);`);
  assert.equal(out, "[ true, true, true ]\n-108\n");
});

test("prime ideals over 2, 3 and 7 in the field of sqrt(2)", () => {
  // x^2-2 has a double root, no root and two simple roots respectively.
  const out = session(`O := MaximalOrder(QuadraticField(2));
for p in [2,3,7] do
    for d in Decomposition(O,p) do
        I := d[1];
        [RamificationDegree(I), InertiaDegree(I)];
        [IsRamified(I), IsUnramified(I), IsTotallyRamified(I), IsInert(I), IsSplit(I)];
    end for;
end for;`);
  assert.equal(out, "[ 2, 1 ]\n[ true, false, true, false, false ]\n" +
    "[ 1, 2 ]\n[ false, true, false, true, false ]\n" +
    "[ 1, 1 ]\n[ false, true, false, false, true ]\n".repeat(2));
});

test("ramification and residue degrees in a cubic field", () => {
  // Modulo 5, x^3-2 has one root and one irreducible quadratic factor.
  const out = session(`P<x> := PolynomialRing(Rationals()); O := MaximalOrder(NumberField(x^3-2));
for p in [2,5,7] do
    D := Decomposition(O,p);
    &+[ RamificationDegree(d[1])*InertiaDegree(d[1]) : d in D ];
    [ Norm(d[1]) eq p^InertiaDegree(d[1]) and RamificationDegree(d[1]) eq d[2] : d in D ];
end for;
[ IsInert(d[1]) : d in Decomposition(O,5) ];
[ IsSplit(d[1]) : d in Decomposition(O,31) ];`);
  assert.equal(out, "3\n[ true ]\n3\n[ true, true ]\n3\n[ true ]\n[ false, false ]\n[ true, true, true ]\n");
});

test("unsettled order and prime forms do not become catchable answers", () => {
  const out = session(`P<x> := PolynomialRing(Rationals()); L<b> := NumberField(x^3-2);
K<a> := QuadraticField(5); O := MaximalOrder(L);
r := 0;
try E := EquationOrder(K); catch e r := 1; end try;
try s := IsSplit(Decomposition(O,5)[1][1]); catch e r := 2; end try;
try f := InertiaDegree(Decomposition(L,2)[1][1]); catch e r := 3; end try;
try s := IsInert(O,5); catch e r := 4; end try;
try z := AbsoluteDiscriminant(L); catch e r := 5; end try;
try n := AbsoluteDegree(1/2); catch e r := 6; end try;
try z := AbsoluteDiscriminant(K); catch e r := 7; end try;
try z := AbsoluteDiscriminant(MaximalOrder(QuadraticField(-3))); catch e r := 8; end try;
r;`);
  assert.equal(out.match(/not\s+supported\s+yet/g)?.length, 8, out);
  assert.match(out, /\n0\n$/);
});
