import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, assert, CLI, WALL } from "./_shared";

function run(input: string, args = ["--magma"], timeout = 60000) {
  const r = spawnSync(process.execPath, [CLI, ...args], { input, encoding: "utf8", timeout: WALL(timeout) });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  return r.stdout;
}

test("series and complex fields in one Magma 2.18-5 session, including the Precision error", () => {
  assert.equal(run(`P<q> := PowerSeriesRing(Rationals()); P;
f := 1 + q + O(q^5); f; f^2; 1/f; Precision(f);
g := Exp(q + O(q^6)); g;
L<t> := LaurentSeriesRing(Rationals()); L; h := t^-2 + 1 + O(t^3); h; h*t^2; Valuation(h);
P2<x> := PowerSeriesRing(GF(5), 8); x^10; (1 - x)^-1;
C<i> := ComplexField(10); C; z := 1 + 2*i; z; z^2; Abs(z); Real(z), Imaginary(z);
ComplexField();
R := RealField(15); Pi(R);
SetDefaultRealField(RealField(20)); Pi(RealField());
Coefficient(f, 2);
`), `Power series ring in q over Rational Field
1 + q + O(q^5)
1 + 2*q + q^2 + O(q^5)
1 - q + q^2 - q^3 + q^4 + O(q^5)

>> f := 1 + q + O(q^5); f; f^2; 1/f; Precision(f);
                                              ^
Runtime error in 'Precision': Bad argument types
Argument types given: RngSerPowElt[FldRat]

1 + q + 1/2*q^2 + 1/6*q^3 + 1/24*q^4 + 1/120*q^5 + O(q^6)
Laurent series field in t over Rational Field
t^-2 + 1 + O(t^3)
1 + t^2 + O(t^5)
-2
O(x^8)
1 + x + x^2 + x^3 + x^4 + x^5 + x^6 + x^7 + O(x^8)
Complex field of precision 10
1.000000000 + 2.000000000*i
-3.000000000 + 4.000000000*i
2.236067978
1.000000000 2.000000000
Complex field of precision 30
3.14159265358979
3.1415926535897932385
0
`);
});

test("series coefficients and complex components agree with Sage 10.10 across bases and precisions", () => {
  // Check values independently of any further display conventions.
  assert.equal(run(`P<q> := PowerSeriesRing(Rationals()); a := (2+q+O(q^7))^-1;
assert Coefficient(a,4) eq 1/32 and Coefficient(a,1) eq -1/4;
assert Valuation(q^4 + O(q^7)) eq 4 and Coefficient(Exp(q+q^2+O(q^7)),5) eq 27/40;
Z<u> := PowerSeriesRing(Integers(), 9); d := (1-u-u^2)^-1;
assert Coefficient(d,8) eq 34 and Valuation(u^4*d) eq 4 and Coefficient((1+u)^6,3) eq 20;
F<v> := PowerSeriesRing(GF(7), 5);
assert Coefficient((1+2*v)^-1,3) eq 6 and Coefficient(Exp(v),4) eq 5;
L<t> := LaurentSeriesRing(Rationals()); h := 3*t^-4 + t^-1 + O(t^2);
assert Valuation(h) eq -4 and Valuation(h*t^7) eq 3;
assert Coefficient(h^2,-5) eq 6 and Coefficient(h^-1,4) eq 1/3;
C<i> := ComplexField(17); z := 3 + 4*i;
assert Abs(z) eq 5 and Real(z^3) eq -117 and Imaginary(z^3) eq 44;
assert Real((z+1)/(1+i)) eq 4 and Imaginary((z+1)/(1+i)) eq 0;
assert Abs(Real(1/z)-3/25) lt 1/10^16 and Abs(Imaginary(1/z)+4/25) lt 1/10^16;
D<j> := ComplexField(40); w := (2-j)^-1;
assert Abs(Real(w)-2/5) lt 1/10^39 and Abs(Imaginary(w)-1/5) lt 1/10^39;
"done";
`), "done\n");
});

test("a real field default survives another input and stays in its Magma namespace", () => {
  const code = `import _magma as m
a, b = {}, {}
m._session(a)
m.SetDefaultRealField(m.RealField(20))
c = m.ComplexField()
series = m.LaurentSeriesRing(m.Rationals())
m._session(b)
assert m.LaurentSeriesRing(m.Rationals()) is not series
assert m.ComplexField(20) is not c and m.ComplexField().prec == 30
print(m.RealField().prec)
m.SetDefaultRealField(m.RealField(12))
m._session(a)
assert m.ComplexField() is c and m.LaurentSeriesRing(m.Rationals()) is series
print(m.RealField().prec, m.RealField(15).prec)
m._session(b)
print(m.RealField().prec)`;
  assert.equal(run("", ["-c", code]), "30\n20 15\n12\n");
});

test("series and complex arithmetic refuse ambiguous cases and oversized work before allocation", () => {
  const out = run(`P<q> := PowerSeriesRing(Rationals()); L<t> := LaurentSeriesRing(Rationals());
PowerSeriesRing(Integers(), 10^10);
F<x> := PowerSeriesRing(GF(5),100000);
a := 1/(1-x); a*a;
(1+q)^(10^10);
Exp(q + O(q^(10^10)));
t^(-10^10)+1;
Exp(1+q+O(q^4));
(1+q)^-1;
ComplexField(10^10);
C<i> := ComplexField(10); (2+i)^(10^10);
"continued";
`).replace(/\s+/g, " ");
  assert.equal(out.split("Not enough memory").length - 1, 5, out);
  assert.equal(out.split("not supported yet").length - 1, 2, out);
  assert.match(out, /Runtime error in 'Exp': The first exponent of the series must be positive 1 - q \+ q\^2 - .* - q\^19 \+ O\(q\^20\)/);
  assert.match(out, / continued $/);
});

test("inverting and multiplying series in one division share the finite field work allowance", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "series-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "limits.json");
  writeFileSync(file, JSON.stringify({ "ff.work": 100000 }));
  // The inverse costs 2*223*2, the product 2*223^2. Only their sum exceeds 100000.
  const out = run(`F<v> := PowerSeriesRing(GF(7),223);
a := (1-v)^-1;
assert Coefficient(a*a,1) eq 2;
a/(1-v);
"continued";
`, ["--magma", "--limits", file]).replace(/\s+/g, " ").trim();
  assert.match(out, /^>> a\/\(1-v\); .*configured field work is not supported yet continued$/);
});

test("series and complex sequences keep their coefficient arithmetic and parent on writes", () => {
  // Scalar images and membership checked with Sage 10.10.
  assert.equal(run(`F<x> := PowerSeriesRing(GF(5),5); P<q> := PowerSeriesRing(Rationals());
L<t> := LaurentSeriesRing(Rationals()); C<i> := ComplexField(10);
S := [F | 5,10]; IsZero(S[1]), IsZero(S[2]), IsZero(&+S);
A := [5,x]; IsZero(A[1]), Universe(A) eq F;
S[1] := 6; Append(~S,15); Coefficient(S[1],0), IsZero(S[3]);
B := [P | 1]; D := [L | 1]; E := [C | 1];
Parent(B[1]) eq P, Parent(D[1]) eq L, Parent(E[1]) eq C;
Real(E[1]) eq 1, Imaginary(E[1]) eq 0;
q in P, t in L, i in C, x in [x], [i] eq [i], [x] eq [x+1];
`), "true true true\ntrue true\n1 true\ntrue true true\ntrue true\ntrue true true true true false\n");
});

test("cat keeps a shared series or complex parent and refuses different parents even on typed empties", () => {
  // Parent and coefficient values checked with Sage 10.10.
  // (complex numbers of two precisions meet at the lower one: Magma 2.18-5)
  const mixed = ["[F | ] cat [1];", "[1] cat [L | ];"];
  const out = run(`F<x> := PowerSeriesRing(GF(5),5); L<t> := LaurentSeriesRing(Rationals()); C<i> := ComplexField(10);
A := [F | 5] cat [x]; B := [t^-1] cat [L | 1]; D := [C | 1] cat [i];
Universe(A) eq F, IsZero(A[1]), Coefficient(A[2],1);
Universe(B) eq L, Valuation(B[1]), B[2] eq 1;
Universe(D) eq C, Real(D[1]) eq 1, Imaginary(D[2]) eq 1;
[i] cat [ComplexField(20) | 1];
${mixed.join("\n")}
`);
  assert.equal(out, "true true 1\ntrue -1 true\ntrue true true\n[ 1.000000000*i, 1.000000000 ]\n" + mixed.map((line) =>
    `\n>> ${line}\n${" ".repeat(3 + line.indexOf("cat"))}^\nRuntime error in 'cat': concatenating these series or complex sequences is not \nsupported yet\n\n`).join(""));
});

test("Magma 2.18-5 compares series at their own precision and values Laurent O terms", () => {
  assert.equal(run(`P<q> := PowerSeriesRing(Rationals()); L<t> := LaurentSeriesRing(Rationals());
q eq q+O(q^2), IsZero(O(q^3));
1 eq O(q^0), 0 eq O(q^0);
assert q+O(q^4) eq q+O(q^4) and q+O(q^3) ne q+O(q^4);
assert IsZero(q-q) and not (q in [q+O(q^3)]);
Valuation(O(t^3));
Exp(O(q^4));
<q,1+q,t^-1>;
F<x> := PowerSeriesRing(GF(5),5);
S := [F | 5,10]; IsZero(S[1]), IsZero(S[2]), &+S;
`), `false false
false false
3
1 + O(q^4)
<q, 1 + q, t^-1>
true true O(x^5)
`);
});

test("Magma 2.18-5 defaults and diagnostics for Pi and series Exp", () => {
  assert.equal(run(`SetDefaultRealField(RealField(9)); RealField(), ComplexField(), Parent(1.25);
Pi(RealField()), Pi();
F5<b> := PowerSeriesRing(GF(5),6); Exp(b);
`), `Real field of precision 9
Complex field of precision 9
Real field of precision 9

>> Pi(RealField()), Pi();
                      ^
Runtime error in 'Pi': Bad argument types
Argument types given:


>> F5<b> := PowerSeriesRing(GF(5),6); Exp(b);
                                         ^
Runtime error in 'Exp': Exp of series has noninvertible denom

`);
});

test("Magma 2.18-5 polynomial inverse at high precision and bounded complex power", () => {
  const out = run(`F<x> := PowerSeriesRing(GF(5), 100000); Coefficient(1/(1-x),99999);
assert Coefficient(x^2,2) eq 1;
C<i> := ComplexField(10); i^(10^100000);
"continued";
`, ["--magma"], 10000);
  assert.equal(out, `1

>> C<i> := ComplexField(10); i^(10^100000);
                             ^
Runtime error: this complex exponent is not supported yet

continued
`);
});

test("Magma 2.18-5 sequence coercion failures point at the opening bracket", () => {
  assert.equal(run(`F<x> := PowerSeriesRing(GF(5),5); P<q> := PowerSeriesRing(Rationals()); C<i> := ComplexField(10);
[F|1/5];
[Integers()|q];
[C|q];
`), ["[F|1/5];", "[Integers()|q];", "[C|q];"].map((line) =>
    `\n>> ${line}\n   ^\nRuntime error in [ ... ]: Coerce failed for sequence element\n\n`).join(""));
});

test("Magma 2.18-5 shares a complex field across generator names and nested comparisons", () => {
  assert.equal(run(`P<q> := PowerSeriesRing(Rationals()); L<t> := LaurentSeriesRing(Rationals()); C<i> := ComplexField(10);
q in P; t in L; i in C; 1 in C;
Type(q) eq RngSerPowElt; Type(i) eq FldComElt;
C2<j> := ComplexField(10); C eq C2; [C!1] eq [C2!1]; i in [j]; [<i>] eq [<j>];
`), "true\n".repeat(10));
});

test("a set of complex numbers is refused, and a renamed complex generator prints by its latest name", () => {
  const out = run(`F<x> := PowerSeriesRing(GF(5),5); C<i> := ComplexField(10); D<j> := ComplexField(10);
{x};
{i};
1+2*i;
1+2*j;
"continued";
`).replace(/\s+/g, " ");
  assert.equal(out.split("not supported yet").length - 1, 1, out);
  assert.match(out, /^\{ x \+ O\(x\^5\) \}/);
  assert.match(out, / 1\.000000000 \+ 2\.000000000\*j 1\.000000000 \+ 2\.000000000\*j continued $/);  // (Magma 2.18-5's)
  assert.doesNotMatch(out, /TypeError|false/);
  assert.match(out, / continued $/);
});

test("Magma 2.18-5 quotient precision and unknown coefficient diagnostic", () => {
  assert.equal(run(`L<u> := LaurentSeriesRing(Rationals()); a := 1+O(u^3);
b := u+O(u^5); a/b; a*b^-1; Coefficient(a/b,2);
Coefficient(a/b,1);
(u^2+O(u^7))/(u+O(u^4));
(1+O(u^3))/(u^-1+O(u^4));
P<q> := PowerSeriesRing(Rationals()); (1+O(q^3))/(1+q+O(q^5));
Coefficient(q,3), Coefficient(q+O(q^3),3);
`), `u^-1 + O(u^2)
u^-1 + O(u^2)

>> b := u+O(u^5); a/b; a*b^-1; Coefficient(a/b,2);
                                          ^
Runtime error in 'Coefficient': Coefficient 2 is not known (beyond precision\x20
2/1)

0
u + O(u^4)
u + O(u^4)
1 - q + q^2 + O(q^3)

>> Coefficient(q,3), Coefficient(q+O(q^3),3);
                                ^
Runtime error in 'Coefficient': Coefficient 3 is not known (beyond precision\x20
3/1)

`);
});

test("Magma 2.18-5 indexed writes into an initially empty sequence retain its universe", () => {
  assert.equal(run(`F5<x5> := PowerSeriesRing(GF(5),8); PQ<q> := PowerSeriesRing(Rationals());
S2 := []; Append(~S2,x5); S2[2] := PQ!5; IsZero(S2[2]), Parent(S2[2]) eq PQ;
S2[1] := PQ!6; Universe(S2) eq F5, S2[1] eq 1, Parent(S2[2]) eq F5;
S := []; S[1] := x5; S[2] := 5; IsZero(S[2]), Parent(S[2]) eq F5;
Append(~S,PQ!5); IsZero(S[3]);
C<i> := ComplexField(10); B := []; Append(~B,i); B[1] := 1; Parent(B[1]) eq C;
`), "true false\ntrue true true\ntrue true\ntrue\ntrue\n");
});

test("Magma 2.18-5 scalar membership, Index and nested equality agree", () => {
  assert.equal(run(`C<i> := ComplexField(10); A := [C!1]; A[1] eq 1; Index(A,1); 1 in A; [A] eq [[1]];
[<C!1>] eq [<1>], [[1]] eq [A], 2 in A, Index(A,2);
F<x> := PowerSeriesRing(GF(5),8); B := [F|1,0];
B[1] eq 6, Index(B,5), 6 in B, [B] eq [[6,5]], [B] eq [[1,1]];
`), "true\n1\ntrue\ntrue\ntrue true false 0\ntrue 2 true true false\n");
});

test("Magma 2.18-5 division by a power series generator uses the named Laurent field", () => {
  assert.equal(run(`L<u> := LaurentSeriesRing(Rationals()); P<q> := PowerSeriesRing(Rationals());
q^3/q; (q+q^2+O(q^6))/q;
Parent(q^3/q) eq L, Parent(q^3/q) eq P;
(1+O(q^3))/(q+O(q^5));
`), "u^2\n1 + u + O(u^5)\ntrue false\nu^-1 + O(u^2)\n");
});

// Magma 2.18-5 differs on units: it answers true for IsUnit(PQ!0), IsUnit(L!0) and, over the
// integers, IsUnit(Z!2) (its 1/(PQ!0) is "Division by zero", and its 1/(Z!2) leaves the ring).
// 0 and 2 aren't units there, so these answers are the mathematical ones.
test("units of series rings (0 and 2 over the integers are none), unary plus, categories, characteristic", () => {
  assert.equal(run(`L<u> := LaurentSeriesRing(Rationals()); PQ<q> := PowerSeriesRing(Rationals());
F5<x5> := PowerSeriesRing(GF(5),8); C<i> := ComplexField(10);
IsUnit(PQ!2), IsUnit(u), IsUnit(i);
IsUnit(q), IsUnit(PQ!0), IsUnit(L!0), IsUnit(C!0), IsUnit(1+x5), IsUnit(x5);
Z<z> := PowerSeriesRing(Integers()); IsUnit(Z!2), IsUnit(Z!(-1)), IsUnit(z);
+q;
Type(C) eq FldCom; Type(PQ) eq RngSerPow; Type(L) eq RngSerLaur;
Characteristic(F5); Characteristic(L);
`), "true true true\nfalse false false false true false\nfalse true false\nq\ntrue\ntrue\ntrue\n5\n0\n");
});

test("Magma 2.18-5 default precision applies to real functions and powers", () => {
  assert.equal(run(`SetDefaultRealField(RealField(9)); Exp(1); Sqrt(2); 2^(1/2);
Parent(Log(2)); Parent(Log(RealField(15)!2,3)); Parent((-8)^(1/3)); Parent(2^(4/2));
Parent(Exp(RealField(14)!1));
SetDefaultRealField(RealField(45)); 2^(1/2) eq Sqrt(2);
`), "2.71828183\n1.41421356\n1.41421356\n" + "Real field of precision 9\n".repeat(4) + "Real field of precision 14\ntrue\n");
});

test("Magma 2.18-5 real exponentials retain significant digits across scales", () => {
  assert.equal(run(`SetDefaultRealField(RealField(9));
Exp(-60); Exp(-60) eq 0; Exp(60)*Exp(-60); Exp(50)*Exp(-50);
Exp(60)*1e-26; Exp(-300)*1e131; Sqrt(1e-50)*1e25;
Exp(300)*Exp(-300); (Exp(-300)/Exp(-60))*1e104; (Exp(60)/Exp(-60))*1e-52;
(10^-100)^(1/2)*1e50; (-10^150)^(-1/3)*1e50; (10^100)^(1/2)*1e-50;
Log(RealField(15)!10,1e-50); Exp(RealField(14)!(-60))*10^27;
`), `8.75651076E-27
false
1.00000000
1.00000000
1.14200739
5.14820022
1.00000000
0.999999999
0.587928270
1.30418088
1.00000000
-1.00000000
1.00000000
-50.0000001
8.7565107626965
`);
});

test("Magma 2.18-5 rational powers round the base and root in the default field", () => {
  assert.equal(run(`SetDefaultRealField(RealField(9)); 3^(-7/5); (-13)^(5/3);
SetDefaultRealField(RealField(1)); (10^100)^(1/2) eq Sqrt(10^100);
SetDefaultRealField(RealField(30)); (-10^150)^(-1/3) eq -1/(10^150)^(1/3);
`), "0.214798004\n-71.8740726\ntrue\ntrue\n");
});

test("series catalog covers pure O terms and the session default for complex fields and literals", () => {
  function entry(file: string, name: string) {
    const path = join(__dirname, "..", "..", "..", "catalog", "magma", file);
    return JSON.parse(readFileSync(path, "utf8")).find((e: { name: string }) => e.name === name);
  }
  const defaults = entry("complex.json", "SetDefaultRealField");
  assert.match(defaults.summary, /ComplexField\(\).*real literals/);
  assert.doesNotMatch(defaults.differs.join(" "), /RealField\(\) only/);
  const valuation = entry("series.json", "Valuation");
  assert.ok(valuation.examples.some((e: { code: string }) => e.code.includes("Valuation(O(t^3))")));
  assert.doesNotMatch(valuation.differs.join(" "), /requires at least one known nonzero coefficient/i);
});
