import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// The fast paths of scipy.stats' pearsonr and linregress (#17197): a plain call (two 1-d float64 or integer
// samples, the default axis, nan_policy and keepdims) skips the general path's layers (the axis/nan_policy
// decorator, _promote_float, _vecdot, _lay, _stdtr's distribution call), counted here, not timed; every other
// call takes the general path; and the fast path's results are the general path's to the bit (the general path
// taken by naming axis=-1, the same axis of a 1-d sample).

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) => spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 300000 });

// (each general-path layer wrapped by a counter; calls() the counts since the last call, the layers entered)
const SETUP = `
import warnings
import numpy as np
import scipy.stats as st
import _scipy_stats_py as m
_counts = {}
def _counted(name):
    f = getattr(m, name)
    def g(*a, **k):
        _counts[name] = _counts.get(name, 0) + 1
        return f(*a, **k)
    setattr(m, name, g)
for _name in ("_axis_nan_policy", "_linregress", "_promote_float", "_vecdot", "_lay", "_stdtr", "_anp_shapes",
              "_pearsonr_finish", "_demean"):
    _counted(_name)
_t_cdf = st.t.cdf
def _t_cdf_counted(*a, **k):
    _counts["t.cdf"] = _counts.get("t.cdf", 0) + 1
    return _t_cdf(*a, **k)
st.t.cdf = _t_cdf_counted
def calls():
    c = dict(_counts)
    _counts.clear()
    return c
rng = np.random.RandomState(3)
x = rng.normal(size=40)
y = 2 * x + rng.normal(size=40)
`;

test("plain 1-d calls of pearsonr and linregress enter none of the general path's layers", () => {
  const r = run(SETUP + `
plain = [("float64", x, y), ("int64", np.round(x * 10).astype(np.int64), np.round(y * 10).astype(np.int64)),
         ("int32 and float64", np.round(x * 10).astype(np.int32), y), ("strided", np.repeat(x, 2)[::2], y),
         ("n=3", x[:3], y[:3]), ("n=1000", rng.normal(size=1000), rng.normal(size=1000))]
for name, a, b in plain:
    for alt in ("two-sided", "less", "greater"):
        with warnings.catch_warnings():
            warnings.simplefilter("error")
            res = st.pearsonr(a, b, alternative=alt)
            res.confidence_interval()
            st.linregress(a, b, alternative=alt).slope
            st.linregress(a, b, alt).slope
        print(name, alt, calls())
`);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  assert.equal(lines.length, 18, r.stdout);
  for (const line of lines) assert.match(line, / \{\}$/);
});

test("every other call takes the general path", () => {
  const r = run(SETUP + `
xn = x.copy(); xn[5] = np.nan
yi = y.copy(); yi[0] = np.inf
cases = [("float32", (x.astype(np.float32), y.astype(np.float32)), {}),
         ("float32 and float64", (x.astype(np.float32), y), {}),
         ("nan", (xn, y), {}), ("inf", (x, yi), {}), ("constant", (np.full(40, 0.1), y), {}),
         ("nearly constant", (1e9 + 1e-7 * x, y), {}), ("overflow", (x * 1e308, y), {}),
         ("lists", (list(x), list(y)), {}), ("2-d", (x.reshape(1, -1), y.reshape(1, -1)), {}),
         ("bool", (x > 0, y), {}), ("n=1", (x[:1], y[:1]), {}),
         ("axis=-1", (x, y), {"axis": -1}), ("axis=None", (x, y), {"axis": None})]
for name, args, kw in cases:
    for f in (st.pearsonr, st.linregress):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            try:
                f(*args, **kw)
            except Exception as e:
                pass
        c = calls()
        print(name, f.__name__, "general" if c else "fast")
for kw in ({"nan_policy": "omit"}, {"nan_policy": "raise"}, {"keepdims": True}):
    st.linregress(x, y, **kw)
    print(kw, "general" if calls() else "fast")
`);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  assert.equal(lines.length, 29, r.stdout);
  for (const line of lines) assert.match(line, / general$/, line);
});

test("the fast paths' results are the general path's to the bit, warnings included", () => {
  const r = run(SETUP + `
def show(f):
    with warnings.catch_warnings(record=True) as ws:
        warnings.simplefilter("always")
        try:
            res = f()
        except Exception as e:
            res = e
    if isinstance(res, Exception):
        out = [type(res).__name__, str(res)]
    elif hasattr(res, "intercept_stderr"):
        out = [repr(v) for v in res] + [repr(res.intercept_stderr)]
    else:
        ci = res.confidence_interval(0.9)
        out = [repr(res.statistic), repr(res.pvalue), repr(ci.low), repr(ci.high)]
    return out + ["%s: %s" % (w.category.__name__, w.message) for w in ws]
n_same = n_fast = 0
for n in (2, 3, 5, 16, 40, 1000):
    for seed in range(3):
        g = np.random.RandomState(seed)
        a = g.normal(size=n)
        b = 2 * a + g.normal(size=n)
        for xs, ys in ((a, b), (a, 3 * a + 1), (a, -a), (np.round(a * 5).astype(np.int64), b), (1e6 + a, b),
                       (a * 1e-300, b * 1e-300), (a * 1e300, b), (np.full(n, 0.1), b), (a, np.zeros(n))):
            for alt in ("two-sided", "less", "greater", "bogus"):
                for f in (st.pearsonr, st.linregress):
                    fast = show(lambda: f(xs, ys, alternative=alt))
                    n_fast += not calls()
                    general = show(lambda: f(xs, ys, alternative=alt, axis=-1))
                    calls()
                    if fast != general:
                        print("DIFF", f.__name__, n, seed, alt, fast, general)
                    else:
                        n_same += 1
print(n_same, n_fast > 600)
`);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "1296 True");
});
