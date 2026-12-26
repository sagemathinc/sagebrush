import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from peaks import V, done, measure  # noqa: E402

from _rill.adapt import RError  # noqa: E402
from _rill.parts.linear import joined  # noqa: E402

rnd = random.Random(5)
call = {name: joined.load(name) for name in joined.JOINED}


def matrix(n, m=None, kind="double", draw=lambda: rnd.gauss(0, 1)):
    m = m or n
    return V.RVector(kind, [draw() for _ in range(n * m)], {"dim": V.RVector("integer", [n, m])})


def heavy(n, draw=lambda: rnd.gauss(0, 1)):
    """Regular whatever is drawn: each diagonal element outweighs its column."""
    x = matrix(n, draw=draw)
    for i in range(n):
        x.data[i * (n + 1)] += 9.0 * n
    return x


def upper(n):
    x = matrix(n)
    for j in range(n):
        for i in range(j + 1, n):
            x.data[j * n + i] = 0.0
        x.data[j * (n + 1)] = 5.0 + rnd.random()
    return x


complex_ = lambda: complex(rnd.gauss(0, 1), rnd.gauss(0, 1))  # noqa: E731
for n in (60, 132):
    label = " of order %d" % n
    x = heavy(n)
    measure("solve, inverse" + label, call["solve"], [("a", x)])
    measure("solve, wide b" + label, call["solve"], [("a", x), ("b", matrix(n, 2 * n))])
    measure("det" + label, call["det"], [("x", x)])
    if n == 60:
        measure("solve, a vector" + label, call["solve"], [("a", x), ("b", V.dbl([rnd.random() for _ in range(n)]))])
        measure("determinant" + label, call["determinant"], [("x", x)])
        whole = heavy(n, lambda: float(rnd.randint(-9, 9)))
        measure("solve, whole numbers" + label, call["solve"], [("a", whole)])
        measure("det, whole numbers" + label, call["det"], [("x", whole)])
    measure("chol2inv" + label, call["chol2inv"], [("x", upper(n))])
singular = heavy(60)
singular.data[:60] = singular.data[60:120]
measure("det, singular", call["det"], [("x", singular)])


def stopped(*given):
    """solve() up to its error."""
    try:
        call["solve"](*given)
    except RError:
        return
    raise AssertionError("solve() of a singular matrix gave a value")


measure("solve, singular", stopped, [("a", singular)])
z = heavy(40, complex_)
measure("solve, complex", call["solve"], [("a", V.RVector("complex", list(map(complex, z.data)), z.attrs))])
big = matrix(400)
measure("diag of a matrix", call["diag"], [("x", big)])
measure("diag of a vector", call["diag"], [("x", V.dbl([rnd.random() for _ in range(500)]))])
measure("diag of a number", call["diag"], [("x", V.dbl([500.0]))])
measure("diag<-", call["diag<-"], [("x", big), ("value", V.dbl([1.0]))])
measure("eigen", call["eigen"], [("x", V.RVector("double", [2.0, 1.0, 1.0, 3.0], {"dim": V.RVector("integer", [2, 2])}))])
done()
