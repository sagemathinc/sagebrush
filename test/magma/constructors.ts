import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

function session(lines: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], {
    input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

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
    "print H.1 in A, 2*A.1 in H, A.1 in H, j(H!(2*A.1)) eq 2*A.1, g(H.1) eq 0;",
    "C,k := quo<A|A.1+A.2>; print #C, k(A.1+A.2) eq C!0;",
    "V := VectorSpace(GF(5),3); u := V.2+2*V.3; W,i := sub<V|u,2*u>; Q,h := quo<V|W>;",
    "print Dimension(W), i(W.1) eq u, h(u) eq Zero(Q), h(V.1+V.3) eq h(V.1)+h(V.3);",
    "print Dimension(quo<V|V>), Dimension(quo<V|sub<V|>>);",
  ]), "true true 6\n5 true 2\ntrue true\n2 12 true 6\ntrue true false true true\n2 true\n1 true true true\n0 3\n");
});

test("generator images, field embeddings and nonsymmetric element coordinates", () => {
  assert.equal(session([
    "S := Sym(3); p := hom<S->S|(1,3,2),(1,2)>; print p(S.1*S.2) eq p(S.1)*p(S.2), elt<S|2,3,1> eq S.1;",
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

test("IsZero rejects GrpAbElt while equality with zero remains defined", () => {
  assert.equal(session([
    abelian,
    "print IsZero(Zero(A)), IsZero(8*A.1), IsZero(A.1);",
    "Type(A.1) eq GrpAbElt;",
    "print Zero(A) eq 0, A.1 eq 0;",
  ]), "\n>> print IsZero(Zero(A)), IsZero(8*A.1), IsZero(A.1);\n               ^\n" +
    "Runtime error in 'IsZero': Bad argument types\nArgument types given: GrpAbElt\n\ntrue\ntrue false\n");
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
