import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, assert, CLI, WALL } from "./_shared";

function run(input: string, args = ["--magma"]) {
  const r = spawnSync(process.execPath, [CLI, ...args], { input, encoding: "utf8", timeout: WALL(60000) });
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
m._session(b)
print(m.RealField().prec)
m.SetDefaultRealField(m.RealField(12))
m._session(a)
print(m.RealField().prec, m.RealField(15).prec)
m._session(b)
print(m.RealField().prec)`;
  assert.equal(run("", ["-c", code]), "30\n20 15\n12\n");
});

test("series and complex arithmetic refuse ambiguous cases and oversized work before allocation", () => {
  const out = run(`P<q> := PowerSeriesRing(Rationals()); L<t> := LaurentSeriesRing(Rationals());
PowerSeriesRing(Integers(), 10^10);
(1+q)^(10^10);
Exp(q + O(q^(10^10)));
t^(-10^10)+1;
Coefficient(q + O(q^3), 3);
Exp(1+q+O(q^4));
(1+q)^-1;
ComplexField(10^10);
C<i> := ComplexField(10); (2+i)^(10^10);
"continued";
`).replace(/\s+/g, " ");
  assert.equal(out.split("Not enough memory").length - 1, 4, out);
  assert.equal(out.split("not supported yet").length - 1, 5, out);
  assert.match(out, / continued $/);
});

test("inverting and multiplying series in one division share the finite field work allowance", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "series-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "limits.json");
  writeFileSync(file, JSON.stringify({ "ff.work": 100000 }));
  // At this precision either step alone fits. Their sum does not.
  const out = run(`F<v> := PowerSeriesRing(GF(7),200);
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

test("unmodelled analytic collections refuse instead of silently keeping values or comparing unequal", () => {
  const out = run(`F<x> := PowerSeriesRing(GF(5),5); C<i> := ComplexField(10); D<j> := ComplexField(10);
[F | 1/5];
[Integers() | x];
[C | x];
{x};
{i};
1 in C;
C eq D;
[C!1] eq [D!1];
[<i>] eq [<j>];
i in [j];
"continued";
`).replace(/\s+/g, " ");
  assert.match(out, /Illegal coercion/);
  assert.equal(out.split("not supported yet").length - 1, 9, out);
  assert.doesNotMatch(out, /TypeError|false/);
  assert.match(out, / continued $/);
});
