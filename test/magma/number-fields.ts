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

test("Decomposition norms, exponents and order coordinates (Magma 2.18-5)", () => {
  // Print each row on one line, including every generator, in iteration order.
  assert.equal(run(
    "for f in [x^2-2,x^2-5,x^2+1,x^2+5,x^3-x-1,x^3-2,x^2+x+1] do",
    "  O := MaximalOrder(NumberField(f));",
    "  for p in [2,3,5,7,11,13,23,31] do",
    "    D := Decomposition(O,p);",
    "    rows := [<Norm(t[1]), t[2], [Eltseq(g) : g in Generators(t[1])]> : t in D];",
    '    printf "%o p=%o: ", f, p; sep := "[ ";',
    "    for t in rows do",
    '      printf "%o<%o, %o, [ %o", sep, t[1], t[2], t[3][1];',
    '      for i in [2..#t[3]] do printf ", %o", t[3][i]; end for;',
    '      printf " ]>"; sep := ", ";',
    "    end for;",
    '    print " ]";',
    "  end for;",
    "end for;",
  ), `x^2 - 2 p=2: [ <2, 2, [ [ 2, 0 ], [ 0, 1 ] ]> ]
x^2 - 2 p=3: [ <9, 1, [ [ 3, 0 ] ]> ]
x^2 - 2 p=5: [ <25, 1, [ [ 5, 0 ] ]> ]
x^2 - 2 p=7: [ <7, 1, [ [ 7, 0 ], [ 3, 1 ] ]>, <7, 1, [ [ 7, 0 ], [ 4, 1 ] ]> ]
x^2 - 2 p=11: [ <121, 1, [ [ 11, 0 ] ]> ]
x^2 - 2 p=13: [ <169, 1, [ [ 13, 0 ] ]> ]
x^2 - 2 p=23: [ <23, 1, [ [ 23, 0 ], [ 5, 1 ] ]>, <23, 1, [ [ 23, 0 ], [ 18, 1 ] ]> ]
x^2 - 2 p=31: [ <31, 1, [ [ 31, 0 ], [ 8, 1 ] ]>, <31, 1, [ [ 31, 0 ], [ 23, 1 ] ]> ]
x^2 - 5 p=2: [ <4, 1, [ [ 2, 0 ] ]> ]
x^2 - 5 p=3: [ <9, 1, [ [ 3, 0 ] ]> ]
x^2 - 5 p=5: [ <5, 2, [ [ 5, 0 ], [ 1, 2 ] ]> ]
x^2 - 5 p=7: [ <49, 1, [ [ 7, 0 ] ]> ]
x^2 - 5 p=11: [ <11, 1, [ [ 11, 0 ], [ 5, 2 ] ]>, <11, 1, [ [ 11, 0 ], [ 8, 2 ] ]> ]
x^2 - 5 p=13: [ <169, 1, [ [ 13, 0 ] ]> ]
x^2 - 5 p=23: [ <529, 1, [ [ 23, 0 ] ]> ]
x^2 - 5 p=31: [ <31, 1, [ [ 31, 0 ], [ 7, 2 ] ]>, <31, 1, [ [ 31, 0 ], [ 26, 2 ] ]> ]
x^2 + 1 p=2: [ <2, 2, [ [ 2, 0 ], [ 1, 1 ] ]> ]
x^2 + 1 p=3: [ <9, 1, [ [ 3, 0 ] ]> ]
x^2 + 1 p=5: [ <5, 1, [ [ 5, 0 ], [ 2, 1 ] ]>, <5, 1, [ [ 5, 0 ], [ 3, 1 ] ]> ]
x^2 + 1 p=7: [ <49, 1, [ [ 7, 0 ] ]> ]
x^2 + 1 p=11: [ <121, 1, [ [ 11, 0 ] ]> ]
x^2 + 1 p=13: [ <13, 1, [ [ 13, 0 ], [ 5, 1 ] ]>, <13, 1, [ [ 13, 0 ], [ 8, 1 ] ]> ]
x^2 + 1 p=23: [ <529, 1, [ [ 23, 0 ] ]> ]
x^2 + 1 p=31: [ <961, 1, [ [ 31, 0 ] ]> ]
x^2 + 5 p=2: [ <2, 2, [ [ 2, 0 ], [ 1, 1 ] ]> ]
x^2 + 5 p=3: [ <3, 1, [ [ 3, 0 ], [ 1, 1 ] ]>, <3, 1, [ [ 3, 0 ], [ 5, 1 ] ]> ]
x^2 + 5 p=5: [ <5, 2, [ [ 5, 0 ], [ 0, 1 ] ]> ]
x^2 + 5 p=7: [ <7, 1, [ [ 7, 0 ], [ 3, 1 ] ]>, <7, 1, [ [ 7, 0 ], [ 4, 1 ] ]> ]
x^2 + 5 p=11: [ <121, 1, [ [ 11, 0 ] ]> ]
x^2 + 5 p=13: [ <169, 1, [ [ 13, 0 ] ]> ]
x^2 + 5 p=23: [ <23, 1, [ [ 23, 0 ], [ 8, 1 ] ]>, <23, 1, [ [ 23, 0 ], [ 15, 1 ] ]> ]
x^2 + 5 p=31: [ <961, 1, [ [ 31, 0 ] ]> ]
x^3 - x - 1 p=2: [ <8, 1, [ [ 2, 0, 0 ] ]> ]
x^3 - x - 1 p=3: [ <27, 1, [ [ 3, 0, 0 ] ]> ]
x^3 - x - 1 p=5: [ <5, 1, [ [ 5, 0, 0 ], [ 8, 1, 0 ] ]>, <25, 1, [ [ 5, 0, 0 ], [ 3, 2, 1 ] ]> ]
x^3 - x - 1 p=7: [ <7, 1, [ [ 7, 0, 0 ], [ 2, 1, 0 ] ]>, <49, 1, [ [ 7, 0, 0 ], [ 3, 5, 1 ] ]> ]
x^3 - x - 1 p=11: [ <11, 1, [ [ 11, 0, 0 ], [ 16, 1, 0 ] ]>, <121, 1, [ [ 11, 0, 0 ], [ 2, 6, 1 ] ]> ]
x^3 - x - 1 p=13: [ <2197, 1, [ [ 13, 0, 0 ] ]> ]
x^3 - x - 1 p=23: [ <23, 2, [ [ 23, 0, 0 ], [ 13, 1, 0 ] ]>, <23, 1, [ [ 23, 0, 0 ], [ 20, 1, 0 ] ]> ]
x^3 - x - 1 p=31: [ <29791, 1, [ [ 31, 0, 0 ] ]> ]
x^3 - 2 p=2: [ <2, 3, [ [ 2, 0, 0 ], [ 0, 1, 0 ] ]> ]
x^3 - 2 p=3: [ <3, 3, [ [ 3, 0, 0 ], [ 1, 1, 0 ] ]> ]
x^3 - 2 p=5: [ <5, 1, [ [ 5, 0, 0 ], [ 2, 1, 0 ] ]>, <25, 1, [ [ 5, 0, 0 ], [ 4, 3, 1 ] ]> ]
x^3 - 2 p=7: [ <343, 1, [ [ 7, 0, 0 ] ]> ]
x^3 - 2 p=11: [ <11, 1, [ [ 11, 0, 0 ], [ 4, 1, 0 ] ]>, <121, 1, [ [ 11, 0, 0 ], [ 5, 7, 1 ] ]> ]
x^3 - 2 p=13: [ <2197, 1, [ [ 13, 0, 0 ] ]> ]
x^3 - 2 p=23: [ <23, 1, [ [ 23, 0, 0 ], [ 7, 1, 0 ] ]>, <529, 1, [ [ 23, 0, 0 ], [ 3, 16, 1 ] ]> ]
x^3 - 2 p=31: [ <31, 1, [ [ 31, 0, 0 ], [ 11, 1, 0 ] ]>, <31, 1, [ [ 31, 0, 0 ], [ 24, 1, 0 ] ]>, <31, 1, [ [ 31, 0, 0 ], [ 27, 1, 0 ] ]> ]
x^2 + x + 1 p=2: [ <4, 1, [ [ 2, 0 ] ]> ]
x^2 + x + 1 p=3: [ <3, 2, [ [ 3, 0 ], [ 2, 1 ] ]> ]
x^2 + x + 1 p=5: [ <25, 1, [ [ 5, 0 ] ]> ]
x^2 + x + 1 p=7: [ <7, 1, [ [ 7, 0 ], [ 3, 1 ] ]>, <7, 1, [ [ 7, 0 ], [ 5, 1 ] ]> ]
x^2 + x + 1 p=11: [ <121, 1, [ [ 11, 0 ] ]> ]
x^2 + x + 1 p=13: [ <13, 1, [ [ 13, 0 ], [ 4, 1 ] ]>, <13, 1, [ [ 13, 0 ], [ 10, 1 ] ]> ]
x^2 + x + 1 p=23: [ <529, 1, [ [ 23, 0 ] ]> ]
x^2 + x + 1 p=31: [ <31, 1, [ [ 31, 0 ], [ 6, 1 ] ]>, <31, 1, [ [ 31, 0 ], [ 26, 1 ] ]> ]
`);
});

test("Decomposition prints prime ideals in the named orders (Magma 2.18-5)", () => {
  assert.equal(run(
    "O := MaximalOrder(NumberField(x^2+5)); Decomposition(O,3);",
    "O2 := MaximalOrder(NumberField(x^3-2)); Decomposition(O2,5);",
  ), `[
    <Prime Ideal of O
    Two element generators:
        [3, 0]
        [1, 1], 1>,
    <Prime Ideal of O
    Two element generators:
        [3, 0]
        [5, 1], 1>
]
[
    <Prime Ideal of O2
    Two element generators:
        [5, 0, 0]
        [2, 1, 0], 1>,
    <Prime Ideal of O2
    Two element generators:
        [5, 0, 0]
        [4, 3, 1], 1>
]
`);
});

test("split prime indexing, identity and ramification survive generator formatting", () => {
  const out = run(
    "D := Decomposition(O,7); I := D[1][1]; J := D[2][1];",
    "I eq J; D eq Decomposition(O,7); #{I,J,Decomposition(O,7)[1][1]};",
    "L<b> := NumberField(x^2-5); G := Generators(Decomposition(MaximalOrder(L),11)[1][1]);",
    "Eltseq(G[2]); Eltseq(L!G[2]); [Norm(g) : g in G];",
    "T := Decomposition(MaximalOrder(NumberField(x^3-x-1)),23);",
    "[RamificationIndex(t[1]) : t in T];",
    "A := MaximalOrder(NumberField(x^4+1)); S := Decomposition(A,17);",
    "[#S,Norm(S[1][1]),RamificationIndex(S[1][1]),S[1][2]];",
    "S[1][1];",
    "Decomposition(A,3)[1][1];",
  );
  assert.equal(out.split("\n\n>>")[0], "false\ntrue\n2\n[ 5, 2 ]\n[ 4, 1 ]\n[ 121, 11 ]\n[ 2, 1 ]\n[ 4, 17, 1, 1 ]\n" +
    "Prime Ideal of A\nTwo element generators:\n    [17, 0, 0, 0]\n    [2, 1, 0, 0]");
  assert.match(out.replace(/\s+/g, " "), /Runtime error in 'Decomposition': generators for this residue degree are not supported yet/);
});

test("Decomposition refuses a number that isn't prime (Magma 2.18-5)", () => {
  const out = run("Decomposition(O,4);", "Decomposition(O,6);", "Decomposition(O,1);", "Decomposition(O,0);", "Decomposition(O,-3);",
    "Decomposition(K,4);", "Decomposition(K,1);", "#Decomposition(O,7);").replace(/\s+/g, " ");
  assert.deepEqual(out.match(/Runtime error[^>]*?(number|prime)(?= |$)(?! number)/g), [
    ...Array(5).fill("Runtime error in 'Decomposition': The second argument must be a positive prime number"),
    "Runtime error in 'Decomposition': Argument 2 (4) should be prime",
    "Runtime error in 'Decomposition': Argument 2 (1) should be prime"]);
  assert.match(out, / 2 $/);
});

test("Decomposition orders equal-norm primes by the generator's residues mod p, before a lift by p (Magma 2.18-5)", () => {
  // (x^2 - 10 above 3: [1, 1] needs the lift to [4, 1], which Magma still lists first; x^2 + 5 above 3 likewise)
  assert.equal(run("O10 := MaximalOrder(NumberField(x^2-10)); Decomposition(O10,3);"),
    "[\n    <Prime Ideal of O10\n    Two element generators:\n        [3, 0]\n        [4, 1], 1>,\n" +
    "    <Prime Ideal of O10\n    Two element generators:\n        [3, 0]\n        [2, 1], 1>\n]\n");
});

test("quartic degree-one and inert primes print their generators (Magma 2.18-5)", () => {
  assert.equal(run(
    "K<a> := NumberField(x^4-2); O := MaximalOrder(K); Decomposition(O,2)[1][1];",
    "Decomposition(O,5);",
    "Universe(Generators(Decomposition(O,5)[1][1])) eq O;",
  ), `Prime Ideal of O
Two element generators:
    [2, 0, 0, 0]
    [0, 1, 0, 0]
[
    <Principal Prime Ideal of O
    Generator:
        [5, 0, 0, 0], 1>
]
true
`);
});

const split = [
  "K<a> := NumberField(x^2-5); O := MaximalOrder(K);",
  "I := Decomposition(O,11)[1][1]; g := Generators(I)[2];",
];

test("field collections convert order coordinates to the power basis (Magma 2.18-5)", () => {
  assert.equal(run(...split,
    "S := [K | g]; Eltseq(S[1]); [Norm(S[1]),Norm(K!Eltseq(S[1]))];",
    "Append(~S,g); Eltseq(S[2]); S[1] := g; Eltseq(S[1]);",
    "Eltseq(Setseq({K | g})[1]); Eltseq({@K | g@}[1]);",
    "Eltseq([g][1]); Eltseq(g);",
  ), "[ 4, 1 ]\n[ 11, 11 ]\n[ 4, 1 ]\n[ 4, 1 ]\n[ 4, 1 ]\n[ 4, 1 ]\n[ 5, 2 ]\n[ 5, 2 ]\n");
});

test("order arithmetic selects the parent from both operands (Magma 2.18-5)", () => {
  assert.equal(run(...split,
    "Eltseq(g+a/2); Eltseq(a/2+g); [Parent(g/2) eq O, g/2 in O];",
    "g/2 in O; Type(g^1) eq Type(g);",
    "Eltseq(g-a/2); Eltseq(a/2-g); Eltseq(g*(a/2)); Eltseq(a/2*g);",
    "[Parent(g^0) eq O, Parent(g^2) eq O, Parent(g+g) eq O, Parent(g+a) eq K, Parent(a+g) eq K];",
  ), `[ 4, 3/2 ]
[ 4, 3/2 ]

>> Eltseq(g+a/2); Eltseq(a/2+g); [Parent(g/2) eq O, g/2 in O];
                                              ^
Runtime error in 'eq': Bad argument types
Argument types given: FldOrd[FldRat], RngOrd[RngInt]

false
true
[ 4, 1/2 ]
[ -4, -1/2 ]
[ 5/2, 2 ]
[ 5/2, 2 ]
[ true, true, true, true, true ]
`);
});

test("order norms, traces and categories (Magma 2.18-5)", () => {
  assert.equal(run(...split,
    "Type(Norm(g)); #Decomposition(O,Norm(g));",
    "Trace(g); Type(I) eq RngOrdIdl; Type(g) eq RngOrdElt;",
    "Type(Norm(K!g));",
  ), "RngIntElt\n2\n8\ntrue\ntrue\nFldRatElt\n");
});

test("generator sequences retain their order universe (Magma 2.18-5)", () => {
  assert.equal(run(...split,
    "T := Generators(I); Universe(T) eq O; Append(~T,1/2);",
    "#T; Append(~T,1); Eltseq(T[3]);",
  ), `true

>> T := Generators(I); Universe(T) eq O; Append(~T,1/2);
                                               ^
Runtime error in 'Append': Cannot coerce element into the universe

2
[ 1, 0 ]
`);
});

test("order collections keep the order basis after Append and Include (Magma 2.18-5)", () => {
  assert.equal(run(...split,
    "T := Generators(I); S := []; for t in T do Append(~S,t); end for; Eltseq(S[2]); Eltseq(&+S);",
    "D := {@g@}; Include(~D,2*g); Eltseq(D[2]); Universe(D) eq O;",
  ), "[ 5, 2 ]\n[ 16, 2 ]\n[ 10, 4 ]\ntrue\n");
});

test("order and field universes govern later writes (Magma 2.18-5)", () => {
  assert.equal(run(...split,
    "U := []; Insert(~U,1,g); Insert(~U,1,2*g); U[2] := 3*g; Eltseq(U[1]); Eltseq(U[2]);",
    "V := []; V[2] := g; V[1] := 2*g; Eltseq(V[1]); Universe(V) eq O;",
    "W := [g,a]; Eltseq(W[1]); W[2] := g; Eltseq(W[2]);",
    "X := [K | ]; Insert(~X,1,g); Eltseq(X[1]); Include(~X,2*g); Eltseq(X[2]);",
    "Y := {@a@}; Include(~Y,g); Eltseq(Y[2]);",
  ), "[ 10, 4 ]\n[ 15, 6 ]\n[ 10, 4 ]\ntrue\n[ 4, 1 ]\n[ 4, 1 ]\n[ 4, 1 ]\n[ 8, 2 ]\n[ 4, 1 ]\n");
});

const fractions = [...split, "h := g^(-1); F := Parent(h);"];

test("fraction field collections coerce scalars and retain their parent (Magma 2.18-5)", () => {
  assert.equal(run(...fractions,
    "A := [F | 2,h]; [Norm(t) : t in A]; Type(Parent(A[1]));",
    "B := [2,h]; Type(Universe(B)); Eltseq(B[2]); Type(Universe([g,1/2]));",
    "C := [F | ]; Append(~C,2); Insert(~C,2,h); C[1] := 3; [Norm(t) : t in C];",
    "E := {@F | 2@}; Include(~E,h); [Norm(t) : t in E]; h in E;",
    "Eltseq([h,a][1]);",
  ), "[ 4, 1/11 ]\nFldOrd\nFldOrd\n[ 3/11, -2/11 ]\nFldOrd\n[ 9, 1/11 ]\n[ 4, 1/11 ]\ntrue\n[ 4/11, -1/11 ]\n");
});

test("fraction field membership and printing use the named order (Magma 2.18-5)", () => {
  assert.equal(run(...fractions,
    "h in F; F; h; [g in F, a in F, 1/2 in F];",
    "F!a/2; Norm(F!2); Trace(h);",
    "true in F;",
  ), `true
Field of Fractions of O
3/11*F.1 - 2/11*F.2
[ true, true, true ]
1/2*F.1 + 1/1*F.2
4
8/11

>> true in F;
        ^
Runtime error in 'in': Bad argument types

`);
});

test("cat lifts scalars and changes order coordinates to the field basis (Magma 2.18-5)", () => {
  assert.equal(run(...fractions,
    "[Norm(t) : t in ([2] cat [h])];",
    "U := [K | a] cat [h]; Universe(U) eq K; Eltseq(U[2]); [Norm(U[2]),Norm(K!Eltseq(U[2]))];",
    "V := [K|a] cat [g]; [Norm(V[2]), Norm(K!Eltseq(V[2]))];",
    "Eltseq(([h] cat [K|])[1]); Eltseq(([g] cat [a])[1]);",
  ), "[ 4, 1/11 ]\ntrue\n[ 4/11, -1/11 ]\n[ 1/11, 1/11 ]\n[ 11, 11 ]\n[ 4/11, -1/11 ]\n[ 4, 1 ]\n");
});

test("cat checks the orders of prime ideal generator sequences", () => {
  assert.equal(run(...split,
    "T := Generators(I); #(T cat [T[2]]);",
    "L<b> := NumberField(x^2-2); S := Generators(Decomposition(MaximalOrder(L),2)[1][1]);",
    "T cat S;",
  ), `3

>> T cat S;
     ^
Runtime error in 'cat': Incompatible sequences

`);
});

test("sets distinguish order fraction fields from defining fields (Magma 2.18-5)", () => {
  assert.equal(run(...fractions, "#{F,K}; F in {K};"), `
>> #{F,K}; F in {K};
    ^
Runtime error in { ... }: Cannot coerce argument 2 into the universe


>> #{F,K}; F in {K};
             ^
Runtime error in 'in': No valid universe containing all elements

`);
});

test("literals and cat keep maximal orders until a field element occurs", () => {
  // Magma 2.18-5 transcript for CyclotomicField(4). For the two NumberField
  // cases the decomposition rows above give V = [5, 2 + z] at 5.
  for (const [field, orderType, fieldType, norm5, normV, normZ] of [
    ["CyclotomicField(4)", "RngCyc", "FldCyc", 25, 5, 1],
    ["NumberField(x^2+1)", "RngOrd", "FldNum", 25, 5, 1],
    ["NumberField(x^3-2)", "RngOrd", "FldNum", 125, 10, 2],
  ] as const) {
    assert.equal(run(
      `C<z> := ${field};`,
      "D := MaximalOrder(C);",
      "V := Generators(Decomposition(D,5)[1][1]);",
      "v := V[2];",
      `Type(Universe([v])) eq ${orderType};`,
      "Type(Universe([v])); Type(Universe(V)); Type(Universe([v, 1])); Type(Universe([D | 2]));",
      "W := [u : u in V]; Type(Universe(W));",
      "N := [Norm(u) : u in V]; N; Universe(N) eq Integers();",
      "T := V cat [v]; #T; Type(Universe(T));",
      "S := [v]; Append(~S,1/2);",
      "#S; [t in D : t in S]; [Norm(t) : t in S];",
      "X := [v, z]; Type(Universe(X)); [Norm(t) : t in X];",
      "Type(Universe([1] cat [v])); Type(Universe([v] cat [z]));",
    ), `true
${orderType}
${orderType}
${orderType}
${orderType}
${orderType}
[ ${norm5}, ${normV} ]
true
3
${orderType}

>> S := [v]; Append(~S,1/2);
                   ^
Runtime error in 'Append': Cannot coerce element into the universe

1
[ true ]
[ ${normV} ]
${fieldType}
[ ${normV}, ${normZ} ]
${orderType}
${fieldType}
`, field);
  }
});

test("the integral basis of a quadratic field is Magma's, also with a denominator of 3, 4, 6 or 9", () => {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: [
    "P<x>:=PolynomialRing(Integers());",
    "K<a> := NumberField(x^2-45); IntegralBasis(K); Eltseq(MaximalOrder(K)!a);",
    "K<a> := NumberField(x^2+2*x-17); IntegralBasis(K); Eltseq(MaximalOrder(K)!a);",
    "K<a> := NumberField(x^2+x+7); IntegralBasis(K); Eltseq(MaximalOrder(K)!a);",
    "K<a> := NumberField(x^2-20); IntegralBasis(K); Eltseq(MaximalOrder(K)!a);",
    "K<a> := NumberField(4*x^2+4*x-11); IntegralBasis(K);",
    "K<a> := NumberField(x^2+6*x-11); IntegralBasis(K); Eltseq(MaximalOrder(K)!a);",
    "K<a> := NumberField(x^2+x+61); IntegralBasis(K); Eltseq(MaximalOrder(K)!a);",
    "K<a> := NumberField(4*x^2-5); IntegralBasis(K);",
  ].join("\n") + "\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.stdout, [
    "[",
    "    1,",
    "    1/6*(a + 3)",
    "]",
    "[ -3, 6 ]",
    "[",
    "    1,",
    "    1/3*(a + 1)",
    "]",
    "[ -1, 3 ]",
    "[",
    "    1,",
    "    1/3*(a + 2)",
    "]",
    "[ -2, 3 ]",
    "[",
    "    1,",
    "    1/4*(a - 2)",
    "]",
    "[ 2, 4 ]",
    "[",
    "    1,",
    "    1/2*(2*a + 1)",
    "]",
    "[",
    "    1,",
    "    1/4*(a + 1)",
    "]",
    "[ -1, 4 ]",
    "[",
    "    1,",
    "    1/9*(a - 4)",
    "]",
    "[ 4, 9 ]",
    "[",
    "    1,",
    "    1/2*(2*a - 1)",
    "]",
    "",
  ].join("\n"));
});
