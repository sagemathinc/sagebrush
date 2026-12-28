import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function session(input: string, options: string[] = []) {
  const r = spawnSync(process.execPath, [...options, CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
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
  assert.equal(out.match(/not supported yet/g)?.length, 7, out);
  assert.equal(out.match(/A multivariate polynomial computation needs/g)?.length, 3, out);
  assert.match(out, / 2 $/);
  // (Evaluate(x, [1]) in two variables: Magma's own error)
  assert.match(out, /Argument 2 must have length 2/);
});

test("multivariate membership and equality use the same constants inside collections", () => {
  const out = session(`P<x,y> := PolynomialRing(GF(5),2);
x in P; 6 in P; 6 in [P!1]; x in Terms(x-x);
[<x,P!1>] eq [<x,6>]; [P!1] eq [6]; <P!1> eq <6>;
[<x,P!1>] eq [<y,6>];
f := map<P -> P | t :-> t^2>; Parent(f(6)) eq P;
`);
  assert.equal(out, "true\ntrue\ntrue\nfalse\ntrue\ntrue\ntrue\nfalse\ntrue\n");
});

test("writes to an empty polynomial sequence reduce constants in its coefficient field", () => {
  const out = session(`P<x,y> := PolynomialRing(GF(5),2);
T := Terms(x-x); Append(~T,6); Insert(~T,1,7); Include(~T,8);
[Type(t) eq RngMPolElt : t in T]; T[2]+1; &+T;
Universe([x] cat [y]) eq P;
`);
  assert.equal(out, "[ true, true, true ]\n2\n1\ntrue\n");
});

test("Magma 2.18-5 multivariate sequences, ideals, extrema and generator names on stdin", () => {
  const out = session(`P<x,y>:=PolynomialRing(GF(5),2); Q<a,b>:=PolynomialRing(Rationals(),2);
T:=[P|]; Append(~T,6); T[1]+1;
T:=[P|] cat [6]; Type(T[1]);
T:=[x] cat [a];
T:=[Rationals()|a];
x in P; 6 in [P!1];
[<P!1>] eq [<6>];
I:=ideal<Q|a,b>; J:=ideal<Q|a,b>; [I] eq [J]; I in [J];
Q!1 in Rationals();
Sort([a,b]); Min([a,b]); Max([a,b]);
a in "a";
AssignNames(~Q,["","z"]); a; a^2*b;
AssignNames(~Q,["w","w"]); a-b;
`);
  assert.equal(out, `2
RngMPolElt

>> T:=[x] cat [a];
          ^
Runtime error in 'cat': Incompatible sequences


>> T:=[Rationals()|a];
      ^
Runtime error in [ ... ]: Coerce failed for sequence element

true
true
true
true
true
true
[
    b,
    a
]
b
2
a
1

>> a in "a";
     ^
Runtime error in 'in': Bad argument types
Argument types given: RngMPolElt, MonStgElt


^2*z
w - w
`);
});

test("multivariate concatenation preserves order and reduces constants on either side", () => {
  const out = session(`P<x,y> := PolynomialRing(GF(5),2);
T := [P|] cat [6]; T[1]+1; Universe(T) eq P;
[6..7] cat [x]; [x] cat [7,6];
`);
  assert.equal(out, "2\ntrue\n[\n    1,\n    2,\n    x\n]\n[\n    x,\n    2,\n    1\n]\n");
});

test("unsupported multivariate comparisons and coercions still refuse in collections", () => {
  const out = session(`P<x,y> := PolynomialRing(GF(5),2);
Q<a,b> := PolynomialRing(Rationals(),2);
T := [Integers()|x];
I := ideal<Q|a,b>; J := ideal<Q|a+b,b>;
[I] eq [J]; I in [J];
Sort([a+b,a]);
P!1 in Rationals();
T := [P|] cat [1..10^15];
`).replace(/\s+/g, " ");
  assert.match(out, /multivariate values in this universe are not supported yet/);
  assert.equal(out.match(/comparison of these polynomial rings or ideals is not supported yet/g)?.length, 2, out);
  assert.match(out, /ordering multivariate values is not supported yet/);
  assert.match(out, /Runtime error in 'in': Bad argument types/);
  assert.match(out, /A multivariate polynomial computation needs/);
  assert.doesNotMatch(out, /TypeError|_MM/);
});

test("Magma 2.18-5 nested polynomial rows and the universe fixed by the first write", () => {
  const out = session(`Q<a,b>:=PolynomialRing(GF(5),2);
T:=[[a],[6]]; T[2][1]+1; T[2]:=[6]; T[2][1]+1;
T:=[]; T[1]:=a; Append(~T,6); T;
T:=[]; T[1]:=a; T cat [6];
`);
  assert.equal(out, `2
2
[
    a,
    1
]
[
    a,
    1
]
`);
});

test("Magma 2.18-5 nested rows share the polynomial ring even with a coefficient-field row", () => {
  const out = session(`K:=GF(5); Q<a,b>:=PolynomialRing(K,2);
T:=[[a],[6],[K!2]]; T[2][1]+1; T[2]:=[6]; T[2][1]+1;
T:=[[K|],[6..7],[a]]; T[1]:=[6]; T[1][1]+1; T[2][1]+1;
T:=[[[6],[K!2]],[[a]]]; T[1][1][1]+1; Type(T[1][2][1]);
T:=[[K!2],[6]]; T[2][1]+1; Type(T[2][1]);
`);
  assert.equal(out, "2\n2\n2\n2\n2\nRngMPolElt\n2\nFldFinElt\n");
});

test("two and three polynomial, integer and coefficient rows in every order have the same parent", () => {
  const cases: string[] = [];
  for (const [ring, variable, coefficient] of [["Q", "a", "K!2"], ["P", "x", "1/2"]]) {
    const rows = [variable, "6", coefficient];
    for (const first of rows) for (const second of rows) {
      if (first === second) continue;
      const third = rows.find(r => r !== first && r !== second);
      if (third !== variable) cases.push(`T:=[[${first}],[${second}]]; forall{r: r in T | Parent(r[1]) eq ${ring}};`);
      cases.push(`T:=[[${first}],[${second}],[${third}]]; forall{r: r in T | Parent(r[1]) eq ${ring}};`);
    }
  }
  const out = session(`K:=GF(5); Q<a,b>:=PolynomialRing(K,2); P<x,y>:=PolynomialRing(Rationals(),2);
${cases.join("\n")}
`);
  assert.equal(out, "true\n".repeat(20));
});

test("a mixed rational and finite-field row cannot silently discard the polynomial parent", () => {
  const out = session(`K:=GF(5); Q<a,b>:=PolynomialRing(K,2);
T:=[[a],[6],[1/2,K!2]];
T:=[[K!2,1/2],[6],[a]];
T:=[[K|1/2],[6],[a]]; Type(T[1][1]); T[2][1]+1;
`).replace(/\s+/g, " ");
  assert.equal(out.match(/Runtime error in \[ ... \]: No valid universe containing all elements/g)?.length, 2, out);
  assert.match(out, /RngMPolElt 2 $/);
});

test("Magma 2.18-5 multivariate ring display, sequence operations and distinct lex leaders", () => {
  const out = session(`P<x,y>:=PolynomialRing(Rationals(),2);
Append([x],y); Insert([x],1,y); Include([x],y);
P; Sprint(P);
Sort([x,2*y]); Min([x+y,y]); Max([x,y+1]);
`);
  assert.equal(out, `[
    x,
    y
]
[
    y,
    x
]
[
    x,
    y
]
Polynomial ring of rank 2 over Rational Field
Order: Lexicographical
Variables: x, y
Polynomial ring of rank 2 over Rational Field
Order: Lexicographical
Variables: x, y
[
    2*y,
    x
]
y
2
x
1
`);
});

test("Magma 2.18-5 polynomial constants, directional membership and factor pairs", () => {
  const out = session(`P<x,y>:=PolynomialRing(Rationals(),2); Q<a,b>:=PolynomialRing(GF(5),2);
[Rationals()|t:t in [P!1,P!2]];
Q!1 in [6]; 6 in [Q!1];
F:=Factorization(x^2-y^2); F cat [<x+y,1>];
`);
  assert.equal(out, `[ 1, 2 ]
false
true
[
    <x - y, 1>,
    <x + y, 1>,
    <x + y, 1>
]
`);
});

test("polynomial tuple coordinates lift constants independently, including after Remove", () => {
  const out = session(`K:=GF(5); Q<a,b>:=PolynomialRing(K,2);
A:=[<1,6>]; B:=[<1/2,a>]; T:=A cat B;
print Parent(T[1][1]) eq Rationals(), Parent(T[1][2]) eq Q, T[1][2]+1;
U:=[<K!2,a,1>] cat [<1,K!2,1/2>];
print Parent(U[2][1]) eq K, Parent(U[2][2]) eq Q, Parent(U[1][3]) eq Rationals();
Remove(~B,1); T:=B cat A; print Parent(T[1][2]) eq Q, T[1][2]+1;
V:=[<1,6>,<1/2,a>]; print Parent(V[1][2]) eq Q, V[1][2]+1;
`);
  assert.equal(out, "true true 2\ntrue true true\ntrue 2\ntrue 2\n");
});

test("tuple concatenation admits polynomial constants before expansion", () => {
  const out = session(`R:=PolynomialRing(Rationals(),6000);
S:=[<0,R.1>]; S cat:= [<i,1>: i in [1..800]]; #S; "after";
`, ["--max-old-space-size=128"]);
  assert.match(out, /A multivariate polynomial computation needs/);
  assert.match(out, /\n1\nafter\n$/);
});

test("multivariate generator sequences fit a 128 MiB heap", () => {
  const out = session(`R:=PolynomialRing(Rationals(),6000); S:=[R.i : i in [1..6000]]; #S; "after";
S[6000] eq R.6000; S[1] eq R.6000;
`, ["--max-old-space-size=128"]);
  assert.equal(out, "6000\nafter\ntrue\nfalse\n");
});

test("multivariate doubling refuses before copying and leaves the session alive", () => {
  // Magma 2.18-5 prints 8388608 and after. Here the last successful power of two survives.
  const out = session(`Q<a,b>:=PolynomialRing(GF(5),2);
S:=[a]; for i in [1..23] do S cat:= S; end for; #S; "after";
`, ["--max-old-space-size=128"]);
  assert.match(out, /A multivariate polynomial computation needs/);
  const n = Number(out.match(/\n(\d+)\nafter\n$/)?.[1]);
  assert.ok(n > 1 && n < 8388608 && Number.isInteger(Math.log2(n)), out);
});

test("Magma 2.18-5 rank 1, unnamed generators and the type of an ideal", () => {
  assert.equal(session(`P<x> := PolynomialRing(Rationals(), 1); P; Type(x); Coefficients(x^2+3); Factorization(x^2-1);
P1 := PolynomialRing(GF(5), 1); P1.1 + 1;
Q := PolynomialRing(Rationals(), 2);
Q.2^2 - Q.1; [Q.1];
I := ideal<Q | Q.1^2-Q.2>; Type(I); GroebnerBasis(I); Type(I) eq RngMPol;
Type(PolynomialRing(Rationals()));
`), `Polynomial ring of rank 1 over Rational Field
Order: Lexicographical
Variables: x
RngMPolElt
[ 1, 3 ]
[
    <x - 1, 1>,
    <x + 1, 1>
]
$.1 + 1
-$.1 + $.2^2
[
    $.1
]
RngMPol
[
    $.1^2 - $.2
]
true
RngUPol
`);
});

test("a polynomial ring over a number field: one variable without a rank, and refused with one", () => {
  const out = session(`Q<x> := PolynomialRing(Rationals()); K<a> := NumberField(x^2-2);
R<y> := PolynomialRing(K); R;
E<z> := ext<K | >; E eq R; E;
S := PolynomialRing(K, 1);
S := PolynomialRing(K, 2);
`);
  assert.match(out, /^Univariate Polynomial Ring in y over K\ntrue\nUnivariate Polynomial Ring in z over K\n/);
  assert.equal(out.match(/a multivariate polynomial ring over this base\s+is not supported yet/g)?.length, 2);
});

test("a constant polynomial in several variables is in Integers() or Rationals() by its value, as in Magma", () => {
  // (Magma 2.18-5's answers)
  const out = session(`P<x,y> := PolynomialRing(Rationals(),2); Z<u,v> := PolynomialRing(Integers(),2); F<a,b> := PolynomialRing(GF(5),2);
P!3 in Integers(), P!3 in Rationals(), P!(1/2) in Integers(), P!(1/2) in Rationals(), P!0 in Integers(), P!0 in Rationals();
Z!3 in Integers(), Z!0 in Integers(), x in Integers(), x in Rationals(), u in Integers(), F!3 in Integers(), a in Integers(), F!0 in Integers();
P!3 notin Integers(), x notin Rationals();
Z!3 in Rationals();
`);
  assert.match(out, /true true false true true true\s+true true false false false true false true\s+false true\s/);
  assert.match(out, /Runtime error in 'in': Bad argument types/);
});
