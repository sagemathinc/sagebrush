import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from peaks import Late, V, done, measure, packed, seen  # noqa: E402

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
    b = matrix(n, 2 * n)
    measure("solve, wide b" + label, call["solve"], [("a", x), ("b", b if n == 60 else Late(packed(b)))])
    measure("det" + label, call["det"], [("x", x)])
    if n == 60:
        measure("solve, a vector" + label, call["solve"], [("a", x), ("b", V.dbl([rnd.random() for _ in range(n)]))])
        measure("determinant" + label, call["determinant"], [("x", x)])
        whole = heavy(n, lambda: float(rnd.randint(-9, 9)))
        measure("solve, whole numbers" + label, call["solve"], [("a", whole)])
        measure("det, whole numbers" + label, call["det"], [("x", whole)])
    measure("chol2inv" + label, call["chol2inv"], [("x", upper(n))])
for n, k in ((1, 20000), (2, 50000), (5, 6000), (10, 4000), (30, 900), (100, 200)):
    x, b = heavy(n), matrix(n, k)
    whole = measure("solve, order %d, %d columns" % (n, k), call["solve"], [("a", x), ("b", Late(packed(b)))])
    if n == 2:                  # (the list made of a packed b is reserved until the end)
        assert whole >= measure("solve, order 2, a list", call["solve"], [("a", x), ("b", Late(b))]) + 64 * n * k
# a wide b goes in blocks: at once this one takes 30,000,000 bytes, in blocks 18,000,000
measure("solve, order 2, in blocks", call["solve"], [("a", heavy(2)), ("b", matrix(2, 66000))])
assert seen[0] < 24000000, seen
for kind, draw in (("integer", lambda: rnd.randint(-9, 9)), ("logical", lambda: rnd.random() < .5),
                   ("character", lambda: "%.3f" % rnd.random()), ("complex", lambda: complex(rnd.random(), 1))):
    measure("solve, order 2, wide b, " + kind, call["solve"], [("a", heavy(2)), ("b", Late(matrix(2, 8000, kind, draw)))])
singular = heavy(60)
singular.data[:60] = singular.data[60:120]
measure("det, singular", call["det"], [("x", singular)])
# (decided by the elimination in whole numbers, whose numbers grow with each step, and by the further primes)
for n in (40, 64):
    twice = matrix(n)
    twice.data[-n:] = twice.data[:n]
    measure("det, two equal columns, order %d" % n, call["det"], [("x", twice)])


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
