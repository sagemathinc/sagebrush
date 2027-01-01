// Magma mode beside Magma 2.18-5 on power series and Laurent series: programs of our own, with what Magma printed
// where nothing else is said.
import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function magma(lines: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(30000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  return r.stdout.trimEnd().split("\n");
}

const S = "S<t> := PowerSeriesRing(Rationals()); L<u> := LaurentSeriesRing(Rationals());";
const Z = "Z<z> := PowerSeriesRing(Integers()); F<v> := PowerSeriesRing(GF(5)); W<w> := PowerSeriesRing(Rationals(),6); Y<y> := LaurentSeriesRing(Rationals(),6);";
/** What the lines print, without the breaks of long lines. */
const flat = (lines: string[]) => magma(lines).join(" ").replace(/\s+/g, " ").trim();
const each = (ring: string, rows: [string, string][]) =>
  assert.equal(flat([ring, ...rows.map(([f]) => `${f}; "|";`)]), rows.map(([, x]) => `${x} |`).join(" "));

test("the leading coefficient of a series is a number, and its leading term and degree are those of its known part", () => {
  each(S, [
    ["LeadingCoefficient(5/4*t^2+O(t^8))", "5/4"], ["LeadingCoefficient(3*t^2+t^3)", "3"], ["LeadingTerm(2*u^-2+3*u+O(u^4))", "2*u^-2"],
    ["Degree(3*t^2+t^5+O(t^9))", "5"], ["Degree(u^-2)", "-2"], ["AbsolutePrecision(3*t^2+O(t^9)), RelativePrecision(3*t^2+O(t^9))", "9 7"],
    ["Coefficients(u^-2+3*u+O(u^4))", "[ 1, 0, 0, 3 ] -2 1"], ["Eltseq(u^2+u^3)", "[ 1, 1 ] 2 1"], ["Coefficients(S!0)", "[] 0 1"],
  ]);
});

test("an infinite answer from exact series has 20 terms, or as many as the longer of them", () => {
  const signs = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `${i ? (i % 2 ? " - " : " + ") : ""}${i + from === 0 ? 1 : i + from === 1 ? "t" : `t^${i + from}`}`).join("");
  each(S, [
    ["1/(1+t)", `${signs(20)} + O(t^20)`], ["t^3/(1+t)", `${signs(20, 3)} + O(t^23)`], ["(1+t^25) div (1+t)", `${signs(25)} + O(t^26)`],
    ["(1+t^5+O(t^40))/(1+t)", "1 - t + t^2 - t^3 + t^4 + O(t^40)"], ["1/(1-t^3)", "1 + t^3 + t^6 + t^9 + t^12 + t^15 + t^18 + O(t^20)"],
    ["Sqrt((1+t)^2)", "1 + t + O(t^20)"], ["Exp(t^9)", "1 + t^9 + 1/2*t^18 + 1/6*t^27 + O(t^29)"], ["Log(1+t^9)", "t^9 - 1/2*t^18 + 1/3*t^27 + O(t^29)"],
    ["Root(1+t^30,3)", "1 + 1/3*t^30 - 1/9*t^60 + O(t^61)"], ["Composition(1+t^25,t^2)", "1 + t^50 + O(t^52)"],
  ]);
});

test("the elementary functions of series", () => {
  each(S, [
    ["Sin(t^2+O(t^7))", "t^2 - 1/6*t^6 + O(t^7)"], ["Cos(t+O(t^5))", "1 - 1/2*t^2 + 1/24*t^4 + O(t^6)"], ["Cos(O(t^3))", "1 + O(t^6)"],
    ["Tan(t+O(t^6))", "t + 1/3*t^3 + 2/15*t^5 + O(t^6)"], ["Tanh(t+O(t^6))", "t - 1/3*t^3 + 2/15*t^5 + O(t^6)"],
    ["Sinh(t+O(t^6))", "t + 1/6*t^3 + 1/120*t^5 + O(t^6)"], ["Cosh(t+O(t^6))", "1 + 1/2*t^2 + 1/24*t^4 + O(t^6)"],
    ["Arcsin(t+O(t^6))", "t + 1/6*t^3 + 3/40*t^5 + O(t^6)"], ["Arctan(t+O(t^6))", "t - 1/3*t^3 + 1/5*t^5 + O(t^6)"],
    ["Argsinh(t+O(t^6))", "t - 1/6*t^3 + 3/40*t^5 + O(t^6)"], ["Argtanh(t+O(t^6))", "t + 1/3*t^3 + 1/5*t^5 + O(t^6)"],
    ["Sincos(t+O(t^5))", "t - 1/6*t^3 + O(t^5) 1 - 1/2*t^2 + 1/24*t^4 + O(t^6)"], ["Log(1+t+O(t^4))", "t - 1/2*t^2 + 1/3*t^3 + O(t^4)"],
    ["Sqrt(9/4*t^2+O(t^5))", "3/2*t + O(t^4)"], ["Sqrt(1+t^2+O(t^5))", "1 + 1/2*t^2 - 1/8*t^4 + O(t^5)"], ["(1+t^2+O(t^4))^(2/3)", "1 + 2/3*t^2 + O(t^4)"],
    ["IsSquare(t)", "false"], ["Exp(S!0), Sin(S!0), Cos(S!0), Log(S!1)", "1 0 1 0"],
  ]);
});

test("derivatives, integrals, substitution and reversion", () => {
  each(`${S} ${Z}`, [
    ["Derivative(3*t^2+t^5+O(t^9))", "6*t + 5*t^4 + O(t^8)"], ["Derivative(3*t^2+t^5+O(t^9),2)", "6 + 20*t^3 + O(t^7)"],
    ["Integral(3*t^2+t^5+O(t^9))", "t^3 + 1/6*t^6 + O(t^10)"], ["Integral(u^-3+u^2+O(u^5))", "-1/2*u^-2 + 1/3*u^3 + O(u^6)"],
    ["Evaluate(1+t,t+O(t^3))", "1 + t + O(t^3)"], ["Evaluate(1+t,2), Evaluate(u^-1+u,1/3), Evaluate(1+t+O(t^5),0)", "3 10/3 1"],
    ["Composition(1+t+t^2+O(t^5),t^2+O(t^4))", "1 + t^2 + O(t^4)"], ["Composition(u^-1+O(u^3),u^2+O(u^4))", "u^-2 + O(u^0)"],
    ["Reversion(t+t^2+O(t^6))", "t - t^2 + 2*t^3 - 5*t^4 + 14*t^5 + O(t^6)"], ["Reversion(2*v+v^2+O(v^6))", "3*v + 3*v^2 + v^3 + 2*v^5 + O(v^6)"],
    ["Laplace(1+t+t^2+t^3+O(t^5))", "1 + t + 2*t^2 + 6*t^3 + O(t^5)"], ["Convolution(1+2*t+3*t^2+O(t^4),1+t+t^2+O(t^3))", "1 + 2*t + 3*t^2 + O(t^3)"],
    ["ChangePrecision(3*t^2+t^5+O(t^9),4), ChangePrecision(u^-2+u,-5)", "3*t^2 + O(t^4) O(u^-5)"], ["Truncate(t^2+O(t^3))", "t^2"],
    ["(1+v+O(v^3))^5", "1 + v^5 + O(v^15)"], ["v^3 div v, (t^3+t^4+O(t^6)) div t", "v^2 t^2 + t^3 + O(t^5)"],
  ]);
});

test("no more terms are said to be known than are: Magma 2.18-5 says O(t^11), O(t^3) and O(t^9) here", () => {
  // t^5 in the unknown part of the first gives t^10; t^2 in that of the second gives t^2; t^3 in that of the third t^6.
  each(S, [["Evaluate(t^3+O(t^5),t^2)", "t^6 + O(t^10)"], ["Evaluate(t+O(t^2),t+t^2+O(t^5))", "t + O(t^2)"], ["Evaluate(O(t^3),t^2)", "O(t^6)"]]);
});

test("there is one ring of series for its coefficients and precision, and series of two rings meet in a common one", () => {
  each(`${S} ${Z}`, [
    ["S, Z, F", "Power series ring in t over Rational Field Power series ring in z over Integer Ring Power series ring in v over GF(5)"],
    ["W, Y", "Power series ring in w over Rational Field with fixed absolute precision 6 Laurent series field in y over Rational Field with fixed relative precision 6"],
    ["S eq PowerSeriesRing(Rationals()), S eq W, PowerSeriesRing(Rationals(),6).1", "true false w + O(w^6)"],
    ["t+u, t+z, t+w, z+1/2", "2*u 2*t 2*t + O(t^6) 1/2 + $.1"], ["t/3, z/3, t^3/t^2, 1/t, w^3/w^2", "1/3*t 1/3*u u u^-1 y + O(y^4)"],
    ["S![1,2,3], W!(1+t^3+t^9), F!(1+z+O(z^4)), L!(1+t)", "1 + 2*t + 3*t^2 1 + w^3 + O(w^6) 1 + v + O(v^4) 1 + u"],
    ["Rationals()!(S!3), Integers()!(S!3), t in L, 1/2 in Z", "3 3 true false"], ["Universe([t,u]), Universe([1,t])", "Laurent series field in u over Rational Field Power series ring in t over Rational Field"],
    ["#{t+O(t^3),t+O(t^4),t}, 1 in {t,S!1}, {t,t^2,t}", "3 true { t, t^2 }"],
  ]);
  assert.equal(flat(["A<a> := PowerSeriesRing(Rationals()); B<b> := PowerSeriesRing(Rationals()); a; a+b; A eq B;"]), "b 2*b true");
});

test("a fixed precision is of the ring: absolute for power series, relative for Laurent series", () => {
  each(Z, [
    ["w^7, w^3*w^4, 1+w^5", "O(w^6) O(w^6) 1 + w^5 + O(w^6)"], ["Derivative(w), Integral(1+w^5)", "1 + O(w^5) w + O(w^6)"],
    ["y^-2*y^9, 1+y^7, y^-3+O(y^-1)", "y^7 + O(y^13) 1 + O(y^6) y^-3 + O(y^-1)"], ["(1+y)/(1-y)", "1 + 2*y + 2*y^2 + 2*y^3 + 2*y^4 + 2*y^5 + O(y^6)"],
    ["IsZero(y-y), IsZero(w-w), Y!0, Precision(W)", "false true O(y^6) 6"], ["Integral(y^3), Exp(w)", "1/4*y^4 + O(y^10) 1 + w + 1/2*w^2 + 1/6*w^3 + 1/24*w^4 + 1/120*w^5 + O(w^6)"],
  ]);
});

test("division over the integers stays exact: Magma 2.18-5 says 4*z for 2*z div 2", () => {
  each(`${S} ${Z}`, [["(2*z) div 2", "z"], ["(4*z+2*z^3) div (2*z)", "2 + z^2"], ["Integral(2*z)", "z^2"]]);
  const out = magma([Z, "z div 2;", "Integral(z);"]).join("\n");
  assert.match(out, /'?div'?[^\n]*\n?[^\n]*not\s+supported yet/);
  assert.match(out, /Runtime error in 'Integral'/);
});

test("a program catches the errors that Magma gives for series too", () => {
  const caught = ["LeadingCoefficient(S!0)", "Degree(O(t^2))", "Coefficient(t,-1)", "t^-1", "t div t^3", "1/S!0", "1/O(t^2)", "Sqrt(t)", "Sqrt(2+t)", "Exp(1+t)",
    "Sin(1+t)", "Log(2+t)", "Log(t)", "Root(t,3)", "Integral(u^-1)", "Reversion(t^2)", "Composition(1+t,1+t)", "Laplace(u^-1)", "Evaluate(u^-1,0)", "S!(u^-1)",
    "ChangePrecision(t,-1)", "Truncate(w)", "Integral(v^4)", "Sin(v)", "Z!(t/2)", "[v,1/5]", "u div u", "Rationals()!t"];
  const out = magma([`${S} ${Z}`, ...caught.map((c) => `try x := ${c}; "none"; catch e "caught"; end try;`)]);
  assert.deepEqual(out, caught.map(() => "caught"));
});
