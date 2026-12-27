"""The measured peak of each function of parts/decomp against what it reserved (python3 -I memory.py)."""
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from peaks import Session, V, done, doubles, measure  # noqa: E402

from _rill.parts.decomp import joined  # noqa: E402
from _rill.parts.linear import joined as linear  # noqa: E402

rnd = random.Random(6)
usual = lambda: rnd.gauss(0, 1)  # noqa: E731
ints = lambda *n: V.RVector("integer", list(n))  # noqa: E731
yes = V.RVector("logical", [True])
word = lambda s: V.RVector("character", [s])  # noqa: E731


def grid(m, n, make=usual):
    return doubles(make, m * n, dim=ints(m, n))


f = {name: joined.load(name) for name in joined.JOINED}
f["eigen"] = linear.load("eigen")
N = 45
square, tall, wide = grid(N, N), grid(4 * N, N // 2), grid(N // 2, 4 * N)
symmetric = V.RVector("double", [square.data[max(i, j) * N + min(i, j)] for j in range(N) for i in range(N)], {"dim": ints(N, N)})
positive = V.RVector("double", [symmetric.data[j * N + i] + 60.0 * (i == j) for j in range(N) for i in range(N)], {"dim": ints(N, N)})
hermitian = V.RVector("complex", [complex(symmetric.data[j * N + i], (i > j) - (i < j)) for j in range(N) for i in range(N)], {"dim": ints(N, N)})
text = V.RVector("character", ["%.6g" % x for x in square.data], {"dim": ints(N, N)})
frame = V.RList([doubles(usual, 4 * N) for _ in range(N // 2)], {"names": V.RVector("character", ["v%d" % i for i in range(N // 2)]),
                                                                "class": word("data.frame"), "row.names": ints(*range(1, 4 * N + 1))})
for kind, x in {"square": square, "tall": tall, "wide": wide, "text": text, "data frame": frame}.items():
    m, n = (4 * N, N // 2) if kind == "data frame" else x.attrs["dim"].data
    y, ys = doubles(usual, m), grid(m, 3 * N)
    for o in ([], [("LAPACK", yes)]):
        k = kind + (", LAPACK" if o else "")
        measure("qr " + k, f["qr"], [("x", x)] + o)
        q = f["qr"](Session(), None, [("x", x)] + o)
        for name in ("qr.coef", "qr.qy", "qr.qty", "qr.solve") + (() if o else ("qr.fitted", "qr.resid")):
            first, second = ("a", "b") if name == "qr.solve" else ("qr", "y")
            measure("%s %s" % (name, k), f[name], [(first, q), (second, y)])
            measure("%s %s, many columns" % (name, k), f[name], [(first, q), (second, ys)])
        for name in ("qr.Q", "qr.R", "qr.X"):
            # (a wide matrix whose columns were exchanged has to give them all)
            more = [("ncol", ints(n))] if name == "qr.X" and kind == "wide" and o else []
            measure("%s %s" % (name, k), f[name], [("qr", q)] + more)
            measure("%s %s, complete" % (name, k), f[name], [("qr", q), ("complete", yes)] + more)
    if kind != "text":
        measure("svd " + kind, f["svd"], [("x", x)])
        measure("svd %s, all of u" % kind, f["svd"], [("x", x), ("nu", ints(m)), ("nv", ints(n))])
        if kind != "data frame":
            measure("La.svd " + kind, f["La.svd"], [("x", x)])
    measure("kappa " + kind, f["kappa"], [("z", x)])
    measure("kappa %s, exact" % kind, f["kappa"], [("z", x), ("exact", yes)])
    if kind != "data frame":
        measure("rcond " + kind, f["rcond"], [("x", x)])
        if kind != "text":
            for t in "OIFM2":
                measure("norm %s, %s" % (kind, t), f["norm"], [("x", x), ("type", word(t))])
measure("kappa, direct", f["kappa"], [("z", square), ("method", word("direct"))])
measure("kappa, exact, norm 1", f["kappa"], [("z", square), ("exact", yes), ("norm", word("1"))])
measure("svd, two columns of a long u", f["svd"], [("x", grid(600, 1)), ("nu", ints(2)), ("nv", ints(1))])
measure("qr.solve of a matrix", f["qr.solve"], [("a", square)])
measure("solve.qr", f["solve.qr"], [("a", f["qr"](Session(), None, [("x", square)]))])
for kind, x in {"square": square, "symmetric": symmetric, "Hermitian": hermitian, "text": positive}.items():
    measure("eigen " + kind, f["eigen"], [("x", x)])
    measure("eigen %s, values" % kind, f["eigen"], [("x", x), ("only.values", yes)])
for o in ([], [("pivot", yes)]):
    measure("chol" + ", pivot" * bool(o), f["chol"], [("x", positive)] + o)
for name, first in (("backsolve", "r"), ("forwardsolve", "l")):
    for o in ([], [("transpose", yes)]):
        measure(name, f[name], [(first, positive), ("x", doubles(usual, N))] + o)
        measure(name + ", many columns", f[name], [(first, positive), ("x", grid(N, 4 * N))] + o)
done()
