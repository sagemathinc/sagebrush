# B3615. Exact rows for dispatch, reduction order and warnings. For optimizer histories use check() as in
# test_optimize_lbfgsb.py: the BLAS calls in the optimizer can differ in their last bits.
import sys
import warnings
import numpy as np
import scipy.optimize as optimize
from scipy.optimize import LbfgsInvHessProduct as P, minimize
from _check import check

sys.tracebacklimit = 0
s = np.ones((1, 1))
h = P(s, s)
u = np.ones((1, 16))
x = [1e16, -1e16, 1.] + [0.] * 13


def row(label, f):
    try:
        result = f()
        if result is not None:
            print(label, result)
    except Exception as e:
        print(label, type(e).__name__, str(e))


def signs():
    with np.errstate(invalid="ignore"):
        v = np.array([np.inf])
        print(np.signbit(h @ v), np.signbit(h @ v))


def column():
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        print(h.matvec([[1]]))
        print("matrix", h @ [[1]])
        for w in caught:
            print(w.category.__name__, str(w.message))


row("1 dimensions", lambda: (np.shape(h), np.ndim(h)))
row("1 asarray", lambda: (np.asarray(h).shape, np.asarray(h).dtype, np.asarray(h).item() is h))
row("2 cancellation", lambda: (P(u, u) @ x)[2])
row("2 column", lambda: P(u, u).matmat(np.array(x)[:, None])[2, 0])
row("2 dense", lambda: (P(u, u).todense() @ x)[2])
row("4 scale", lambda: (h * 2) @ [1])
row("4 sum", lambda: (h + h) @ [1])
row("4 product", lambda: (h @ h) @ [1])
row("5 batch", lambda: h.matmat([[[1]]]))
row("6 transpose", lambda: (h.T.shape, h.H.shape, h.transpose().shape, h.adjoint().shape))
row("7 rdot", lambda: h.rdot(2) @ [1])
row("7 invalid", lambda: h.rmatvec([]))
row("8 matmul", lambda: np.matmul(h, [1]))
row("8 dot", lambda: np.dot(h, [1])[0] @ [1])
row("9 signs", signs)
row("10 warning", column)

row("reverse valid", lambda: h.rmatvec([1]))
row("reverse matrix", lambda: h.rmatmat([[1]]))
row("reverse dimension", lambda: h.rmatmat([1]))
row("transpose forward", lambda: h.T @ [1])
row("adjoint reverse", lambda: h.H.rmatvec([3]))
row("adjoint matrix", lambda: h.H.rmatmat([[3, 4]]))
row("transpose reverse", lambda: np.array([2.]) @ h.T)
row("rdot batch", lambda: h.T.rdot([[[2.]]]))
row("rdot batch mismatch", lambda: h.T.rdot([[[2.], [3.]]]))
row("left dot", lambda: np.dot([2, 3], h)[1] @ [1])
row("complex scale", lambda: ((1 + 2j) * h.H).H @ [1])
row("0-d", lambda: h * np.array(2))
row("scalar @", lambda: h @ 2)
row("call scalar", lambda: h(2))
row("negative power", lambda: h ** -1)
row("zero power", lambda: h ** 0 @ [4])
row("bad sum", lambda: h + P(u, u))
row("bad product", lambda: h @ P(u, u))
row("bad vector", lambda: h.matvec([2, 3]))
row("bad matrix", lambda: h.matmat([[2], [3]]))
row("bad dot", lambda: h @ [1, 2])
row("bad rdot", lambda: h.rdot([1, 2]))
row("empty history", lambda: P(u[:0], u[:0]).matvec(np.ones((3, 16))).shape)
row("empty columns", lambda: (h @ np.empty((1, 0))).shape)


# Exercise the 16-lane dot, its FMA across blocks, scalar tail and strided reduction without the
# optimizer tolerance. Include a non-unit-stride correction history and a one-column right hand side.
# Compare the operator's private reduction directly to the reference dot.
projection = getattr(optimize, "_lbfgs_dot", np.dot)


def projections(n):
    rng = np.random.default_rng(7100 + n)
    a = rng.normal(size=2 * n)
    b = rng.normal(size=n)
    for v in (a[:n], a[::2], a[:n][::-1], a[:n].astype(np.float32)):
        print(n, projection(v, b), projection(v, b[:, None])[0])
        A = P(v[None, :], v[None, :])
        check("projection " + str(n), np.stack((A @ b, A.matmat(b[:, None])[:, 0])), 0., 0.)


for n in (15, 16, 17, 32, 35):
    row("projection " + str(n), lambda: projections(n))


def seeded(n):
    rng = np.random.default_rng(3615 + n)
    weights = rng.uniform(1., 5., n)

    def fg(v):
        g = weights * v
        return 0.5 * np.dot(g, v), g

    res = minimize(fg, rng.normal(size=n), jac=True, method="L-BFGS-B", options={"maxiter": 5, "maxcor": 3})
    H = res.hess_inv
    v = rng.normal(size=n)
    X = rng.normal(size=(n, 3))
    print(n, res.nit, H.n_corrs, np.shape(H), np.ndim(H), H.dtype)
    # A second operator makes the order in both products observable.
    a = rng.normal(size=(2, n))
    B = P(a, a * weights)
    for name, y in [("matvec", H.matvec(v)), ("matmat", H.matmat(X)), ("dense", H.todense()),
                    ("sum", (2 * H - B / 3) @ X), ("product", (H @ B) @ v),
                    ("rdot", H.rdot(B) @ v), ("power", (H ** 2) @ v),
                    ("transpose", H.T.rmatvec(v)), ("adjoint", (H @ B).H.rmatmat(X))]:
        print(name, y.shape, y.dtype)
        check(str(n) + " " + name, y, 1e-10, 1e-12)


for n in range(1, 21):
    row("seed " + str(n), lambda: seeded(n))
