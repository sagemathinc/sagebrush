import sys, warnings, math
import numpy as np
from scipy.integrate import odeint

np.set_printoptions(precision=6, linewidth=150)
KEYS = ["hu", "tcur", "tolsf", "tsw", "nst", "nfe", "nje", "nqu", "imxer", "lenrw", "leniw", "mused"]


def run(label, f, y0, t, show=("hu", "tcur", "nst", "nfe", "mused", "imxer", "tolsf"), **kw):
    seen = []

    def g(y, tt, *a):
        seen.append(tt)
        return f(y, tt, *a)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            sol, info = odeint(g, y0, t, full_output=True, **kw)
        except Exception as e:
            print("== %s: RAISES %s: %s" % (label, type(e).__name__, e))
            return None, None
    print("== %s: message %r; warnings %s" % (label, info["message"], [(x.category.__name__, str(x.message)) for x in w]))
    print("   sol rows:", sol.tolist() if sol.size <= 24 else sol[:4].tolist())
    for k in show:
        v = info[k]
        print("   %s: %s" % (k, v.tolist() if hasattr(v, "tolist") else v))
    print("   t evaluated: min %r max %r count %d" % (min(seen) if seen else None, max(seen) if seen else None, len(seen)))
    return sol, info


one = lambda y, t: [1.0]
dec = lambda y, t: [-y[0]]
# signed steps / descending t
run("y'=1 y(2)=2 descending, h0=-0.25", one, [2.0], [2.0, 1.5, 1.0, 0.0], h0=-0.25)
run("y'=1 y(2)=2 descending, h0=+0.25", one, [2.0], [2.0, 1.5, 1.0, 0.0], h0=0.25)
run("y'=1 y(2)=2 descending, h0=0", one, [2.0], [2.0, 1.5, 1.0, 0.0])
run("decay descending [5..0]", dec, [math.exp(-5)], [5.0, 4.0, 2.0, 0.0])
run("ascending, h0=-0.25", dec, [1.0], [0.0, 1.0, 2.0], h0=-0.25)
# repeated and non-monotone t
run("repeated t", dec, [1.0], [0.0, 1.0, 1.0, 2.0, 2.0, 2.0, 3.0])
run("repeated first t", dec, [1.0], [0.0, 0.0, 1.0])
run("non-monotone t [0,2,1,3]", dec, [1.0], [0.0, 2.0, 1.0, 3.0])
run("single t [0]", dec, [1.0], [0.0])
# tcrit
guard = lambda y, t: [-y[0]] if t <= 1.5 else [float("nan")]
run("tcrit=1.5, t ends at 1.5", guard, [1.0], [0.0, 1.0, 1.5], tcrit=[1.5])
run("no tcrit, t ends at 1.5", guard, [1.0], [0.0, 1.0, 1.5])
run("tcrit=1.5, t past it [0,1,2,3]", dec, [1.0], [0.0, 1.0, 2.0, 3.0], tcrit=[1.5])
run("tcrit=[0.5,2.5,9]", dec, [1.0], [0.0, 1.0, 2.0, 3.0], tcrit=[0.5, 2.5, 9.0])
run("tcrit before t0 [-1]", dec, [1.0], [0.0, 1.0, 2.0], tcrit=[-1.0])
# hmax, hmin
run("hmax=0.01 decay", dec, [1.0], [0.0, 1.0], hmax=0.01, show=("hu", "nst", "nfe"))
run("hmin=0.5 decay tight", dec, [1.0], [0.0, 1.0, 10.0], hmin=0.5, rtol=1e-10, atol=1e-10)
run("hmin=0.5 stiff", lambda y, t: [-1e4 * (y[0] - math.cos(t))], [0.0], [0.0, 1.0, 2.0], hmin=0.5)
# mxstep=1 and determinism of unfilled slots
s1, i1 = run("mxstep=1 decay", dec, [1.0], np.linspace(0, 10, 6), mxstep=1, show=KEYS)
s2, i2 = run("mxstep=1 decay (again)", dec, [1.0], np.linspace(0, 10, 6), mxstep=1, show=("nst",))
if s1 is not None:
    print("   repeat identical? sol %s info %s" % (np.array_equal(s1, s2, equal_nan=True),
          all(np.array_equal(np.asarray(i1[k]), np.asarray(i2[k]), equal_nan=True) for k in KEYS)))
# non-finite rhs
nanat = lambda y, t: [-y[0]] if t < 0.5 else [float("nan")]
infat = lambda y, t: [-y[0]] if t < 0.5 else [float("inf")]
run("nan RHS for t>=0.5", nanat, [1.0], [0.0, 0.25, 1.0, 2.0], show=KEYS)
run("inf RHS for t>=0.5", infat, [1.0], [0.0, 0.25, 1.0, 2.0], show=KEYS)
run("nan RHS 2-comp, comp 1", lambda y, t: [-y[0], -y[1] if t < 0.5 else float("nan")], [1.0, 1.0], [0.0, 0.25, 1.0, 2.0], show=KEYS)
run("blowup y'=y^2 y0=1 to t=2", lambda y, t: [y[0] ** 2], [1.0], [0.0, 0.5, 0.9, 2.0], show=KEYS)
# excess accuracy
run("rtol=atol=1e-20", dec, [1.0], [0.0, 1.0, 2.0], rtol=1e-20, atol=1e-20, show=KEYS)
run("rtol=1e-20, atol=0", dec, [1.0], [0.0, 1.0, 2.0], rtol=1e-20, atol=0.0, show=KEYS)
run("rtol=0 atol=0", dec, [1.0], [0.0, 1.0], rtol=0.0, atol=0.0, show=KEYS)
run("atol=0, y->0 exactly", lambda y, t: [-y[0]], [0.0], [0.0, 1.0], rtol=1e-6, atol=0.0, show=KEYS)
# error-test failures: a discontinuous rhs with hmin
jump = lambda y, t: [0.0 if t < 1.0 else 1e8]
run("jump at t=1 with hmin=0.1", jump, [0.0], [0.0, 2.0], hmin=0.1, show=KEYS)
# exceptions in the RHS
def boom(y, t):
    if t > 0.5:
        raise ValueError("boom")
    return [-y[0]]
run("RHS raises at t>0.5", boom, [1.0], [0.0, 1.0])
run("RHS wrong length", lambda y, t: [1.0, 2.0], [1.0], [0.0, 1.0])
