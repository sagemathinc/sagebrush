"""B186 regression rows. Regenerate the .out with NumPy 2.5.1 on CPython 3.14.10."""
import math
import sys
import warnings

import numpy as np

sys.tracebacklimit = 0


def rng(seed=0):
    return np.random.default_rng(seed)


def readonly(a):
    a.flags.writeable = False
    return a


def result(f):
    try:
        return f()
    except Exception as exc:
        return type(exc).__name__, str(exc)


def shared():
    b = np.random.PCG64(0)
    first = np.random.default_rng(b)
    second = np.random.default_rng(b)
    direct = np.random.Generator(b)
    return first.bit_generator is second.bit_generator is b, [g.random() for g in (first, second, direct)]


def permuted_order():
    x = np.arange(4).reshape(2, 2).T
    g = rng()
    r = g.permuted(x)
    o = np.empty((3, 2), dtype='int64').T
    y = rng().permuted(np.arange(6).reshape(2, 3), out=o)
    z = rng().permuted(np.arange(6).reshape(2, 3), out=np.empty((2, 3), dtype='int64')[:, ::-1])
    letters = rng().permuted(np.array([['a', 'b'], ['c', 'd']]).T)
    return r.tolist(), r.strides, g.random(), y.tolist(), y is o, z.tolist(), letters.tolist(), letters.flags.owndata


def failed_shuffle():
    g, h, k = rng(), rng(), rng(3)
    a = readonly(np.arange(2))
    e1 = result(lambda: g.shuffle(a))
    e2 = result(lambda: h.shuffle((0, 1, 2)))
    e3 = result(lambda: k.shuffle((0, 1, 2)))
    return e1, a.tolist(), g.random(), e2, int(h.integers(0, 65536)), e3, int(k.integers(0, 65536))


def restore_state():
    g = rng()
    state = g.bit_generator.state
    first = g.random()
    g.bit_generator.state = state
    second = g.random()
    g.integers(0, 65536)  # Leave a 32-bit word buffered.
    buffered = g.bit_generator.state
    draw = g.integers(0, 65536)
    g.random(128)
    g.bit_generator.state = buffered
    repeat = g.integers(0, 65536)
    return state, first, second, buffered, int(draw), int(repeat)


def multivariate():
    g = rng()
    a = g.multivariate_normal([0], [[1]])
    next_draw = g.random()
    b = rng().multivariate_normal([1, 2], [[1, 0.5], [0.5, 2]], size=(2,), method='cholesky')
    c = rng().multivariate_normal([0, 1], [[1, 0], [0, 2]])
    g = rng()
    bad = result(lambda: g.multivariate_normal([0], [[-1]], check_valid='raise'))
    return a.tolist(), next_draw, [[format(v, '.13g') for v in r] for r in b.tolist()], c.tolist(), bad, g.random()


def dirichlet():
    g = rng()
    a = g.dirichlet([1])
    b = g.random()
    g = rng()
    x = g.dirichlet([0.01, 0.05], size=2)
    next_draw = g.random()
    h = rng()
    z = h.dirichlet([0.05, 0, 0])
    return a.tolist(), b, [[format(v, '.13g') for v in r] for r in x.tolist()], next_draw, z.tolist(), h.random()


def hypergeometric():
    g = rng()
    a = g.hypergeometric(1, 1, 1)
    b = g.random()
    g = rng()
    c = g.hypergeometric(50, 70, 20, size=8)
    next_draw = g.random()
    d = rng().hypergeometric([[1], [5]], 13, [1, 10], size=(2, 2, 2))
    return a, b, c.tolist(), next_draw, d.tolist(), str(d.dtype)


def vector_axis():
    a = np.arange(2)
    g = rng(3)
    e = result(lambda: g.shuffle(a, axis=np.array([0])))
    return e, a.tolist(), g.random()


def mapping():
    a = {0: 0, 1: 1}
    g = rng(3)
    with warnings.catch_warnings():
        warnings.simplefilter('error', UserWarning)
        err = result(lambda: g.shuffle(a))
    return err, sorted(a.items()), g.random()


def unicode_out():
    a = np.array([7], dtype=np.uint8)
    o = np.array(['?'], dtype='U3')
    p = np.array(['??'], dtype='U2')
    g = rng()
    x = g.permuted(a, out=o)
    err = result(lambda: g.permuted(a, out=p))
    return x is o, o.tolist(), err, p.tolist(), g.random()


def array_value(a):
    return str(a.dtype), a.tolist(), a.flags.owndata


def rank_33():
    a = np.zeros((1,) * 33, dtype=np.int8)
    g = rng()
    err = result(lambda: g.permuted(a, axis=0))
    return err, g.permuted(a).ndim, g.random()


def multivariate_basis():
    g = rng()
    a = g.multivariate_normal([1, 2], [[1, 0.5], [0.5, 2]])
    return [format(v, '.13g') for v in a.tolist()], g.random()


def hypergeometric_refused():
    # (both refusals come before any draw: the next value is the stream's first)
    g = rng()
    return result(lambda: g.hypergeometric(1, 1, 3)), result(lambda: g.hypergeometric(10**9, 1, 1)), g.random()


def permuted_view():
    x = np.arange(8).reshape(2, 2, 2).transpose(2, 0, 1)[:, ::-1, :]
    g = rng()
    a = g.permuted(x)
    b = g.permuted(np.arange(24).reshape(2, 3, 4).transpose(2, 0, 1), axis=1)
    return a.tolist(), b.tolist(), g.random()


def tiny_dirichlet():
    g = rng()
    return g.dirichlet([1e-120, 0, 2e-120], size=4).tolist(), g.random()


def hypergeometric_cast():
    g = rng()
    err = result(lambda: g.hypergeometric(np.array([4., 5.]), 20, 3))
    return err, result(lambda: g.hypergeometric(np.array(4.), 20, 3)), g.hypergeometric([4., 5.], 20, 3).tolist(), g.random()


def string_mean():
    g = rng()
    try:
        g.multivariate_normal(['0'], [[1]], method='cholesky')
    except TypeError as exc:
        err = type(exc).__name__, str(exc)
    b = rng().multivariate_normal(np.array([1, 0]), np.diag([1., 2.]), size=2)
    return err, g.random(), str(b.dtype), b.tolist()


def tied_diagonal():
    # LAPACK's order of tied eigenvalues and its singular-vector signs (#4144),
    # below and above dgesdd's divide-and-conquer size (25)
    big = [2., 0., 1., 3., 1., -2., 0., 3., 2., 1., 0.5, 1., 3., 0., 2., 1., 3., 2., 0., 1., 2., 3., 1., 0., 2., 1.,
           3., -1., 2., 0.75]
    out = []
    for cov in ([1, 1, 2], [2, 1, 1, 0, 3, 3], [3., -1., 1., 2., -2., 1., 0.], [-1.], [0., 0.], big, big[:-1] + [-1.]):
        for method in ('eigh', 'svd'):
            with warnings.catch_warnings():
                warnings.simplefilter('ignore')
                out.append(rng().multivariate_normal(np.zeros(len(cov)), np.diag(cov), method=method).tolist())
    return out


def extreme_diagonal():
    # LAPACK's scalings of subnormal and huge covariances, and the sign of a last -0.0 (#4144 review)
    x = 1e300
    out = []
    for cov in ([i * 1e-310 for i in range(26)], [1e-310] * 26, [1.7976931348623157e308] * 24 + [1.7976931348623155e308],
                ([math.nextafter(x, 0.), x, math.nextafter(x, math.inf), x] * 7)[:26], [1e300] * 24 + [1e-300],
                [1.] * 25 + [-0.0], [1e-300, 1e-300, 0.], [1e-300, 0.], [-1e-300], [5e-324, 3e-320, 5e-324]):
        for method in ('eigh', 'svd'):
            with warnings.catch_warnings():
                warnings.simplefilter('error')
                a = result(lambda: rng().multivariate_normal(np.zeros(len(cov)), np.diag(cov), method=method,
                                                            check_valid='raise').tolist())
            out.append(a if isinstance(a, tuple) else [a[0], a[-1], sum(a)])
    return out


def scalar_signed_zero():
    # a 1x1 svd of -0.0 keeps a +0.0 draw (#4144 review round 2)
    out = []
    for mean, cov in (([-0.0], [[-0.0]]), ([0.0], [[-0.0]]), ([-0.0], [[0.0]])):
        for method in ('svd', 'eigh'):
            v = rng().multivariate_normal(mean, cov, method=method)[0]
            out.append((repr(float(v)), math.copysign(1.0, v)))
    return out


CASES = [
    ("01-shared-bit-generator", shared),
    ("02-permuted-order", permuted_order),
    ("03-shuffle-failure-stream", failed_shuffle),
    ("04-permutation-byte-order", lambda: rng().permutation(np.array([1], dtype=">i4")).tobytes().hex()),
    ("05-permutation-exact-shape", lambda: str(rng().permutation(np.zeros((0, 2**53 + 1), dtype=np.int8)).shape[1])),
    ("06-bit-generator-state", restore_state),
    ("07-multivariate-normal", multivariate),
    ("07-multivariate-basis", multivariate_basis),
    ("08-dirichlet", dirichlet),
    ("09-hypergeometric", hypergeometric),
    ("10-shuffle-empty-axis", lambda: rng().shuffle(np.empty(0), axis=1)),
    ("11-permuted-rank-33", rank_33),
    ("12-shuffle-vector-axis", vector_axis),
    ("13-shuffle-c-int-axis", lambda: rng().shuffle(np.arange(2), axis=2**31)),
    ("14-shuffle-mapping-warning", mapping),
    ("15-permutation-readonly-empty", lambda: rng().permutation(readonly(np.arange(0)))),
    ("16-permuted-unicode-out", unicode_out),
    ("17-permutation-bytearray", lambda: array_value(rng().permutation(bytearray(b'a')))),
    ("18-permutation-bool-scalar", lambda: rng().permutation(np.bool_(False))),
    ("19-permutation-uint64-scalar", lambda: array_value(rng().permutation(np.uint64(1)))),
    ("20-hypergeometric-refused", hypergeometric_refused),
    ("21-permuted-reversed-view", permuted_view),
    ("22-dirichlet-tiny", tiny_dirichlet),
    ("23-hypergeometric-cast", hypergeometric_cast),
    ("24-hypergeometric-bounds-first", lambda: (result(lambda: rng().hypergeometric(10**9, 1, 10**9 + 2)),
                                                 result(lambda: rng().hypergeometric(-1, 5, -1)))),
    ("25-multivariate-string-mean", string_mean),
    ("26-generator-keyword", lambda: np.random.Generator(bit_generator=np.random.PCG64(0)).random()),
    ("27-multivariate-tied-diagonal", tied_diagonal),
    ("28-multivariate-extreme-diagonal", extreme_diagonal),
    ("29-multivariate-scalar-signed-zero", scalar_signed_zero),
]

for name, f in CASES:
    if len(sys.argv) == 1 or name == sys.argv[1]:
        print(name, repr(result(f)))
