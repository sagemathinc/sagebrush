# DecisionTreeRegressor: the fitted tree_ arrays, predictions and leaves to the
# bit for each criterion, random_state's feature draws, constant and duplicate
# features (ties), sample weights, multi-output targets, the stopping
# parameters, depth-first and best-first growth, a few hundred random cases,
# and the parameter and fit-time errors.
import hashlib
import warnings

import numpy as np
import pandas as pd
from sklearn.tree import DecisionTreeRegressor
from _cases import case, digest, sorted_sets


def hx(a):
    return [float(x).hex() for x in np.asarray(a, dtype=np.float64).ravel().tolist()]


def caught(fn):
    """fn's result and the warnings it emitted (category and message, in order)."""
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        value = fn()
    return value, [(x.category.__name__, str(x.message)) for x in w]


def tree_arrays(m):
    t = m.tree_
    return {
        "node_count": t.node_count, "max_depth": t.max_depth, "n_leaves": int(t.n_leaves),
        "children_left": t.children_left.tolist(), "children_right": t.children_right.tolist(),
        "feature": t.feature.tolist(), "threshold": hx(t.threshold), "value": hx(t.value),
        "value_shape": t.value.shape, "impurity": hx(t.impurity), "n_node_samples": t.n_node_samples.tolist(),
        "weighted_n_node_samples": hx(t.weighted_n_node_samples),
        "missing_go_to_left": t.missing_go_to_left.tolist(),
    }


def full(m, X):
    d = tree_arrays(m)
    d["importances"] = hx(m.feature_importances_)
    d["predict"] = hx(m.predict(X))
    d["apply"] = m.apply(X).tolist()
    d["fitted"] = (m.n_features_in_, m.n_outputs_, m.max_features_, m.get_depth(), int(m.get_n_leaves()))
    return d


def short(m, X):
    """One line: the tree's size and the sha256 of all its arrays and its predictions on X."""
    t = m.tree_
    h = hashlib.sha256()
    for a in (t.children_left, t.children_right, t.feature, t.threshold, t.value, t.impurity, t.n_node_samples,
              t.weighted_n_node_samples, m.feature_importances_, m.predict(X), m.apply(X)):
        h.update(repr(digest(a)).encode())
    return (t.node_count, t.max_depth, h.hexdigest()[:20])


# ---- a small dataset, each criterion ----
X0 = np.array([[0.5, 2.0, -1.0], [1.5, 1.0, 0.0], [2.5, 2.0, 1.0], [3.5, 0.0, 0.0], [4.5, 1.0, -1.0],
               [5.5, 2.0, 1.0], [6.5, 0.0, 0.0], [7.5, 1.0, 1.0], [8.5, 2.0, -1.0], [9.5, 0.0, 0.0],
               [0.25, 3.0, 2.0], [1.75, 3.0, -2.0]])
y0 = np.array([1.0, 2.0, 1.5, 4.0, 3.0, 2.5, 6.0, 5.0, 7.5, 8.0, 0.5, 1.25])
for crit in ("squared_error", "absolute_error", "poisson"):
    case("small.%s" % crit, lambda: full(DecisionTreeRegressor(criterion=crit, random_state=0).fit(X0, y0), X0))
    case("small.%s.depth2" % crit, lambda: full(DecisionTreeRegressor(criterion=crit, max_depth=2, random_state=0).fit(X0, y0), X0))
    case("small.%s.best-first" % crit,
         lambda: full(DecisionTreeRegressor(criterion=crit, max_leaf_nodes=4, random_state=3).fit(X0, y0), X0))
    case("small.%s.weighted" % crit, lambda: full(DecisionTreeRegressor(criterion=crit, random_state=0).fit(
        X0, y0, sample_weight=[1, 2, 0, 1, 3, 0.5, 1, 0, 2, 1, 1, 4]), X0))
case("small.predict-new", lambda: hx(DecisionTreeRegressor(random_state=0).fit(X0, y0).predict(
    [[0.0, 0.0, 0.0], [5.0, 1.0, 0.5], [100.0, -3.0, 9.0], [4.0, 1.0, -1.0]])))
case("small.score", lambda: float(DecisionTreeRegressor(max_depth=2, random_state=0).fit(X0, y0).score(X0, y0)).hex())
case("small.list", lambda: short(DecisionTreeRegressor(random_state=0).fit(X0.tolist(), y0.tolist()), X0))
case("small.y-2d", lambda: full(DecisionTreeRegressor(max_depth=2, random_state=0).fit(X0, y0.reshape(-1, 1)), X0))
case("small.y-int", lambda: full(DecisionTreeRegressor(criterion="poisson", random_state=0).fit(X0, [1, 0, 2, 3, 0, 1, 5, 4, 6, 7, 0, 1]), X0))
case("small.X-int", lambda: short(DecisionTreeRegressor(random_state=0).fit(X0.astype(np.int64), y0), X0))
case("small.X-float32", lambda: short(DecisionTreeRegressor(random_state=0).fit(X0.astype(np.float32), y0), X0))
case("small.X-fortran", lambda: short(DecisionTreeRegressor(random_state=0).fit(np.asfortranarray(X0), y0), X0))
case("small.repr", lambda: repr(DecisionTreeRegressor(max_depth=3, random_state=1, criterion="poisson")))
case("small.params", lambda: sorted(DecisionTreeRegressor().get_params().items()))
case("small.tree-attrs", lambda: (lambda t: (t.n_features, t.n_outputs, t.max_n_classes, t.n_classes.tolist(),
                                             t.capacity, t.node_count))(DecisionTreeRegressor(random_state=0).fit(X0, y0).tree_))
case("small.dtypes", lambda: (lambda t: [str(a.dtype) for a in (t.children_left, t.children_right, t.feature,
                                                                  t.threshold, t.value, t.impurity, t.n_node_samples,
                                                                  t.weighted_n_node_samples, t.missing_go_to_left)])(
    DecisionTreeRegressor(random_state=0).fit(X0, y0).tree_))
case("small.tree-predict", lambda: hx(DecisionTreeRegressor(max_depth=2, random_state=0).fit(X0, y0).tree_.predict(X0.astype(np.float32))))
case("small.tree-unnormalized", lambda: hx(DecisionTreeRegressor(max_depth=3, random_state=0).fit(X0, y0).tree_.compute_feature_importances(normalize=False)))

# ---- friedman_mse: deprecated, mapped to squared_error in __init__ ----
case("friedman.warning", lambda: (lambda r: (r[0].criterion, r[1]))(caught(lambda: DecisionTreeRegressor(criterion="friedman_mse"))))
case("friedman.same-tree", lambda: tree_arrays(DecisionTreeRegressor(criterion="friedman_mse", random_state=0).fit(X0, y0))
     == tree_arrays(DecisionTreeRegressor(criterion="squared_error", random_state=0).fit(X0, y0)))
case("friedman.fit-no-warning", lambda: caught(lambda: DecisionTreeRegressor(random_state=0).fit(X0, y0).tree_.node_count))
case("friedman.set_params", sorted_sets(lambda: DecisionTreeRegressor(random_state=0).set_params(criterion="friedman_mse").fit(X0, y0)))

# ---- random_state: the feature draws, with max_features < n_features ----
r = np.random.RandomState(5)
X1 = np.round(r.rand(60, 6) * 8) / 2  # (values on a half grid: many ties)
y1 = X1[:, 0] - 2 * X1[:, 3] + np.round(r.rand(60) * 4) / 4
for crit in ("squared_error", "absolute_error", "poisson"):
    yc = y1 - y1.min() + 0.5 if crit == "poisson" else y1
    for seed in (0, 1, 42, 2 ** 31 - 2):
        for mf in (1, 2, 4):
            case("rs.%s.%d.mf%d" % (crit, seed, mf), lambda: short(
                DecisionTreeRegressor(criterion=crit, max_features=mf, random_state=seed).fit(X1, yc), X1))
    case("rs.%s.full" % crit, lambda: full(DecisionTreeRegressor(criterion=crit, max_features=2, random_state=42,
                                                                  max_depth=4).fit(X1, yc), X1))


def with_instance():
    rs = np.random.RandomState(7)
    a = short(DecisionTreeRegressor(max_features=3, random_state=rs).fit(X1, y1), X1)
    b = short(DecisionTreeRegressor(max_features=3, random_state=rs).fit(X1, y1), X1)
    return a, b, rs.randint(0, 1000)


case("rs.instance", with_instance)
case("rs.instance-best-first", lambda: short(DecisionTreeRegressor(max_features=2, max_leaf_nodes=9,
                                                                   random_state=np.random.RandomState(3)).fit(X1, y1), X1))

# ---- constant and duplicate features: ties between features, constant-feature bookkeeping ----
r = np.random.RandomState(11)
a = np.round(r.rand(40) * 6)
b = r.rand(40)
X2 = np.column_stack([np.full(40, 3.0), a, b, a, np.zeros(40), a, b * 2, np.full(40, -1.0)])
y2 = a * 1.5 + (b > 0.5) + np.round(r.rand(40) * 3)
for seed in (0, 1, 42, 123):
    for mf in (1, 2, 3, 5, None):
        case("const.%d.%s" % (seed, mf), lambda: short(DecisionTreeRegressor(max_features=mf, random_state=seed).fit(X2, y2), X2))
    case("const.%d.best-first" % seed, lambda: short(DecisionTreeRegressor(max_features=3, max_leaf_nodes=6,
                                                                           random_state=seed).fit(X2, y2), X2))
    case("const.%d.mae" % seed, lambda: short(DecisionTreeRegressor(criterion="absolute_error", max_features=2,
                                                                    random_state=seed).fit(X2, y2), X2))
case("const.full", lambda: full(DecisionTreeRegressor(max_features=2, random_state=0, max_depth=3).fit(X2, y2), X2))
case("const.all-constant", lambda: full(DecisionTreeRegressor(random_state=0).fit(np.ones((6, 3)), [1.0, 2, 3, 4, 5, 6]), np.ones((2, 3))))
case("const.pure-y", lambda: full(DecisionTreeRegressor(random_state=0).fit(X0, np.full(12, 2.5)), X0))
case("const.tiny-gap", lambda: full(DecisionTreeRegressor(random_state=0).fit(
    np.array([[1.0], [1.0 + 5e-8], [1.0 + 2e-7], [1.0 + 1e-6], [2.0]]), [1.0, 2.0, 3.0, 4.0, 5.0]), [[1.0], [1.0000001]]))
case("const.duplicate-rows", lambda: full(DecisionTreeRegressor(random_state=0).fit(
    np.array([[1.0, 2.0], [1.0, 2.0], [1.0, 2.0], [3.0, 1.0], [3.0, 1.0]]), [1.0, 2.0, 4.0, 8.0, 16.0]), [[1.0, 2.0]]))

# ---- sample weights ----
r = np.random.RandomState(2)
X3 = r.rand(30, 4)
y3 = np.round(r.rand(30) * 10) / 2
w3 = np.round(r.rand(30) * 3)  # (zeros among them)
for crit in ("squared_error", "absolute_error", "poisson"):
    yc = y3 + 0.5 if crit == "poisson" else y3
    case("weights.%s" % crit, lambda: full(DecisionTreeRegressor(criterion=crit, random_state=0).fit(X3, yc, sample_weight=w3), X3))
    case("weights.%s.float" % crit, lambda: short(DecisionTreeRegressor(criterion=crit, max_features=2, random_state=1).fit(
        X3, yc, sample_weight=r.rand(30) * 2), X3))
    case("weights.%s.best-first" % crit, lambda: short(DecisionTreeRegressor(criterion=crit, max_leaf_nodes=5, random_state=0).fit(
        X3, yc, sample_weight=w3), X3))
case("weights.ones-equal", lambda: short(DecisionTreeRegressor(random_state=0).fit(X3, y3, sample_weight=np.ones(30)), X3)
     == short(DecisionTreeRegressor(random_state=0).fit(X3, y3), X3))
case("weights.scalar", lambda: short(DecisionTreeRegressor(random_state=0).fit(X3, y3, sample_weight=2.0), X3))
case("weights.integer-ties", lambda: full(DecisionTreeRegressor(criterion="absolute_error", random_state=0).fit(
    X0, y0, sample_weight=[2, 2, 1, 1, 2, 2, 1, 1, 2, 2, 1, 1]), X0))
case("weights.negative", lambda: short(DecisionTreeRegressor(max_depth=3, random_state=0).fit(
    X3, y3, sample_weight=np.where(np.arange(30) % 7 == 0, -0.5, 1.0)), X3))

# ---- multi-output ----
r = np.random.RandomState(4)
X4 = np.round(r.rand(35, 5) * 10) / 4
Y4 = np.column_stack([X4[:, 0] + r.rand(35), np.round(X4[:, 2] * 2) + 1, r.rand(35) + 0.1])
for crit in ("squared_error", "absolute_error", "poisson"):
    case("multi.%s" % crit, lambda: full(DecisionTreeRegressor(criterion=crit, max_depth=3, random_state=0).fit(X4, Y4), X4[:6]))
    case("multi.%s.deep" % crit, lambda: short(DecisionTreeRegressor(criterion=crit, max_features=2, random_state=42).fit(X4, Y4), X4))
    case("multi.%s.weighted-best-first" % crit, lambda: short(DecisionTreeRegressor(criterion=crit, max_leaf_nodes=8, random_state=0).fit(
        X4, Y4, sample_weight=np.arange(35) % 4), X4))
case("multi.predict-shape", lambda: DecisionTreeRegressor(random_state=0).fit(X4, Y4[:, :2]).predict(X4[:3]).shape)

# ---- the stopping parameters ----
r = np.random.RandomState(8)
X5 = r.rand(80, 4)
y5 = np.sin(6 * X5[:, 0]) + X5[:, 1] ** 2 + 0.1 * r.rand(80)
for name, kw in [
    ("mss-int", dict(min_samples_split=10)), ("mss-float", dict(min_samples_split=0.2)),
    ("mss-float-small", dict(min_samples_split=0.01)), ("msl-int", dict(min_samples_leaf=7)),
    ("msl-float", dict(min_samples_leaf=0.05)), ("msl-and-mss", dict(min_samples_leaf=3, min_samples_split=4)),
    ("mid", dict(min_impurity_decrease=0.002)), ("mid-large", dict(min_impurity_decrease=0.05)),
    ("mwfl", dict(min_weight_fraction_leaf=0.1)), ("mwfl-half", dict(min_weight_fraction_leaf=0.5)),
    ("depth1", dict(max_depth=1)), ("depth3", dict(max_depth=3)),
    ("mln2", dict(max_leaf_nodes=2)), ("mln10", dict(max_leaf_nodes=10)), ("mln500", dict(max_leaf_nodes=500)),
    ("mln-depth", dict(max_leaf_nodes=12, max_depth=3)), ("mln-msl", dict(max_leaf_nodes=9, min_samples_leaf=5)),
    ("mln-mid", dict(max_leaf_nodes=20, min_impurity_decrease=0.003)),
    ("mf-int", dict(max_features=3, random_state=0)), ("mf-float", dict(max_features=0.5, random_state=0)),
    ("mf-float-small", dict(max_features=0.1, random_state=0)), ("mf-sqrt", dict(max_features="sqrt", random_state=0)),
    ("mf-log2", dict(max_features="log2", random_state=0)), ("mf-large", dict(max_features=10, random_state=0)),
    ("mf-one", dict(max_features=1.0, random_state=0)),
]:
    case("stop.%s" % name, lambda: short(DecisionTreeRegressor(**{"random_state": 0, **kw}).fit(X5, y5), X5))
    case("stop.%s.weighted" % name, lambda: short(DecisionTreeRegressor(**{"random_state": 0, **kw}).fit(X5, y5, sample_weight=1 + (np.arange(80) % 3)), X5))
case("stop.mwfl-full", lambda: full(DecisionTreeRegressor(min_weight_fraction_leaf=0.2, random_state=0).fit(X5, y5, sample_weight=1 + (np.arange(80) % 3)), X5[:5]))
case("stop.mln-full", lambda: full(DecisionTreeRegressor(max_leaf_nodes=6, max_features=2, random_state=1).fit(X5, y5), X5[:5]))
case("stop.max_features_", lambda: [DecisionTreeRegressor(max_features=mf, random_state=0).fit(X5, y5).max_features_
                                    for mf in (None, 1, 3, 0.3, 0.01, "sqrt", "log2")])

# ---- inputs: pandas, NaN at predict, check_input ----
df = pd.DataFrame(X0, columns=["a", "b", "c"])
case("pandas.fit", lambda: short(DecisionTreeRegressor(random_state=0).fit(df, pd.Series(y0)), X0))
case("pandas.names", lambda: DecisionTreeRegressor(random_state=0).fit(df, y0).feature_names_in_.tolist())
case("pandas.predict", lambda: hx(DecisionTreeRegressor(max_depth=3, random_state=0).fit(df, y0).predict(df.iloc[:4])))
case("predict.nan", lambda: (lambda m: (m.tree_.missing_go_to_left.tolist(), m.apply([[np.nan, 1.0, 0.0], [3.0, np.nan, np.nan]]).tolist()))(
    DecisionTreeRegressor(max_depth=3, random_state=0).fit(X0, y0)))
case("predict.inf", lambda: hx(DecisionTreeRegressor(max_depth=3, random_state=0).fit(X0, y0).predict([[np.inf, 1.0, 0.0], [-np.inf, 5.0, 0.0]])))
case("predict.check_input-false", lambda: hx(DecisionTreeRegressor(max_depth=3, random_state=0).fit(X0, y0).predict(X0.astype(np.float32), check_input=False)))
case("predict.check_input-false-float64", lambda: DecisionTreeRegressor(max_depth=3, random_state=0).fit(X0, y0).predict(X0, check_input=False))
case("fit.check_input-false", lambda: short(DecisionTreeRegressor(random_state=0).fit(X0.astype(np.float32), y0, check_input=False), X0))

# ---- errors ----
for name, kw in [
    ("criterion", dict(criterion="gini")), ("splitter", dict(splitter="worst")), ("max_depth", dict(max_depth=0)),
    ("max_depth-float", dict(max_depth=2.5)), ("mss", dict(min_samples_split=1)), ("mss-float", dict(min_samples_split=1.5)),
    ("msl", dict(min_samples_leaf=0)), ("msl-float", dict(min_samples_leaf=1.0)),
    ("mwfl", dict(min_weight_fraction_leaf=0.6)), ("mf", dict(max_features=0)), ("mf-str", dict(max_features="auto")),
    ("mf-float", dict(max_features=1.5)), ("rs", dict(random_state="a")), ("mln", dict(max_leaf_nodes=1)),
    ("mid", dict(min_impurity_decrease=-1.0)), ("ccp", dict(ccp_alpha=-0.1)),
]:
    case("error.param.%s" % name, sorted_sets(lambda: DecisionTreeRegressor(**kw).fit(X0, y0)))
case("error.poisson-negative", lambda: DecisionTreeRegressor(criterion="poisson", random_state=0).fit(X0, y0 - 2))
case("error.poisson-zero-sum", lambda: DecisionTreeRegressor(criterion="poisson", random_state=0).fit(X0, np.zeros(12)))
case("error.length", lambda: DecisionTreeRegressor(random_state=0).fit(X0, y0[:5]))
case("error.X-inf", lambda: DecisionTreeRegressor(random_state=0).fit(np.where(X0 > 9, np.inf, X0), y0))
case("error.X-overflow-float32", lambda: DecisionTreeRegressor(random_state=0).fit(X0 * 1e300, y0))
case("error.y-nan", lambda: DecisionTreeRegressor(random_state=0).fit(X0, np.where(y0 > 7, np.nan, y0)))
case("error.X-1d", lambda: DecisionTreeRegressor(random_state=0).fit(y0, y0))
case("error.X-empty", lambda: DecisionTreeRegressor(random_state=0).fit(np.zeros((0, 3)), np.zeros(0)))
case("error.weights-shape", lambda: DecisionTreeRegressor(random_state=0).fit(X0, y0, sample_weight=np.ones(5)))
case("error.weights-zero", lambda: DecisionTreeRegressor(random_state=0).fit(X0, y0, sample_weight=np.zeros(12)))
case("error.not-fitted", lambda: DecisionTreeRegressor().predict(X0))
case("error.not-fitted-depth", lambda: DecisionTreeRegressor().get_depth())
case("error.not-fitted-importances", lambda: DecisionTreeRegressor().feature_importances_)
case("error.predict-features", lambda: DecisionTreeRegressor(random_state=0).fit(X0, y0).predict(X0[:, :2]))
case("error.apply-features", lambda: DecisionTreeRegressor(random_state=0).fit(X0, y0).apply(np.zeros((2, 4))))

# ---- random cases: varied shapes and parameters from one seed ----
R = np.random.RandomState(2026)
CRITERIA = ("squared_error", "absolute_error", "poisson")
for c in range(300):
    n = int(R.randint(2, 70))
    f = int(R.randint(1, 9))
    grid = int(R.randint(0, 4))
    X = R.rand(n, f) * 10
    if grid:
        X = np.round(X / grid) * grid  # (ties)
    crit = CRITERIA[int(R.randint(0, 3))]
    n_out = 1 if R.rand() < 0.7 else int(R.randint(2, 4))
    Y = np.round(R.rand(n, n_out) * 8) / 2 if R.rand() < 0.5 else R.rand(n, n_out) * 5
    if crit == "poisson":
        Y = Y + 0.25
    y = Y[:, 0] if n_out == 1 else Y
    kw = {"criterion": crit, "random_state": int(R.randint(0, 1000))}
    if R.rand() < 0.5:
        kw["max_features"] = int(R.randint(1, f + 1))
    if R.rand() < 0.3:
        kw["max_leaf_nodes"] = int(R.randint(2, 12))
    if R.rand() < 0.3:
        kw["max_depth"] = int(R.randint(1, 6))
    if R.rand() < 0.3:
        kw["min_samples_leaf"] = int(R.randint(1, 5))
    if R.rand() < 0.2:
        kw["min_samples_split"] = int(R.randint(2, 10))
    if R.rand() < 0.1:
        kw["min_impurity_decrease"] = float(R.rand() * 0.05)
    w = None
    if R.rand() < 0.3:
        w = np.round(R.rand(n) * 4) / 2
        w[0] = 1.0
    if R.rand() < 0.1:
        kw["min_weight_fraction_leaf"] = float(R.rand() * 0.3)
    case("random.%d" % c, lambda: (sorted(kw.items()), n, f, n_out, w is not None,
                                   short(DecisionTreeRegressor(**kw).fit(X, y, sample_weight=w), X)))


# ---- the tree_ arrays are the model's own storage: a write changes its predictions and leaves
def storage(attr, edit):
    def run():
        m = DecisionTreeRegressor(max_depth=1, random_state=0).fit([[0.], [1.], [2.], [3.]], [0., 0., 10., 10.])
        arr = getattr(m.tree_, attr)
        edit(arr)
        return m.predict([[0.], [3.]]).tolist(), m.apply([[0.], [3.]]).tolist(), getattr(m.tree_, attr).tolist()
    return run


def _set(i, v):
    def f(a):
        a[i] = v
    return f


case("storage.value", storage("value", _set((1, 0, 0), 123.0)))
case("storage.threshold", storage("threshold", _set(0, 100.0)))
case("storage.children_left", storage("children_left", _set(0, 2)))
case("storage.children_right", storage("children_right", _set(0, 1)))
case("storage.feature", storage("feature", _set(0, 0)))


# ---- fit-time checks: float32 fractions are not RealNotInt, C ssize_t bounds, poisson with an object y,
# the float32 cast's overflow (warning, or raise under np.errstate)
def fit_result(f):
    def run():
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            try:
                value = sorted_sets(f)()
            except Exception as e:
                value = "!! %s: %s" % (type(e).__name__, e)
        return value, [(x.category.__name__, str(x.message)) for x in w]
    return run


Xs, ys = [[0.], [1.]], [1., 3.]
for k, v in (("min_samples_leaf", 0.25), ("min_samples_split", 0.5), ("max_features", 0.25)):
    case("checks.float32-" + k, fit_result(lambda k=k, v=v: DecisionTreeRegressor(**{k: np.float32(v)}).fit(Xs, ys).tree_.node_count))
for k in ("max_depth", "max_leaf_nodes", "max_features", "min_samples_leaf", "min_samples_split"):
    case("checks.ssize-" + k, fit_result(lambda k=k: DecisionTreeRegressor(**{k: 2**63}).fit(Xs, ys).tree_.node_count))
case("checks.ssize-max", fit_result(lambda: DecisionTreeRegressor(max_depth=2**63 - 1).fit(Xs, ys).tree_.node_count))
case("checks.poisson-object-y", fit_result(lambda: DecisionTreeRegressor(criterion="poisson", random_state=0).fit(
    Xs, np.array([1, 3], dtype=object)).predict(Xs).tolist()))
case("checks.cast-overflow", fit_result(lambda: DecisionTreeRegressor(random_state=0).fit([[0.0], [1e40]], ys).predict([[0.0]]).tolist()))


def _raise_mode():
    with np.errstate(over="raise"):
        return DecisionTreeRegressor().fit([[0.0], [1e40]], ys)


case("checks.cast-overflow-raise", fit_result(_raise_mode))


# ---- absolute_error with signed weights: a candidate split whose side has negative weight is skipped by
# min_weight_leaf before its (undefined) median is read, so these fits are defined (the ones that read past
# scikit-learn's arrays are refused: test_unsupported)
_signed = [([1., 3.], [-1., 2.]), ([1., 3.], [2., -1.]), ([1., 5., 2.], [-1., -1., 0.5]), ([1., 5., 2.], [-1., -1., 2.]),
           ([1., 5., 2.], [-1., 0.5, 2.]), ([1., 5., 2.], [-1., 2., 0.5]), ([1., 5., 2.], [-1., 2., 2.]),
           ([1., 5., 2.], [0.5, -1., -1.]), ([1., 5., 2.], [0.5, 2., -1.]), ([1., 5., 2.], [2., -1., -1.]),
           ([1., 5., 2.], [2., 0.5, -1.]), ([1., 5., 2.], [2., 2., -1.]),
           ([1., 5., 2., 7., 3.], [2., -1., 1., 3., -0.5]), ([4., 1., 6., 2., 9., 3.], [1., 2., -1., 1., 2., 1.])]
for c, (ys_, ws_) in enumerate(_signed):
    for seed in (0, 7):
        for leaves in (None, 3):
            Xg = [[float(j), float((j * 3) % 4)] for j in range(len(ys_))]
            case("mae-signed.%d.%d.%s" % (c, seed, leaves), fit_result(
                lambda Xg=Xg, ys_=ys_, ws_=ws_, seed=seed, leaves=leaves: full(DecisionTreeRegressor(
                    criterion="absolute_error", random_state=seed, max_leaf_nodes=leaves).fit(Xg, ys_, sample_weight=ws_), Xg)))


# (random signed weights with a positive total, one or two outputs, both builders: every fit is defined)
_R = np.random.RandomState(5)
for c in range(150):
    n = int(_R.randint(2, 11))
    f = int(_R.randint(1, 4))
    k = int(_R.randint(1, 3))
    Xr = np.round(_R.rand(n, f) * 4)
    yr = np.round(_R.rand(n, k) * 9) if k > 1 else np.round(_R.rand(n) * 9)
    wr = np.round(_R.rand(n) * 6 - 2) / 2
    kw = dict(criterion="absolute_error", random_state=int(_R.randint(0, 100)))
    if _R.rand() < 0.4:
        kw["max_leaf_nodes"] = int(_R.randint(2, 6))
    if _R.rand() < 0.3:
        kw["max_features"] = int(_R.randint(1, f + 1))
    if wr.sum() > 0:
        case("mae-signed-random.%d" % c, lambda Xr=Xr, yr=yr, wr=wr, kw=kw: short(
            DecisionTreeRegressor(**kw).fit(Xr, yr, sample_weight=wr), Xr))


# ---- one conversion of an array provider; values that round down to float32's largest don't overflow; a
# returned array's shape is the caller's
class _Provider:
    def __init__(self):
        self.calls = 0

    def __array__(self, dtype=None, copy=None):
        self.calls += 1
        return np.array([[0.], [float(self.calls)]], dtype=dtype)


def _provider_fit():
    x = _Provider()
    m = DecisionTreeRegressor(random_state=0).fit(x, [1., 3.])
    return x.calls, m.predict([[0.], [1.]]).tolist()


case("checks.array-provider-once", fit_result(_provider_fit))
_f32max = float(np.finfo(np.float32).max)
for _label, _v in (("max", _f32max), ("max+2**100", _f32max + 2.0 ** 100), ("max+2**102", _f32max + 2.0 ** 102),
                   ("midpoint", 2.0 ** 128 - 2.0 ** 103), ("2**128", 2.0 ** 128), ("-midpoint", -(2.0 ** 128 - 2.0 ** 103))):
    case("checks.cast-round." + _label, fit_result(lambda _v=_v: DecisionTreeRegressor(random_state=0).fit(
        [[0.], [_v]], [1., 3.]).predict([[0.]]).tolist()))

    def _raise(_v=_v):
        with np.errstate(over="raise"):
            return DecisionTreeRegressor(random_state=0).fit([[0.], [_v]], [1., 3.]).predict([[0.]]).tolist()
    case("checks.cast-round-raise." + _label, fit_result(_raise))


def view_shape(attr, shape):
    def run():
        m = DecisionTreeRegressor(max_depth=1, random_state=0).fit([[0.], [1.], [2.], [3.]], [0., 0., 10., 10.])
        a = getattr(m.tree_, attr)
        with warnings.catch_warnings():
            # (NumPy 2.5 deprecates setting shape; that warning is core NumPy's, not the tree's)
            warnings.simplefilter("ignore", DeprecationWarning)
            a.shape = shape
        return getattr(m.tree_, attr).shape, m.predict([[0.], [3.]]).tolist(), m.apply([[0.], [3.]]).tolist()
    return run


case("storage.view-shape.threshold", fit_result(view_shape("threshold", (3, 1))))
case("storage.view-shape.children_left", fit_result(view_shape("children_left", (1, 3))))
case("storage.view-shape.value", fit_result(view_shape("value", (3,))))


# (a provider is asked for float32, as check_array asks; a list subclass with __array__ is converted once too)
class _DtypeProvider:
    def __init__(self):
        self.seen = []

    def __array__(self, dtype=None, copy=None):
        self.seen.append(str(dtype))
        edge = 1. if dtype == np.dtype("float32") else 2.
        return np.array([[0.], [edge]], dtype=dtype)


class _ListProvider(list):
    def __init__(self):
        super().__init__([[0.], [1.]])
        self.calls = 0

    def __array__(self, dtype=None, copy=None):
        self.calls += 1
        return np.array([[0.], [float(self.calls)]], dtype=dtype)


def _provider_dtype():
    x = _DtypeProvider()
    m = DecisionTreeRegressor(random_state=0).fit(x, [1., 3.])
    return x.seen, m.predict([[0.], [1.]]).tolist()


def _provider_list():
    x = _ListProvider()
    m = DecisionTreeRegressor(random_state=0).fit(x, [1., 3.])
    return x.calls, m.predict([[0.], [1.]]).tolist()


case("checks.array-provider-dtype", fit_result(_provider_dtype))
case("checks.array-provider-list-subclass", fit_result(_provider_list))
case("checks.cast-overflow-tuple", fit_result(lambda: DecisionTreeRegressor(random_state=0).fit(((0.0,), (1e40,)), [1., 3.])))
case("checks.cast-overflow-array", fit_result(lambda: DecisionTreeRegressor(random_state=0).fit(np.array([[0.0], [1e40]]), [1., 3.])))


# (poisson with an object y: numbers fit, text or None is the TypeError of comparing it with 0)
for _label, _y in (("text", np.array(["1", "3"], dtype=object)), ("mixed-text", np.array([1, "3"], dtype=object)),
                   ("none", np.array([1, None], dtype=object)), ("numbers", np.array([1.5, np.float32(3)], dtype=object))):
    case("checks.poisson-object-" + _label, fit_result(lambda _y=_y: DecisionTreeRegressor(
        criterion="poisson", random_state=0).fit([[0.], [1.]], _y).predict([[0.], [1.]]).tolist()))


def _reshape_children():
    m = DecisionTreeRegressor(random_state=0).fit([[0.], [1.]], [1., 3.])
    a = m.tree_.children_left
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", DeprecationWarning)
        a.shape = (3, 1)
    return m.tree_.children_left.shape, m.get_n_leaves(), m.get_depth()


case("storage.view-shape.n_leaves", fit_result(_reshape_children))


# (reshaping the array behind a returned view leaves the model's arrays and their shapes as they were)
def _reshape_base(attr, shape, **kw):
    def run():
        m = DecisionTreeRegressor(random_state=0, **kw).fit([[0.], [1.]], [1., 3.])
        a = getattr(m.tree_, attr)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", DeprecationWarning)
            a.base.shape = shape
        return (getattr(m.tree_, attr).shape, m.get_n_leaves(), m.get_depth(), m.predict([[0.], [1.]]).tolist(),
                m.apply([[0.], [1.]]).tolist())
    return run


case("storage.base-shape.children_left", fit_result(_reshape_base("children_left", (3, 1))))
case("storage.base-shape.children_left.best-first", fit_result(_reshape_base("children_left", (3, 1), max_leaf_nodes=2)))
case("storage.base-shape.threshold", fit_result(_reshape_base("threshold", (1, 3))))
case("storage.base-shape.feature", fit_result(_reshape_base("feature", (3, 1))))
case("checks.cast-overflow-object-array", fit_result(lambda: DecisionTreeRegressor(random_state=0).fit(
    np.array([[0.], [1e40]], dtype=object), [1., 3.])))


def _object_raise():
    with np.errstate(over="raise"):
        return DecisionTreeRegressor(random_state=0).fit(np.array([[0.], [1e40]], dtype=object), [1., 3.])


case("checks.cast-overflow-object-array-raise", fit_result(_object_raise))
