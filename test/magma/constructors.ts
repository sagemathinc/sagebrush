// Magma 2.18-5, standard input. Keep the echo, carets and blank lines after errors.
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

function session(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  return r.stdout;
}

test("extensions, subgroups, a two-rule map, comprehensions and a multiline subspace (Magma 2.18-5)", () => {
  assert.equal(session(`P<x> := PolynomialRing(Rationals());
K<a> := NumberField(x^2 - 2);
L := ext<K | >; L;
F<w> := ext<GF(2) | 4>; F;
E := ext<GF(5) | 3 : Optimize := false>; E;
G := Sym(4);
H := sub<G | G.1, G.2>; #H;
U := sub< G | $.1 >; #U;
m := map< Integers() -> Integers() | x :-> x + 1, y :-> y - 1 >; m(2); Inverse(m)(5);
S := [ <i, j> : i in [1..2], j in [1..2] ]; S;
V := VectorSpace(GF(3), 3);
Q := sub< V |
         V.1,
         V.2 >;
Dimension(Q);
T := < x : x in [1,2] >;
`), `Univariate Polynomial Ring over K
Finite field of size 2^4
Finite field of size 5^3
24
4
3
4
[ <1, 1>, <2, 1>, <1, 2>, <2, 2> ]
2
`);
});

test("constructor flags and their errors, generator indices, tuple filters and dependent vectors (Magma 2.18-5)", () => {
  assert.equal(session(`V := VectorSpace(GF(5), 2); V;
W, f := sub<V | $.2, V!0, $.2>; Dimension(W); #W; W.2; f(W.1);
W := sub<V | [V.2,V.1]>; Dimension(W);
W := sub<V | >; Dimension(W);
T := < i+j : i in [1..3], j in [4..5] | i ne 2 >; T; Type(T);
< i : i in [1..0] >;
G := Sym(4);
H := sub<G | $.2>; #H;
H := sub<Sym(5) | $.1>; #H;
G.3;
A := ext<GF(5) | 3 : Optimize>; A;
A := ext<GF(5) | 3 : Optimize := 5>;
H := sub<G | $.1 : Optimize>;
W := sub<V | V.1 : Bad>;
P<x> := PolynomialRing(Rationals()); K<a> := NumberField(x^2 - 2);
L := ext<K | >; BaseRing(L) eq K; L.1; Parent(Polynomial([a,1])) eq L;
`), `Full Vector space of degree 2 over GF(5)
1
5
(0 1)
(0 1)
2
0
<5, 7, 6, 8>
Tup
<>
2
5

>> G.3;
    ^
Runtime error in '.': Argument 2 (3) should be in the range [-2 .. 2]

Finite field of size 5^3

>> A := ext<GF(5) | 3 : Optimize := 5>;
           ^
Runtime error: Bad type for parameter 'Optimize'


>> H := sub<G | $.1 : Optimize>;
           ^
Runtime error: Parameter 'Optimize' is not defined for this function


>> W := sub<V | V.1 : Bad>;
           ^
Runtime error: No parameters are possible

true
L.1
true
`);
});

test("$.i follows the enclosing constructor and subspace generators keep their input order (Magma 2.18-5)", () => {
  assert.equal(session(`G := Sym(4);
U := sub<G | (sub<G | $.2>).1, $.1>; #U;
H := sub<G | G!$.1>; #H;
G;
$.1;
V := VectorSpace(GF(3), 3);
sub<V | V.2, V.1, V.2>;
W := sub<V | $.2, $.1, $.2>; W.1; W.3; Dimension(W);
T := < x : x in [1,2] >; T;
`), `24
4
Symmetric group G acting on a set of cardinality 4
Order = 24 = 2^3 * 3
    (1, 2, 3, 4)
    (1, 2)

>> $.1;
   ^
Runtime error: Bad dollar structure

Vector space of degree 3, dimension 2 over GF(3)
Generators:
(0 1 0)
(1 0 0)
(0 1 0)
Echelonized basis:
(1 0 0)
(0 1 0)
Mapping from: Vector space of degree 3, dimension 2 over GF(3) to ModTupFld: V
(0 1 0)
(0 1 0)
2
<1, 2>
`);
});

test("unmodelled constructor parameters are named and refused, even after Optimize", () => {
  const out = session(`G := Sym(4);
H := sub<G | G.2 : Unknown := 2>;
A := ext<GF(5) | 3 : Optimize, Unknown>;
H := sub<G | $.1 : Order := 4>;
42;
`).replace(/\s+/g, " ");
  assert.match(out, /sub< \.\.\. > with the parameter Unknown is not supported yet/);
  assert.match(out, /ext< \.\.\. > with the parameter Unknown is not supported yet/);
  assert.match(out, /sub< \.\.\. > with the parameter Order is not supported yet 42 $/);
});

test("extension values, named dependent generators, nested subspaces and a dollar in a parameter (Magma 2.18-5)", () => {
  assert.equal(session(`#ext<GF(5) | 3 : Optimize := false>;
#ext<GF(5) | 3>;
< #ext<GF(2) | i : Optimize> : i in [2,3] >;
V := VectorSpace(GF(5),2); W<u,v> := sub<V | $.2,V!0,$.2>; u; v;
V := VectorSpace(GF(3),2); U := sub<V | V.1,V.2>; Dimension(sub<U | $.1>);
G := Sym(4); H := sub<G | $.1 : Optimize := Order($.1) eq 0>;
`), `125
125
<4, 8>
(0 1)
(0 1)
1

>> G := Sym(4); H := sub<G | $.1 : Optimize := Order($.1) eq 0>;
                                                     ^
Runtime error: Bad dollar structure

`);
});

test("extensions keep their embedding on assignment and nested inclusions target the immediate parent", () => {
  assert.equal(session(`F, h := ext<GF(5) | 3>; #F; h(1);
#(ext<GF(5) | 3 : Optimize>) + 1;
T := <ext<GF(2) | 2>, ext<GF(2) | 3 : Optimize>>; #T[1]; #T[2];
V := VectorSpace(GF(3),3); U := sub<V | V.3,V.1>;
W, f := sub<U | $.1>; f(W.1); Parent(f(W.1)) eq U; Codomain(f) eq U;
Dimension(sub<W | $.1>);
`), `125
1
126
4
8
(0 0 1)
true
true
1
`);
});
