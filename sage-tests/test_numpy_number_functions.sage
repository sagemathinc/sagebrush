# NumPy's functions of Sage's numbers: ranges by a fraction, integers past int64, isclose beside an infinity, elements of
# finite fields and Decimals in ufuncs. The answers in test_numpy_number_functions.out are printed by Sage 10.10; what we
# answer otherwise is in test_numpy_number_functions.deviations.md.
import warnings
import numpy as np
from decimal import Decimal
from fractions import Fraction
warnings.simplefilter("ignore")
def show(name, f):
    try:
        r = f()
        if isinstance(r, tuple): t = "(" + ", ".join("%s %s" % (np.asarray(x).tolist(), getattr(x, "dtype", "-")) for x in r) + ")"
        else: t = "%s | %s" % (r.tolist() if isinstance(r, np.ndarray) else r, getattr(r, "dtype", "-"))
    except Exception as e:
        t = "TypeError" if isinstance(e, TypeError) else type(e).__name__
    print(name, "->", t)
inf = float("inf")
b, t = QQ(2^63), QQ(10^309)/3

print("# a range's length is that of the exact quotient")
show("arange(2/3, 1, 1/3)", lambda: np.arange(2/3, 1, 1/3))
show("arange(1/3, 2, 1/3)", lambda: np.arange(1/3, 2, 1/3))
show("arange(3/10, 9/10, 1/10)", lambda: np.arange(3/10, 9/10, 1/10))
show("arange(1/10, 4/10, 1/10)", lambda: np.arange(1/10, 4/10, 1/10))
show("arange(1, 13/10, 1/10)", lambda: np.arange(1, 13/10, 1/10))
show("arange(1, 0, -1/3)", lambda: np.arange(1, 0, -1/3))
show("r_[1/10:4/10:1/10]", lambda: np.r_[1/10:4/10:1/10])
show("arange(0, 3, 3/2, dtype=np.float32)", lambda: np.arange(0, 3, 3/2, dtype=np.float32))
show("arange(1/2, 9/2, dtype=int)", lambda: np.arange(1/2, 9/2, dtype=int))
show("arange(1/2, 3, dtype=object)", lambda: np.arange(1/2, 3, dtype=object))
show("arange(1, 2, QQ(0))", lambda: np.arange(1, 2, QQ(0)))
for a in (0, 1/3, 2, -7/6):
    for s in (1/3, 1/7, 1/10, 1/100, 3/2):
        show("lengths from %s by %s" % (a, s), lambda: [len(np.arange(a, a + n*s, s)) for n in range(40)] == list(range(40)))
show("arange(b, b + 1)", lambda: np.arange(b, b + 1))
show("arange(b, b + 1, 1/2)", lambda: np.arange(b, b + 1, 1/2))

print("# samples between integers past int64 are exact")
show("linspace(b, 2, 3)", lambda: np.linspace(b, 2, 3))
show("int(linspace(b, 2, 3)[1])", lambda: int(np.linspace(b, 2, 3)[1]))
show("linspace(b, b + 2, 3)", lambda: np.linspace(b, b + 2, 3))
show("linspace(-b - 1, -b + 1, 3)", lambda: np.linspace(-b - 1, -b + 1, 3))
show("linspace(QQ(10^20), 0, 5, endpoint=False)", lambda: np.linspace(QQ(10^20), 0, 5, endpoint=False))
show("linspace(b, [2, 4], 3)", lambda: np.linspace(b, [2, 4], 3))
show("linspace(1/3, 2/3, 4)", lambda: np.linspace(1/3, 2/3, 4))

