"""Gaussian KDE against SciPy 1.18.1. Compare seeded samples byte for byte."""
import sys
import numpy as np
from scipy import stats
from _check import check

sys.tracebacklimit = 0
kde = stats.gaussian_kde


def values(name, x):
    a = np.asarray(x)
    print(name, a.shape, a.dtype)
    check(name, a, 3e-13, 1e-15)


def attributes(name, k):
    print(name, k.d, k.n)
    values("dataset", k.dataset)
    values("weights", k.weights)
    values("factors", [k.neff, k.scotts_factor(), k.silverman_factor(),
                       k.factor, k.covariance_factor(), k.log_det])
    values("cov", k.covariance)
    values("inv", k.inv_cov)
    values("cho", k.cho_cov)


def samples(name, k, sizes=(None, 1, 7, 0)):
    # Also check the next draw, including the cached legacy normal.
    for rng in (np.random.default_rng(123), np.random.RandomState(123)):
        for size in sizes:
            x = k.resample(size, seed=rng)
            print(name, type(rng).__name__, size, x.shape, x.dtype, x.tobytes().hex())
        print("next", rng.standard_normal(3).tobytes().hex())


def run():
    print("export", "gaussian_kde" in stats.__all__)
    a = kde([-7., -5., 1., 4., 5.])
    attributes("Scott", a)
    points = [-8., -1., 0., 2.5, 6.]
    values("call", a(points))
    values("pdf", a.pdf(0))
    values("logpdf", a.logpdf(points + [1000.]))
    values("empty", a([]))
    samples("unweighted", a)
    try:
        a.scott_factor()
    except AttributeError as exc:
        print(type(exc).__name__)
    else:
        print("unexpected Scott alias")

    # The sign of the final Cholesky pivot depends on the fused column
    # update. These exact dependencies round in opposite directions.
    t = np.arange(4)
    near = kde([t, t**2, t - t**2])
    values("tiny pivot", near.cho_cov[-1, -1])
    values("near singular", near([0, 0, 0]))
    t = np.arange(7)
    try:
        kde([t, t**2, t - 2*t**2])
    except np.linalg.LinAlgError as exc:
        print(type(exc).__name__, str(exc))
    else:
        print("expected singular covariance")

    # A vector solve and a multiple-RHS solve round differently here.
    translated = kde(1e15 + np.arange(4))
    print("translated", float(translated(1e15)[0]), float(translated.logpdf(1e15)[0]))
    values("translated batch", translated([1e15, 1e15 + 1]))
    # At (19, 41) SciPy's densities vary with the OpenBLAS thread count.
    # At (11, 25) the vector and batch results differ but each is stable for 1-16 threads.
    x = 1e15 + np.random.default_rng(19).normal(size=(11, 25))
    multi = kde(x)
    check("translated columns", [multi(x[:, 0])[0], multi(x[:, :3])[0]], 3e-13)

    complex_data = kde([1j, 1+1j, 2j])
    print("complex covariance", complex_data.covariance.dtype, complex_data.covariance.tolist())
    hermitian = kde([[1j, 1+1j, 2j], [1, 1j, 3+1j]])
    values("real covariance", hermitian.covariance.real)
    values("imaginary covariance", hermitian.covariance.imag)
    values("real factor", hermitian.cho_cov)
    for point in (True, [True, False], "1", np.array([1], dtype=object), 1+1j, np.complex64(1j)):
        for method in (a, a.logpdf):
            try:
                method(point)
            except Exception as exc:
                print(type(exc).__name__, str(exc))
            else:
                print("unexpected point type")

    for bw in ("silverman", 0.25, None, lambda k: 0.2 * k.scotts_factor(), "scott"):
        a.set_bandwidth(bw)
        values("bandwidth", [a.factor, a.covariance_factor(), a.inv_cov[0, 0]])
        values("evaluate", a.evaluate(points))
    weights = np.array([1, 2, 3, 4, 5])
    b = kde([0, 1, 2, 3, 4], bw_method="silverman", weights=weights)
    print("input weights", weights.tolist())
    attributes("weighted", b)
    samples("weighted", b)
    print("int seed", b.resample(4, seed=93).tobytes().hex())
    np.random.seed(93)
    print("global", b.resample(4).tobytes().hex())
    values("interval", [b.integrate_box_1d(-np.inf, 2), b.integrate_box_1d(4, 2),
                        b.integrate_box([-1], [3]), b.integrate_gaussian(0, 2),
                        b.integrate_kde(a), b.integrate_kde(b)])
    values("zero first weight", kde([1, 2, 3], weights=[0, 1, 2]).logpdf([0, 1]))

    data = [[0, 1, 2, 3, 4], [0, 1, 0, 1, 3]]
    c = kde(data, weights=weights)
    attributes("correlated", c)
    samples("correlated", c)
    values("single point", c([1, 2]))
    values("row point", c.pdf([[1, 2]]))
    values("columns", c.evaluate([[0, 1, 2], [-1, 2, 1]]))
    values("log", c.logpdf([[0, 1, 2], [-1, 2, 100]]))
    d = kde([[0, 1, 2, 3], [0, 1, 2, 3.5]], bw_method=lambda k: k.neff / 5)
    values("overlaps", [c.integrate_gaussian([0, 1], [[2, .5], [.5, 1]]),
                        c.integrate_kde(d), d.integrate_kde(c)])
    values("rectangles", [c.integrate_box([-1, 0], [3, 2]),
                          c.integrate_box([3, 0], [-1, 2], maxpts=200, rng=9),
                          d.integrate_box([-np.inf, 0], [1, np.inf])])
    attributes("marginal", c.marginal(-1))
    c.dataset[0, 1] = 2
    values("inv after edit", c.inv_cov)

    e = kde(data + [[1, 0, 2, 3, 6]], weights=weights)
    samples("3D", e)
    values("3D pdf", e([0, 1, 2]))
    attributes("reordered", e.marginal([2, 0]))
    rng = np.random.default_rng(17)
    check("3D box", e.integrate_box([-1, 0, 0], [3, 2, 4], rng=rng), 0, 2e-12)
    check("limited box", e.integrate_box([0, 0, 0], [1, 2, 3], maxpts=500, rng=rng), 0, 2e-12)
    print("box stream", rng.random(2).tobytes().hex())
    small = kde(np.random.default_rng(0).normal(size=(3, 4)))
    for budget in (1, 10, 20, 21):
        rng = np.random.default_rng(0)
        print("small box", budget, float(small.integrate_box(-1, 1, maxpts=budget, rng=rng)),
              rng.random(2).tobytes().hex())
    # Column-contiguous input gives a different weighted mean reduction.
    transposed = np.random.default_rng(421).standard_normal((23, 2)).T
    samples("transposed", kde(transposed, weights=np.arange(1, 24)), (3,))
    # A dtype conversion must retain this ordering too.
    x = np.random.default_rng(421).standard_normal((8, 2)).T.astype(np.float32)
    print("cast layout", x.strides)
    samples("float32", kde(x, weights=np.arange(1, 9)), (3,))
    # Exercise BLAS panel boundaries and the odd row of a covariance.
    samples("5D", kde(np.random.default_rng(77).normal(size=(5, 500))), (7,))
    # A diagonal covariance splits into independent blocks.
    eye = np.eye(26)
    samples("diagonal", kde(np.hstack([eye, -eye])), (3,))

    for bad in (lambda: kde([]), lambda: kde([1]), lambda: kde([1, 1, 1]),
                lambda: kde([[1, 2, 3], [2, 4, 6]]), lambda: kde([[1], [2]]),
                lambda: kde([np.arange(5), np.arange(5) + 1]),
                lambda: kde([1, 2, 3], weights=[1, 2]),
                lambda: kde([1, 2, 3], weights=[[1, 2, 3]]),
                lambda: kde([1, 2, 3], weights=[-1, 1, 2]),
                lambda: kde([1, 2, 3], bw_method="unknown"),
                lambda: c([1, 2, 3]), lambda: c.logpdf([0]), lambda: a(np.inf),
                lambda: c.integrate_box_1d(0, 1), lambda: c.integrate_kde(a),
                lambda: c.integrate_gaussian(0, 1), lambda: c.integrate_gaussian([0, 0], 1),
                lambda: c.marginal([0, -2]), lambda: c.marginal(2), lambda: c.marginal(1.5)):
        try:
            bad()
        except Exception as exc:
            print(type(exc).__name__, str(exc))
        else:
            print("no error")


try:
    run()
except Exception as exc:
    print(type(exc).__name__, str(exc))
    sys.exit(1)
