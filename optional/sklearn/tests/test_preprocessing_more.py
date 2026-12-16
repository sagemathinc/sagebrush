# MinMaxScaler, OneHotEncoder (dense output) and PolynomialFeatures: fitted
# attributes, transforms to the bit, feature names, warnings and errors.
import warnings

import numpy as np
import pandas as pd
from sklearn.preprocessing import MinMaxScaler, OneHotEncoder, PolynomialFeatures
from _cases import case, sorted_sets


def hx(a):
    a = np.asarray(a)
    return (str(a.dtype), a.shape, [float(x).hex() for x in a.ravel().tolist()][:12])


def caught(fn):
    """fn's result and the warnings it emitted (category and message, in order)."""
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        value = fn()
    return value, [(x.category.__name__, str(x.message)) for x in w]


A = np.array([[1.0, -2.0, 3.0], [4.0, 5.0, 3.0], [7.0, 0.5, 3.0], [-1.5, 2.0, 3.0]])


def mm_stats(s):
    return {k: hx(getattr(s, k)) for k in ["data_min_", "data_max_", "data_range_", "scale_", "min_"]} | {
        "n_samples_seen_": repr(s.n_samples_seen_), "n_features_in_": s.n_features_in_}


# MinMaxScaler
case("mm-fit", lambda: mm_stats(MinMaxScaler().fit(A)))
case("mm-transform", lambda: hx(MinMaxScaler().fit_transform(A)))
case("mm-range", lambda: hx(MinMaxScaler(feature_range=(-1, 2)).fit(A).transform(A * 3 - 1)))
case("mm-clip", lambda: hx(MinMaxScaler(clip=True).fit(A).transform([[-4.0, 8.0, 3.0], [8.0, -1.0, 2.0]])))
case("mm-no-clip", lambda: hx(MinMaxScaler().fit(A).transform([[-4.0, 8.0, 3.0], [8.0, -1.0, 2.0]])))
case("mm-inverse", lambda: hx(MinMaxScaler((-3, 5)).fit(A).inverse_transform(MinMaxScaler((-3, 5)).fit_transform(A))))
case("mm-float32", lambda: hx(MinMaxScaler().fit_transform(A.astype(np.float32))))
case("mm-int", lambda: hx(MinMaxScaler().fit_transform([[1, 2], [3, 7], [5, 4]])))
N = A.copy()
N[1, 0] = np.nan
case("mm-nan", lambda: (mm_stats(MinMaxScaler().fit(N)), hx(MinMaxScaler().fit_transform(N))))


def mm_partial():
    s = MinMaxScaler()
    s.partial_fit(A[:2])
    s.partial_fit(A[2:])
    return mm_stats(s)


case("mm-partial", mm_partial)


def mm_refit():
    s = MinMaxScaler().fit(A * 10)
    return mm_stats(s.fit(A))


case("mm-refit", mm_refit)
case("mm-all-nan", lambda: caught(lambda: hx(MinMaxScaler().fit(np.array([[np.nan, 1.0], [np.nan, 2.0]])).scale_)))
case("mm-bad-range", lambda: MinMaxScaler(feature_range=(2, 1)).fit(A))
case("mm-range-type", lambda: MinMaxScaler(feature_range=[0, 1]).fit(A))
case("mm-copy-false", lambda: (lambda X: (MinMaxScaler(copy=False).fit(X).transform(X) is X, hx(X)))(A.copy()))
case("mm-names", lambda: MinMaxScaler().fit(pd.DataFrame(A, columns=["a", "b", "c"])).get_feature_names_out())
case("mm-names-default", lambda: MinMaxScaler().fit(A).get_feature_names_out())
case("mm-features-mismatch", lambda: MinMaxScaler().fit(A).transform([[1.0, 2.0]]))
case("mm-inf", lambda: MinMaxScaler().fit([[1.0], [np.inf]]))

# OneHotEncoder
S = np.array([["a", "x"], ["b", "y"], ["a", "y"], ["c", "x"]], dtype=object)
enc = OneHotEncoder(sparse_output=False)
case("oh-fit", lambda: [c.tolist() for c in enc.fit(S).categories_])
case("oh-transform", lambda: hx(enc.fit_transform(S)))
case("oh-names", lambda: enc.fit(S).get_feature_names_out().tolist())
case("oh-names-given", lambda: enc.fit(S).get_feature_names_out(["f", "g"]).tolist())
case("oh-drop-first", lambda: (lambda e: (e.drop_idx_.tolist(), hx(e.transform(S)), e.get_feature_names_out().tolist()))(
    OneHotEncoder(drop="first", sparse_output=False).fit(S)))
case("oh-drop-if-binary", lambda: (lambda e: (e.drop_idx_.tolist(), hx(e.transform(S))))(
    OneHotEncoder(drop="if_binary", sparse_output=False).fit(S)))
case("oh-drop-explicit", lambda: (lambda e: (e.drop_idx_.tolist(), hx(e.transform(S))))(
    OneHotEncoder(drop=["b", "y"], sparse_output=False).fit(S)))
case("oh-drop-missing", lambda: OneHotEncoder(drop=["q", "y"], sparse_output=False).fit(S))
case("oh-drop-length", lambda: OneHotEncoder(drop=["a"], sparse_output=False).fit(S))
Q = np.array([["a", "z"], ["d", "y"]], dtype=object)
case("oh-unknown-error", lambda: OneHotEncoder(sparse_output=False).fit(S).transform(Q))
case("oh-unknown-ignore", lambda: caught(lambda: hx(OneHotEncoder(handle_unknown="ignore", sparse_output=False).fit(S).transform(Q))))
case("oh-unknown-warn", lambda: caught(lambda: hx(OneHotEncoder(handle_unknown="warn", sparse_output=False).fit(S).transform(Q))))
case("oh-unknown-ignore-drop", lambda: caught(lambda: hx(
    OneHotEncoder(handle_unknown="ignore", drop="if_binary", sparse_output=False).fit(S).transform(Q))))
I = np.array([[3, 10], [1, 10], [2, 20], [3, 30]])
case("oh-int", lambda: (lambda e: ([c.tolist() for c in e.categories_], str(e.categories_[0].dtype), hx(e.transform(I))))(
    OneHotEncoder(sparse_output=False).fit(I)))
case("oh-int-dtype", lambda: hx(OneHotEncoder(sparse_output=False, dtype=np.int32).fit_transform(I)))
# (each numeric output kind: bool, int, uint and complex, as dtype and values)
case("oh-dtype-kinds", lambda: [(lambda r: (str(r.dtype), r[:2].tolist()))(OneHotEncoder(sparse_output=False, dtype=dt).fit_transform(I))
                                for dt in [bool, int, np.uint8, complex, np.complex64, np.float32]])
case("oh-explicit", lambda: (lambda e: ([c.tolist() for c in e.categories_], hx(e.transform(I))))(
    OneHotEncoder(categories=[[1, 2, 3, 4], [10, 20, 30]], sparse_output=False).fit(I)))
case("oh-explicit-unknown", lambda: OneHotEncoder(categories=[[1, 2], [10, 20, 30]], sparse_output=False).fit(I))
case("oh-explicit-unsorted", lambda: OneHotEncoder(categories=[[3, 1, 2], [10, 20, 30]], sparse_output=False).fit(I))
case("oh-explicit-duplicate", lambda: OneHotEncoder(categories=[[1, 2, 2, 3], [10, 20, 30]], sparse_output=False).fit(I))
case("oh-explicit-count", lambda: OneHotEncoder(categories=[[1, 2, 3]], sparse_output=False).fit(I))
M = np.array([["a"], [None], ["b"], [np.nan], ["a"]], dtype=object)
case("oh-missing", lambda: (lambda e: (repr(e.categories_[0].tolist()), hx(e.transform(M)),
                                       e.get_feature_names_out().tolist()))(OneHotEncoder(sparse_output=False).fit(M)))
F = np.array([[1.0], [np.nan], [0.5], [1.0]])
case("oh-float-nan", lambda: (lambda e: (repr(e.categories_[0].tolist()), hx(e.transform(F))))(
    OneHotEncoder(sparse_output=False).fit(F)))
case("oh-mixed-types", lambda: OneHotEncoder(sparse_output=False).fit(np.array([["a"], [1]], dtype=object)))
D = pd.DataFrame({"city": ["x", "y", "x"], "n": [2, 1, 2]})
case("oh-frame", lambda: (lambda e: ([c.tolist() for c in e.categories_], hx(e.transform(D)),
                                     e.get_feature_names_out().tolist()))(OneHotEncoder(sparse_output=False).fit(D)))
case("oh-combiner", lambda: OneHotEncoder(sparse_output=False, feature_name_combiner=lambda f, c: f + "=" + str(c))
     .fit(S).get_feature_names_out().tolist())
case("oh-combiner-bad", lambda: OneHotEncoder(sparse_output=False, feature_name_combiner=lambda f, c: 1)
     .fit(S).get_feature_names_out())
case("oh-features-mismatch", lambda: OneHotEncoder(sparse_output=False).fit(S).transform([["a"]]))
case("oh-bad-unknown", sorted_sets(lambda: OneHotEncoder(handle_unknown="drop").fit(S)))

# PolynomialFeatures
P = np.array([[1.0, 2.0], [3.0, -1.5], [0.5, 4.0]])
P3 = np.array([[1.0, 2.0, 3.0], [-1.0, 0.5, 2.0]])


def poly(p, X):
    p.fit(X)
    return (p.n_output_features_, p.powers_.tolist(), p.get_feature_names_out().tolist(), hx(p.transform(X)))


case("pf-2", lambda: poly(PolynomialFeatures(), P))
case("pf-3", lambda: poly(PolynomialFeatures(3), P))
case("pf-no-bias", lambda: poly(PolynomialFeatures(2, include_bias=False), P3))
case("pf-interaction", lambda: poly(PolynomialFeatures(3, interaction_only=True), P3))
case("pf-interaction-high", lambda: poly(PolynomialFeatures(5, interaction_only=True), P))
case("pf-range", lambda: poly(PolynomialFeatures((2, 3)), P3))
case("pf-range-no-bias", lambda: poly(PolynomialFeatures((2, 2), include_bias=False), P3))
case("pf-range-interaction", lambda: poly(PolynomialFeatures((2, 3), interaction_only=True, include_bias=False), P3))
case("pf-degree-0", lambda: poly(PolynomialFeatures(0), P))
case("pf-degree-1", lambda: poly(PolynomialFeatures(1), P))
case("pf-order-f", lambda: (lambda T: (T.flags["C_CONTIGUOUS"], T.flags["F_CONTIGUOUS"], hx(T)))(
    PolynomialFeatures(2, order="F").fit_transform(P)))
case("pf-order-c", lambda: (lambda T: (T.flags["C_CONTIGUOUS"], T.flags["F_CONTIGUOUS"]))(
    PolynomialFeatures(2).fit_transform(P)))
case("pf-float32", lambda: hx(PolynomialFeatures(2).fit_transform(P.astype(np.float32))))
case("pf-int", lambda: hx(PolynomialFeatures(2).fit_transform([[1, 2], [3, 4]])))
case("pf-names", lambda: PolynomialFeatures(2).fit(pd.DataFrame(P, columns=["u", "v"])).get_feature_names_out().tolist())
case("pf-names-given", lambda: PolynomialFeatures(3).fit(P).get_feature_names_out(["s", "t"]).tolist())
case("pf-zero-empty", lambda: PolynomialFeatures(0, include_bias=False).fit(P))
case("pf-range-zero-empty", lambda: PolynomialFeatures((0, 0), include_bias=False).fit(P))
case("pf-range-bad", lambda: PolynomialFeatures((3, 2)).fit(P))
case("pf-range-length", lambda: PolynomialFeatures((1, 2, 3)).fit(P))
case("pf-negative", lambda: PolynomialFeatures(-1).fit(P))
case("pf-bad-order", sorted_sets(lambda: PolynomialFeatures(2, order="K").fit(P)))
case("pf-features-mismatch", lambda: PolynomialFeatures(2).fit(P).transform(P3))
case("pf-unfitted", lambda: PolynomialFeatures(2).powers_)
case("pf-wide-count", lambda: PolynomialFeatures(4).fit(np.ones((1, 30))).n_output_features_)
# handle_unknown="ignore" with a bool column: an unknown value takes the first category's truth value, which must
# itself be a category, else the ValueError (as scikit-learn, whose encoding looks bool values up among the categories)
for fit_X, X in (([[2]], [[True]]), ([[2]], [[1]]), ([[2.5]], [[True]]), ([["a"]], [[True]]), ([[True]], [[2]]),
                 ([[0]], [[True]]), ([[0], [3]], [[True]]), ([[1], [3]], [[False]]), ([[3], [1]], [[True], [False]]),
                 ([[""]], [[True]]), ([[np.nan]], [[True]]), ([[0.0]], [[True]]), ([[2, 0]], [[False, True]]),
                 ([[1, 0]], [[True, True]])):
    for unknown in ("ignore", "error", "warn"):
        case(f"ohe-bool {fit_X!r} {X!r} {unknown}", lambda fit_X=fit_X, X=X, unknown=unknown: caught(
            lambda: OneHotEncoder(sparse_output=False, handle_unknown=unknown).fit(fit_X).transform(np.array(X)).tolist()))
case("ohe-bool frame", lambda: OneHotEncoder(sparse_output=False, handle_unknown="ignore").fit(
    pd.DataFrame({"a": [2, 3]})).transform(pd.DataFrame({"a": [True, False]})))
