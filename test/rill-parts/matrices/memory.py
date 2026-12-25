import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from peaks import V, done, doubles, measure  # noqa: E402

from _rill.parts.matrices import joined  # noqa: E402

rnd, N = random.Random(5), 60
size = N * N
usual, odd = (lambda: rnd.gauss(0, 1)), (lambda: rnd.choice((None, math.nan, math.inf, 1.5, 2.5, 3.5)))
rare = lambda: None if rnd.random() < .01 else rnd.gauss(0, 1)  # noqa: E731
ints = lambda *n: V.RVector("integer", list(n))  # noqa: E731
text = lambda n: V.RVector("character", ["n%d" % i for i in range(n)])  # noqa: E731
yes = V.RVector("logical", [True])


def grid(x, *dim):
    return V.RVector(x.type, x.data, {"dim": ints(*dim)})


named = {"dim": ints(N, N), "dimnames": V.RList([text(N), text(N)])}
data = {"doubles": doubles(usual, size), "integers": V.RVector("integer", [rnd.randint(-10**9, 10**9) for _ in range(size)]),
        "logical": V.RVector("logical", [rnd.random() < .5 for _ in range(size)]), "text": text(size),
        "complex": V.RVector("complex", [complex(usual(), usual()) for _ in range(size)]), "odd": doubles(odd, size),
        "a few missing": doubles(rare, size), "huge": doubles(lambda: 1e160 * rnd.random(), size)}
f = {name: joined.load(name) for name in joined.JOINED}
for kind, x in data.items():
    few = V.RVector(x.type, x.data[:N])
    m = V.RVector(x.type, x.data, named)
    measure("matrix " + kind, f["matrix"], [("data", x), ("nrow", ints(N))])
    measure("matrix, by rows, " + kind, f["matrix"], [("data", x), ("nrow", ints(N)), ("byrow", yes)])
    measure("matrix, repeated, " + kind, f["matrix"], [("data", few), ("nrow", ints(N)), ("ncol", ints(N))])
    measure("matrix, repeated by rows, " + kind, f["matrix"], [("data", few), ("nrow", ints(N)), ("ncol", ints(N)), ("byrow", yes)])
    measure("t " + kind, f["t"], [("x", m)])
    measure("t of a vector " + kind, f["t"], [("x", x)])
    if kind == "text":
        continue
    for op in ("%*%", "crossprod", "tcrossprod"):
        measure(op + " " + kind, f[op], [(None, m), (None, m)], may_fail=True)
        measure(op + " with a vector " + kind, f[op], [(None, m), (None, few)], may_fail=True)
    measure("tcrossprod of a vector " + kind, f["tcrossprod"], [(None, few)], may_fail=True)
    small = grid(V.RVector(x.type, x.data[:100]), 10, 10)
    measure("%x% " + kind, f["%x%"], [("X", small), ("Y", small)], may_fail=True)
    for name in ("rowSums", "colSums", "rowMeans", "colMeans"):
        measure(name + " " + kind, f[name], [("x", m)], may_fail=True)
        measure(name + ", na.rm, " + kind, f[name], [("x", m), ("na.rm", yes)], may_fail=True)
        flat = grid(x, 4, size // 4) if name[0] == "r" else grid(x, size // 4, 4)
        measure(name + " of long ones " + kind, f[name], [("x", flat), ("na.rm", yes)], may_fail=True)
        flat = grid(x, size // 4, 4) if name[0] == "r" else grid(x, 4, size // 4)
        measure(name + " of many " + kind, f[name], [("x", flat)], may_fail=True)
m = V.RVector("double", data["doubles"].data, named)
for name in ("lower.tri", "upper.tri"):
    measure(name, f[name], [("x", m)])
for name in ("row", "col"):
    measure(name, f[name], [("x", m)])
    measure(name + ", factor", f[name], [("x", m), ("as.factor", yes)])
    measure(name + ", factor of many", f[name], [("x", grid(m, size, 1) if name == "row" else grid(m, 1, size)), ("as.factor", yes)])
measure("slice.index", f["slice.index"], [("x", m), ("MARGIN", ints(1, 2))])
done()
