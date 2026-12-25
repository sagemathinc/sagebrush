# cond of a singular matrix with a norm other than 2 and -2: inf, not an error, for that matrix of a stack alone;
# the argument checks before the norm's order is read
import warnings
import numpy as np

warnings.simplefilter("error")


def show(name, f):
    try:
        r = f()
        print(name, type(r).__name__, r.dtype, r.shape, np.round(np.asarray(r, dtype=np.float64), 6).tolist())
    except Exception as e:
        print(name, type(e).__name__, e)


S, R = [[1.0, 2.0], [2.0, 4.0]], [[2.0, 1.0], [1.0, 3.0]]
N, Z = [[np.nan, 1.0], [1.0, 2.0]], [[0.0, 0.0], [0.0, 0.0]]
orders = (1, -1, np.inf, -np.inf, "fro")
matrices = [
    ("list", S), ("float64", np.array(S)), ("float32", np.array(S, dtype=np.float32)), ("int", np.array(S, dtype=int)),
    ("bool", np.ones((2, 2), dtype=bool)), ("zero", np.array(Z)), ("1x1 zero", np.zeros((1, 1))),
    ("5x5", np.outer(np.arange(5.0), np.ones(5))), ("regular", np.array(R)), ("nan", np.array(N)),
    ("stack", np.array([S, R, N, Z])), ("float32 stack", np.array([R, S], dtype=np.float32)),
    ("2x2 stack", np.array([[S, R], [R, Z]])), ("empty stack", np.zeros((0, 2, 2))),
]
for name, a in matrices:
    for p in orders:
        show("%s %s" % (name, p), lambda: np.linalg.cond(a, p))
    show("%s nuc" % name, lambda: np.linalg.cond(a, "nuc"))
show("1x1 nan nuc", lambda: np.linalg.cond([[np.nan]], "nuc"))
show("1x1 stack nuc", lambda: np.linalg.cond([[[0.0]], [[1.0]]], "nuc"))
show("empty list", lambda: np.linalg.cond([], 1))
# overflow in the norm of a singular matrix: no warning, and no error under errstate
for p in orders:
    show("overflow %s" % p, lambda: np.linalg.cond([[1e308, 0.0], [1e308, 0.0]], p))
    with np.errstate(all="raise"):
        show("overflow raise %s" % p, lambda: np.linalg.cond([[1e308, 0.0], [1e308, 0.0]], p))
for name, a in [("1-d", np.ones(3)), ("not square", np.ones((2, 3))), ("square", np.array(R))]:
    for p in (1, "fro", "nuc", "bad", 3):
        show("%s %s" % (name, p), lambda: np.linalg.cond(a, p))
# inv itself still refuses it
show("inv", lambda: np.linalg.inv(np.array(S)))
show("inv stack", lambda: np.linalg.inv(np.array([R, S])))
