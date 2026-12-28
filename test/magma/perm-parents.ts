// Magma mode's permutation groups: which group an element computed or
// collected from several groups lies in, membership, coercion, maps and
// printing (issues 2974 and 2904).  Each expected text is what Magma 2.18-5
// printed for the same program, without the lines that hold only its caret.
import { test, assert, WALL, CLI } from "./_shared";
import { spawnSync } from "node:child_process";

const lines = (text: string) => text.split("\n").filter((l) => !/^\s*\^?\s*$/.test(l)).join("\n");

function same(program: string, magma: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: program.slice(1), encoding: "utf8", timeout: WALL(120000) });
  assert.equal(lines(r.stdout), lines(magma), r.stderr);
}

test("permutation groups: products, quotients, conjugates and commutators of permutations lie in Magma's parent (2974)", () => {
  same(String.raw`
P := CyclicGroup(4); H := sub< P | P.1^2 >; L := sub< H | >; Q := CyclicGroup(4); A := Alt(4); K := sub< P | >;
print Order(Parent(P.1*H.1)), Order(Parent(H.1*P.1)), Order(Parent(L.0*P.1)), Order(Parent(P.1/L.0));
print Order(Parent(H.1*K.0)), Order(Parent(P.1*Q.1)), Order(Parent(A.1*P.1)), Order(Parent(H.1*A.1));
print Order(Parent(H.1^P.1)), Order(Parent(P.1^H.1)), Order(Parent((P.1, H.1))), Order(Parent((H.1, P.1))), Order(Parent((P.1, L.0)));
D := DihedralGroup(5); R := sub< D | D.1 >; print Order(Parent(R.1*D.2)), Order(Parent(D.2*R.1)), Order(Parent(Stabilizer(D, 1).1*D.1));
G := PermutationGroup< 2 | >; H := sub< G | >; p := Parent(G.0*H.0); print Order(p), #Orbits(p);
H.0*Sym(3).1;
H.0^Sym(3).1;
`, String.raw`
4 4 4 4
24 24 24 24
4 4 4 24 24
10 10 10
1 2

>> H.0*Sym(3).1;
      ^
Runtime error in '*': Arguments are not compatible
Argument types given: GrpPermElt, GrpPermElt


>> H.0^Sym(3).1;
      ^
Runtime error in '^': Arguments are not compatible
Argument types given: GrpPermElt, GrpPermElt
`);
});

test("permutation groups: sequences, sets and tuples of permutations of several groups: the universe Magma settles on, or its error (2974, 2904)", () => {
  same(String.raw`
G := PermutationGroup< 2 | >; H := PermutationGroup< 2 | >; S := [G.0, H.0]; P := Parent(S[2]); print Order(P), #Orbits(P);
H := Alt(2); Order(Parent([Identity(H), Identity(Sym(2))][1]));
P := CyclicGroup(8); H := sub< P | P.1^2 >; L := sub< H | H.1^2 >; Q := CyclicGroup(8);
u := func< S | #Universe(S) >;
print u([P.1, H.1]), u([H.1, P.1]), u([L.1, P.1]), u([P.1, Q.1]);
print u({P.1, H.1}), u({H.1, P.1}), u({@ P.1, H.1 @}), u({* H.1, P.1 *}), u({P.1, L.1}), u([L.1, H.1, P.1]);
print u([i eq 1 select P.1 else H.1 : i in [1, 2]]), u([i eq 1 select H.1 else P.1 : i in [1, 2]]);
print u([P.1] cat [H.1]), u([H.1] cat [P.1]), u([] cat [H.1]), u({P.1} join {H.1}), u({H.1} join {P.1}), u({P.1} meet {H.1}), u({H.1} diff {P.1});
print u(Append([P.1], H.1)), u(Append([H.1], P.1^2)), u(Include({H.1}, P.1^2)), u(Reverse([H.1, P.1])), u(Exclude({H.1}, H.1)), u(Setseq({H.1}));
q := []; for i in [1..3] do Append(~q, H.1^i); end for; q[4] := P.1^2; print u(q), #q;
S := [H | 1, P.1^2]; print S, u(S), Order(Parent(&*S)), &*[H | ];
Append([H.1], P.1);
Include({H.1}, P.1);
q[1] := P.1;
#[Identity(Sym(1)), Identity(Sym(2))];
{Identity(Sym(1)), Identity(Sym(2))};
[Sym(i)!1 : i in [1, 2]];
{@ Sym(i)!1 : i in [1, 2] @};
[Sym(2)!1, 1];
[Sym(2)!1] cat [Sym(3)!1];
[Sym(2) | ] cat [1];
{Sym(2)!1} join {Sym(3)!1};
[Sym(2)!1] eq [Sym(3)!1];
{Sym(2)!1} eq {Sym(3)!1};
[Sym(2) | ] eq [Sym(3) | ];
[Sym(2)!1] cmpeq [Sym(3)!1];
[P.1^2] eq [H.1], {Q.1} eq {P.1}, #{P.1^2, H.1};
`, String.raw`
2 1
2
40320 8 40320 40320
8 40320 8 40320 40320 8
8 40320
8 40320 4 8 40320 8 40320
8 4 4 8 4 4
4 4
[
    Id(H),
    (1, 3, 5, 7)(2, 4, 6, 8)
]
4 4 Id(H)

>> Append([H.1], P.1);
         ^
Runtime error in 'Append': Cannot coerce element into the universe


>> Include({H.1}, P.1);
          ^
Runtime error in 'Include': Illegal coercion

>> q[1] := P.1;
    ^
Runtime error in :=: Sequence mutation failed

>> #[Identity(Sym(1)), Identity(Sym(2))];
    ^
Runtime error in [ ... ]: No valid universe containing all elements


>> {Identity(Sym(1)), Identity(Sym(2))};
   ^
Runtime error in { ... }: Cannot coerce argument 2 into the universe


>> [Sym(i)!1 : i in [1, 2]];
   ^
Runtime error in sequence construction: No valid universe containing all 
elements

>> {@ Sym(i)!1 : i in [1, 2] @};
   ^
Runtime error in indexed set construction: There is no valid universe for the 
indexed set

>> [Sym(2)!1, 1];
   ^
Runtime error in [ ... ]: No valid universe containing all elements


>> [Sym(2)!1] cat [Sym(3)!1];
              ^
Runtime error in 'cat': Incompatible sequences


>> [Sym(2) | ] cat [1];
               ^
Runtime error in 'cat': Incompatible sequences


>> {Sym(2)!1} join {Sym(3)!1};
              ^
Runtime error in 'join': No valid universe containing all elements


>> [Sym(2)!1] eq [Sym(3)!1];
              ^
Runtime error in 'eq': Incompatible sequences


>> {Sym(2)!1} eq {Sym(3)!1};
              ^
Runtime error in 'eq': Arguments 1 and 2 have incompatible universal sets


>> [Sym(2) | ] eq [Sym(3) | ];
               ^
Runtime error in 'eq': Incompatible sequences

false
true true 1
`);
});

test("permutation groups: in, notin, subset, notsubset and eq of permutations, groups and collections (2904)", () => {
  same(String.raw`
A := Alt(4); S := Sym(4);
1 in Sym(1);
Identity(Sym(1)) in Sym(2);
"a" in A;
[1, 2, 3, 4] in S;
S in S;
Sym(5)!1 in A;
Sym(5)!1 in DihedralGroup(4);
1 notin A;
Sym(5)!1 notin A;
A.1 in S, S!(1, 2) in A, S!(1, 2) notin A, CyclicGroup(4).1 in DihedralGroup(4);
Identity(Sym(1)) in [Identity(Sym(2))];
Identity(Sym(1)) in {Identity(Sym(2))};
Identity(Sym(1)) notin {@ Identity(Sym(2)) @};
"a" in {S!1};
1 in [S!1], 1 in {A.1}, S!(1, 2) in [A.1], S!A.1 in {A.1}, [1, 2, 3, 4] in [A!1];
2 in [S!1];
Sym(1) subset Sym(2), Sym(3) notsubset Sym(4), A subset S, S subset A, A notsubset S, S notsubset A, A notsubset A;
A eq Alt(5);
A cmpeq Alt(5);
A.1 eq 1;
`, String.raw`

>> 1 in Sym(1);
     ^
Runtime error in 'in': Bad argument types


>> Identity(Sym(1)) in Sym(2);
                    ^
Runtime error in 'in': Arguments have no covering structure


>> "a" in A;
       ^
Runtime error in 'in': Bad argument types


>> [1, 2, 3, 4] in S;
                ^
Runtime error in 'in': Bad argument types


>> S in S;
     ^
Runtime error in 'in': Bad argument types


>> Sym(5)!1 in A;
            ^
Runtime error in 'in': Arguments have no covering structure


>> Sym(5)!1 in DihedralGroup(4);
            ^
Runtime error in 'in': Arguments have no covering structure


>> 1 notin A;
     ^
Runtime error in 'notin': Bad argument types


>> Sym(5)!1 notin A;
            ^
Runtime error in 'notin': Arguments have no covering structure

true false true true

>> Identity(Sym(1)) in [Identity(Sym(2))];
                    ^
Runtime error in 'in': No valid universe containing all elements


>> Identity(Sym(1)) in {Identity(Sym(2))};
                    ^
Runtime error in 'in': No valid universe containing all elements


>> Identity(Sym(1)) notin {@ Identity(Sym(2)) @};
                    ^
Runtime error in 'notin': No valid universe containing all elements


>> "a" in {S!1};
       ^
Runtime error in 'in': No valid universe containing all elements

true false false true true

>> 2 in [S!1];
     ^
Runtime error in 'in': No valid universe containing all elements

false true true false false true false

>> A eq Alt(5);
     ^
Runtime error in 'eq': Could not find a covering group

false

>> A.1 eq 1;
       ^
Runtime error in 'eq': Bad argument types
Argument types given: GrpPermElt, RngIntElt
`);
});

test("permutation groups: coercion into a permutation group, and permutations where numbers are expected (2904)", () => {
  same(String.raw`
S := Sym(4); A := Alt(4); D := DihedralGroup(4);
S!1, A!1, D!1, Order(Sym(1)!1), Order(CyclicGroup(5)!1);
S!2;
S!0;
A!-1;
S!(1/1);
S!"a";
S!S;
S![];
A![2, 1, 3, 4];
G := PermutationGroup< 4 | (1, 2) >; x := G!1; G;
IsOne(A.1);
IsOne(S);
IsZero(A.1);
IsUnit(A.1);
IsMinusOne(A.1);
IsEven(A.1), IsOdd(S.1), IsEven(S), IsEven(A), IsOdd(D), Sign(S.1);
Order([S!1]);
Order({S!1});
S^2;
`, String.raw`
Id(S)
Id(A)
Id(D)
1 1

>> S!2;
    ^
Runtime error in '!': Illegal coercion
LHS: GrpPerm
RHS: RngIntElt

>> S!0;
    ^
Runtime error in '!': Illegal coercion
LHS: GrpPerm
RHS: RngIntElt

>> A!-1;
    ^
Runtime error in '!': Illegal coercion
LHS: GrpPerm
RHS: RngIntElt

>> S!(1/1);
    ^
Runtime error in '!': Illegal coercion
LHS: GrpPerm
RHS: FldRatElt

>> S!"a";
    ^
Runtime error in '!': Illegal coercion
LHS: GrpPerm
RHS: MonStgElt

>> S!S;
    ^
Runtime error in '!': Illegal coercion
LHS: GrpPerm
RHS: GrpPerm

>> S![];
    ^
Runtime error in '!': Illegal coercion
LHS: GrpPerm
RHS: []

>> A![2, 1, 3, 4];
    ^
Runtime error in '!': Illegal coercion
LHS: GrpPerm
RHS: [RngIntElt]
Permutation group G acting on a set of cardinality 4
    (1, 2)

>> IsOne(A.1);
        ^
Runtime error in 'IsOne': Bad argument types
Argument types given: GrpPermElt


>> IsOne(S);
        ^
Runtime error in 'IsOne': Bad argument types
Argument types given: GrpPerm


>> IsZero(A.1);
         ^
Runtime error in 'IsZero': Bad argument types
Argument types given: GrpPermElt


>> IsUnit(A.1);
         ^
Runtime error in 'IsUnit': Bad argument types
Argument types given: GrpPermElt


>> IsMinusOne(A.1);
             ^
Runtime error in 'IsMinusOne': Bad argument types
Argument types given: GrpPermElt

true true false true true -1

>> Order([S!1]);
        ^
Runtime error in 'Order': Bad argument types
Argument types given: SeqEnum[GrpPermElt]


>> Order({S!1});
        ^
Runtime error in 'Order': Bad argument types
Argument types given: SetEnum[GrpPermElt]


>> S^2;
    ^
Runtime error in '^': Bad argument types
Argument types given: GrpPerm, RngIntElt
`);
});

test("permutation groups: maps between permutation groups: the argument's parent, images of collections (2904)", () => {
  same(String.raw`
C := CyclicGroup(4); H := sub< C | C.1^2 >; S := Sym(4);
f := map< C -> Integers() | x :-> Order(Parent(x)) >;
f(C.1), f(H.1), f(S!C.1), f(1), f([2, 3, 4, 1]);
f([H.1, C.1]), f({H.1}), f([1]), f({});
f(S!(1, 2));
f(2);
f(Sym(5)!1);
h := hom< C -> S | x :-> x^2 >; 
h(C.1), Parent(h(C.1)) eq S, h([C.1, 1]), h({C.1}), Order(h(C.1)*C.1);
Universe(h({C.1})) eq S;
g := map< Integers() -> C | n :-> C.1^n >; g(3), Order(Parent(g(3)*H.1));
g := map< Integers() -> C | n :-> 1 >; g(3);
`, String.raw`
4 4 4 4 4
[ 4, 4 ]
{ 4 }
[ 4 ]
{}

>> f(S!(1, 2));
    ^
Runtime error in map application: Element is not in the domain of the map


>> f(2);
    ^
Runtime error in map application: Element is not in the domain of the map


>> f(Sym(5)!1);
    ^
Runtime error in map application: Element is not in the domain of the map


>> h(C.1), Parent(h(C.1)) eq S, h([C.1, 1]), h({C.1}), Order(h(C.1)*C.1);
                                  ^
Runtime error in [ ... ]: No valid universe containing all elements

true
(1, 4, 3, 2)
4
Id(C)
`);
});

test("permutation groups: generators given as 1, as sequences, sets and groups; the ones Magma refuses (2974)", () => {
  same(String.raw`
S := Sym(4);
G := PermutationGroup< 2 | 1 >; Order(G);
G := PermutationGroup< 2 | [[2, 1]] >; Order(G);
G := PermutationGroup< 2 | Sym(2) >; Order(G);
G := PermutationGroup< 4 | Alt(4), (1, 2) >; G;
G := PermutationGroup< 4 | [(1, 2), (3, 4)], {S!(1, 3)} >; G; Order(G);
G := PermutationGroup< 4 | [] >; Order(G), Ngens(G);
H := sub< S | [2, 1, 3, 4], Alt(4) >; H; Order(H);
H := sub< S | [1, 1] >; Order(H), Ngens(H);
G := PermutationGroup< 2 | [2, 2] >;
G := PermutationGroup< 4 | Sym(5) >;
G := PermutationGroup< 4 | "a" >;
G := PermutationGroup< 4 | [[1, 2]] >;
H := sub< Alt(4) | S >;
H := sub< S | Sym(5)!1 >;
`, String.raw`
1
2
2
Permutation group G acting on a set of cardinality 4
    (1, 2)(3, 4)
    (1, 2, 3)
    (1, 2)
Permutation group G acting on a set of cardinality 4
    (1, 2)
    (3, 4)
    (1, 3)
24
1 0
Permutation group H acting on a set of cardinality 4
    (1, 2)
    (1, 2)(3, 4)
    (1, 2, 3)
24
1 2

>> G := PermutationGroup< 2 | [2, 2] >;
                        ^
Runtime error in PermutationGroup< ... >: Can not build a generator from the 
arguments given


>> G := PermutationGroup< 4 | Sym(5) >;
                        ^
Runtime error in PermutationGroup< ... >: Can not build a generator from the 
arguments given


>> G := PermutationGroup< 4 | "a" >;
                        ^
Runtime error in PermutationGroup< ... >: Can not build a generator from the 
arguments given


>> G := PermutationGroup< 4 | [[1, 2]] >;
                        ^
Runtime error in PermutationGroup< ... >: Can not build a generator from the 
arguments given


>> H := sub< Alt(4) | S >;
           ^
Runtime error in sub< ... >: Can not build a generator from the arguments given


>> H := sub< S | Sym(5)!1 >;
           ^
Runtime error in sub< ... >: Can not build a generator from the arguments given
`);
});

test("permutation groups: a group's printed order and long generators (2974)", () => {
  same(String.raw`
CyclicGroup(22);
CyclicGroup(47);
DihedralGroup(24);
CyclicGroup(101);
G := PermutationGroup< 1 | >; n := Order(G); G;
G := PermutationGroup< 101 | [2, 1] cat [3..101] >; G;
Sym(12); Sym(13);
S := Sym(2); o := Orbits(S); S;
S := Sym(2); o := Orbit(S, 1); S;
S := Sym(4); t := Alt(4) subset S; S;
S := Sym(5); t := IsAbelian(S); S;
S := Sym(30); t := IsTransitive(S); S;
S := Sym(3); H := sub< S | >; S;
S := Sym(3); o := Order(S); S;
Sprint(CyclicGroup(5));
t := [ [k eq 2*i - 1 select k + 1 else k eq 2*i select k - 1 else k : k in [1..60]] : i in [1..30] ];
G := PermutationGroup< 60 | t[[1..29]] >; Order(G); G := PermutationGroup< 60 | t[[1..29]] >; o := Order(G); #Sprint(G) - #Sprint(PermutationGroup< 60 | t >);
`, String.raw`
Permutation group acting on a set of cardinality 22
Order = 22 = 2 * 11
    (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 
        22)
Permutation group acting on a set of cardinality 47
Order = 47
    (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 
        22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 
        40, 41, 42, 43, 44, 45, 46, 47)
Permutation group acting on a set of cardinality 24
Order = 48 = 2^4 * 3
    (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 
        22, 23, 24)
    (1, 24)(2, 23)(3, 22)(4, 21)(5, 20)(6, 19)(7, 18)(8, 17)(9, 16)(10, 15)(11, 
        14)(12, 13)
Permutation group acting on a set of cardinality 101
Order = 101
Permutation group G acting on a set of cardinality 1
Order = 1
Permutation group G acting on a set of cardinality 101
Symmetric group acting on a set of cardinality 12
Order = 479001600 = 2^10 * 3^5 * 5^2 * 7 * 11
Symmetric group acting on a set of cardinality 13
Order = 2^10 * 3^5 * 5^2 * 7 * 11 * 13
Symmetric group S acting on a set of cardinality 2
Order = 2
    (1, 2)
Symmetric group S acting on a set of cardinality 2
Order = 2
    (1, 2)
Symmetric group S acting on a set of cardinality 4
Order = 24 = 2^3 * 3
Symmetric group S acting on a set of cardinality 5
Order = 120 = 2^3 * 3 * 5
    (1, 2, 3, 4, 5)
    (1, 2)
Symmetric group S acting on a set of cardinality 30
Order = 2^26 * 3^14 * 5^7 * 7^4 * 11^2 * 13^2 * 17 * 19 * 23 * 29
Symmetric group S acting on a set of cardinality 3
Order = 6 = 2 * 3
Symmetric group S acting on a set of cardinality 3
Order = 6 = 2 * 3
Permutation group acting on a set of cardinality 5
Order = 5
(1, 2, 3, 4, 5)
536870912
18
`);
});

test("permutation groups: the images of sequences and sets under a map lie in its codomain (2974)", () => {
  same(String.raw`
S := Sym(4); f := map< S -> {S!1} | x :-> 1 >;
1 in f([S.1]);
f([S.1]); Universe(f([S.1]));
f(S.1); Parent(f(S.1));
f({S.1});
g := map< S -> S | x :-> 1 >;
g(S.1); Parent(g(S.1));
g([S.1,S.2]); g({S.1}); g({@ S.1 @});
g([S.1])[1] eq S!1;
Parent(g([S.1])[1]);
h := map< S -> Alt(4) | x :-> x^2 >;
h([S.1,S.2]);
Universe(h([S.2]));
k := map< S -> Integers() | x :-> Order(x) >;
k([S.1,S.2]); Universe(k([S.1]));
r := map< S -> Rationals() | x :-> 1 >;
Universe(r([S.1])); Type(r([S.1])[1]); Type(r(S.1));
Z := Integers();
i := map< Z -> Z | x :-> x^2 >;
i({@ 3, -1, 2, 1 @});
i({3, 1, 2});
Type(i({@ 1 @}));
`, String.raw`
true
[
    Id(S)
]
Symmetric group S acting on a set of cardinality 4
Order = 24 = 2^3 * 3
    (1, 2, 3, 4)
    (1, 2)
Id(S)
Symmetric group S acting on a set of cardinality 4
Order = 24 = 2^3 * 3
    (1, 2, 3, 4)
    (1, 2)
{
    Id(S)
}
Id(S)
Symmetric group S acting on a set of cardinality 4
Order = 24 = 2^3 * 3
    (1, 2, 3, 4)
    (1, 2)
[
    Id(S),
    Id(S)
]
{
    Id(S)
}
{@
    Id(S)
@}
true
Symmetric group S acting on a set of cardinality 4
Order = 24 = 2^3 * 3
    (1, 2, 3, 4)
    (1, 2)
[
    (1, 3)(2, 4),
    Id($)
]
Permutation group acting on a set of cardinality 4
Order = 12 = 2^2 * 3
    (1, 2)(3, 4)
    (1, 2, 3)
[ 4, 2 ]
Integer Ring
Rational Field
FldRatElt
FldRatElt
{@ 9, 1, 4 @}
{ 1, 4, 9 }
SetIndx
`);
});

test("permutation groups: generators given as groups count against the collection limit", () => {
  const program = "G := Sym(1000);\nfor k in [1..9] do G := PermutationGroup<1000 | G, G>; end for;\n";
  const r = spawnSync(process.execPath, ["--max-old-space-size=512", CLI, "--magma"], { input: program, encoding: "utf8", timeout: WALL(120000) });
  assert.match(r.stdout + r.stderr, /A collection of more than \d+ elements/);
});

test("permutation groups: a sequence made by an intrinsic keeps its group, and takes nothing from outside it (#22523)", () => {
  // Every way in: Append, Include, Insert, s[i] :=, cat and cat:= on either side, join. (The echoed lines are left
  // out: Magma cuts long ones to its terminal's width.)
  const program = String.raw`P := CyclicGroup(8); H := sub< P | P.1^2 >; x := H.1; t := P.1; C := CyclicGroup(4);
s := Eltseq([x]); Order(Universe(s)); Append(s, t);
b := Append(s, t) cat [x];
Append(s, Sym(3).1);
Include(s, t); Insert(s, 1, t); s[1] := t; s[2] := t; Append(~s, t); Include(~s, t); s;
b := s cat [t]; Order(Universe(b)); b[2] in H; Order(Parent(b[2]));
b := [t] cat s; Order(Universe(b)); b[1] in H; b[2] in H;
b := s; b cat:= Eltseq([t]); [y in H : y in b];
b := Append(s, P.1^2); Order(Parent(b[2])); b := Append(s, 1); b[2]; Order(Parent(b[2]));
u := Coercion(C, C)([C.1]); Order(Universe(u)); 1 in u; Append(u, Sym(4).2);
u := Coercion(C, C)([C.0]); 1 in u; 1 in Eltseq([C.0]); u eq [C.0];
v := Seqset(Eltseq([x])); Include(v, t); w := v join {t}; [y in H : y in Setseq(w)] eq [y ne t : y in Setseq(w)]; Order(Universe(w));
f := map< C -> Seqset(Eltseq([C.0])) | z :-> Sym(4).0 >; Order(Parent(f(C.1))); Order(Parent(f([C.1])[1])); Order(Universe(f([C.1])));
`;
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: program, encoding: "utf8", timeout: WALL(120000) });
  const lines = (r.stdout + r.stderr).split("\n").filter((l) => l.trim() && !l.startsWith(">>") && l.trim() !== "^");
  assert.equal(lines.join("\n"), String.raw`4
Runtime error in 'Append': Cannot coerce element into the universe
Runtime error in 'Append': Cannot coerce element into the universe
Runtime error in 'Append': Cannot coerce element into the universe
Runtime error in 'Include': Cannot lift element into sequence
Runtime error in 'Insert': Cannot coerce element into the universe
Runtime error in :=: Sequence mutation failed
Runtime error in :=: Sequence mutation failed
Runtime error in 'Append': Cannot coerce element into the universe
Runtime error in 'Include': Cannot lift element into sequence
[
    (1, 3, 5, 7)(2, 4, 6, 8)
]
40320
false
40320
8
false
true
[ true, false ]
4
Id(H)
4
4
false
Runtime error in 'Append': Cannot coerce element into the universe
true
true
true
Runtime error in 'Include': Illegal coercion
true
40320
4
4
4`);
});

test("permutation groups: a computed subgroup (Center, Normalizer, SylowSubgroup, Subgroups) lies in the group it was computed in, and is that group when it is all of it", () => {
  // (each product was Sym(4)'s, and a centre that is the whole group could not be printed)
  same(String.raw`
G := Sym(4); H := Alt(4); K := sub< G | (1,2) >; T := sub< H | (1,2,3) >;
for X in [* Center(H), Normalizer(H, T), SylowSubgroup(H, 2), SylowSubgroup(H, 5), Subgroups(H)[1]${"`"}subgroup, NormalSubgroups(H)[2]${"`"}subgroup *] do
  print #Parent(X.0*H.1), #Parent(H.1*X.0), #Parent(X.0*G.1), #Universe([H.1, X.0]), #Universe([X.0, H.1]), #Parent(X.0), X eq H;
end for;
print #Parent(Center(Center(T)).0*T.0), #Parent(Subgroups(T)[2]${"`"}subgroup.0*T.0), #Universe([T.0, Subgroups(T)[2]${"`"}subgroup.0]);
C := Center(K); C; C.1; C eq K;
SylowSubgroup(DihedralGroup(4), 2).1; Normalizer(H, H);
Z := Center(H); a := Z.0*H.1; Parent(a) eq H, a in [H.1], Index(H, Z);
`, String.raw`
12 12 24 24 12 1 false
12 12 24 24 12 3 false
12 12 24 24 12 4 false
12 12 24 24 12 1 false
12 12 24 24 12 1 false
12 12 24 24 12 4 false
3 3 24
Permutation group K acting on a set of cardinality 4
Order = 2
    (1, 2)
(1, 2)
true
(1, 2, 3, 4)
Permutation group H acting on a set of cardinality 4
Order = 12 = 2^2 * 3
    (1, 2)(3, 4)
    (1, 2, 3)
true true 12`);
});
