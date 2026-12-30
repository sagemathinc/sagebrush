import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// scipy.stats' distributions where SciPy 1.18's value is wrong, so that
// scipy-tests/test_stats.py (against SciPy) skips them: Sagebrush's against
// mpmath's at 50 digits (test/scipy-stats-mpmath.json, from the comparison's
// differences, each case's truth computed by mpmath: the incomplete beta
// function by 2F1, the quantiles by bisection).  A case with no finite truth
// is a quantile whose root is at least 1e119: its value here was checked by
// mpmath's tail at it (the tail equals the target to 12 digits), or is inf
// where the root is beyond the doubles (about 1e600).
const cases: [string, string | null, number | null][] = JSON.parse(readFileSync(__dirname + "/../../test/scipy-stats-mpmath.json", "utf8"));
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8", maxBuffer: 1 << 24 });

// (the bounds: a log value to 4e-15 absolute of max(1, |log|), where the value itself is near 1 and its log near 0;
// a quantile to 4e-15 relative of max(1, |log q|), the inverse's convergence, a few ulps of the tail's log
// (lib/_special_ibeta.py's _tail_root); any other value to 4e-15 relative)
const qOf = (lab: string) => Number(/\(([^,]+),/.exec(lab)![1]);
const bound = (lab: string, t: number) =>
  /\.log\w+\(/.test(lab) ? 4e-15 * Math.max(1, Math.abs(t))
    : /\.(ppf|isf)\(/.test(lab) ? 4e-15 * Math.max(1, Math.abs(Math.log(qOf(lab)))) * Math.abs(t)
      : 4e-15 * Math.abs(t);

test("scipy.stats where SciPy's value is wrong: Sagebrush's within its bound of mpmath's (or the checked root)", () => {
  const got: (number | string)[] = JSON.parse(py(`
import json, math, sys
import scipy.stats as st
cases = ${JSON.stringify(cases.map((c) => c[0]))}
out = []
for lab in cases:
    name, rest = lab.split("(", 1)
    d, m = name.split(".")
    args = eval("(" + rest)
    if not isinstance(args, tuple):
        args = (args,)
    flat = []
    for a in args:
        flat.extend(a if isinstance(a, tuple) else (a,))
    v = float(getattr(getattr(st, d), m)(*flat))
    out.append(v if math.isfinite(v) else repr(v))
print(json.dumps(out))
`));
  const bad: string[] = [];
  cases.forEach(([lab, truth, root], i) => {
    const v = got[i];
    if (truth !== null) {
      const t = Number(truth);
      const err = Math.abs((v as number) - t);
      if (!(err <= bound(lab, t))) bad.push(`${lab}: ${v} vs mpmath ${truth} (${err} > ${bound(lab, t)})`);
    } else if (root !== null) {
      if (!(Math.abs((v as number) - root) <= 1e-12 * Math.abs(root))) bad.push(`${lab}: ${v} vs the checked root ${root}`);
    } else if (!(v === "inf" || v === "-inf")) bad.push(`${lab}: ${v}, not an infinite root`);
  });
  assert.deepEqual(bad, []);
  assert.equal(cases.length, 48);
});

test("scipy.stats.binom: exact comparison fallback at literal cdf and sf boundaries", () => {
  // The public quantiles use Boost's rounded tails (scipy-tests/test_stats_sweep_fixes.py).
  // Check the exact fallback independently against rational sums, at each tie and on both sides.
  const got = py(`
import math
from fractions import Fraction
import scipy.stats as st
cmp = st._binom_cdf_cmp
ties = [(sum(math.comb(n, j) for j in range(k + 1)) / 2 ** n, n, k) for n in range(2, 41) for k in range(n)]
med = [(0.5, n, (n - 1) // 2) for n in range(3, 202, 2)]
bad = [("ppf", q, n, k) for q, n, k in ties + med if cmp(k, n, 0.5, q) != 0]
bad += [("isf", q, n, k) for q, n, k in ties if cmp(k, n, 0.5, 1 - q, True) != 0]
adj = 0
for p in (0.5, 0.875, 0.25, 0.3, 0.123):
    P = Fraction(p)
    for n in (2, 4, 7, 16, 40):
        C, acc = [], Fraction(0)
        for j in range(n + 1):
            acc += math.comb(n, j) * P ** j * (1 - P) ** (n - j)
            C.append(acc)
        for k in range(n):
            d = float(C[k])
            for q in (math.nextafter(d, 0), d, math.nextafter(d, 1)):
                if 0 < q < 1:
                    adj += 1
                    want = next(j for j in range(n + 1) if C[j] >= Fraction(q))
                    if cmp(want, n, p, q) < 0 or cmp(want - 1, n, p, q) >= 0:
                        bad.append(("adjacent", q, n, p, want))
bad += [("323/4096 above", q) for q in (0.07885742187500001, 0.07885742187500007) if cmp(2, 4, 0.875, q) >= 0]
# (past any fixed n: exact ties at odd medians, where cdf((n - 1) / 2) = 1/2, and the next double up)
for q, n, want in ((0.5, 2003, 1001), (0.5000000000000001, 5001, 2501), (0.5, 99999, 49999), (0.5000000000000001, 99999, 50000)):
    if cmp(want, n, 0.5, q) < 0 or cmp(want - 1, n, 0.5, q) >= 0:
        bad.append(("large n", q, n, want))
print(len(ties) + len(med), adj, bad)
`);
  assert.match(got, /^919 \d+ \[\]\n$/);
  assert.ok(Number(got.split(" ")[1]) >= 500, got);
});

test("scipy.stats.binom: large medians and the exact comparison work bound", () => {
  const out = py(`
import scipy.stats as st
print(st.binom.median(199999, 0.5), st.binom.median(250001, 0.5), st.binom(199999, 0.5).interval(0), st.binom.ppf(0.5, 99999, 0.5))
st._BINOM_EXACT_EASY, st._BINOM_EXACT_WORK = 0, 0
try:
    print(st._binom_cdf_cmp(3, 10, 0.5, 176 / 1024))
except NotImplementedError as e:
    print("refused:", str(e).split(";")[0])
`);
  assert.equal(out, "99999.0 125000.0 (np.float64(99999.0), np.float64(99999.0)) 49999.0\n" +
    "refused: scipy.stats.binom: q = 0.171875 is within 2^-2000 of cdf(3) for n = 10, p = 0.5\n");
});

test("scipy.stats: what Sagebrush doesn't compute raises NotImplementedError, never a guess", () => {
  const out = py(`
import scipy.stats as st
for f in (lambda: st.levy_stable.pdf(1.0, 1.5, 0), lambda: st.levy_stable.cdf(1.0, 1.5, 0), lambda: st.genextreme.fit([1.0, 2.0]),
          lambda: st.genpareto.fit([1.0, 2.0]), lambda: st.norm.fit([1.0, 2.0])):
    try:
        f()
        print("no error")
    except NotImplementedError as e:
        print("NotImplementedError", str(e).split(" is not")[0])
`);
  assert.equal(out, ["levy_stable.pdf", "levy_stable.cdf", "genextreme.fit", "genpareto.fit", "norm.fit"].map((n) => "NotImplementedError scipy.stats." + n + "\n").join(""));
});

const RVS_SHAPES = `import numpy as np, scipy.stats as st
def show(name, x):
    print(name, np.shape(x), ["%.9g" % v for v in np.ravel(x)])
for name, args in (("t", (5,)), ("f", (3, 10)), ("chi2", (4,)), ("cauchy", ()), ("norm", ()), ("expon", ()), ("binom", (10, .4))):
    d, discrete = getattr(st, name), name == "binom"
    show(name, d.rvs(*[[[a, 2 * a if a > 1 else a]] for a in args], loc=[[0, 1]], random_state=7))
    show(name, d.rvs(*[[a] for a in args], loc=[2], random_state=7))
    show(name, d.rvs(*args, 1, *([] if discrete else [2]), 2, random_state=7))
    if not discrete:
        show(name, d.rvs(*args, loc=2, scale=0, size=3, random_state=7))
        show(name, d.rvs(*args, scale=[[0, 1]], random_state=7))
`;

test("scipy.stats: rvs drops the parameters' leading dimensions of length 1, takes a scale of 0 and a positional size, as SciPy 1.18.1's", () => {
  assert.equal(py(RVS_SHAPES), `t (2,) ['2.14652246', '1.05281434']
t () ['4.14652246']
t (2,) ['5.29304492', '1.08835461']
t (3,) ['2', '2', '2']
t (2,) ['0', '0.0441773065']
f (2,) ['0.772108826', '1.6748429']
f () ['2.77210883']
f (2,) ['2.54421765', '2.07807098']
f (3,) ['2', '2', '2']
f (2,) ['0', '0.539035491']
chi2 (2,) ['2.26921601', '5.7079264']
chi2 () ['4.26921601']
chi2 (2,) ['5.53843202', '4.36620408']
chi2 (3,) ['2', '2', '2']
chi2 (2,) ['0', '1.68310204']
cauchy (2,) ['-4.09114938', '2.20816464']
cauchy () ['-2.09114938']
cauchy (2,) ['-7.18229876', '3.41632929']
cauchy (3,) ['2', '2', '2']
cauchy (2,) ['0', '1.20816464']
norm (2,) ['1.6905257', '0.534062629']
norm () ['3.6905257']
norm (2,) ['4.38105141', '0.0681252589']
norm (3,) ['2', '2', '2']
norm (2,) ['0', '-0.465937371']
expon (2,) ['0.0793769095', '2.51375867']
expon () ['2.07937691']
expon (2,) ['1.15875382', '4.02751735']
expon (3,) ['2', '2', '2']
expon (2,) ['0', '1.51375867']
binom (2,) ['2', '11']
binom () ['4']
binom (2,) ['3', '6']
`);
});

test("scipy.stats: rvs of t, f, chi2 and cauchy give SciPy 1.18.1's numbers", () => {
  assert.equal(py(`
import numpy as np, scipy.stats as st
for name, args in (("t", (5,)), ("f", (3, 10)), ("chi2", (4,)), ("cauchy", ())):
    d = getattr(st, name)
    for g in (7, np.random.default_rng(3)):
        print(name, ["%.12g" % x for x in d.rvs(*args, size=3, random_state=g)], "%.12g" % d.rvs(*args, loc=2, scale=3, random_state=g))
np.random.seed(5)
print(["%.12g" % x for x in st.t(4).rvs(size=2)])
try:
    st.t.rvs(-1, size=2, random_state=0)
except ValueError as e:
    print("t invalid df: ValueError", str(e).split(".")[0])
`), `t ['2.14652246065', '0.0441773064921', '-0.00204443182613'] 8.43956738194
t ['2.69497257133', '-0.579484029379', '-0.400595274395'] 0.745726484227
f ['0.772108825521', '0.539035490813', '1.1079086746'] 4.31632647656
f ['2.99089057897', '1.6271653988', '0.296137062755'] 5.24459470342
chi2 ['2.26921601013', '1.68310204117', '3.33866946454'] 8.80764803039
chi2 ['11.8676390851', '4.53359119783', '2.29587072286'] 3.09518481262
cauchy ['-4.09114937757', '1.20816464381', '-0.195944592653'] -10.2734481327
cauchy ['-3.62631125537', '-1.08650600984', '1.388035055'] 2.79202738167
['0.552621749422', '-0.0190061997056']
t invalid df: ValueError Domain error in arguments
`);
});



test("scipy.special.rgamma, the gamma and beta quantiles at subnormal probabilities, and the F density where SciPy's or Sagebrush's earlier value is wrong: within each row's bound of mpmath's value, rounded once (B29 F1-F3)", () => {
  // (rgamma past Gamma's range: 1/Gamma(172) is 1/171!, subnormal, where SciPy gives 0, and 1/Gamma(-180.5) overflows
  // to -inf; chi2.isf(q, 2) is -2 log q exactly, solved on the log tail so a subnormal q is not a rounded staircase;
  // the F density where n x/m overflows or n/m underflows (its log finite) and where its large terms cancelled
  // (SciPy's last digits wrong too, or its value 0 or inf).  Each [call, mpmath's 150-digit value rounded once, bound]: a quantile within 4e-15 relative of
  // max(1, |log q|), a log density 4e-15 of max(1, |value|), a density 4e-15 relative of max(1, |log density|) (the
  // density is exp of the log density, so its last digits are the log's error times |log density|: f.pdf(1e20, 1e6, 1)
  // is 25 ulps from mpmath's though its log is mpmath's rounded value), rgamma's subnormal values mpmath's exactly
  // and its normal ones 4e-16 relative; an infinite or zero value exactly)
  const cases: [string, string, string][] = [
    ["sp.rgamma(1e-310)", "1e-310", "0"],
    ["sp.rgamma(-1e-310)", "-1e-310", "0"],
    ["sp.rgamma(5e-324)", "5e-324", "0"],
    ["sp.rgamma(172.0)", "8.05790039644312e-310", "0"],
    ["sp.rgamma(175.25)", "4.2812577e-317", "0"],
    ["sp.rgamma(177.5)", "3.8e-322", "0"],
    ["sp.rgamma(178.0)", "3e-323", "0"],
    ["sp.rgamma(190.0)", "0.0", "0"],
    ["sp.rgamma(-180.5)", "-inf", "0"],
    ["sp.rgamma(-170.5)", "-3.018649650835054e+307", "1.21e+292"],
    ["sp.rgamma(-169.5)", "1.770469003422319e+305", "7.08e+289"],
    ["sp.rgamma(-175.5)", "inf", "0"],
    ["sp.rgamma(-184.1)", "-inf", "0"],
    ["sp.rgamma(171.5)", "1.054477740057499e-308", "0"],
    ["st.chi2.isf(1e-320, 2)", "1473.6544817819479", "4.34e-09"],
    ["st.chi2.isf(5e-324, 2)", "1488.8801438427624", "4.43e-09"],
    ["st.chi2.isf(1e-310, 2)", "1427.6027576563083", "4.08e-09"],
    ["sp.gammainccinv(3, 1e-320)", "749.3752422953545", "2.21e-09"],
    ["sp.betaincinv(200, 5, 1e-318)", "0.023495146500706988", "6.88e-14"],
    ["st.t.ppf(2e-322, 12325.812135642305)", "-39.54723881730145", "1.17e-10"],
    ["st.f.logpdf(1e+302, 10000, 0.0002)", "-704.6614398566807", "2.82e-12"],
    ["st.f.pdf(1e+302, 10000, 0.0002)", "9.320196316625938e-307", "2.63e-318"],
    ["st.f.logpdf(1e+20, 1000000.0, 1)", "-69.99649157302605", "2.8e-13"],
    ["st.f.pdf(1e+20, 1000000.0, 1)", "3.989421806658751e-31", "1.12e-43"],
    ["st.f.logpdf(1.0, 1000000.0, 1000000.0)", "5.295669315217519", "2.12e-14"],
    ["st.f.pdf(1.0, 1000000.0, 1000000.0)", "199.47109033293754", "4.23e-12"],
    ["st.f.logpdf(1.0001, 10000000.0, 10000000.0)", "6.434363341604846", "2.57e-14"],
    ["st.f.pdf(1.0001, 10000000.0, 10000000.0)", "622.8858910666311", "1.6e-11"],
    ["st.f.logpdf(1.7e+308, 2, 3)", "-1773.3034294628003", "7.09e-12"],
    ["st.f.pdf(1.7e+308, 2, 3)", "0.0", "0"],
    ["st.f.logpdf(0.99, 31, 31.5)", "0.11054846076484665", "4e-15"],
    ["st.f.pdf(0.99, 31, 31.5)", "1.1168904731072378", "4.47e-15"],
    ["st.f.logpdf(1.0, 1e-300, 1e+300)", "-691.4686750787737", "2.77e-12"],
    ["st.f.pdf(1.0, 1e-300, 1e+300)", "5e-301", "1.38e-312"],
    ["st.f.logpdf(1.0, 1e-200, 1e+200)", "-461.2101657793691", "1.84e-12"],
    ["st.f.pdf(1.0, 1e-200, 1e+200)", "5e-201", "9.22e-213"],
    ["st.f.logpdf(1e-05, 2.0, 1e+305)", "-1e-05", "4e-15"],
    ["st.f.pdf(1e-05, 2.0, 1e+305)", "0.9999900000499998", "4e-15"],
    ["st.f.logpdf(0.5, 40.0, 1e+308)", "-2.5950351467586352", "1.04e-14"],
    ["st.f.pdf(0.5, 40.0, 1e+308)", "0.07464325255995038", "7.75e-16"],
    ["st.f.logpdf(5e-324, 1e+300, 1e-20)", "-3.8066680534611196e+300", "1.52e+286"],
    ["st.f.pdf(5e-324, 1e+300, 1e-20)", "0.0", "0"],
    ["st.f.logpdf(0.5, 1e+308, 1e-10)", "-23.02585093116289", "9.21e-14"],
    ["st.f.pdf(0.5, 1e+308, 1e-10)", "9.999999987775682e-11", "9.21e-24"],
    // (F(2, m)'s log density is -(m/2 + 1) log1p(2x/m): within 16 ulps of it, not the absolute floor)
    ["st.f.logpdf(5e-324, 2.0, 1e+308)", "-5e-324", "7.91e-323"],
    ["st.f.logpdf(5e-324, 2.0, 1e+175)", "-5e-324", "7.91e-323"],
    ["st.f.logpdf(1e-300, 2.0, 1e+308)", "-1e-300", "2.65e-315"],
    ["st.f.logpdf(5e-324, 2.0, 1e+20)", "-5e-324", "7.91e-323"],
    ["st.f.logpdf(1e-300, 2.0, 1e+150)", "-1e-300", "2.65e-315"],
    ["st.f.logpdf(1e-300, 2.0, 1e+20)", "-1e-300", "2.65e-315"],
    // (m/2 between 15 and 1e3, where a Stirling remainder of 3e-20 once gave the wrong sign)
    ["st.f.logpdf(5e-324, 2, 1600)", "-5e-324", "7.91e-323"],
    // (a degree of freedom below 2^-1021, whose half rounds, or is 0 at 5e-324: log B(n/2, m/2) from the dofs
    // themselves, never an error that discards the array, SciPy's -inf or the earlier nan)
    ["st.f.logpdf([1, 1], [2, 2], [2, 5e-324])[0]", "-1.3862943611198906", "4e-15"],
    ["st.f.logpdf([1, 1], [2, 2], [2, 5e-324])[1]", "-745.1332191019412", "2.98e-12"],
    ["st.f.logpdf(1, 5e-324, 2)", "-745.1332191019412", "2.98e-12"],
    ["st.f.logpdf(1.5, 1.5e-323, 1e+300)", "-744.4400719213812", "2.98e-12"],
    ["st.f.logpdf(5e-324, 4.4e-308, 5e-324)", "-0.6931471805599454", "4e-15"],
    ["st.f.logpdf(1e-300, 3e-308, 0.5)", "-18.0152156358442", "7.21e-14"],
    // (n z/m past the doubles with a tiny m: a/u as (a/n)(m/z), not from a subnormal 1/u or exp(-log u))
    ["st.f.logpdf(2e-250, 1e308, 1e-250)", "-1.6362943611198906", "6.55e-15"],
    // (a subnormal root: the correctly rounded subnormal, exactly; F's ppf through a subnormal w is limited by w's
    // step, here 100 x 5e-324, so within half that step: SciPy's and the earlier 9.88e-321, never 1.0375e-320)
    ["st.f.ppf(5e-324, 2, 0.99)", "5e-324", "0"],
    ["sp.betaincinv(1, 0.495, 5e-324)", "1e-323", "0"],
    ["st.f.ppf(1e-320, 2, 200)", "1e-320", "2.47e-322"],
    // (near the mean with large dofs, the deviation from the mean formed from z - 1, not from a rounded n z/(n z + m))
    ["st.f.logpdf(1.001, 1e+15, 1e+15)", "-124875093.62500018", "5e-07"],
    ["st.f.pdf(0.9999999999999999, 2e+35, 2e+35)", "1.3276251999365848e-117", "1.43e-129"],
    ["st.f.logpdf(0.999, 1e+20, 3e+20)", "-18765637314635.188", "0.0751"],
    // (moderate dofs near z = 1, where SciPy's terms (62) and the 1/u form's (25) cancel to 0.14: the formula of the
    // smallest rounding bound, not 8e-15 off)
    ["st.f.logpdf(0.999999999991342, 67.3775467138399, 22.35712241823141)", "0.13671865028327185", "4e-15"],
    // (a log density beyond the doubles is -inf and its density 0, never nan, nor an error that discards the array)
    ["st.f.logpdf(1e-300, 1e307, 1e307)", "-inf", "0"],
    ["st.f.pdf(1e-300, 1e307, 1e307)", "0.0", "0"],
    ["st.f.pdf([1, 33], [2, 1.7e308], [2, 1.7e308])[0]", "0.25", "4e-15"],
    ["st.f.pdf([1, 33], [2, 1.7e308], [2, 1.7e308])[1]", "0.0", "0"],
    // (n z/m formed with no subnormal intermediate: n (z/m), not (n z)/m with n z = 10.25 x 5e-324 rounded)
    ["st.f.logpdf(5e-324, 10.25, 5e-308)", "-140.78571635499316", "5.63e-13"],
    // (n/2 far above m/2 where n z/m overflows: -(m/2) log u - log B with b log a cancelled analytically, not the
    // logs' 711 against log B's 709)
    ["st.f.logpdf(10, 1e+308, 2)", "-4.7051701859880914", "1.88e-14"],
    // (both dofs near the largest double: a rounding bound past the doubles is no tie, and a form whose 1 + e2
    // cancelled to nothing (finite, -1.24e308) is no candidate where the log density is below -1.8e308)
    ["st.f.logpdf(22.321343571047226, 1.4540913267120784e+308, 1.7e+308)", "-1.4990847483702925e+308", "6e+293"],
    ["st.f.logpdf(3.7904358594879756e+100, 7.645593592151445e+303, 6.759733964061283e+306)", "-inf", "0"],
    // (a dof below 1e-200, not only below 2^-1021: -log B - log z as one log, where log Gamma(m/2) and log z cancel)
    ["st.f.logpdf(1e-310, 1.9041592463122805, 2.497323364626783e-306)", "0.4051787768482463", "4e-15"],
    ["st.f.logpdf(4.716851994603038e-304, 14.673945914103676, 5.956166567036184e-304)", "-1.0655312315984398", "4.27e-15"],
  ];
  const got: string[] = JSON.parse(py(`
import json
import scipy.special as sp, scipy.stats as st
print(json.dumps([repr(float(eval(c))) for c in ${JSON.stringify(cases.map((c) => c[0]))}]))
`));
  const bad: string[] = [];
  cases.forEach(([expr, truth, bound], i) => {
    // (Python's repr of an infinity is inf, not JavaScript's Infinity)
    const num = (r: string) => (r === "inf" ? Infinity : r === "-inf" ? -Infinity : Number(r));
    const v = num(got[i]), t = num(truth);
    if (!(Number.isFinite(t) && t !== 0 ? Math.abs(v - t) <= Number(bound) : v === t)) bad.push(`${expr}: ${got[i]} vs mpmath ${truth}`);
  });
  assert.deepEqual(bad, []);
  assert.equal(cases.length, 75);
});

test("binomial and chi-square densities at large parameters, the incomplete beta function at a tiny shape and erf and digamma beside an axis: within each row's bound of mpmath's value (SciPy's own log pmf and chi2 density are off by up to 1.8e2 relative there)", () => {
  // (each [call, mpmath's 60-digit value rounded once, bound].  SciPy's betainc(1e-20, 1e-300, x) isn't b/(a + b),
  // the mass at 1 when all of it is at 0 and 1; beta(inf, inf) is 0 since 0 < B(a, b) <= 1/max(a, b) for a, b >= 1;
  // binom(inf, 20) is the limit of a polynomial in n with a positive leading coefficient: SciPy gives nan at both)
  const cases: [string, string, string][] = [
    ["st.binom.pmf(500000, 1000000, 0.5)", "0.0007978843613317501", "1.6e-16"],
    ["st.binom.logpmf(500000, 1000000, 0.5)", "-7.133546881626865", "1.4e-12"],
    ["st.binom.pmf(500000000000, 1000000000000, 0.5)", "7.978845608026659e-07", "1.6e-19"],
    ["st.binom.logpmf(500000000000, 1000000000000, 0.5)", "-14.041301910609251", "2.8e-12"],
    ["st.binom.pmf(500001000000, 1000000000000, 0.5)", "1.0798193302642109e-07", "2.2e-20"],
    ["st.binom.logpmf(500001000000, 1000000000000, 0.5)", "-16.041301910608585", "3.2e-12"],
    ["st.binom.pmf(300, 1000000000, 3e-07)", "0.023026549603170052", "4.6e-15"],
    ["st.binom.logpmf(300, 1000000000, 3e-07)", "-3.7711073982076484", "7.5e-13"],
    ["st.binom.pmf(4503599627370496, 9007199254740992, 0.5)", "8.407079928334896e-09", "1.7e-21"],
    ["st.binom.logpmf(4503599627370496, 9007199254740992, 0.5)", "-18.594191637483277", "3.7e-12"],
    ["st.binom.pmf(333, 1000, 0.3)", "0.0021057548642836412", "4.2e-16"],
    ["st.binom.logpmf(333, 1000, 0.3)", "-6.1630812707709275", "1.2e-12"],
    ["st.binom.pmf(1, 1000000, 1e-06)", "0.3678796251112702", "7.4e-14"],
    ["st.binom.logpmf(1, 1000000, 1e-06)", "-0.9999994999998333", "2e-13"],
    ["st.binom.pmf(999999, 1000000, 0.999999)", "0.3678796251112702", "7.4e-14"],
    ["st.binom.logpmf(999999, 1000000, 0.999999)", "-0.9999994999998333", "2e-13"],
    ["st.chi2.pdf(10000.0, 10000.0)", "0.002820900902332011", "5.6e-16"],
    ["st.chi2.logpdf(10000.0, 10000.0)", "-5.870698976139381", "1.2e-12"],
    ["st.chi2.pdf(1000000.0, 1000000.0)", "0.0002820947447580834", "5.6e-17"],
    ["st.chi2.logpdf(1000000.0, 1000000.0)", "-8.173267569133449", "1.6e-12"],
    ["st.chi2.pdf(1001000.0, 1000000.0)", "0.0002195126869725629", "4.4e-17"],
    ["st.chi2.logpdf(1001000.0, 1000000.0)", "-8.424100527699949", "1.7e-12"],
    ["st.chi2.pdf(1e+16, 1e+16)", "2.8209479177387815e-09", "5.6e-22"],
    ["st.chi2.logpdf(1e+16, 1e+16)", "-19.68619286743701", "3.9e-12"],
    ["st.chi2.pdf(10000100000.0, 10000000000.0)", "2.1969381394902695e-06", "4.4e-19"],
    ["st.chi2.logpdf(10000100000.0, 10000000000.0)", "-13.028445921767375", "2.6e-12"],
    ["st.chi2.pdf(9000.0, 10000.0)", "7.176843376959231e-15", "1.4e-27"],
    ["st.chi2.logpdf(9000.0, 10000.0)", "-32.56791674961306", "6.5e-12"],
    ["sp.betaincc(1e-10, 1.0, 0.5)", "6.931471805359227e-11", "6.9e-25"],
    ["sp.betainc(1e-10, 1.0, 0.5)", "0.9999999999306853", "1e-14"],
    ["sp.betainc(1.0, 1e-10, 0.5)", "6.931471805359227e-11", "6.9e-25"],
    ["sp.betaincc(1e-05, 3.5, 0.3)", "1.921250139102206e-06", "1.9e-20"],
    ["sp.betainc(1e-05, 3.5, 0.3)", "0.9999980787498609", "1e-14"],
    ["sp.betainc(3.5, 1e-05, 0.3)", "5.536448679029975e-08", "5.5e-22"],
    ["sp.betaincc(1e-15, 2.0, 0.9)", "5.3605156578263045e-18", "5.4e-32"],
    ["sp.betainc(1e-15, 2.0, 0.9)", "1.0", "1e-14"],
    ["sp.betainc(2.0, 1e-15, 0.9)", "1.4025850929940453e-15", "1.4e-29"],
    ["sp.betaincc(1e-20, 1e-20, 0.75)", "0.5", "5e-15"],
    ["sp.betainc(1e-20, 1e-20, 0.75)", "0.5", "5e-15"],
    ["sp.betainc(1e-20, 1e-20, 0.75)", "0.5", "5e-15"],
    ["sp.betainc(1e-20, 1e-300, 0.75)", "1.0000000000000001e-280", "2e-293"],
    ["sp.beta(inf, inf)", "0", "0"],
    ["sp.betaln(inf, inf)", "-inf", "0"],
    ["sp.binom(inf, 20)", "inf", "0"],
    ["sp.erf((-1e-13+1.5j)).real", "-1.070576346065248e-12", "1.1e-26"],
    ["sp.erf((1e-09+3j)).real", "9.143351093102547e-06", "9.1e-20"],
    ["sp.erf((1e-12+0.7j)).real", "1.8418716167097457e-12", "1.8e-26"],
    ["sp.digamma(3.5+1e-12j).imag", "3.3035775610023486e-13", "3.3e-27"],
  ];
  const got: string[] = JSON.parse(py(`
import json
import scipy.special as sp, scipy.stats as st
inf = float("inf")
print(json.dumps([repr(float(eval(c))) for c in ${JSON.stringify(cases.map((c) => c[0]))}]))
`));
  const bad: string[] = [];
  cases.forEach(([expr, truth, bound], i) => {
    const num = (r: string) => (r === "inf" ? Infinity : r === "-inf" ? -Infinity : Number(r));
    const v = num(got[i]), t = num(truth);
    if (!(Number.isFinite(t) && t !== 0 ? Math.abs(v - t) <= Number(bound) : v === t)) bad.push(`${expr}: ${got[i]} vs mpmath ${truth}`);
  });
  assert.deepEqual(bad, []);
  assert.equal(cases.length, 48);
});

test("scipy.stats and scipy.special rows tracked in #2585 and #2591: no further from mpmath than pinned, in ulps", () => {
  // (each [call, mpmath's value, the allowed error in units in the last place of it, the issue]: a quantile at a
  // subnormal target or an F log density that is further from mpmath than master's, or out of tolerance on master
  // too; an improvement passes, a slip fails; when a row improves, lower its pin in test/scipy-tracked-pins.json)
  const pins: [string, string, number, number][] = JSON.parse(readFileSync(__dirname + "/../../test/scipy-tracked-pins.json", "utf8"));
  const got: [string, number][] = JSON.parse(py(`
import json, math
import scipy.special as sp, scipy.stats as st
out = []
for c, ref in ${JSON.stringify(pins.map((p) => [p[0], p[1]]))}:
    v, r = float(eval(c)), float(ref)
    out.append([repr(v), 0.0 if v == r else abs(v - r) / math.ulp(r) if math.isfinite(v) else 1e308])
print(json.dumps(out))
`));
  const bad: string[] = [];
  pins.forEach(([call, ref, allowed, issue], i) => {
    const [v, ulps] = got[i];
    if (!(ulps <= allowed + 1e-9))
      bad.push(`${call}: ${v}, ${ulps} ulps from mpmath's ${ref}, pinned at ${allowed} (tracked in #${issue}); a slip, not allowed`);
  });
  assert.deepEqual(bad, [], "a row tracked in #2585 or #2591 got further from mpmath; when one improves instead, tighten its pin");
  assert.equal(pins.length, 20);
});
