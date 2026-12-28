# scipy.optimize.isotonic_regression, and the Python side of engine/algo-metrics-calibration that scikit-learn's isotonic and
# calibration modules call, against SciPy 1.18.1 and scikit-learn 1.9.1, whose output (this program under CPython) is
# metrics_calibration.expected.
import numpy as np
from scipy.optimize import isotonic_regression
try:
    from _packs import metrics_calibration as side
except ImportError:
    side = None
    from sklearn.calibration import _sigmoid_calibration, _TemperatureScaling, calibration_curve
    from sklearn.isotonic import IsotonicRegression, check_increasing


def show(tag, *arrays, digits=10):
    # (+ 0.0: no sign of zero)
    print(tag, *["[" + " ".join("%.*g" % (digits, v + 0.0) for v in np.ravel(a).tolist()) + "]" for a in arrays])


def error(tag, f):
    try:
        print(tag, f())
    except Exception as e:
        print(tag, type(e).__name__, e)


def regression(tag, *args, **kwargs):
    r = isotonic_regression(*args, **kwargs)
    show(tag, r.x, r.weights, r.blocks)
    return r


r = np.random.RandomState(3)
y = [1.5, 1.0, 4.0, 6.0, 5.7, 5.0, 7.8, 9.0, 7.5, 9.5, 9.0]
a = regression("scipy's example", y)
print(type(a).__name__, sorted(a), a.x.dtype, a.weights.dtype, a.blocks.dtype)
regression("falling", y[::-1], increasing=False)
regression("falling, of a rising list", [1, 2, 3, 1], increasing=False)
regression("weights", [3, 1, 2, 5, 4], weights=[1, 2, 3, 4, 5])
regression("ties", [1, 1, 2, 2])
regression("empty", [])
regression("a number", 3)
regression("booleans", [True, False, True])
regression("float32", np.array([0.5, 0.25, 0.75], dtype=np.float32))
steps = r.standard_normal(40)
steps.flags.writeable = False
regression("every other, read-only", steps[::2])
regression("reversed", steps[::-1], weights=np.arange(1, 41))
regression("the weights' unit doesn't count", [2, 1, 3], weights=[2e150, 1e150, 1e150])
for k in range(20):
    n = r.randint(2, 300)
    v = r.standard_normal(n).cumsum() if k % 2 else r.randint(0, 9, n)
    w = r.random_sample(n) + 0.01 if k % 3 else None
    b = isotonic_regression(v, weights=w, increasing=k % 4 < 2)
    show("random %d" % k, b.blocks[:6], b.x[:3], b.x[-2:], b.weights[:3], [b.x.sum(), b.weights.sum(), len(b.blocks)])
error("two rows", lambda: isotonic_regression([[1, 2], [2, 1]]))
error("weight 0", lambda: isotonic_regression([1, 2], weights=[0, 1]))
error("weights' length", lambda: isotonic_regression([1, 2], weights=[1]))
error("by position", lambda: isotonic_regression([1, 2], [1, 1]))


def isotonic(x, y, w, increasing, low, high, points, clip):
    if side:
        a, b = side.isotonic_fit(x, y, w, increasing, low, high)
        return a, b, side.isotonic_values(a, b, points, clip)
    m = IsotonicRegression(increasing=increasing, y_min=low, y_max=high, out_of_bounds="clip" if clip else "nan").fit(x, y, w)
    return m.X_thresholds_, m.y_thresholds_, m.predict(points)


for k in range(12):
    n = [1, 2, 5, 60][k % 4]
    x = np.round(r.standard_normal(n), 1)
    v = r.standard_normal(n) + (x if k % 2 else -x)
    w = [None, r.random_sample(n) + 0.1, np.append(r.randint(0, 3, n - 1), 1.0)][k % 3]
    show("isotonic %d" % k, *isotonic(x, v, w, k % 5 > 0, *((-0.5, 0.5) if k % 6 == 5 else (None, None)), [-9, -0.4, 0, 0.33, 9], k % 2 == 0))


def increases(x, y):
    return side.increases(x, y) if side else bool(check_increasing(x, y))


import warnings
warnings.simplefilter("ignore")
print("increases", [increases(r.randint(0, 4, n) + np.eye(1, n)[0], r.randint(0, 4, n) + np.eye(1, n)[0]) for n in range(2, 30)])


def sigmoid(f, positive, w, points):
    if side:
        a, b, parts = side.sigmoid_fit(f, positive, w)
        return a, side.sigmoid_values(parts, points)
    # (the same function of moved scores: scikit-learn's optimizer needs them near 0, and of a size near 1)
    f, points = np.asarray(f, dtype=float), np.asarray(points, dtype=float)
    middle, size = f.mean(), np.ptp(f) or 1.0
    a, b = _sigmoid_calibration((f - middle) / size, np.asarray(positive, dtype=float), w)
    return a / size, 1 / (1 + np.exp(a * (points - middle) / size + b))


for k in range(8):
    f = r.standard_normal(50) * [1, 10, 0.1, 1][k % 4]
    positive = r.random_sample(50) < 1 / (1 + np.exp(-3 * f / abs(f).max()))
    show("sigmoid %d" % k, *sigmoid(f, positive, r.random_sample(50) if k % 2 else None, f[:4]), digits=4)
# (A f + B with A and B rounded, and an optimizer that starts from f itself, both fail here)
far = 1e6 + np.arange(40) / 1000
show("sigmoid far from 0", *sigmoid(far, np.arange(40) * 7 % 11 < np.arange(40) / 5, None, far[[0, 39]]), digits=4)
farther = 2.0 ** 50 + np.arange(40) / 4
show("sigmoid farther", *sigmoid(farther, np.arange(40) * 7 % 11 < np.arange(40) / 5, None, farther[[0, 39]]), digits=4)
show("sigmoid, one class", sigmoid([1.0, 2.0, 3.0], [True] * 3, None, [5.0])[1], digits=6)


def temperature(z, labels, w, probabilities, points):
    if side:
        beta = side.temperature_fit(z, labels, w, probabilities)
        return beta, side.temperature_values(beta, points, probabilities)
    m = _TemperatureScaling()
    if probabilities and z.shape[1] == 1:
        z, points = np.hstack([1 - z, z]), np.hstack([1 - points, points])
    m.fit(z, labels, w)
    return m.beta_, m.predict(points)


for k in range(9):
    columns = [1, 3, 5][k % 3]
    z = 2 * r.standard_normal((80, columns))
    best = (z[:, 0] > 0).astype(int) if columns == 1 else z.argmax(axis=1)
    labels = np.where(r.random_sample(80) < 0.7, best, r.randint(0, max(columns, 2), 80))
    if k % 2:
        z = 1 / (1 + np.exp(-z)) if columns == 1 else np.exp(z) / np.exp(z).sum(axis=1)[:, None]
    show("temperature %d" % k, *temperature(z, labels, r.random_sample(80) if k > 4 else None, k % 2 == 1, z[:2]), digits=5)


def curve(p, positive, bins, quantile):
    if side:
        return side.curve(p, positive, bins, quantile)[:2]
    return calibration_curve(positive, p, n_bins=bins, strategy="quantile" if quantile else "uniform", pos_label=True)


for k in range(12):
    # (scores on edges too: 3 * (1/10) is more than 0.3)
    p = r.randint(0, 11, 70) / 10 if k % 3 else r.random_sample(70)
    show("curve %d" % k, *curve(p, r.random_sample(70) < p, [1, 3, 10, 25][k % 4], k % 2 == 1))


def errors(p, positive, bins, exact):
    if side:
        return side.curve(p, positive, bins, exact=exact)[2:]
    # (by the definition of Guo et al. 2017, with Python's fractions)
    from fractions import Fraction as F
    kept = {}
    for q, y in zip(p, positive):
        q = F(q)
        j = next(j for j in range(bins) if q <= F(j + 1, bins)) if exact else sum(F(i * (1 / bins)) < q for i in range(1, bins))
        kept.setdefault(j, []).append((q, int(y)))
    off = [abs(sum(q - y for q, y in kept[j])) for j in sorted(kept)]
    count = [len(kept[j]) for j in sorted(kept)]
    return count, float(sum(off) / len(p)), float(max(o / c for o, c in zip(off, count)))


p = [i / 10 for i in range(11)] * 3
for exact in (True, False):
    show("calibration errors, exact edges %s" % exact, *errors(p, [i * 7 % 10 < 4 for i in range(33)], 10, exact))


def refused_halfway():
    # what the kernels say they need: a call that starts isn't refused for memory later (near the bound, where little more is there)
    if not side:
        return 0
    import _algos
    import _skltree
    bad = 0
    _skltree._test_bound(40 << 20)
    try:
        for name, n in (("regression", 360000), ("isotonic", 160000), ("values", 360000), ("increases", 240000), ("sigmoid", 280000),
                        ("sigmoid-values", 480000), ("temperature", 240000), ("softmax", 400000), ("softmax", 200001),
                        ("curve", 360000), ("curve", 1000)):
            v = np.arange(float(n)) / n
            yes = (np.arange(n) % 3 > 0).astype(np.uint8)
            arrays, numbers = {
                "regression": ((v, None), (1,)), "isotonic": ((v, v, None), (1, np.nan, np.nan)), "values": ((v[:9], v[:9], v), (0,)),
                "increases": ((v, v), ()), "sigmoid": ((v, yes, None), ()), "sigmoid-values": ((v[:5], v), ()),
                "temperature": ((v, yes.astype(np.uint32), None), (1, 2, 0.1, 9)), "softmax": ((v,), (n % 2 or 4, 2 if n % 2 else 1, 2)),
                "curve": ((v, yes), (400000 if n == 1000 else 100, n > 1000, 1))}[name]
            _algos.room("metrics", "calibration-" + name, [0 if a is None else a.size for a in arrays], numbers)
            try:
                assert type(_algos.call("metrics", "calibration-" + name, arrays, numbers)) is tuple
            except MemoryError:
                bad += 1
    finally:
        _skltree._test_bound(None)
    return bad


print("refused after the start:", refused_halfway())

# weights and values of very different sizes
for y, w in (([2., 0., 1e250], [1e-90] * 3), ([3e-5, 1e-5, 1e200], [1e-99, 3e-99, 1]), ([2., 0., 5.], [1e99, 1e99, 1e-99])):
    s = isotonic_regression(y, weights=w)
    print("far apart", ["%.10g" % v for v in s.x])
