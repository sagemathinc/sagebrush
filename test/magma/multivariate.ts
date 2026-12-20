import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function session(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("multivariate polynomial rings, one Magma 2.18-5 session including reduced lex basis and ordered factors", () => {
  const out = session(`P<x,y> := PolynomialRing(Rationals(), 2);
f := x^2*y + 3*x*y^2 - 1; f;
Degree(f); TotalDegree(f);
Terms(f); Coefficients(f); Monomials(f);
f*(x - y);
Evaluate(f, [1, 2]);
I := ideal<P | x^2 - y, x*y - 1>;
GroebnerBasis(I);
LeadingTerm(f);
Q<a,b,c> := PolynomialRing(GF(5), 3); (a+b+c)^5;
Factorization(x^2 - y^2);
Derivative(f, x);
Rank(P);
`);
  assert.equal(out, `x^2*y + 3*x*y^2 - 1
3
3
[
    x^2*y,
    3*x*y^2,
    -1
]
[ 1, 3, -1 ]
[
    x^2*y,
    x*y^2,
    1
]
x^3*y + 2*x^2*y^2 - 3*x*y^3 - x + y
13
[
    x - y^2,
    y^3 - 1
]
x^2*y
a^5 + b^5 + c^5
[
    <x - y, 1>,
    <x + y, 1>
]
2*x*y + 3*y^2
2
`);
});

test("lex order differs from total degree over Z and GF(p), and the coefficients stay in their base", () => {
  const out = session(`S<u,v> := PolynomialRing(Integers(), 2);
g := -2*u + v^5 - 1; g; LeadingTerm(g); Degree(g); TotalDegree(g);
Derivative(g,v); Evaluate(g,[2,3]); Coefficients(g);
T<a,b> := PolynomialRing(GF(5), 2);
h := -a+b^4+6; h; Coefficients(h); Evaluate(h,[1,2]); Derivative(h,b);
GroebnerBasis(ideal<T | a^2-b, a*b-1>);
Parent(g) eq S; Universe(Terms(h)) eq T; Universe(Coefficients(h)) eq GF(5);
P<x,y> := PolynomialRing(Rationals(), 2);
k := x/2-3/5*y; k; Evaluate(k,[1/2,2]); Coefficients(k);
P.1 eq x; Terms(x-x); Coefficients(P!0); Monomials(y-y);
P<a, b, c> := PolynomialRing(Rationals(), 3);
Rank(P); a+b^2+c^3; Derivative(a*b*c, b);
U<t> := PolynomialRing(Rationals()); Coefficients(t^2+1);
`);
  assert.equal(out, `-2*u + v^5 - 1
-2*u
5
5
5*v^4
238
[ -2, 1, -1 ]
4*a + b^4 + 1
[ 4, 1, 1 ]
1
4*b^3
[
    a + 4*b^2,
    b^3 + 4
]
true
true
true
1/2*x - 3/5*y
-19/20
[ 1/2, -3/5 ]
true
[]
[]
[]
3
a + b^2 + c^3
a*c
[ 1, 0, 1 ]
`);
});

test("multivariate rings refuse unmodelled forms and guard rank, degree and term growth before expansion", () => {
  const out = session(`P<x,y> := PolynomialRing(Rationals(), 2);
A := PolynomialRing(Rationals(), [1,2]);
B := PolynomialRing(GF(4), 2);
D := PolynomialRing(Integers(), [1,2], "glex");
V<r,s> := PolynomialRing(Integers(), 2);
x+r;
GroebnerBasis(ideal<V | 2*r, 3*s>);
Derivative(x, 2*y);
Evaluate(x, [1]);
Factorization(x*y);
C := PolynomialRing(Integers(), 10^10);
x^(10^8);
(x+y+1)^100000;
Rank(P);
`).replace(/\s+/g, " ");
  assert.equal(out.match(/not supported yet/g)?.length, 8, out);
  assert.equal(out.match(/A multivariate polynomial computation needs/g)?.length, 3, out);
  assert.match(out, / 2 $/);
});
