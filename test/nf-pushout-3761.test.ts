// Issue #3761, Sage mode: number fields meeting series over QQ and ZZ, K.coerce(bool),
// equality across unrelated fields, and K[t]'s named methods with another field's argument.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const cli = __dirname + "/../src/cli.js";
type Row = [string, string[]];

const setup = [
  "from sage.all import *",
  "x = polygen(QQ, 'x')",
  "K = NumberField(x**2 - 2, 'a'); L = NumberField(x**3 - 3, 'b'); a = K.gen(); b = L.gen()",
  "R = K['t']; t = R.gen(); S = L['t']",
  "Q = PowerSeriesRing(QQ, 'u'); u = Q.gen(); w = PowerSeriesRing(ZZ, 'u').gen()",
  "SL = PowerSeriesRing(L, 'u'); P = L['u']",
  "T = L['z']; s = S.gen()",
].join("\n");

function rows(name: string, cases: Row[]) {
  test(`#3761 ${name}`, () => {
    const source = setup + "\nimport json\n" + cases.map(([expr]) => [
      "try:",
      `    _r = ${expr}`,
      "    _res = ['ok', repr(_r), repr(_r.parent())]",
      "except Exception as err:",
      "    _res = [type(err).__name__]",
      "print(json.dumps(_res))",
    ].join("\n")).join("\n");
    const run = spawnSync(process.execPath, [cli, "--sage", "-c", source], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    const got = run.stdout.trimEnd().split("\n").map((line) => JSON.parse(line));
    assert.deepEqual(got.map((r, i) => [cases[i][0], r]), cases.map(([expr, want]) => [expr, want]));
  });
}

const QQu = "Power Series Ring in u over Rational Field";
const Lu = "Power Series Ring in u over Number Field in b with defining polynomial x^3 - 3";
const Ku = "Power Series Ring in u over Number Field in a with defining polynomial x^2 - 2";
const Kt = "Univariate Polynomial Ring in t over Number Field in a with defining polynomial x^2 - 2";
const Kf = "Number Field in a with defining polynomial x^2 - 2";
const ZZ = "Integer Ring";

// Sage 10.10, as recorded in the issue: a series over QQ or ZZ meets a number field (its
// element, a series over it, a polynomial over it in the series variable) in the series
// ring over that field
rows("series pushout into a number field", [
  ["u + L(3)", ["ok", "3 + u", Lu]],
  ["w / L(3)", ["ok", "1/3*u", Lu]],
  ["w * L(3)", ["ok", "3*u", Lu]],
  ["u / K(3)", ["ok", "1/3*u", Ku]],
  ["u + SL(3)", ["ok", "3 + u", Lu]],
  ["Q(3) == SL(3)", ["ok", "True", ZZ]],
  ["u / P.gen()", ["ok", "1", Lu]],
  ["u / P(3)", ["ok", "1/3*u", Lu]],
  // the same pushout from the other side, and its zero divisors
  ["L(3) + u", ["ok", "3 + u", Lu]],
  ["u - L(3)", ["ok", "-3 + u", Lu]],
  ["u / L(0)", ["ZeroDivisionError"]],
  ["u / SL(0)", ["ZeroDivisionError"]],
  ["u / P(0)", ["ZeroDivisionError"]],
  // unchanged: QQ[[u]] alone, a series over K with L's element, a polynomial over K in
  // another variable, a p-adic series with L's element
  ["u + 3", ["ok", "3 + u", QQu]],
  ["PowerSeriesRing(K, 'u').gen() + L(3)", ["TypeError"]],
  ["u + K['x'].gen()", ["TypeError"]],
  ["PowerSeriesRing(Qp(5), 'u').gen() + L(3)", ["TypeError"]],
]);

// Sage 10.10, from the review of the first round (PR #8132)
rows("series pushout: review round 1", [
  // a field element against a series: the series decides, so sets agree in either order
  ["L(3) == Q(3)", ["ok", "True", ZZ]],
  ["Q(3) == L(3)", ["ok", "True", ZZ]],
  ["ZZ(len({L(3), Q(3)})) == 1 == ZZ(len({Q(3), L(3)}))", ["ok", "True", ZZ]],
  // the common ring's default precision: QQ[[u]] (5) by L[[u]] (7) divides with 7
  ["PowerSeriesRing(QQ, 'u', default_prec=5).gen() / (1 + PowerSeriesRing(L, 'u', default_prec=7).gen())",
    ["ok", "u - u^2 + u^3 - u^4 + u^5 - u^6 + u^7 + O(u^8)", Lu]],
  // series in different variables don't meet
  ["u == PowerSeriesRing(L, 'q').gen()", ["ok", "False", ZZ]],
  // a zero polynomial is an exact zero factor in the common ring
  ["(u + O(u**3)) * L['u'](0)", ["ok", "0", Lu]],
  ["L['u'](0) * (u + O(u**3))", ["ok", "0", Lu]],
]);

rows("K.coerce(bool) and equality across fields", [
  ["K.coerce(True)", ["TypeError"]],
  ["K.coerce(False)", ["TypeError"]],
  ["K.coerce(1)", ["ok", "1", Kf]],
  ["K(3) == L(3)", ["ok", "False", ZZ]],
  ["K(3) == 3", ["ok", "True", ZZ]],
  ["CyclotomicField(3)(1) == CyclotomicField(4)(1)", ["ok", "True", ZZ]],
  // fields embedded in AA meet in a common one; QuadraticField's default embeddings don't
  ["NumberField(x**2 - 2, 'aa', embedding=AA(2).sqrt())(3) == NumberField(x**2 - 3, 'cc', embedding=AA(3).sqrt())(3)", ["ok", "True", ZZ]],
  ["QuadraticField(2, 'e')(3) == QuadraticField(3, 'g')(3)", ["ok", "False", ZZ]],
]);

rows("K[t]'s pow, inverse_mod and // with another field's argument", [
  ["pow(t, 2, L(0))", ["ok", "t^2", Kt]],
  ["pow(t, 2, L(3))", ["TypeError"]],
  ["R(2).inverse_mod(L(0))", ["ok", "1/2", Kt]],
  ["R(2).inverse_mod(K(0))", ["ok", "1/2", Kt]],
  ["t // S(3)", ["ok", "1/3*t", Kt]],
  ["t.inverse_mod(S(3))", ["ok", "0", Kt]],
  ["t.inverse_mod(L(3))", ["ok", "0", Kt]],
  ["t // (S.gen() + b)", ["TypeError"]],
  // // converts a foreign polynomial into K, at K's generator; inverse_mod into R by its
  // coefficients, whatever the variable (review round 1)
  ["t // s", ["ok", "1/2*a*t", Kt]],
  ["t // (s**2 - 2)", ["ZeroDivisionError"]],
  ["t // T(3)", ["ok", "1/3*t", Kt]],
  ["R(2).inverse_mod(T(0))", ["ok", "1/2", Kt]],
  ["t.inverse_mod(s**2 + s)", ["ArithmeticError"]],
]);
