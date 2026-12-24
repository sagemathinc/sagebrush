"""scipy.stats moments and supports: the order of stats' results, a NaN or infinite loc, narrow integer parameters,
against SciPy (scipy-tests/run.py)."""
import math
import warnings
import numpy as np

import scipy.stats as st

warnings.simplefilter("ignore")


def out(label, f):
    try:
        v = f()
    except Exception as e:
        print(label, "raises", type(e).__name__)
        return
    for a in (v if isinstance(v, tuple) else (v,)):
        a = np.asarray(a)
        print(label, a.dtype, list(a.shape), repr(a.tolist()))


D = [(st.norm, ()), (st.t, (9.5,)), (st.f, (4.0, 11.0)), (st.chi2, (3.0,)), (st.cauchy, ()), (st.levy, ()), (st.binom, (5, 0.25))]
for d, a in D:
    for m in ("mv", "vm", "ksvm", "kv", "sm", "v", "mm", "mvmv", "xyz", ""):
        out("%s.stats %r" % (d.name, m), lambda: d.stats(*a, moments=m))
    out("%s frozen vm" % d.name, lambda: d(*a).stats(moments="vm"))
    for loc in (math.nan, math.inf, -math.inf, 2.0, [1.0, math.nan]):
        out("%s.stats loc %r" % (d.name, loc), lambda: d.stats(*a, loc=loc, moments="mvsk"))
        for f in ("mean", "var", "std"):
            out("%s.%s loc %r" % (d.name, f, loc), lambda: getattr(d, f)(*a, loc=loc))
for m in ("vv", "mv", "s", "", "xy"):
    out("norm.stats scale -1 %r" % m, lambda: st.norm.stats(scale=-1, moments=m))
    out("chi2.stats df -1 %r" % m, lambda: st.chi2.stats([-1, -2], moments=m))
    out("binom.stats n -1 %r" % m, lambda: st.binom.stats(-1, 0.5, moments=m))
    out("binom.stats n -1, 4 %r" % m, lambda: st.binom.stats([-1, 4], 0.5, moments=m))
for n in (np.int8(127), np.uint8(250), 5, 5.0, np.array([3, 127], dtype=np.int8), [5, -1]):
    for loc in (0, np.int8(1), np.int8(-1), 2.5, np.int64(7)):
        out("binom.support %r %r" % (n, loc), lambda: st.binom.support(n, 0.5, loc))
