import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function run(...lines: string[]) {
  const input = ["P<x> := PolynomialRing(Rationals()); K<a> := NumberField(x^2-2); O := MaximalOrder(K);",
    ...lines].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("number field membership, generators, ideals and places (Magma 2.18-5)", () => {
  assert.equal(run(
    "I := Decomposition(O,2)[1][1];",
    "[1 in K,(1/2) in K,(K!1) in Rationals(),a^2 in Integers()];",
    "I eq Decomposition(O,2)[1][1];",
    "#{I,Decomposition(O,2)[1][1]};",
    "Norm(IntegralBasis(NumberField(2*x^2-1))[2]);",
    "CyclotomicField(4).1 in CyclotomicField(8);",
    "Norm(Decomposition(K,2)[1][1]);",
    "#Decomposition(O,5/2);",
    "NumberField(x-2).1;",
  ), `[ true, true, true, true ]
true
1
-2
true

>> Norm(Decomposition(K,2)[1][1]);
       ^
Runtime error in 'Norm': Bad argument types
Argument types given: PlcNumElt


>> #Decomposition(O,5/2);
                 ^
Runtime error in 'Decomposition': Bad argument types
Argument types given: RngOrd[RngInt], FldRatElt

1
`);
});

test("membership by value, distinct primes and non-monic integral bases", () => {
  assert.equal(run(
    "[0 in K,(-3/5) in K,a in K,a in Rationals(),a in Integers(),(a^2/4) in Integers(),(a^2/4) in Rationals(),(K!0) in Integers()];",
    "C<z> := CyclotomicField(8); D := CyclotomicField(4);",
    "[z in D, z^2 in D, z^2 in CyclotomicField(12), CyclotomicField(6).1 in CyclotomicField(3)];",
    "L<b> := NumberField(3*x+2); b; Parent(b);",
    "I := Decomposition(O,2)[1][1]; J := Decomposition(O,3)[1][1];",
    "I eq J; [Norm(I),Norm(J),#{I,J},#Decomposition(O,7)];",
    // Sage 10.10: norms on the integral bases [1,2*t] and [1,3*t,3*t^2].
    "for f in [2*x^2-3, 3*x^3-2] do T<t> := NumberField(f); B := IntegralBasis(T);",
    "    [Norm(y) : y in B]; [y in MaximalOrder(T) : y in B]; end for;",
  ), "[ true, true, true, false, false, false, true, true ]\n[ false, true, true, true ]\n" +
    "1\nRational Field\nfalse\n[ 2, 9, 2, 2 ]\n[ 1, -6 ]\n[ true, true ]\n[ 1, 18, 12 ]\n[ true, true, true ]\n");
});

test("Decomposition refuses unverified generators and ordering", () => {
  // Magma 2.18-5 gives [5,0], [1,2] in the order basis and, above 23,
  // [13,1,0] with e=2 before [20,1,0] with e=1.
  const out = run(
    "Decomposition(MaximalOrder(NumberField(x^2-5)),5)[1][1];",
    "Decomposition(MaximalOrder(NumberField(x^3-x-1)),23);",
    "D := Decomposition(O,7); #D;",
    "D[1];",
    "for v in D do v[2]; end for;",
    "D eq Decomposition(O,7);",
  ).replace(/\s+/g, " ");
  assert.match(out, /Runtime error in 'Decomposition': printing prime ideal generators is not supported yet/);
  assert.equal(out.match(/Runtime error in 'Decomposition': the order of multiple primes is not supported yet/g)?.length, 4, out);
  assert.ok(out.includes(" 2 >> D[1];"), out);
  assert.doesNotMatch(out, /Two element generators/);
});
