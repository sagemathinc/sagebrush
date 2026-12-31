import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Moments and entropies of scipy.stats' laws at the far ends of their shapes: very narrow, very wide, nearly another law.
// The values are integrals of the documented densities by mpmath at 40 to 50 digits (each density's own integral came out as 1 to 20
// digits or more), or the closed form written beside them; made for this test, none from SciPy.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8", maxBuffer: 1 << 24 });

const check = `
import warnings
import numpy as np
import scipy.stats as st
warnings.simplefilter("error")
nan, inf = np.nan, np.inf
def far(g, w, rel, tol):
    g, w = np.ravel(np.array(g, dtype=float)).tolist(), np.ravel(np.array(w, dtype=float)).tolist()
    return len(g) != len(w) or not all(a == b or a != a and b != b or abs(a - b) <= max(rel * abs(b), tol) < inf for a, b in zip(g, w))
def check(rows, rel=1e-10):
    bad = []
    for text, want in rows:
        try:
            got = eval(text)
        except Exception as e:
            got = repr(e)[:200]
        if isinstance(got, str) or far(got, want, rel, 0.):
            bad.append((text, got))
    print(len(rows), bad)
def four(rows, tol=1e-9):
    # mean and variance to 1e-10 of themselves, skewness and excess kurtosis to tol
    bad = []
    for text, want in rows:
        try:
            got = eval("st." + text[:-1] + ", moments='mvsk')")
        except Exception as e:
            got = repr(e)[:200]
        if isinstance(got, str) or far(got[:2], want[:2], 1e-10, 0.) or far(got[2:], want[2:], 1e-9, tol):
            bad.append((text, got))
    print(len(rows), bad)
def refused(texts):
    out = []
    for text in texts:
        try:
            out.append((text, eval(text)))
        except NotImplementedError as e:
            if "isn't found to enough digits" not in str(e):
                out.append((text, str(e)))
    print(len(texts), out)
`;

test("mean, variance, skewness and kurtosis of laws on a short interval", () => {
  assert.equal(py(check + `
four([("bradford.stats(1e-4)", [.49999166708330695, .083333333319445833, 3.4639284213694829e-5, -1.1999999986858457]),
      ("bradford.stats(1e-9)", [.49999999991666667, .083333333333333333, 3.464101613405704e-10, -1.2]),
      ("bradford.stats(1e6)", [.072381408411331164, .030952063540649249, 3.1268554995352297, 9.6983162405880688]),
      ("truncexpon.stats(1e-6)", [4.9999991666666664e-7, 8.3333333333329159e-14, 3.4641016151377393e-7, -1.1999999999998343]),
      ("truncpareto.stats(50., 1.001)", [1.0004957523004626, 8.3322649250850237e-8, .017657930230987221, -1.1995711574259129]),
      ("reciprocal.stats(1., 1.0001)", [1.0000499991667083, 8.3333333319427478e-10, 3.4639284213691013e-5, -1.1999999986858457]),
      ("truncweibull_min.stats(100., .5, .51)", [.50653601165229059, 6.9409449803659692e-6, -.66584729895203802, -.57508402695196483])], 2e-9)
`), "7 []\n");
});

test("mean, variance, skewness and kurtosis of narrow laws and of truncated tails", () => {
  // (truncweibull_min from 600 to 1000 with c = 1: an exponential law from 600 on, to 170 digits)
  assert.equal(py(check + `
four([("johnsonsb.stats(10., 2.)", [.0075611697124151688, 1.5840517562207677e-5, 1.6935640345917059, 5.4207014013322019]),
      ("johnsonsb.stats(2., 100.)", [.49500029163708723, 6.248437855386769e-6, 2.9995251283341441e-4, -1.9979007830187186e-4]),
      ("gompertz.stats(1000.)", [9.9900199402388071e-4, 9.9601691648080812e-7, 1.9940327610421835, 5.9523922946584246]),
      ("gompertz.stats(1e-6)", [13.238309131365004, 1.644731982429691, -1.1384019158535173, 2.3856949783370488]),
      ("truncweibull_min.stats(2., 6., 10.)", [6.0822210924359305, .0065865827274767355, 1.9251880191992294, 5.4245418271111367]),
      ("truncweibull_min.stats(1., 600., 1000.)", [601, 1, 2, 6]),
      ("truncpareto.stats(1e-9, 3.)", [1.8204784530741532, .32681510772056607, .37753880743277173, -1.0438072277637627]),
      ("truncpareto.stats(-3., 1e3)", [750.00000074925, 37499.999476124399, -.86066293840642499, .095237974032941016]),
      ("truncpareto.stats([1., 2.], [5., 5.])", [[2.0117973905426255, 1.6666666666666667], [.9526712594058829, .575217873126598], [1.1914239973691094, 1.8970529287792642], [.56559932237867964, 3.5872404444396164]])])
`), "9 []\n");
});

test("mean, variance, skewness and kurtosis where the raw moments nearly cancel", () => {
  assert.equal(py(check + `
four([("loglaplace.stats(500.)", [1.0000040000160001, 8.0002080038400643e-6, .021213773383779262, 3.0011160866581201]),
      ("invweibull.stats(200.)", [1.0029109187759398, 4.1668644108155813e-5, 1.1696917514671664, 2.5484889859237851]),
      ("mielke.stats(1000., 200.)", [1.0104947315269211, 4.7945056258695223e-5, .95503470408590975, 1.9978138939565034]),
      ("gengamma.stats(1e4, 20.)", [1.5848894282877899, 6.2799696281680563e-7, -.008500146648095066, 1.4400412847816638e-4]),
      ("powernorm.stats(1e6)", [-4.8628974861964627, .061506271412830516, -.94547044127214021, 1.588574829736979])], 2e-9)
`), "5 []\n");
});

test("foldnorm far out is a normal law, and one law's row doesn't change another's", () => {
  assert.equal(py(check + `
four([("foldnorm.stats([40., 1e4])", [[40, 1e4], [1, 1], [0, 0], [0, 0]]),
      ("invweibull.stats([200., 3.])", [[1.0029109187759398, 1.3541179394264005], [4.1668644108155813e-5, .84530314083134602], [1.1696917514671664, inf], [2.5484889859237851, nan]])])
s = st.truncexpon.stats([4., 1e-6, 800.], moments="mvsk")
t = [st.truncexpon.stats(b, moments="mvsk") for b in (4., 1e-6, 800.)]
print(all(s[i][j] == t[j][i] for i in range(4) for j in range(3)), t[2] == (1, 1, 2, 6) or np.allclose(t[2], (1, 1, 2, 6), rtol=1e-13))
`), "2 []\nTrue True\n");
});

test("entropy of narrow and of wide laws", () => {
  // (skewcauchy: log(4 pi) at every a; foldnorm(40): the normal law's, log(2 pi e)/2; bradford: -c^2/24 at small c; truncpareto to 1e200: the Pareto law's,
  //  1/b + 1 - log b; reciprocal: log((b - 1) sqrt b) at b near 1; kstwo: uniform on (1/2, 1) for n = 1, two straight lines for n = 2)
  assert.equal(py(check + `
check([("st.skewcauchy.entropy([.5, 0.])", [np.log(4 * np.pi)] * 2), ("st.foldnorm.entropy(40.)", np.log(2 * np.pi * np.e) / 2), ("st.truncexpon.entropy([1e-6, 1e5])", [-13.815510557964316, 1]),
       ("st.truncpareto.entropy([2., 1e-9, 50., -3., 1., 2.], [1e200, 3., 1.001, 1e3, 5., 5.])", [1.5 - np.log(2), .64335397185017478, -6.9078635390362613, 6.4758096421651835, .97213749246874006, .56485108586553701]),
       ("st.reciprocal.entropy(1., 1.0001)", -9.2103403723929179), ("st.gompertz.entropy([1000., 1e-6])", [-5.9087542809761609, 1.5772014265992706]),
       ("st.truncweibull_min.entropy([2., 100., 1.], [6., .5, 600.], [10., .51, 1000.])", [-1.498429558310318, -4.7509955394849761, 1]), ("st.truncnorm.entropy([10., -12.], [12., -10.])", [-1.3218804528580838] * 2),
       ("st.kappa3.entropy(300.)", .024500638233405059), ("st.fatiguelife.entropy(1e-3)", -5.4888168707774174), ("st.alpha.entropy(40.)", -5.9581947878609732), ("st.invweibull.entropy(200.)", -3.7182156233219962),
       ("st.kstwo.entropy([1, 2])", [-np.log(2), .5 - 1.5 * np.log(2)])], 1e-9)
print(abs(st.bradford.entropy(1e-9)) < 1e-15, abs(st.bradford.entropy(1e-4) + 1e-8 / 24) < 1e-13)
`), "13 []\nTrue True\n");
});

test("entropy where the density has a pole or almost all its mass at an end", () => {
  assert.equal(py(check + `
check([("st.exponpow.entropy([2., .05])", [.159160454115939710, -13.6495049747342077]), ("st.betaprime.entropy([5., .01], [6., 6.5])", [.763117127038603303, -96.7379002119703495]),
       ("st.rdist.entropy([1.6, 4., .01])", [.673435895264530396, .568054377998556975, -192.331618649934476]),
       ("st.johnsonsb.entropy([1., -30., 0., 0., 0.], [2., 1., .05, .0011, .0009])", [-.77969046455552007, -28.5810614667956358, -11.6084563344614806, -717.119660809728632, -878.107527783872240]),
       ("st.crystalball.entropy(1., 6.1)", 1.74096837665396162), ("st.powernorm.entropy(1e6)", -.041933908425247933)], 1e-9)
`), "6 []\n");
});

test("moments of high order of laws with heavy tails, and exponweib's tail near 0", () => {
  // (gibrat: e^(n^2/2); johnsonsu(0, 1): the mean of sinh(z)^6, (e^18 - 6 e^8 + 15 e^2 - 10)/32; lomax: n!/((c - 1) ... (c - n)); truncpareto: b (c^(n-b) - 1)/(n - b)/(1 - c^-b);
  //  exponweib: 1 - (1 - exp(-x^c))^a, by mpmath)
  assert.equal(py(check + `
check([("st.gibrat.moment(6)", np.exp(18)), ("st.johnsonsu.moment(6, 0., 1.)", (np.exp(18) - 6 * np.exp(8) + 15 * np.exp(2) - 10) / 32), ("st.lomax.moment(5, [4.5, 7.5])", [inf, .08524808524808525]),
       ("st.alpha.moment(5, 40.)", inf), ("st.alpha.mean(3.)", inf), ("st.truncpareto.moment(5, [1e-9, 5., 1.], [3., 3., 1e100])", [44.055578553150046, 1215 * np.log(3) / 242, inf]), ("st.truncpareto.moment(2, [1., 2.], 5.)", [5, 3.3529956509043758]),
       ("st.truncexpon.moment(5, [1e-6, 800.])", [1.666666071428621e-31, 120]), ("st.exponpow.var(.05)", 1401349850150.7043684), ("st.exponweib.sf(1e-6, .2, 4.)", .99998415106807538887)], 1e-9)
`), "10 []\n");
});

test("what isn't found to enough digits is refused in words, and its neighbours are answered", () => {
  assert.equal(py(check + `
refused(["st.johnsonsb.stats(-30., 1., moments='mvsk')", "st.truncnorm.entropy(1e6, 1e7)", "st.reciprocal.stats(1., 1 + 1e-12, moments='mvsk')"])
check([("st.reciprocal.entropy(1., 1 + 2.**-40)", -40 * np.log(2)), ("st.johnsonsb.entropy(-30., 1.)", -28.5810614667956358)], 1e-9)
`), "3 []\n2 []\n");
});

test("truncweibull_min on a very short interval", () => {
  // (the central moments about the middle of the interval)
  assert.equal(py(check + `
four([("truncweibull_min.stats(3., 1., 1.001)", [1.000499916333332, 8.3333306908246645e-8, 3.4779577384268103e-4, -1.1999995586372845]),
      ("truncweibull_min.stats(3., .5, .50001)", [.50000500002708285, 8.3333333325118417e-12, -1.1258139724232156e-5, -1.1999999997872564]),
      ("truncweibull_min.stats(2., 1., 1.01)", [1.0049915420138343, 8.3332073534699174e-6, .0035159156397829824, -1.1999726773100373]),
      ("truncweibull_min.stats(1., .1, .1001)", [.10004999916666667, 8.3333333291648311e-10, 3.4641016149861623e-5, -1.1999999983428571])], 1e-9)
check([("st.truncweibull_min.moment(5, [.01, 2.], 0., [5., 3.])", [3.60323564585918, 3.28397572630932])], 1e-9)
`), "4 []\n1 []\n");
});

test("laws in a corner: far off 1, narrow, or over many powers of ten", () => {
  // (dpareto_lognorm: a normal law plus and less an exponential one, in the logarithm; kappa3: log(a)/a + (1 + 1/a) (psi(1 + 1/a) + Euler's constant);
  //  kappa4(-3, 0): -log(expm1(-3 log q)/3), whose moments exist in all orders)
  assert.equal(py(check + `
check([("st.johnsonsb.entropy(23.21, 1.714)", -12.6613179763048107), ("st.alpha.entropy(57.27)", -6.6763102883040455), ("st.mielke.entropy(116.5, .1938)", 39.2107380395650931),
       ("st.dpareto_lognorm.entropy(30.19, .01822, 6.072, 100.3)", 29.65394825271623), ("st.fatiguelife.entropy(994.3)", 2.74474815983014227), ("st.exponweib.entropy(198.5, .1315)", 15.1483963590138876),
       ("st.kappa3.entropy([.0268, .2, 1., 300., 1e6, 1e-3, 1e12])", [26.2455739784367883, 5.65281043782949813, 2, .0245006382334050594, 1.54604450676895445e-5, 585.201052428758206, 2.92759551827772175e-11]),
       ("st.kappa4.ppf([1e-200, .3], -3., 0.)", [-(600 * np.log(10) - np.log(3)), -np.log(np.expm1(-3 * np.log(.3)) / 3)])], 1e-9)
four([("johnsonsb.stats(23.21, 1.714)", [1.55936768928828713e-6, 9.86012490474508164e-13, 2.16855568278247432, 9.38123140105499624]), ("exponweib.stats(11.74, 5.742)", [1.20320104606037107, .00678545066475037292, .166652512785626787, .0668025599985670137]),
      ("truncexpon.stats(19.08)", [.999999901317610289, .999998117139994577, 1.99996972352257281, 5.9993371433747149]), ("gompertz.stats(74.75)", [.0132035634392894829, 1.69903048075466488e-4, 1.92512000696011009, 5.42085603263635292]),
      ("bradford.stats(.0235)", [.498064340229618698, .0833325839737334451, .00804642963345941935, -1.19992908875967249]), ("exponpow.stats(7.277)", [.893076624831053591, .0142498058223920033, -1.00603399149717544, 1.16625227266538797])])
`), "8 []\n6 []\n");
});

test("moments that are infinite", () => {
  // (from the power of x in the tail: x^-(c+1) for burr and fisk, x^-(c d+1) for burr12, x^-(a+1) for kappa3; the finite mean of kappa3(1.5) by mpmath)
  assert.equal(py(check + `
check([("st.burr.moment(5, [4.51, 5.], [3.64, 1.])", [inf, inf]), ("st.fisk.moment(5, 3.55)", inf), ("st.kappa3.moment(5, [4.33, nan])", [inf, nan]), ("st.burr12.moment(5, 32.2, .0849)", inf),
       ("st.burr.stats(.42, 298., moments='mvsk')", [inf, inf, nan, nan]), ("st.fisk.stats([.5, 1.5, 2.5])[1]", [inf, inf, 2.5299867266332676]), ("st.burr12.stats(1., 1.5)", [2, inf]),
       ("st.kappa3.stats([.5, 1.5])", [[inf, 2.31495165074327643], [inf, inf]])])
`), "8 []\n");
});

test("crystalball's entropy, and its infinite moments on the left", () => {
  // (integrals of the density by mpmath, the power tail in the logarithm of its base)
  assert.equal(py(check + `
check([("st.crystalball.entropy([2., 2., 1.76, 1., 1.5, 1., 1.], [2., 1.5, 2., 2.0269, 2.03, 1.05, 6.1])", [1.580589658980233, 1.768905843793786, 1.681765559997286, 2.318776642160665, 1.829636116681673, 21.19418442139898, 1.740968376653962]),
       ("st.crystalball.stats(1., 1.5, moments='mvsk')", [-inf, inf, nan, nan]), ("st.crystalball.mean(1., 1.5)", -inf), ("st.crystalball.moment(5, 1., 5.5)", -inf), ("st.crystalball.moment(6, 1., 5.5)", inf)], 1e-12)
`), "5 []\n");
});

test("a mean stands where the variance is infinite, and kappa4 with an exponential tail", () => {
  // (kappa4's entropies: integrals of the density over y = (1 - k x)^(1/k) by mpmath)
  // (closed forms by mpmath: kappa3 a^(1/a - 1) B(2/a, 1 - 1/a); betaprime a/(b - 1); invweibull Gamma(1 - 1/c); loglaplace c^2/(c^2 - 1);
  //  burr12 d B(1 + 1/c, d - 1/c); mielke Gamma((k + 1)/s) Gamma(1 - 1/s)/Gamma(k/s))
  assert.equal(py(check + `
check([("st.kappa3.mean(1.03)", 33.3697608658548295), ("st.kappa3.stats(1.045)", [22.2753059130420627, inf]), ("st.betaprime.mean(2., 1.005)", 400), ("st.betaprime.stats(2., 1.005)", [400, inf]),
       ("st.invweibull.mean(1.005)", 200.427682670189669), ("st.invweibull.stats(1.005)", [200.427682670189669, inf]), ("st.loglaplace.mean(1.01)", 50.7512437810945274), ("st.burr12.mean(1.01, 1.)", 100.016127044018236),
       ("st.mielke.mean(2., 1.01)", 197.086631536356707), ("st.kappa4.stats(-3., 0., moments='mvsk')", [-1.45620582645116377, 11.7405311922753205, -1.31047088471097591, 3.58878043474347013]),
       ("st.kappa4.entropy([5., 3.02, 12., 1.05, .3, 0., -.391, 1e-10, -1e-10], [3.02, .3, .7, 1.05, 1.5, .4, 1.28, .2, .2])", [-7.83317963510175878, -0.936387790915765074, -10.2157349041213878, -0.100880587787381255, 0.340109745436890442, 1.34632939894091972, 1.28763576218824234, 1.46177253186122629, 1.46177253198122629])], 1e-10)
`), "11 []\n");
});

test("burr and fisk with a large c, and their infinite moments of every order", () => {
  // (the raw moments d B(d + n/c, 1 - n/c) by mpmath at 60 digits)
  assert.equal(py(check + `
four([("fisk.stats(5000.)", [1.0000000657973657, 1.31594763445643364e-7, .00174124787194799631, 1.20000747157835979]), ("fisk.stats(1e5)", [1.00000000016449341, 3.28986813607756399e-10, 8.70623695435278293e-5, 1.20000001867893134]),
      ("burr.stats(506.592, 1.03178)", [1.00010713449159689, 1.25381654527662137e-5, .0506116037152953558, 1.18764422927142202])], 3e-8)
check([("st.burr.moment(3, 3., 1.)", inf), ("st.burr.moment(4, 3.5, 1.)", inf), ("st.fisk.moment(3, 2.5)", inf), ("st.kappa3.moment(3, [2.5, nan])", [inf, nan]), ("st.burr.stats([2.5, 3.5], 1., moments='sk')", [[inf, 7.63622721075806576], [nan, inf]])])
`), "3 []\n5 []\n");
});
