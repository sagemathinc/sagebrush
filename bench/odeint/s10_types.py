import math, warnings
import numpy as np
def tryit(label, fn):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = fn(); out = "%r (%s)" % (r, type(r).__name__)
        except Exception as e:
            out = "raises %s" % type(e).__name__
    print("%-34s %s | warnings: %s" % (label, out, [x.category.__name__ for x in w]))
tryit("float 1.0/0.0", lambda: 1.0 / 0.0)
tryit("np.float64(1)/0.0", lambda: np.float64(1.0) / 0.0)
tryit("float (-8.0)**(1/3)", lambda: (-8.0) ** (1 / 3))
tryit("np.float64(-8)**(1/3)", lambda: np.float64(-8.0) ** (1 / 3))
tryit("int 3**40", lambda: 3 ** 40)
tryit("np.float64(10)**400", lambda: np.float64(10.0) ** 400)
tryit("float 10.0**400", lambda: 10.0 ** 400)
tryit("math.exp(np.float64(1000))", lambda: math.exp(np.float64(1000.0)))
tryit("np.exp(np.float64(1000))", lambda: np.exp(np.float64(1000.0)))
def raise_mode():
    with np.errstate(all="raise"):
        return np.float64(1.0) / 0.0
tryit("errstate(raise) f64/0", raise_mode)
