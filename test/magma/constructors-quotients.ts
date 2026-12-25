import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

function session(lines: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], {
    input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("ordinary sequences leave the constructors unloaded until AbelianGroup is called", () => {
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import sys, _magma as m",
    "orders = m._seq([6, 4])",
    "print('_magma_constructors' in sys.modules)",
    "A = m.AbelianGroup(orders)",
    "print('_magma_constructors' in sys.modules)",
    // Magma 2.18-5: A := AbelianGroup([6,4]); print #A, Order(A.1), Order(A.2);
    "print(m.Order(A), m.Order(A._magma_gen(1)), m.Order(A._magma_gen(2)))",
  ].join("\n")], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "False\nTrue\n24 6 4\n");
});

test("generic constructors in one session (Magma 2.18-5)", () => {
  assert.equal(session([
    "G := Sym(4); N := sub<G | (1,2)(3,4), (1,3)(2,4)>; Q, f := quo<G | N>; #Q; f(G.1) in Q;",
    "Z := Integers(); I := ideal<Z | 6>; R := quo<Z | I>; R; R!8;",
    "P<x> := PolynomialRing(Rationals()); K<a> := quo<P | x^2 - 2>; a^2; K;",
    "A := AbelianGroup([4, 6]); B, g := quo<A | A.1*2>; #B;",
    "V := VectorSpace(GF(2), 3); W := sub<V | V.1>; Q2, h := quo<V | W>; Dimension(Q2);",
    "phi := hom< Z -> Z | x :-> 2*x >; phi(5);",
    "psi := hom< P -> P | x^2 >; psi(x + 1);",
    "e := elt< V | 1, 0, 1 >; e;",
  ]), "6\ntrue\nResidue class ring of integers modulo 6\n2\n2\n" +
    "Univariate Quotient Polynomial Algebra in a over Rational Field\nwith modulus a^2 - 2\n12\n2\n10\nx^2 + 1\n(1 0 1)\n");
});

test("the quotient maps kill relations and preserve products and sums", () => {
  assert.equal(session([
    "G := Sym(4); N,j := sub<G|(1,2)(3,4),(1,3)(2,4)>; Q,f := quo<G|N>;",
    "print f(j(N.1)) eq Identity(Q), f(G.1*G.2) eq f(G.1)*f(G.2), #{f(x):x in G};",
    "Z := Integers(); R,z := quo<Z|6>; print z(-1), z(7) eq R!7, R!8;",
    "P<x> := PolynomialRing(Rationals()); K,b := quo<P|x^2-2>; print b(x^3) eq 2*K.1, b(x^2) eq 2;",
    "A := AbelianGroup([4,6]); H,j := sub<A|2*A.1>; B,g := quo<A|H>;",
    "print #H, #B, g(j(H.1)) eq B!0, Order(g(A.2));",
    "print H.1 in A, 2*A.1 in H, A.1 in H, j(H!(2*A.1)) eq 2*A.1, g(H.1) eq B!0;",
    "C,k := quo<A|A.1+A.2>; print #C, k(A.1+A.2) eq C!0;",
    "V := VectorSpace(GF(5),3); u := V.2+2*V.3; W,i := sub<V|u,2*u>; Q,h := quo<V|W>;",
    "print Dimension(W), i(W.1) eq u, h(u) eq Zero(Q), h(V.1+V.3) eq h(V.1)+h(V.3);",
    "print Dimension(quo<V|V>), Dimension(quo<V|sub<V|>>);",
  ]), "true true 6\n5 true 2\ntrue true\n2 12 true 6\ntrue true false true true\n2 true\n1 true true true\n0 3\n");
});

test("generator images, field embeddings and nonsymmetric element coordinates", () => {
  assert.equal(session([
    "S := Sym(3); p := hom<S->S|S!(1,3,2),S!(1,2)>; print p(S.1*S.2) eq p(S.1)*p(S.2), elt<S|2,3,1> eq S.1;",
    "P<x> := PolynomialRing(Rationals()); psi := hom<P->P|[x+1]>; psi(x^2-1);",
    "A := AbelianGroup([6,4]); d := hom<A->A|[2*A.1,3*A.2]>; print Order(A.1), d(A.1+A.2) eq 2*A.1+3*A.2;",
    "V := VectorSpace(GF(5),3); L := hom<V->V|[V.2,V.1,V.3]>; L(elt<V|2,1,4>);",
    "F<t> := GF(16); K,i := sub<F|2>; s := hom<F->F|t^2>;",
    "print #K, i(K.1) in F, #sub<F|t^5>, elt<F|0,1,0,0> eq t, s(t+1) eq t^2+1;",
  ]), "true true\nx^2 + 2*x\n6 true\n(1 2 4)\n4 true 4 true true\n");
});

test("unmodelled quotients and images are refused in words", () => {
  const out = session([
    "G := Sym(3); Q := quo<G|G.2>;",
    "F := GF(5); R := quo<F|1>;",
    "P<x> := PolynomialRing(Rationals()); p := hom<P->P|x,x>;",
    "A := AbelianGroup([4,6]); h := hom<A->A|A.2,A.1>;",
  ]);
  assert.equal(out.match(/is not supported yet/g)?.length, 4, out);
  assert.doesNotMatch(out, /TypeError|AttributeError|ValueError/);
});

// Magma 2.18-5, stdin. A failed print emits none of its earlier values.
const abelian = "A := AbelianGroup([8]); H,j := sub<A|2*A.1>; T,k := sub<H|2*H.1>;";
const quotient = "P<x> := PolynomialRing(Rationals()); K<a> := quo<P|x^2-2>;";

test("IsZero and equality with 0 reject GrpAbElt (Magma 2.18-5)", () => {
  assert.equal(session([
    abelian,
    "print IsZero(Zero(A)), IsZero(8*A.1), IsZero(A.1);",
    "Type(A.1) eq GrpAbElt;",
    "print Zero(A) eq 0, A.1 eq 0;",
  ]), "\n>> print IsZero(Zero(A)), IsZero(8*A.1), IsZero(A.1);\n               ^\n" +
    "Runtime error in 'IsZero': Bad argument types\nArgument types given: GrpAbElt\n\ntrue\n" +
    "\n>> print Zero(A) eq 0, A.1 eq 0;\n                 ^\nRuntime error in 'eq': Bad argument types\nArgument types given: GrpAbElt, RngIntElt\n\n");
});

test("abelian membership and equality follow inclusions through a common ambient group", () => {
  assert.equal(session([
    abelian,
    "print H.1 eq j(H.1), #{H.1,j(H.1)};",
    "print T.1 in A, 4*A.1 in T, j(k(T.1)) eq T.1;",
    "H eq sub<A|2*A.1>;",
    "x := T.1; y := j(k(x));",
    "print x in A, y in T, A.1 in T, A!x eq y, T!y eq x, x eq y, y eq x, #{x,y};",
    "J := sub<A|4*A.1>; print x in J, J.1 in T, J!x eq x, x in [y];",
    "B := AbelianGroup([4,4]); print sub<B|B.1> eq sub<B|B.2>, H eq sub<A|6*A.1>;",
  ]), "true 1\ntrue true true\ntrue\ntrue true false true true true true 1\ntrue true true true\nfalse true\n");
});

test("abelian membership requires a group element", () => {
  assert.equal(session([abelian, "print 0 in A, A!0 in A;", "A!0 in A;"]),
    "\n>> print 0 in A, A!0 in A;\n           ^\nRuntime error in 'in': Bad argument types\n\ntrue\n");
});

test("named abelian generators print their assigned names", () => {
  assert.equal(session(["X<u,v> := AbelianGroup([2,3]); print <u,v>;"]), "<u, v>\n");
});

test("abelian sets reject implicit integer coercion", () => {
  assert.equal(session([abelian, "print #{A!0,0}, Parent([A|0][1]);", "#{A!0,A.1,0};"]),
    "\n>> print #{A!0,0}, Parent([A|0][1]);\n          ^\n" +
    "Runtime error in { ... }: Cannot coerce argument 2 into the universe\n\n" +
    "\n>> #{A!0,A.1,0};\n    ^\nRuntime error in { ... }: Cannot coerce argument 3 into the universe\n\n");
});

test("unverified abelian sequence coercion is refused in words", () => {
  assert.match(session([abelian, "[A|0];"]), /integers in abelian group sequences are not supported\s+yet/);
});

test("quotient sets admit constants but reject polynomial lifts", () => {
  assert.equal(session([
    quotient,
    "print #{a^2,2}, #{K!x,x};",
    "#{a^2,2};",
    "print #{K|2,a^2}, Parent([a,2][2]) eq K, Parent([K|1][1]) eq K, 2 in {a^2};",
  ]), "\n>> print #{a^2,2}, #{K!x,x};\n                    ^\n" +
    "Runtime error in { ... }: Cannot coerce argument 2 into the universe\n\n1\n1 true true true\n");
});

test("quotient membership admits constants without skipping explicit conversion", () => {
  assert.equal(session([quotient, "print 2 in K, K!2 in K;", "Parent(K!2) eq K;"]), "true true\ntrue\n");
});

test("integer ideal membership excludes nonintegral rationals", () => {
  assert.equal(session(["1/2 in ideal<Integers()|2>;", "I := ideal<Integers()|2>; print 4/2 in I, 6/2 in I;"]),
    "false\ntrue false\n");
});

test("relations and hom parameters are refused only when reached", () => {
  assert.equal(session([
    "if true then print 7; else F<a,b> := FreeGroup(2); Q := quo<F|a^2 = b^3>; end if;",
    "if true then print 8; else h := hom<P -> P | x^2 : Check := false>; end if;",
  ]), "7\n8\n");
  const out = session([
    "Q := quo<F | a^2 = b^3>;",
    "h := hom<P -> P | x^2 : Check := false>;",
    "h := hom<P -> P | x :-> x : Check := false>;",
  ]);
  assert.match(out, /Runtime error: quo< ... > is not supported yet/);
  assert.equal(out.match(/Runtime error: hom< ... > is not supported yet/g)?.length, 2, out);
});

const ambient = "A := AbelianGroup([4,6]);";
const subgroups = "H := sub<A|A.1>; J := sub<A|3*A.1>;";

test("abelian subgroup equality includes the ambient group and agrees with set keys", () => {
  assert.equal(session([
    ambient + " U := sub<A|A.1,A.2>; print #U,#A,U eq A;",
    subgroups + " print H eq J,H in [J],H in {J},#{H,J};",
    "T := sub<H|H!(3*A.1)>; print A eq U, A in {U}, #{A,U}, J eq T,T in {J},#{H,J,T};",
    "B := AbelianGroup([4,4]); X := sub<B|B.1>; Y := sub<B|B.2>; print X eq Y,X in {Y},#{X,Y};",
  ]), "24 24 true\ntrue true true 1\ntrue true 1 true true 1\nfalse false 2\n");
});

test("quotient constants in tuples and sequences have scalar keys", () => {
  assert.equal(session([
    quotient,
    "print <a^2,a> eq <2,a>,<2,a> in {<a^2,a>},#{<a^2,a>,<2,a>};",
    "print <2,a> in [<a^2,a>], [<2,a>] in {[<a^2,a>]}, #{[<a^2,a>],[<2,a>]};",
    "print [<a^2,a>] eq [<2,a>], <a^2,a> in {<2,a>}, #{<a,a^2>,<a,2>,<a,3>};",
    "print #{<K!0,a>,<0,a>},#{<K!(1/2),a>,<1/2,a>};",
  ]), "true true 1\ntrue true 1\ntrue true 2\n1 1\n");
});

test("an empty subgroup sequence rejects outsiders without changing its contents", () => {
  const append = "s := [H|]; Append(~s,A.2); print Universe(s) eq H,s[1] in H;";
  const insert = "s := [H|]; Insert(~s,1,A.2);";
  const include = "s := [H|]; Include(~s,A.2);";
  assert.equal(session([ambient, subgroups, append, insert, include, "#s;"]),
    `\n>> ${append}\n                    ^\nRuntime error in 'Append': Cannot coerce element into the universe\n\n` +
    `\n>> ${append}\n                                                      ^\nRuntime error in '[]': Index 1 (1) should be in the range [1 .. 0]\n\n` +
    `\n>> ${insert}\n                    ^\nRuntime error in 'Insert': Cannot coerce element into the universe\n\n` +
    `\n>> ${include}\n                     ^\nRuntime error in 'Include': Cannot lift element into sequence\n\n0\n`);
});

test("declared subgroup and quotient sequences coerce the first element", () => {
  const compare = "s := [K|]; Append(~s,2); print Universe(s) eq K,Parent(s[1]) eq Integers();";
  assert.equal(session([
    ambient, subgroups, quotient,
    ...["Append(~s,", "Insert(~s,1,", "Include(~s,"].flatMap(op => [
      `s := [H|]; ${op}3*A.1); print Universe(s) eq H,Parent(s[1]) eq H,s[1] eq 3*A.1;`,
      `s := [K|]; ${op}2); print Universe(s) eq K,Parent(s[1]) eq K,s[1] eq 2;`,
    ]),
    compare,
  ]), "true true true\n".repeat(6) +
    `\n>> ${compare}\n                                                                ^\nRuntime error in 'eq': Bad argument types\n` +
    "Argument types given: RngUPolRes, RngInt\n\n");
});

test("quotient units are coprime to the modulus, including a reducible modulus", () => {
  assert.equal(session([
    quotient,
    "print IsUnit(a),IsUnit(K!2),a*(a/2) eq 1;",
    "Characteristic(K);",
    "#Include({a^2},2);",
    "R<b> := quo<P|x^2-1>; print IsUnit(b),IsUnit(b-1),IsUnit(R!0),IsUnit(b+2);",
  ]), "true true true\n0\n1\ntrue false false true\n");
});

test("spaces, entry sequences and zero as subspace generators keep the generators given (Magma 2.18-5)", () => {
  assert.equal(session([
    "V := VectorSpace(GF(5),3); W := sub<V | V.2, V.1, V.2>;",
    "sub<V | W>;",
    "X, f := sub<V | V>; X eq V; f; X.3;",
    "sub<V | [[1,0,2],[0,1,1]]>;",
    "sub<V | 0>;",
    "sub<V | W, V.3>;",
    "sub<V | W> eq W;",
    "U := sub<V | [V.1,V.2]>; sub<U | [1,0,0]>;",
    "F<w> := GF(9); Y := VectorSpace(F,3); sub<Y | [w,0,1]>;",
  ]), `Vector space of degree 3, dimension 2 over GF(5)
Generators:
(0 1 0)
(1 0 0)
(0 1 0)
Echelonized basis:
(1 0 0)
(0 1 0)
Mapping from: Vector space of degree 3, dimension 2 over GF(5) to ModTupFld: V
true
Mapping from: ModTupFld: X to ModTupFld: V
(0 0 1)
Vector space of degree 3, dimension 2 over GF(5)
Generators:
(1 0 2)
(0 1 1)
Echelonized basis:
(1 0 2)
(0 1 1)
Mapping from: Vector space of degree 3, dimension 2 over GF(5) to ModTupFld: V
Vector space of degree 3, dimension 0 over GF(5)
Generators:

Mapping from: Vector space of degree 3, dimension 0 over GF(5) to ModTupFld: V
Full Vector space of degree 3 over GF(5)
Generators:
(0 1 0)
(1 0 0)
(0 1 0)
(0 0 1)
Mapping from: Full Vector space of degree 3 over GF(5) to ModTupFld: V
true
Vector space of degree 3, dimension 1 over GF(5)
Generators:
(1 0 0)
Echelonized basis:
(1 0 0)
Mapping from: Vector space of degree 3, dimension 1 over GF(5) to ModTupFld: U
Vector space of degree 3, dimension 1 over GF(3^2)
Generators:
(  w   0   1)
Echelonized basis:
(  1   0 w^7)
Mapping from: Vector space of degree 3, dimension 1 over GF(3^2) to ModTupFld: Y
`);
});

test("a vector space quotient prints its projection too (Magma 2.18-5)", () => {
  assert.equal(session([
    "V := VectorSpace(GF(5),3); quo<V | [1,0,2]>;",
    "quo<V | $.1>; quo<V | [[1,0,2],[0,1,1]]>;",
    "Q, h := quo<V | sub<V | V.1>, V.2>; h; h(V.3);",
  ]), `Full Vector space of degree 2 over GF(5)
Mapping from: ModTupFld: V to Full Vector space of degree 2 over GF(5)
Full Vector space of degree 2 over GF(5)
Mapping from: ModTupFld: V to Full Vector space of degree 2 over GF(5)
Full Vector space of degree 1 over GF(5)
Mapping from: ModTupFld: V to Full Vector space of degree 1 over GF(5)
Mapping from: ModTupFld: V to ModTupFld: Q
(1)
`);
});

test("vectors outside the space, short sequences and tuples aren't subspace generators", () => {
  const out = session([
    "V := VectorSpace(GF(5),3); U := sub<V | V.1,V.2>;",
    "sub<U | V.3>;", "sub<U | [0,0,1]>;", "sub<V | [1,0]>;", "sub<V | <1,0,2>>;", "sub<V | V.1, 1/2>;",
  ]);
  assert.equal(out.match(/Runtime error/g)?.length, 5, out);
  assert.doesNotMatch(out, /Vector space of degree|TypeError|AttributeError/);
});

test("a map names a full space over a finite field by any variable holding that space (Magma 2.18-5)", () => {
  assert.equal(session([
    "A := VectorSpace(GF(5),2); B := VectorSpace(GF(5),2); V := VectorSpace(GF(5),3);",
    "quo<V | V.1>;", "delete A;", "quo<V | V.1>;", "delete B;", "quo<V | V.1>; quo<V | 0>;",
  ]), `Full Vector space of degree 2 over GF(5)
Mapping from: ModTupFld: V to ModTupFld: A
Full Vector space of degree 2 over GF(5)
Mapping from: ModTupFld: V to ModTupFld: B
Full Vector space of degree 2 over GF(5)
Mapping from: ModTupFld: V to Full Vector space of degree 2 over GF(5)
Full Vector space of degree 3 over GF(5)
Mapping from: ModTupFld: V to ModTupFld: V
`);
});

test("a map names an unnamed permutation group by its degree, and its order once known (Magma 2.18-5)", () => {
  assert.equal(session([
    "G := Sym(4); sub<G | (1,2)>;",
    "K := sub<G | (1,2,3)>; H, f := sub<K | K.1>; f; #H; delete H; f; f(K.1);",
    "f := map<Sym(3) -> Integers() | x :-> 1>; f;",
    "f := map<DihedralGroup(4) -> Integers() | x :-> 1>; f;",
    "f := map<PermutationGroup<4|> -> Integers() | x :-> 1>; f; #Domain(f); f;",
  ]), `Permutation group acting on a set of cardinality 4
    (1, 2)
Mapping from: GrpPerm: $, Degree 4 to GrpPerm: G
Mapping from: GrpPerm: H to GrpPerm: K
3
Mapping from: GrpPerm: $, Degree 4, Order 3 to GrpPerm: K
(1, 2, 3)
Mapping from: GrpPerm: $, Degree 3, Order 2 * 3 to Integer Ring given by a rule 
[no inverse]
Mapping from: GrpPerm: $, Degree 4, Order 2^3 to Integer Ring given by a rule 
[no inverse]
Mapping from: GrpPerm: $, Degree 4 to Integer Ring given by a rule [no inverse]
1
Mapping from: GrpPerm: $, Degree 4, Order 1 to Integer Ring given by a rule [no 
inverse]
`);
});

test("abelian groups print their invariants, and subgroups their generators in the supergroup (Magma 2.18-5)", () => {
  assert.equal(session([
    "A := AbelianGroup([6,4]); A; AbelianGroup([2,3]);",
    "C := AbelianGroup([12]); H := sub<C | 8*C.1>; H; sub<A | A.2, A.1>; quo<C | 4*C.1>;",
    "h := hom<A -> A | [2*A.1, 3*A.2]>; h;",
  ]), `Abelian Group isomorphic to Z/2 + Z/12
Defined on 2 generators
Relations:
    6*A.1 = 0
    4*A.2 = 0
Abelian Group isomorphic to Z/6
Defined on 2 generators
Relations:
    2*$.1 = 0
    3*$.2 = 0
Abelian Group isomorphic to Z/3
Defined on 1 generator in supergroup C:
    H.1 = 4*C.1
Relations:
    3*H.1 = 0
Abelian Group isomorphic to Z/2 + Z/12
Defined on 2 generators
Relations:
    6*A.1 = 0
    4*A.2 = 0
Mapping from: GrpAb: A to GrpAb: A
Abelian Group isomorphic to Z/4
Defined on 1 generator
Relations:
    4*$.1 = 0
Mapping from: GrpAb: C to Abelian Group isomorphic to Z/4
Defined on 1 generator
Relations:
    4*$.1 = 0
Mapping from: GrpAb: A to GrpAb: A
`);
});

test("abelian groups made apart have no covering module, and integers go into cyclic ones only (Magma 2.18-5)", () => {
  assert.equal(session([
    "A := AbelianGroup([8]); B := AbelianGroup([8]);",
    "A eq B;", "A.1 ne B.1;", "A.1 in [B.1];", "A in {B}, #{A,B}; A!9; A!-3; 9 in {A.1};",
    "C := AbelianGroup([6,4]); 0 in {C.1};", "1 in [C.1];", "H := sub<A | 2*A.1>; H!A.1;", "H!B.1;", "[H|A.1];", "B.1 in A;",
  ]), "\n>> A eq B;\n     ^\nRuntime error in 'eq': Could not find a covering module\n\n" +
    "\n>> A.1 ne B.1;\n       ^\nRuntime error in 'ne': Arguments are not compatible\nArgument types given: GrpAbElt, GrpAbElt\n\n" +
    "\n>> A.1 in [B.1];\n       ^\nRuntime error in 'in': No valid universe containing all elements\n\n" +
    "false 2\nA.1\n5*A.1\ntrue\nfalse\n" +
    "\n>> 1 in [C.1];\n     ^\nRuntime error in 'in': No valid universe containing all elements\n\n" +
    "\n>> H := sub<A | 2*A.1>; H!A.1;\n                         ^\nRuntime error in '!': Result is not in the given structure\n\n" +
    "\n>> H!B.1;\n    ^\nRuntime error in '!': Could not find a covering module\n\n" +
    "\n>> [H|A.1];\n   ^\nRuntime error in [ ... ]: Coerce failed for sequence element\n\n" +
    "\n>> B.1 in A;\n       ^\nRuntime error in 'in': Could not find a covering group\n\n");
});

test("ideals of the integers and of Q[t] print as Magma's (Magma 2.18-5)", () => {
  assert.equal(session([
    "Z := Integers(); ideal<Z | 4, 6>; I, f := ideal<Z | 6>; f; f(12); Type(I); ideal<Z | I, 4>; ideal<Z | 1>; ideal<Z | >;",
    "Q<t> := PolynomialRing(Rationals()); J := ideal<Q | 3*t^2-3, t-1>; J; Type(J); ideal<Q | 5>; ideal<Q | [t, t^2]>;",
    "R := quo<Z | 6>; quo<Z | 6>; quo<Q | t^2-2>; F := GF(16); sub<F | 2>;",
    "ideal<Z | 6 : Foo := 1>;",
  ]), `Ideal of Integer Ring generated by 2
Mapping from: Ideal of Integer Ring generated by 2 to RngInt: Z
Mapping from: RngInt: I to RngInt: Z
12
RngInt
Ideal of Integer Ring generated by 2
Mapping from: Ideal of Integer Ring generated by 2 to RngInt: Z
Integer Ring
Mapping from: RngInt: Z to RngInt: Z
Ideal of Integer Ring generated by 0
Mapping from: Ideal of Integer Ring generated by 0 to RngInt: Z
Ideal of Univariate Polynomial Ring in t over Rational Field generated by t - 1
RngUPol
Univariate Polynomial Ring in t over Rational Field
Ideal of Univariate Polynomial Ring in t over Rational Field generated by t
Residue class ring of integers modulo 6
Mapping from: RngInt: Z to IntegerRing(6)
Univariate Quotient Polynomial Algebra in $.1 over Rational Field
with modulus $.1^2 - 2
Mapping from: RngUPol: Q to Univariate Quotient Polynomial Algebra in $.1 over 
Rational Field
with modulus $.1^2 - 2
Finite field of size 2^2
Mapping from: GF(2^2) to FldFin: F

>> ideal<Z | 6 : Foo := 1>;
        ^
Runtime error: No parameters are possible

`);
});

test("homs of permutation groups print their images (Magma 2.18-5)", () => {
  assert.equal(session([
    "S := Sym(3); H := Sym(4); h := hom<S -> H | H!(1,2,3), H!(1,2)>; h;",
    "K := sub<H | (1,2,3)>; g := hom<K -> H | K.1^2>; g; e := hom<S -> S | S.1, S.2>; e;",
    "x := hom<S -> H | (1,2,3), (1,2)>;",
  ]), `Homomorphism of GrpPerm: S, Degree 3, Order 2 * 3 into GrpPerm: H, Degree 4, 
Order 2^3 * 3 induced by
    (1, 2, 3) |--> (1, 2, 3)
    (1, 2) |--> (1, 2)
Homomorphism of GrpPerm: K, Degree 4 into GrpPerm: H, Degree 4, Order 2^3 * 3 
induced by
    (1, 2, 3) |--> (1, 3, 2)
Endomorphism of GrpPerm: S, Degree 3, Order 2 * 3 induced by
    (1, 2, 3) |--> (1, 2, 3)
    (1, 2) |--> (1, 2)

>> x := hom<S -> H | (1,2,3), (1,2)>;
                     ^
Runtime error in elt< ... >: No permutation group context in which to create 
cycle

`);
});

// Magma 2.18-5 lets this quotient act on 3 points, ours acts on 6: what shows the points is refused.
test("a permutation group's quotient keeps orders, products and its map, and refuses to show its points", () => {
  assert.equal(session([
    "G := Sym(4); Q, f := quo<G | (1,2)(3,4), (1,3)(2,4)>; f;",
    "print #Q, Ngens(Q), Order(f(G.1)), f(G.1*G.2) eq f(G.1)*f(G.2), IsAbelian(Q), IsSolvable(Q), #DerivedSubgroup(Q), #sub<Q | Q.1>;",
  ]), "Mapping from: GrpPerm: G to GrpPerm: Q\n6 2 2 true false true 3 2\n");
  const shows = ["Q;", "Degree(Q);", "Q.1;", "[f(G.1)];", "Eltseq(Q.1);", "1^Q.1;", "Orbits(Q);", "Orbit(Q,1);", "IsTransitive(Q);", "Stabilizer(Q,1);",
    "Q eq Sym(6);", "Q.1 eq Sym(6).1;", "Q.1*Sym(6).1;", "Q!(1,2);", "sub<Q | Q.1>;", "Degree(DerivedSubgroup(Q));", "Sym(6)!Q.1;", "quo<G | G.1^2>;",
    "sub<Q | Q.1>.1*sub<Q | Q.2>.1;", "Q.1 in Sym(6);", "Q subset Sym(6);"];
  const out = session(["G := Sym(4); Q, f := quo<G | (1,2)(3,4), (1,3)(2,4)>;", ...shows]);
  assert.equal(out.match(/Runtime error/g)?.length, shows.length, out);
  assert.doesNotMatch(out, /TypeError|AttributeError|^\(|^true|^false/m);
});

// Elements of two subgroups meet in the symmetric group on the quotient's points: its order tells their number (Magma
// 2.18-5: 6 6 6 for the first three, on its 3 points; ours was 720 for them). The elements themselves are the same.
test("the symmetric group on a quotient's points is never shown, by a product's parent or a collection's universe", () => {
  const start = "G := Sym(4); Q := quo<G | (1,2)(3,4),(1,3)(2,4)>; H := sub<Q|Q.1>; K := sub<Q|Q.2>; L := sub<H|H.1>;";
  assert.equal(session([start, "print #Q, #Parent(H.1^2), Order(H.1*K.1), #sub<Q | H.1, K.1>, #{H.1, K.1, Q.1}, #Parent(L.1*H.1), H.1*K.1 in Q, H.1*K.1 eq Q.1*Q.2;"]),
    "6 2 3 6 2 2 true true\n");
  const shows = ["#Parent(H.1*K.1);", "#Universe([Q.1,H.1]);", "#Universe([H.1,K.1]);", "#Universe({K.1,H.1});", "Parent(H.1*K.1);", "Parent(H.1*K.1) eq Q;",
    "Parent(H.1*K.1).1;", "#Parent((H.1,K.1));", "#{x : x in Parent(H.1*K.1)};", "IsEven(Q);", "IsAbelian(Parent(H.1*K.1));", "Index(Parent(H.1*K.1), Q);",
    "[Q.1, Sym(6)!(1,2)];", "{Sym(6)!(1,2), Q.1};", "[Sym(3)!(1,2), Q.1];", "[Q.1] cat [Sym(6)!(1,2)];", "Index(Sym(6), Q);"];
  const out = session([start, ...shows]);
  assert.equal(out.match(/Runtime error/g)?.length, shows.length, out);
  assert.doesNotMatch(out, /TypeError|AttributeError|^\(|^true|^false|^[0-9]/m);
});

// The answers of Magma 2.18-5 to the review's points; a refusal of Sagebrush's own is said to be one.
const errors = (out: string) => out.replace(/\n(?=\S)(?!>>|Runtime|Argument)/g, " ").match(/(?:Runtime|User) error.*(?:\nArgument types.*)?/g) ?? [];

test("elt< > reads its entries once, and a sequence only where Magma does (Magma 2.18-5)", () => {
  assert.equal(session([
    "P<x> := PolynomialRing(Rationals()); elt<P | [1,2]>; elt<P | 1,2>; elt<P | [2,3,4]>; elt<P | x>; elt<P | 3>;",
    "A := AbelianGroup([4,6]); elt<A | 1,2>; F<w> := GF(9); elt<F | 1,2>; elt<F | [1,2]>; V := VectorSpace(GF(5),2); elt<V | 1,2>;",
    "elt<Sym(4) | 2,1,4,3>;",
  ]), "2*x + 1\n2*x + 1\n4*x^2 + 3*x + 2\nx\n3\nA.1 + 2*A.2\nw^3\nw^3\n(1 2)\n(1, 2)(3, 4)\n");
  assert.deepEqual(errors(session(["A := AbelianGroup([4,6]); V := VectorSpace(GF(5),2); P<x> := PolynomialRing(Rationals());",
    ...["elt<A | [1,2]>;", "elt<A | A.1>;", "elt<V | [1,2]>;", "elt<Sym(4) | [2,1,4,3]>;", "elt<Sym(4) | (1,2)>;", "elt<Sym(4) | 2,1,4,3,5>;", "elt<Integers() | [3]>;"]])), [
    ...Array(3).fill("Runtime error in elt< ... >: Rhs arity (1) should be 2"),
    ...Array(3).fill("Runtime error in elt< ... >: Not enough images given to constructor"), "Runtime error in elt< ... >: Bad arguments"]);
});

test("a quotient's elements and polynomials don't mix (Magma 2.18-5)", () => {
  const start = "P<x> := PolynomialRing(Rationals()); K<a> := quo<P | x^2-2>;";
  assert.equal(session([start, "a cmpeq x; K!x; K![1,2]; a+1; 1/a; a^-2; [a] cat [1]; Eltseq(a); Type(a); BaseRing(K); a in K; 2 in K;"]),
    "false\na\n2*a + 1\na + 1\n1/2*a\n1/2\n[\n    a,\n    1\n]\n[ 0, 1 ]\nRngUPolResElt\nRational Field\ntrue\ntrue\n");
  const e = "RngUPolResElt", p = "RngUPolElt[FldRat]", bad = (op: string, x: string, y: string) => `Runtime error in '${op}': Bad argument types\nArgument types given: ${x}, ${y}`;
  assert.deepEqual(errors(session([start, "a+x;", "a-x;", "x*a;", "a/x;", "a eq x;", "x eq a;", "a ne x;", "a div 2;", "a mod 2;", "x/a;", "[a,x];", "x in K;", "a in P;",
    "Abs(a);", "R<b> := quo<P | x^2-1>; 1/(b-1);"])), [
    bad("+", e, p), bad("-", e, p), bad("*", p, e), bad("/", e, p), bad("eq", e, p), bad("eq", p, e), bad("ne", e, p), bad("div", e, e), bad("mod", e, e),
    `Runtime error in '/': Arguments are not compatible\nArgument types given: ${p}, ${e}`, "Runtime error in [ ... ]: No valid universe containing all elements",
    "Runtime error in 'in': Bad argument types", "Runtime error in 'in': Bad argument types", `Runtime error in 'Abs': Bad argument types\nArgument types given: ${e}`,
    "Runtime error in '/': Argument is not invertible"]);
});

test("an abelian group keeps the name of the variable it was made for (Magma 2.18-5)", () => {
  assert.equal(session(["A := AbelianGroup([4,6]); B := A; A.1; H := sub<A | A.1, A.2>; A.1; H.1;",
    "procedure p(G) K := G; _ := K; end procedure; p(A); A.1;"]), "A.1\nA.1\nA.1\nA.1\n");
});

test("subgroups and quotients of cyclic groups have Magma's generators (Magma 2.18-5)", () => {
  assert.equal(session(["A := AbelianGroup([8]); H := sub<A | 6*A.1>; A!H.1; H!(6*A.1); H := sub<A | 4*A.1, 6*A.1>; A!H.1; Q,f := quo<A | 6*A.1>; f(3*A.1); #Q;"]),
    "2*A.1\n3*H.1\n2*A.1\nQ.1\n2\n");
});

test("other subgroups and quotients of abelian groups refuse to show generators and coordinates, and answer the rest", () => {
  const start = "A := AbelianGroup([4,6]); H := sub<A | A.1+A.2>; Q,f := quo<A | 2*A.1, 3*A.2>; J := sub<A | 2*A.1>;";
  assert.equal(session([start, "#H, #Q, A.1+A.2 in H, A.1 in H, 5*A.1+A.2 eq A.1+A.2; Order(H!(A.1+A.2)); A!(H!(A.1+A.2)); Order(f(A.1+A.2)); f(2*A.1) eq f(3*A.2);",
    "h := H!(A.1+A.2); h - A.2; h + J!(2*A.1); H subset A; J subset H; A!(H!(2*A.1+2*A.2));"]),
    "12 6 true false true\n12\nA.1 + A.2\n6\ntrue\nA.1\n3*A.1 + A.2\ntrue\ntrue\n2*A.1 + 2*A.2\n");
  const shows = ["H.1;", "H;", "H!(A.1+A.2);", "f(A.1);", "Q;", "Q.1;", "H![1];", "Eltseq(f(A.1));", "print [f(A.1)];", "Q<u> := quo<A | 2*A.1, 3*A.2>;"];
  const out = session([start, ...shows]);
  assert.equal(errors(out).length, shows.length, out);
  for (const e of errors(out)) assert.match(e.replace(/\s+/g, " "), /Magma chooses for this subgroup or quotient/);
});

test("Magma's errors for operations abelian groups and ideals don't have, and what ideals do (Magma 2.18-5)", () => {
  const start = "A := AbelianGroup([4,6]); Z := Integers(); I := ideal<Z | 6>; J := ideal<Z | 4>; P<x> := PolynomialRing(Rationals()); K := ideal<P | x^2>;";
  assert.equal(session([start, "H := sub<A | 2*A.1>; H!(2*A.1) + A.1; Generator(I+J), Generator(I*J), Generator(I meet J), I subset J, ideal<Z | 12> subset J, Norm(I), IsPrime(I);",
    "ideal<Z | ideal<Z | 1>, 2>; K cmpeq ideal<P | x^2>; K cmpeq K; Ngens(A), IsAbelian(A); Eltseq(A.1); V := VectorSpace(GF(5),3); g := hom<V->V | V.1,V.2,V.3>; g([1,2,3]);"]),
    "3*A.1\n2 24 12 false true 6 false\nInteger Ring\nMapping from: RngInt: Z to RngInt: Z\nfalse\ntrue\n2 true\n[ 1, 0 ]\n(1 2 3)\n");
  const given = (op: string, ...t: string[]) => `Runtime error in '${op}': Bad argument types\nArgument types given: ${t.join(", ")}`;
  assert.deepEqual(errors(session([start, "A.1^2;", "A.1/2;", "A.1 div 2;", "Max(A.1,A.2);", "Max([A.1,A.2]);", "Sort([A.2,A.1]);", "IsZero(I);", "I.1;", "{K};", "[K] eq [K];", "Denominator(A);",
    "Pi(A.1);"])), [
    given("^", "GrpAbElt", "RngIntElt"), given("/", "GrpAbElt", "RngIntElt"), given("div", "GrpAbElt", "RngIntElt"), given("Max", "GrpAbElt", "GrpAbElt"),
    "Runtime error in 'Max': Universe has no comparison algorithm", "Runtime error in 'Sort': No comparison algorithm for sequence elts",
    given("IsZero", "RngInt"), given(".", "RngInt", "RngIntElt"), "Runtime error in { ... }: Invalid set universe (no hashing algorithm)",
    "Runtime error in 'eq': No equality algorithm for sequence elements", given("Denominator", "GrpAb"), given("Pi", "GrpAbElt")]);
});

test("collections of quotients' and subgroups' elements meet in one structure (Magma 2.18-5)", () => {
  assert.equal(session(["P<x> := PolynomialRing(Rationals()); K<a> := quo<P | x^2-2>; #({a} join {1}), {a,1} meet {1}, {a,1} diff {1}, {a,1} sdiff {1};",
    "print {1} subset {a,1}, {a} subset {1,2}, [a] eq [1], [K!1] eq [1], a notin {1}, a in {1,2}, K!2 in [1..3]; [2] cat [a];",
    "A := AbelianGroup([4,6]); H := sub<A | 2*A.1>; print {H.1} join {A.1} eq {A.1,2*A.1}, {H.1} meet {2*A.1}, [H.1] cat [A.1], [H.1] eq [2*A.1];"])
    .replace(/\s+/g, " "), "2 { 1 } { a } { a } true false false true true false true [ 2, a ] true { 2*A.1 } [ 2*A.1, A.1 ] true ");
});

test("the symmetric group on a quotient's points is refused by every intrinsic that takes a group (Magma 2.18-5)", () => {
  const set = "G := Sym(4); Q,f := quo<G | (1,2)(3,4),(1,3)(2,4)>; H := sub<Q|Q.1>; K := sub<Q|Q.2>; S := Parent(H.1*K.1); U := Universe([Q.1,H.1]); T := Sym(3);";
  const refused = /the points on which Magma lets a quotient of a permutation group act/g;
  // (Magma's answers: true, 6, 1 and so on, for a group of three points; the internal ones are six)
  const one = ["Order", "#", "Degree", "IsAbelian", "IsSolvable", "IsTransitive", "Orbits", "Ngens", "Generators", "DerivedSubgroup", "IsEven", "Random", "Sprint", "Set",
    "Factorization", "IsPrime"];
  const calls = one.map(n => n === "#" ? "print #S;" : `print ${n}(S);`).concat(
    ["S,T", "T,S", "U,T", "S,S", "Codomain(m),T", "Domain(n),T", "Universe({k} join {h}),T", "Universe([k] cat [h]),T"].map(a => `print IsIsomorphic(${a});`),
    ["Index(S,H)", "Orbit(S,1)", "Stabilizer(S,1)", "#{S,T}", "#{T,S}", "#{S}", "S eq T", "T eq S", "S subset T", "T subset S", "T.1 in S", "k in T", "[k] cat [T.1]", "{k} join {T.1}",
      "S meet T", "S*T", "S^T", "S.1", "S![1,2,3]", "quo<S|h>"].map(c => `print ${c};`));
  const out = session([set, "h := H.1; k := H.1*K.1; m := hom<Q -> S | x :-> x>; n := hom<S -> S | x :-> x>;", ...calls]).replace(/\s+/g, " ");
  assert.equal(out.match(refused)?.length, calls.length, out);
  assert.equal(out.replace(/In file.*?refused/g, "").match(/\b720\b|\bfalse\b|\btrue\b/), null, out);
  // what tells only the kind of thing it is, its elements' own values, and the subgroups made in it
  assert.equal(session([set, "print Type(S), ISA(Type(S), GrpPerm), H.1 in S, Parent(H.1*K.1) eq S, S!1 eq H.1^2, #sub<S | H.1, K.1>, #sub<S | H.1>, Order(H.1*K.1);"]),
    "GrpPerm true true true true 6 2 3\n");
});

test("&+ and &* of quotients' and abelian groups' elements (Magma 2.18-5)", () => {
  assert.equal(session(["P<x> := PolynomialRing(Rationals()); K<a> := quo<P | x^2-2>; A := AbelianGroup([4,6]); C<c> := AbelianGroup([12]); H := sub<C|2*c>;",
    "print &+[a,1], &+[a,a], &+{a,2}, &+[K|1,2], &*[a,a], &*[K|2,3], &+[A.1,A.2], &*[A.1,A.2], &+[H.1,c], &+[A.1];"]).replace(/\s+/g, " "),
    "a + 1 2*a a + 2 3 2 6 A.1 + A.2 A.1 + A.2 3*c A.1 ");
});

test("sets and sequences over two quotients or groups with no common structure are Magma's errors (Magma 2.18-5)", () => {
  const set = "P<x> := PolynomialRing(Rationals()); K<a> := quo<P | x^2-2>; R<b> := quo<P | x^2-3>; A := AbelianGroup([4,6]); B := AbelianGroup([4,6]); C<c> := AbelianGroup([12]); Q,f := quo<C|4*c>;";
  const pairs = [["a", "x"], ["a", "b"], ["A.1", "B.1"], ["Q.1", "c"], ["A.1", "1"], ["1", "A.1"], ["a", '"s"'], ["A.1", "a"]];
  const seq = ["cat", "eq", "ne"], sets = ["join", "meet", "diff", "sdiff", "eq", "ne", "subset", "notsubset"], others = ["join", "meet", "eq"];
  const lines: string[] = [], want: string[] = [];
  for (const [u, v] of pairs) {
    for (const o of seq) { lines.push(`[${u}] ${o} [${v}];`); want.push(`Runtime error in '${o}': Incompatible sequences`); }
    for (const o of sets) {
      lines.push(`{${u}} ${o} {${v}};`);
      want.push(`Runtime error in '${o}': ${sets.indexOf(o) < 4 ? "No valid universe containing all elements" : "Arguments 1 and 2 have incompatible universal sets"}`);
    }
    for (const o of others) { lines.push(`{*${u}*} ${o} {*${v}*};`); want.push(`Runtime error in '${o}': Arguments 1 and 2 have incompatible universes`); }
  }
  for (const e of ["[A.1] cat [K|]", "[K|] cat [A.1]", "[a] cat [R|]"]) { lines.push(e + ";"); want.push("Runtime error in 'cat': Incompatible sequences"); }
  const out = session([set, ...lines]).split("\n").filter(l => /^Runtime error/.test(l) || /^[a-z]/.test(l)).join(" ").replace(/\s+/g, " ").trim();
  assert.equal(out, want.join(" "));
  assert.equal(session([set, "H := sub<C|2*c>; J := sub<C|3*c>; s := [H|] cat [J.1]; print s[1] in Universe(s), Universe(s) eq C, {H|} join {J.1}, [a] cat [Integers()|], [1] cat [a], {a} cmpeq {x}, {a} cmpeq {b}, a in [x], a in {1,2};"])
    .replace(/\s+/g, " "), "true true { 3*c } [ a ] [ 1, a ] false false true false ");
});

test("a quotient's element in a ring of polynomials or numbers (Magma 2.18-5)", () => {
  const out = session(["P<x> := PolynomialRing(Rationals()); K<a> := quo<P | x^2-2>; R<b> := quo<P | x^2-3>; A := AbelianGroup([4]);",
    "print P!a, P!(a+1), P!(K!3), P!b, Rationals()!(K!(1/2)), Integers()!(K!3), GF(5)!(K!3);", "Integers()!a;", "Integers()!(K!(1/2));", "P!A.1;"]).replace(/\s+/g, " ");
  assert.ok(out.startsWith("x x + 1 3 x 1/2 3 3 "), out);
  assert.equal(out.match(/Runtime error in '!'/g)?.length, 3, out);
  assert.doesNotMatch(out, /TypeError/);
});
