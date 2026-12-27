"""scipy.special.zetac, scipy.special.poch of orders that are not integers and of infinite ones, and Student's t's
entropy, against SciPy (scipy-tests/run.py).  SciPy's poch itself loses up to 1e-10 to a difference of two log Gammas
and its zetac underflows early: the tolerances allow for that, and test/scipy-special-values.test.ts holds the values
to 50-digit ones, and the cases where SciPy's is wrong."""
import math
import numpy as np
import scipy.special as sc
import scipy.stats as st
from _check import check

inf, nan = math.inf, math.nan


def kind(x):
    return "nan" if x != x else repr(x) if x in (0, inf, -inf) else "f"


def out(label, f, rtol=1e-13, atol=0.0):
    try:
        v = f()
    except Exception as e:
        print(label, "raises", type(e).__name__, e)
        return
    a = np.asarray(v)
    vals = [float(x) for x in a.ravel().tolist()]
    print(label, type(v).__name__, a.dtype, list(a.shape), " ".join(kind(x) for x in vals))
    fin = [x for x in vals if kind(x) == "f"]
    if fin:
        check(label, fin, rtol, atol)


# zetac: at the pole, the ends, large x where zeta(x) rounds to 1, the trivial zeros, single precision, arrays
for x in (2, 1, 1.0, 0, -0.0, -1, -2, -4.0, 0.5, 0.49, 1.5, 3.0, 30, 60, 126, 1e-9, -3.5, 1 + 1e-9, 1 - 1e-9, -30.5, -300.5, inf, -inf, nan, True):
    out("zetac(%r)" % (x,), lambda: sc.zetac(x))
out("zetac array", lambda: sc.zetac([[2.0, 1.0], [-1.0, inf]]))
out("zetac empty", lambda: sc.zetac([]))
out("zetac float32", lambda: sc.zetac(np.float32(2.5)), 1e-6)
out("zetac int64", lambda: sc.zetac(np.arange(2, 6)))
for bad in (1j, "2"):
    try:
        print(sc.zetac(bad))
    except TypeError as e:
        print("zetac(%r)" % (bad,), "TypeError", e)

# poch: orders that are not integers (SciPy's gamma ratio loses up to 1e-10), and infinite ones
for a in (1e-300, 0.1, 0.5, 1.0, 14.5, 15.0, 30.5, 100.0, 150.0, 170.0, 1e3, 5e3, 9999.9, 1e4, 1e5, 1e8, 1e15, 1e300, -0.1, -0.5, -20.25, -150.75, 0.0, -3.0, -200.0):
    for m in (0.5, -0.5, 1e-9, 0.25, 2.5, -2.5, 14.75, 20.125, -20.125, 100.25, 200.5):
        if (a, m) != (1e-300, 200.5):  # (5.57e73, SciPy's inf)
            out("poch(%r, %r)" % (a, m), lambda: sc.poch(a, m), 5e-10)
for a, m in ((1.0, -1.5), (0.5, -10.25), (100.0, -300.5), (0.5, -0.5), (-0.5, 0.5), (2.5, -3.5), (-3.0, -inf), (0.0, -inf), (-200.0, -inf),
             (-inf, inf), (-inf, -inf), (1.0, -inf), (inf, 0.5), (inf, -0.5), (inf, 2.5), (1.0, inf), (0.5, inf), (-0.5, inf)):
    out("poch(%r, %r)" % (a, m), lambda: sc.poch(a, m), 1e-12)

# Student's t's entropy: by every way of asking for it, and the normal's
for df in (inf, 1e300, 1e10, 1e5, 100.5, 100, 25.0, 20.0, 19.999, 5, 2.5, 1, 0.5, 1e-3, 1e-10, 1e-30, nan, 0, -1, -inf):
    out("t.entropy(%r)" % df, lambda: st.t.entropy(df), 2e-12)
    out("t(%r).entropy()" % df, lambda: st.t(df).entropy(), 2e-12)
out("t.entropy array", lambda: st.t.entropy([1, inf, 5], 0, 2))
out("t.entropy df=", lambda: st.t.entropy(df=[[1.0], [3.0]], scale=[1, 2.0]))
for k in ({"scale": 3}, {"scale": 0}, {"scale": -1}, {"loc": nan}, {"loc": 5}, {"scale": nan}):
    out("t.entropy %r" % k, lambda: st.t.entropy(inf, **k))
    out("norm.entropy %r" % k, lambda: st.norm.entropy(**k))
out("norm.entropy", lambda: st.norm.entropy())
out("norm(0, 2).entropy", lambda: st.norm(0, 2).entropy())

# (the parameters' types: what is not real or has no order is refused; loc is only compared with itself. Text has NumPy's
# words for it, so only the error's kind. SciPy's logarithm of a float32 scale is single precision)
for name, v in (("complex", 2 + 1j), ("complex array", np.array([2 + 1j])), ("complex128", np.complex128(2)), ("complex64", np.array([2], np.complex64)),
                ("str", "2"), ("str array", np.array(["2"])), ("str list", ["2"]), ("none", None), ("none array", np.array([None])),
                ("int", 2), ("bool", True), ("float32", np.float32(2)), ("list", [1, 2]), ("object", object())):
    for f, k in ((st.t.entropy, "df"), (st.t.entropy, "loc"), (st.t.entropy, "scale"), (st.norm.entropy, "loc"), (st.norm.entropy, "scale")):
        kw = {k: v} if f == st.norm.entropy else {"df": 2.0, **{k: v}}
        try:
            f(**kw)
        except TypeError as e:
            print("entropy", name, k, "TypeError", e if "complex" in name else "")
            continue
        out("entropy %s %s" % (name, k), lambda: f(**kw), 1e-8 if name == "float32" else 1e-12)
