import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

// Programs and Magma 2.18-5's own output, blank lines and the errors' places aside.
const lines = (s: string) => s.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() !== "" && l.trim() !== "^" && !l.startsWith(">>"));

function same(program: string, magma: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: program, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(lines(r.stdout), lines(magma));
}

test("elements of maximal orders: coercion, units, coordinates and prime generators (Magma 2.18-5)", () => same(`P<x> := PolynomialRing(Integers()); K<a> := NumberField(x^2-5); O := MaximalOrder(K);
g := Generators(Decomposition(O, 11)[1][1])[2]; g; IsUnit(g); IsUnit(O!2); IsUnit(O!((3+a)/2)); IsUnit(O!0); IsUnit(K!2);
IsPrime(g);
IsIrreducible(O!2);
O!2; O!a; Parent(O!2) eq O; O![1, 1]; (O!2)*(O!a); O!2 + 1; (O!2)^-1; u := O!((3+a)/2); u^-1; Type(u^-1); O!3 eq 3; #{O!2, O!a, O!2};
O!(1/2);
O!(a/3);
O![1, 1/2];
O![1, 2, 3];
O![a, 1];
O!"a";
O!{1};
Q<s> := QuadraticField(5); OQ := MaximalOrder(Q); w := OQ!((1+s)/2);
OQ!s; w; OQ!2; OQ![1, 1]; -3*w + 2; Eltseq(OQ!s); Type(w); IsUnit(w); IsUnit(OQ!2); w^-1; w^2; w/2; [OQ | 2][1]; Q!w; w*s;
OQ!a;
OQ!(K!7); OQ!(O!2);
C<z> := CyclotomicField(5); OC := MaximalOrder(C); OC!z; Type(OC!z); IsUnit(1 + OC!z); IsUnit(1 - OC!z); OC!(K!2);
OC!a;
for d in [-23, -15, -7, 5, 13, 17, 41] do for p in [2, 3, 5, 7] do F := QuadraticField(d); D := Decomposition(MaximalOrder(F), p); if #Generators(D[1][1]) eq 2 then d, p, &cat[Eltseq(Generators(t[1])[2]) : t in D]; end if; end for; end for;
for f in [x^2 - 5, x^2 + 7, x^2 - 17, x^2 + 2*x - 4, x^2 - 6*x - 8] do F := NumberField(f); Eltseq(MaximalOrder(F)!F.1); [Eltseq(Generators(t[1])[2]) : t in Decomposition(MaximalOrder(F), 2) | #Generators(t[1]) eq 2]; end for;
`, `[5, 2]
false
false
true
false
true

>> IsPrime(g);
          ^
Runtime error in 'IsPrime': Algorithm not possible for this type of element


>> IsIrreducible(O!2);
                ^
Runtime error in 'IsIrreducible': Algorithm not possible for this type of 
element

[2, 0]
[1, 2]
true
[1, 1]
[2, 4]
[3, 0]
1/2*O.1
[1, -1]
RngOrdElt
true
2

>> O!(1/2);
    ^
Runtime error in '!': Element is not in the order (not integral with respect to 
the basis of the order)

>> O!(a/3);
    ^
Runtime error in '!': Element is not in the order (not integral with respect to 
the basis of the order)
LHS: RngOrd
RHS: FldNumElt

>> O![1, 1/2];
    ^
Runtime error in '!': Element is not in the order (not integral with respect to 
the basis of the order)
LHS: RngOrd
RHS: [FldRatElt]

>> O![1, 2, 3];
    ^
Runtime error in '!': Sequence must have length 2 to lift into this order
LHS: RngOrd
RHS: [RngIntElt]

>> O![a, 1];
    ^
Runtime error in '!': Illegal coercion
LHS: RngOrd
RHS: [FldNumElt]

>> O!"a";
    ^
Runtime error in '!': Illegal coercion
LHS: RngOrd
RHS: MonStgElt

>> O!{1};
    ^
Runtime error in '!': Illegal coercion
LHS: RngOrd
RHS: {RngIntElt}
2*$.2 - 1
$.2
2
$.2 + 1
-3*$.2 + 2
[ -1, 2 ]
RngQuadElt
true
false
$.2 - 1
$.2 + 1
1/2*OQ.2
2
1/2*(s + 1)
1/2*(s + 5)

>> OQ!a;
     ^
Runtime error in '!': Arguments are not compatible
LHS: RngQuad
RHS: FldNumElt
7
2
[0, 1, 0, 0]
RngCycElt
true
false
[2, 0, 0, 0]

>> OC!a;
     ^
Runtime error in '!': Illegal coercion
LHS: RngCyc
RHS: FldNumElt
-23 2 [ 3, 1, 0, 1 ]
-23 3 [ 0, 2, 4, 2 ]
-15 2 [ 1, 1, 2, 1 ]
-15 3 [ -1, 2 ]
-15 5 [ -1, 2 ]
-7 2 [ 3, 1, 0, 1 ]
-7 7 [ -1, 2 ]
5 5 [ -1, 2 ]
13 3 [ 0, 2, 4, 2 ]
17 2 [ 1, 1, 2, 1 ]
41 2 [ 3, 1, 0, 1 ]
41 5 [ 0, 2, 8, 2 ]
[ 1, 2 ]
[]
[ 1, 2 ]
[
    [ 1, 1 ],
    [ 0, 1 ]
]
[ 1, 2 ]
[
    [ 3, 1 ],
    [ 2, 1 ]
]
[ 0, 2 ]
[]
[ 0, 2 ]
[
    [ 1, 1 ],
    [ 0, 1 ]
]
`));

test("an order's elements beside its field's in inner collections, integral bases, denominators (Magma 2.18-5)", () => same(`P<x> := PolynomialRing(Integers()); K<a> := NumberField(x^2-5); O := MaximalOrder(K); g := O!(a+4);
S := [[a], [g]]; S; v := S[2][1]; Eltseq(v); Norm(v); Eltseq([[g], [g]][1][1]);
[[g], [2]]; [[1/2], [g]]; [[g], [a], [1/2], [3]]; [[g/2], [g]]; [[g/2], [a]]; [<g,1>, <1/2,1>]; #{[g], [a+4]}; [g] in {[a+4]};
[[g]] cat [[a]]; [[g]] cat [[1/2]]; Append([[a]], [g]); T := [[a], [a]]; T[1] := [g]; Eltseq(T[1][1]); t := <a, g>; t[1] := g; t; t[2] := a; Eltseq(t[2]);
[[[g]], [[a]]]; [{a}, {g}]; Index([[a], [a+4]], [g]); [g] eq [a+4]; <a+4, 1> in {<g, 1>};
Q<s> := QuadraticField(5); OQ := MaximalOrder(Q); [[OQ!2], [s]]; [[OQ!s], [2]]; [[OQ!s], [1/2]];
for f in [x^2-5, x^2+7, x^2+2*x-4, x^2-2, x^3-2] do IntegralBasis(NumberField(f)); end for; IntegralBasis(Q);
IntegralBasis(O);
L<b> := NumberField(2*x^2-1); D := MaximalOrder(L); h := Generators(Decomposition(D, 2)[1][1])[2]/2; Eltseq(h); Denominator(h); Numerator(h) in D; Denominator(b/6);
Numerator((O!3)/2); Type(Numerator((O!3)/2)); Numerator(O!3);
`, `[
    [
        a
    ],
    [
        a + 4
    ]
]
[ 4, 1 ]
11
[ 5, 2 ]
[
    [
        [5, 2]
    ],
    [
        [2, 0]
    ]
]
[
    [
        1/2*O.1
    ],
    [
        5/1*O.1 + 2/1*O.2
    ]
]
[
    [
        a + 4
    ],
    [
        a
    ],
    [
        1/2
    ],
    [
        3
    ]
]
[
    [
        5/2*O.1 + 1/1*O.2
    ],
    [
        5/1*O.1 + 2/1*O.2
    ]
]
[
    [
        1/2*(a + 4)
    ],
    [
        a
    ]
]
[
    <5/1*O.1 + 2/1*O.2, 1>,
    <1/2*O.1, 1>
]
1
true
[
    [
        a + 4
    ],
    [
        a
    ]
]
[
    [
        5/1*O.1 + 2/1*O.2
    ],
    [
        1/2*O.1
    ]
]
[
    [
        a
    ],
    [
        a + 4
    ]
]
[ 4, 1 ]
<a + 4, [5, 2]>
[ 1, 2 ]
[
    [
        [
            a + 4
        ]
    ],
    [
        [
            a
        ]
    ]
]
[
    {
        a
    },
    {
        a + 4
    }
]
2
true
true
[
    [ 2 ],
    [ s ]
]
[
    [ 2*$.2 - 1 ],
    [ 2 ]
]
[
    [
        -OQ.1 + 2/1*OQ.2
    ],
    [
        1/2*OQ.1
    ]
]
[
    1,
    1/2*($.1 - 1)
]
[
    1,
    1/2*($.1 - 1)
]
[
    1,
    1/2*$.1
]
[
    1,
    $.1
]
[
    1,
    $.1,
    $.1^2
]
[ 1, 1/2*(s + 1) ]

>> IntegralBasis(O);
                ^
Runtime error in 'IntegralBasis': Bad argument types
Argument types given: RngOrd[RngInt]

[ 0, 1/2 ]
2
true
6
3/1*O.1
FldOrdElt

>> Numerator((O!3)/2); Type(Numerator((O!3)/2)); Numerator(O!3);
                                                          ^
Runtime error in 'Numerator': Bad argument types
Argument types given: RngOrdElt[RngInt]

`));

test("maps on and into maximal orders: the rule sees the order's own element (Magma 2.18-5)", () => same(`P<x>:=PolynomialRing(Integers()); K<a>:=NumberField(x^2-5); O:=MaximalOrder(K); Q<s>:=QuadraticField(5); OQ:=MaximalOrder(Q);
h := map<O -> Integers() | y :-> Norm(y)>; h(O!a); h(2); h(a); h; Domain(h); O!2 @ h; h((3+a)/2);
h(a/3);
h("x");
h(1/2);
g := map<Integers() -> O | n :-> n*a>; g(2); Type(g(2)); g; Codomain(g); g([1,2]); #g({1,2});
g2 := map<Integers() -> O | n :-> n>; g2(3); Type(g2(3)); Parent(g2(3)) eq O;
g3 := map<Integers() -> O | n :-> n/2>; g3(4); 
g3(3);
t := map<O -> O | y :-> y^2>; t(O!a); t(a); t(3); Type(t(3)); (t*h)(a); t(t(O!a));
c := map<O -> K | y :-> y>; c(O!a); Type(c(O!a)); d := map<K -> O | y :-> y>; d(a); 
d(a/7);
e := map<O -> Integers() | y :-> Eltseq(y)[1]>; e(a); e(O!a);
k := map<OQ -> Integers() | y :-> Norm(y)>; k(OQ!2); k(s); k; k([OQ|1,2]); map<OQ -> OQ | y :-> 2*y>(s);
q := map<O -> O | y :-> y+1, y :-> y-1>; q(2); 5 @@ q; Type(5 @@ q); Inverse(q)(O!5);
m := map<{O|1,2} -> O | y :-> y*2>; m(2); m(O!1);
IsUnit(map<Integers() -> O | n :-> n>(2)); map<O -> {true,false} | y :-> IsUnit(y)>(2);
i := map<Integers() -> K | n :-> O!n>; i(2); Type(i(2));
h(x);
h(s);
g(1/2);
h := map<O -> Integers() | y :-> Norm(y)>; h([1,2]); 
h([1,2,3]);
h([O!1,O!2]);
h([O!1,O!a]);
h([a,a]);
h([a]);
h({1,2});
h({O|1,2});
h({a,2*a});
h([O|]);
h([]);
h([1/2,1]);
h([[1,2],[3,4]]);
h({@1,2@});
h(<1,2>);
h({[1,2]});
g := map<Integers() -> O | n :-> n*a>; Universe(g({1,2})) eq O; g({@1,2@}); Universe(g([Integers()|])); g([Integers()|]); g({Integers()|});
`, `-5
4
-5
Mapping from: RngOrd: O to Integer Ring given by a rule [no inverse]
Maximal Order of Equation Order with defining polynomial x^2 - 5 over its ground order
[4, 0]
1

>> h(a/3);
    ^
Runtime error in map application: Element is not in the domain of the map


>> h("x");
    ^
Runtime error in map application: Element is not in the domain of the map


>> h(1/2);
    ^
Runtime error in map application: Element is not in the domain of the map

[2, 4]
RngOrdElt
Mapping from: Integer Ring to RngOrd: O given by a rule [no inverse]
Maximal Order of Equation Order with defining polynomial x^2 - 5 over its ground order
[
    [1, 2],
    [2, 4]
]
2
[3, 0]
RngOrdElt
true
[2, 0]

>> g3(3);
     ^
Runtime error in map application: Element is not in the codomain of the map

[5, 0]
[5, 0]
[9, 0]
RngOrdElt
25
[25, 0]
a
FldNumElt
[1, 2]

>> d(a/7);
    ^
Runtime error in map application: Element is not in the codomain of the map

1
1
4
-5
Mapping from: RngQuad: OQ to Integer Ring given by a rule [no inverse]
-1
4*$.2 - 2
[3, 0]
[4, 0]
RngOrdElt
[4, 0]
[4, 0]
[2, 0]
false
false
2
FldNumElt

>> h(x);
    ^
Runtime error in map application: Element is not in the domain of the map


>> h(s);
    ^
Runtime error in map application: Element is not in the domain of the map


>> g(1/2);
    ^
Runtime error in map application: Element is not in the domain of the map

-5
[ 1, 4, 9 ]
-5
[ 1, -5 ]
[ -5, -5 ]
[ -5 ]
{ 1, 4 }
{ 1, 4 }
{ -20, -5 }
[]
[]

>> h([1/2,1]);
    ^
Runtime error in map application: Element is not in the domain of the map

[ -5, -19 ]
{@ 1, 4 @}

>> h(<1,2>);
    ^
Runtime error in map application: Element is not in the domain of the map

{ -5 }
true
{@
    [1, 2],
    [2, 4]
@}
Maximal Order of Equation Order with defining polynomial x^2 - 5 over its ground order
[]
{}
`));
