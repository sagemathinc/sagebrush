# The opt-in budgets (sagebrush.limit, set by test_limits.limits.json): an
# allocation sized by a count beyond the input's own is refused with
# MemoryError before it is made; at the limit, it is made.
import warnings

import numpy as np
import sagebrush
from sklearn.dummy import DummyClassifier, DummyRegressor
from sklearn.metrics import confusion_matrix
from sklearn.model_selection import StratifiedKFold
from sklearn.preprocessing import OneHotEncoder, PolynomialFeatures
from sklearn.utils import resample, shuffle
from _cases import case

warnings.simplefilter("ignore")

case("limits", lambda: (sagebrush.limit("sklearn.matrix_cells"), sagebrush.limit("sklearn.resample_samples")))
# confusion_matrix: n_labels ** 2 cells
case("cm-10-labels", lambda: confusion_matrix(list(range(10)), list(range(10))).shape)
case("cm-11-labels", lambda: confusion_matrix(list(range(11)), list(range(11))))
case("cm-labels-given", lambda: confusion_matrix([0, 1], [0, 1], labels=list(range(11))))
# StratifiedKFold: n_splits x n_classes
y = [0] * 10 + list(range(1, 11))
X = np.zeros((len(y), 1))
case("skf-9x11", lambda: len(list(StratifiedKFold(n_splits=9).split(X, y))))
case("skf-10x11", lambda: list(StratifiedKFold(n_splits=10).split(X, y)))
# the Dummy estimators: n_samples x n_classes or n_outputs
clf = DummyClassifier(strategy="uniform", random_state=0).fit(np.zeros((10, 1)), list(range(10)))
case("dummy-proba-10x10", lambda: clf.predict_proba(np.zeros((10, 1))).shape)
case("dummy-proba-11x10", lambda: clf.predict_proba(np.zeros((11, 1))))
case("dummy-predict-101", lambda: clf.predict(np.zeros((101, 1))))
# (strategy="constant" with a longer constant set after fit: n_samples x its size)
cc = DummyClassifier(strategy="constant", constant=0).fit([[0], [1]], [0, 1]).set_params(constant=[0, 1])
case("dummy-constant-list-50x2", lambda: cc.predict(np.zeros((50, 1))).shape)
case("dummy-constant-list-51x2", lambda: cc.predict(np.zeros((51, 1))))
reg = DummyRegressor().fit(np.zeros((4, 1)), np.zeros((4, 2)))
case("dummy-reg-50x2", lambda: reg.predict(np.zeros((50, 1))).shape)
case("dummy-reg-51x2", lambda: reg.predict(np.zeros((51, 1))))
# resample: only the samples past the input's own are charged
case("resample-50", lambda: len(resample(list(range(10)), n_samples=50, random_state=0)))
case("resample-51", lambda: resample(list(range(10)), n_samples=51, random_state=0))
case("resample-input-sized", lambda: len(resample(list(range(200)), random_state=0)))
case("shuffle-input-sized", lambda: len(shuffle(list(range(200)), random_state=0)))
# a count's factors are multiplied as Python ints: a NumPy integer n_samples (a
# virtual X's shape[0]) can't wrap n_samples x width around to a small or
# negative count, so the allocator is never reached


class Virtual:
    def __init__(self, n):
        self.shape = (n, 1)


def refused_before(names, fn):
    """fn's exception and the NumPy allocators among `names` it reached (each replaced by one that refuses)."""
    hits = []
    saved = {n: getattr(np, n) for n in names}

    def stub(n):
        def f(*args, **kwargs):
            hits.append(n)
            raise RuntimeError("np.%s reached" % n)
        return f

    for n in names:
        setattr(np, n, stub(n))
    try:
        fn()
        return ("no exception", hits)
    except Exception as e:
        return (type(e).__name__, str(e), hits)
    finally:
        for n, f in saved.items():
            setattr(np, n, f)


big = Virtual(np.int64(1 << 62))
allocators = ["tile", "full", "zeros", "ones", "vstack"]
case("dummy-constant-list-int64-rows", lambda: refused_before(allocators, lambda: cc.predict(big)))
clf2 = DummyClassifier(strategy="uniform", random_state=0).fit(np.zeros((2, 1)), [0, 1])
case("dummy-proba-int64-rows", lambda: refused_before(allocators, lambda: clf2.predict_proba(big)))
mf2 = DummyClassifier(strategy="most_frequent").fit(np.zeros((2, 1)), [[0, 1], [1, 0]])
case("dummy-most-frequent-int64-rows", lambda: refused_before(allocators, lambda: mf2.predict(big)))
case("dummy-reg-int64-rows", lambda: refused_before(allocators, lambda: reg.predict(big)))
# (confusion_matrix's n_labels and StratifiedKFold's n_classes are Python ints, and n_splits is at most a class's
# size: neither product can wrap there; the shared check, with two NumPy integer factors)
from sklearn import _sk_limits
case("budget-int64-factors", lambda: _sk_limits.budget(
    _sk_limits.MATRIX_CELLS, (np.int64(1 << 62), np.int64(4)), "two NumPy integer factors"))

# The polynomial feature counts are C(3 + d, d), including bias.
poly = PolynomialFeatures(3).fit(np.ones((1, 3)))
case("poly-5x20", lambda: poly.transform(np.ones((5, 3))).shape)
case("poly-6x20", lambda: poly.transform(np.ones((6, 3))))
wide = PolynomialFeatures(4).fit(np.ones((1, 3)))
case("poly-powers-35x3", lambda: wide.powers_)
# A minimum degree drops columns only after the full expansion is allocated.
trimmed = PolynomialFeatures((3, 3), include_bias=False).fit(np.ones((1, 3)))
case("poly-trimmed", lambda: trimmed.transform(np.ones((6, 3))))
encoder = OneHotEncoder(categories=[list(range(10))], sparse_output=False).fit([[0]])
case("onehot-10x10", lambda: encoder.transform(np.zeros((10, 1))).shape)
case("onehot-11x10", lambda: encoder.transform(np.zeros((11, 1))))
# A wide string or a shaped output dtype would multiply every cell past the count charged: refused before any
# allocator (the shaped one as NumPy spells it, a tuple: Sagebrush's np.dtype has no subarray dtypes)
wide_str = OneHotEncoder(categories=[[0, 1]], sparse_output=False, dtype="U1000").fit([[0]])
case("onehot-string-dtype", lambda: refused_before(allocators, lambda: wide_str.transform([[0], [1]])))
shaped = OneHotEncoder(categories=[[0, 1]], sparse_output=False, dtype=(np.float64, (1000,))).fit([[0]])
case("onehot-shaped-dtype", lambda: refused_before(allocators, lambda: shaped.transform([[0], [1]])))

# The linear models: n_features x n_targets coefficients, Ridge's min(n_samples, n_features) ** 2 Gram matrix, and
# n_samples x n_targets predictions
from sklearn.linear_model import LinearRegression, Ridge
rs_lin = np.random.RandomState(0)
case("linear-coef-10x10", lambda: LinearRegression().fit(rs_lin.rand(3, 10), rs_lin.rand(3, 10)).coef_.shape)
case("linear-coef-11x10", lambda: LinearRegression().fit(rs_lin.rand(3, 11), rs_lin.rand(3, 10)))
case("ridge-coef-11x10", lambda: Ridge().fit(rs_lin.rand(3, 11), rs_lin.rand(3, 10)))
case("ridge-gram-10x10", lambda: Ridge().fit(rs_lin.rand(12, 10), rs_lin.rand(12)).coef_.shape)
case("ridge-gram-11x11", lambda: Ridge().fit(rs_lin.rand(12, 11), rs_lin.rand(12)))
case("ridge-gram-dual-11x11", lambda: Ridge().fit(rs_lin.rand(11, 12), rs_lin.rand(11)))
# (and refused before any product forms it: Ridge's solver gets X wrapped in an object that records each matrix
# product X takes part in, X'X and X'y or, wider than tall, XX', and forwards it to the array; Sagebrush's ndarray
# can't be subclassed yet. At the limit the same seam records the products)
import sklearn.linear_model as _lm
rs_seam = np.random.RandomState(1)


def products_before(fn):
    """fn's exception (or its result) and the matrix products X took part in after _preprocess."""
    hits = []

    def array(a):
        return a.a if isinstance(a, Recording) else a

    class Recording:
        def __init__(self, a):
            self.a = a
            self.shape, self.dtype = a.shape, a.dtype

        @property
        def T(self):
            return Recording(self.a.T)

        def __matmul__(self, other):
            hits.append("@")
            return self.a @ array(other)

        def __rmatmul__(self, other):
            hits.append("@")
            return array(other) @ self.a

    saved = _lm._preprocess

    def preprocess(*args):
        X, y, X_offset, y_offset = saved(*args)
        return Recording(X), y, X_offset, y_offset

    _lm._preprocess = preprocess
    try:
        return ("no exception", fn(), hits)
    except Exception as e:
        return (type(e).__name__, str(e), hits)
    finally:
        _lm._preprocess = saved


case("ridge-gram-10x10-products", lambda: products_before(lambda: Ridge().fit(rs_seam.rand(12, 10), rs_seam.rand(12)).coef_.shape))
case("ridge-gram-11x11-refused-before", lambda: products_before(lambda: Ridge().fit(rs_seam.rand(12, 11), rs_seam.rand(12))))
case("ridge-gram-dual-10x10-products", lambda: products_before(lambda: Ridge().fit(rs_seam.rand(10, 11), rs_seam.rand(10)).coef_.shape))
case("ridge-gram-dual-11x11-refused-before", lambda: products_before(lambda: Ridge().fit(rs_seam.rand(11, 12), rs_seam.rand(11))))
lin2 = LinearRegression().fit(rs_lin.rand(4, 1), rs_lin.rand(4, 2))
case("linear-predict-50x2", lambda: lin2.predict(np.zeros((50, 1))).shape)
case("linear-predict-51x2", lambda: lin2.predict(np.zeros((51, 1))))
ridge2 = Ridge().fit(rs_lin.rand(4, 1), rs_lin.rand(4, 2))
case("ridge-predict-51x2", lambda: ridge2.predict(np.zeros((51, 1))))

# KMeans: the n_samples x n_clusters distances and the n_clusters x n_features centers, charged before any seeding
# (k-means++, "random" or a callable init) and before any Lloyd iteration; predict's distances before the product
from sklearn.cluster import KMeans
import sklearn.cluster as _cluster


def should_not_init(*args, **kwargs):
    raise AssertionError("called init before checking the distance budget")


case("kmeans-fit-51x2", lambda: KMeans(2, init=should_not_init).fit(np.zeros((51, 1))))
km = KMeans(2, random_state=0).fit(np.zeros((50, 1)))
case("kmeans-predict-50x2", lambda: km.predict(np.zeros((50, 1))).shape)
case("kmeans-predict-51x2", lambda: km.predict(np.zeros((51, 1))))


def stages_before(fn):
    """fn's exception (or its result) and the stages of the fit that ran, in order: k-means++ seeding, a Lloyd run
    and a labels pass (each the first time it is called)."""
    hits = []
    names = ("_kmeans_plusplus", "_lloyd", "_labels")
    saved = {n: getattr(_cluster, n) for n in names}

    def recorded(n):
        def f(*args, **kwargs):
            if n not in hits:
                hits.append(n)
            return saved[n](*args, **kwargs)
        return f

    for n in names:
        setattr(_cluster, n, recorded(n))
    try:
        return ("no exception", fn(), hits)
    except Exception as e:
        return (type(e).__name__, str(e), hits)
    finally:
        for n, f in saved.items():
            setattr(_cluster, n, f)


rs_km = np.random.RandomState(2)
case("kmeans-fit-50x2-stages", lambda: stages_before(lambda: KMeans(2, random_state=0).fit(rs_km.rand(50, 1)).cluster_centers_.shape))
case("kmeans-fit-51x2-refused-before", lambda: stages_before(lambda: KMeans(2, random_state=0).fit(rs_km.rand(51, 1))))
case("kmeans-centers-2x50-stages", lambda: stages_before(lambda: KMeans(2, random_state=0).fit(rs_km.rand(2, 50)).cluster_centers_.shape))
case("kmeans-centers-2x51-refused-before", lambda: stages_before(lambda: KMeans(2, random_state=0).fit(rs_km.rand(2, 51))))
case("kmeans-centers-callable-2x51-refused-before", lambda: KMeans(2, init=should_not_init).fit(rs_km.rand(2, 51)))


# (an array init: check_array copies it, so its cells are charged first, read from its shape without converting it.
# A well-formed init is charged as the centers, any other shape at its own size. The seam wraps the check_array that
# KMeans calls and, while that runs, records each np.asarray, np.ascontiguousarray and np.array call. Any of them
# given more than a million cells refuses, so a copy that should not happen fails cleanly. At the limit the seam
# sees the conversion and the copy; under it, a malformed init gets scikit-learn's shape error after them.)
def conversions_before(fn):
    """fn's exception (or its result) and the NumPy conversions reached inside KMeans's check_array."""
    hits = []
    names = ("asarray", "ascontiguousarray", "array")
    saved_check = _cluster.check_array

    def recorded(n, f):
        def g(a, *args, **kwargs):
            hits.append(n)
            if getattr(a, "size", 0) > 10 ** 6:
                raise RuntimeError("np.%s reached with %d cells" % (n, a.size))
            return f(a, *args, **kwargs)
        return g

    def check_array(*args, **kwargs):
        hits.append("check_array")
        saved = {n: getattr(np, n) for n in names}
        for n in names:
            setattr(np, n, recorded(n, saved[n]))
        try:
            return saved_check(*args, **kwargs)
        finally:
            for n, f in saved.items():
                setattr(np, n, f)

    _cluster.check_array = check_array
    try:
        return ("no exception", fn(), hits)
    except Exception as e:
        return (type(e).__name__, str(e), hits)
    finally:
        _cluster.check_array = saved_check


case("kmeans-init-2x50-conversions", lambda: conversions_before(
    lambda: KMeans(2, init=rs_km.rand(2, 50)).fit(rs_km.rand(2, 50)).cluster_centers_.shape))
case("kmeans-init-2x51-refused-before", lambda: conversions_before(
    lambda: KMeans(2, init=rs_km.rand(2, 51)).fit(rs_km.rand(2, 51))))
case("kmeans-init-list-2x51-refused-before", lambda: conversions_before(
    lambda: KMeans(2, init=[[0.5] * 51, [1.5] * 51]).fit(rs_km.rand(2, 51))))
# (malformed: 50 features for X's 3 fits, and gets scikit-learn's error; 51, or a billion in a broadcast view of one
# value, is refused before any conversion)
case("kmeans-init-bad-features-2x50", lambda: conversions_before(
    lambda: KMeans(2, init=rs_km.rand(2, 50)).fit(rs_km.rand(2, 3))))
case("kmeans-init-bad-features-2x51-refused-before", lambda: conversions_before(
    lambda: KMeans(2, init=rs_km.rand(2, 51)).fit(rs_km.rand(2, 3))))
case("kmeans-init-bad-features-huge-refused-before", lambda: conversions_before(
    lambda: KMeans(2, init=np.broadcast_to(0.0, (2, 10 ** 9))).fit(rs_km.rand(2, 3))))
case("kmeans-init-1d-huge-refused-before", lambda: conversions_before(
    lambda: KMeans(2, init=np.broadcast_to(0.0, (10 ** 9,))).fit(rs_km.rand(2, 3))))


# (an init with no shape: a range or another sized, indexable sequence is probed through len() and its first element,
# never converted before its charge. An init whose shape can't be learned without converting it, such as one NumPy
# converts through __array__, is refused under a finite limit before it is converted. For the whole fit call this
# seam patches np.asarray, np.array, np.ascontiguousarray and np.shape. Each records, and refuses, a call given the
# init itself. The __array__-only init also records its own __array__ calls. With no limit, test_kmeans_pinned shows
# that init converted as before.)
def init_reached(init, fn):
    """fn's exception (or its result) and the NumPy calls given `init` itself (and init's own __array__ calls)."""
    hits = []
    names = ("asarray", "array", "ascontiguousarray", "shape")
    saved = {n: getattr(np, n) for n in names}

    def recorded(n):
        def g(a, *args, **kwargs):
            if a is init:
                hits.append("np." + n)
                raise RuntimeError("np.%s reached with the init" % n)
            return saved[n](a, *args, **kwargs)
        return g

    if isinstance(init, ArrayOnly):
        init.calls = hits
    for n in names:
        setattr(np, n, recorded(n))
    try:
        return ("no exception", fn(), hits)
    except Exception as e:
        return (type(e).__name__, str(e), hits)
    finally:
        for n, f in saved.items():
            setattr(np, n, f)


class ArrayOnly:
    """An array-like known only through __array__: NumPy converts it, and no shape is given without that."""

    def __init__(self, a):
        self.a = a
        self.calls = []

    def __array__(self, dtype=None, copy=None):
        self.calls.append("__array__")
        return self.a


class Rows:
    """A sized, indexable sequence that is neither a list nor a tuple."""

    def __init__(self, n, row):
        self.n, self.row = n, row

    def __len__(self):
        return self.n

    def __getitem__(self, i):
        if not 0 <= i < self.n:
            raise IndexError(i)
        return self.row


case("kmeans-init-range-101-refused-before", lambda: (lambda r: init_reached(
    r, lambda: KMeans(2, init=r, n_init=1).fit(np.zeros((2, 1)))))(range(101)))
case("kmeans-init-range-1e9-refused-before", lambda: (lambda r: init_reached(
    r, lambda: KMeans(2, init=r, n_init=1).fit(np.zeros((2, 1)))))(range(10 ** 9)))
case("kmeans-init-sequence-2x51-refused-before", lambda: (lambda r: init_reached(
    r, lambda: KMeans(2, init=r).fit(rs_km.rand(2, 51))))(Rows(2, [0.5] * 51)))
case("kmeans-init-sequence-of-ranges-refused-before", lambda: (lambda r: init_reached(
    r, lambda: KMeans(2, init=r).fit(rs_km.rand(2, 3))))(Rows(2, range(10 ** 9))))
case("kmeans-init-array-only-refused-before", lambda: (lambda r: init_reached(
    r, lambda: KMeans(2, init=r, n_init=1).fit(np.zeros((2, 1)))))(ArrayOnly(np.array([[0.], [1.]]))))
case("kmeans-init-set-refused-before", lambda: (lambda r: init_reached(
    r, lambda: KMeans(2, init=r, n_init=1).fit(np.zeros((2, 1)))))({0.0, 1.0}))
# (only an ndarray's, or pandas's own DataFrame's or Series's, .shape is trusted: any other object NumPy converts through
# __array__ or __array_interface__ is refused under the limit before it is converted, whatever shape it reports and
# even if it is a sequence. These objects' __array__ records each call, so each row shows it is never called)


class Liar(ArrayOnly):
    """Reports shape (2, 1), and gives a 2x51 array from __array__."""
    shape = (2, 1)


class InterfaceShaped:
    """Reports shape (2, 1), and has an __array_interface__ (a plain attribute here) describing 2x51 cells."""
    shape = (2, 1)
    __array_interface__ = {"shape": (2, 51), "typestr": "<f8", "version": 3}


class SequenceWithArray(ArrayOnly):
    """Reads as a 2x3 sequence through len() and indexing, and gives 2 x 10**7 cells from __array__."""

    def __len__(self):
        return 2

    def __getitem__(self, i):
        if not 0 <= i < 2:
            raise IndexError(i)
        return [0., 1., 2.]


case("kmeans-init-shape-liar-refused-before", lambda: (lambda r: init_reached(
    r, lambda: KMeans(2, init=r, n_init=1).fit(np.zeros((2, 1)))))(Liar(np.zeros((2, 51)))))
case("kmeans-init-shape-array-interface-refused-before", lambda: (lambda r: init_reached(
    r, lambda: KMeans(2, init=r, n_init=1).fit(np.zeros((2, 1)))))(InterfaceShaped()))
# (a pandas DataFrame's own shape is trusted: charged as the centers, never converted)
import pandas as pd
case("kmeans-init-dataframe-2x51-refused-before", lambda: (lambda r: init_reached(
    r, lambda: KMeans(2, init=r, n_init=1).fit(rs_km.rand(2, 51))))(pd.DataFrame(np.zeros((2, 51)))))
case("kmeans-init-sequence-with-array-refused-before", lambda: (lambda r: init_reached(
    r, lambda: KMeans(2, init=r, n_init=1).fit(np.zeros((2, 3)))))(SequenceWithArray(np.broadcast_to(0.0, (2, 10 ** 7)))))


# (predict: its X wrapped in an object that records each matrix product X takes part in, as the Ridge rows do)
def km_products_before(model, X):
    hits = []

    class Recording:
        def __init__(self, a):
            self.a = a
            self.shape, self.dtype = a.shape, a.dtype

        def __matmul__(self, other):
            hits.append("@")
            return self.a @ other

    saved = KMeans._check_test_data
    KMeans._check_test_data = lambda self, X: Recording(saved(self, X))
    try:
        return ("no exception", model.predict(X).shape, hits)
    except Exception as e:
        return (type(e).__name__, str(e), hits)
    finally:
        KMeans._check_test_data = saved


case("kmeans-predict-50x2-products", lambda: km_products_before(km, np.zeros((50, 1))))
case("kmeans-predict-51x2-refused-before", lambda: km_products_before(km, np.zeros((51, 1))))
