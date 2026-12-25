"""scipy.integrate.odeint where a derivative is infinite at the start against SciPy (scipy-tests/run.py): illegal input
and a warning, with NaN for the infinite components, not a successful integration to NaN."""
import warnings
import numpy as np
from scipy.integrate import odeint

inf, nan = np.inf, np.nan
T = [0.0, 0.125]


def out(label, f, y0, t=T, **k):
    calls = []
    g, f = f, lambda y, t: calls.append(t) or g(y, t)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        y, info = odeint(f, y0, t, full_output=True, **k)
    # (SciPy leaves the rows and counters after the failed one uninitialised)
    print(label, y[:2].tolist(), info["message"], [float(info[n][0]) for n in ("nst", "nfe", "nje", "nqu", "mused", "hu", "tcur", "tsw")], len(calls), [str(x.message) for x in w])


out("inf", lambda y, t: [inf], [1.0])
out("-inf", lambda y, t: [-inf], [1.0])
out("from 0", lambda y, t: [inf], [0.0])
out("backwards", lambda y, t: [inf], [1.0], [0.125, 0.0])
out("three times", lambda y, t: [inf], [1.0], [0.0, 0.1, 0.2])
out("first of two", lambda y, t: [inf, 1.0], [1.0, 2.0])
out("second of two", lambda y, t: [1.0, inf], [1.0, 2.0])
out("inf and nan", lambda y, t: [inf, nan], [1.0, 2.0])
out("nan and inf", lambda y, t: [nan, inf], [1.0, 2.0])
out("only at the start", lambda y, t: [inf if t == 0 else 1.0], [1.0])
out("1/sqrt(t)", lambda y, t: [1 / np.sqrt(t) if t > 0 else inf], [0.0])
out("tcrit", lambda y, t: [inf], [1.0], tcrit=[0.0625])
out("hmax", lambda y, t: [inf], [1.0], hmax=0.01)
out("mxstep", lambda y, t: [inf], [1.0], mxstep=3)
out("Dfun", lambda y, t: [inf], [1.0], Dfun=lambda y, t: [[0.0]])
out("atol", lambda y, t: [inf, 1.0], [1.0, 2.0], atol=[1e-8, 1e-6], rtol=1e-5)
for tcrit in ([1.0], [0.125], [0.25], [0.5, 1.0], [0.0625], [0.0625, 0.25]):  # (SciPy counts the step of 0)
    out("tcrit %s" % (tcrit,), lambda y, t: [1.0, inf], [1.0, 2.0], [0.0, 0.125, 0.25], tcrit=tcrit)
    out("tcrit %s, all" % (tcrit,), lambda y, t: [inf], [1.0], [0.0, 0.125, 0.25], tcrit=tcrit)
out("tcrit beyond the end, backwards", lambda y, t: [inf], [1.0], [1.0, 0.0], tcrit=[-1.0])
out("-0.0", lambda y, t: [-1.0, inf], [-0.0, 1.0])
out("-0.0 backwards", lambda y, t: [1.0, inf], [-0.0, 1.0], [0.125, 0.0])
# (no weight on the infinite component: the step is the others')
out("atol inf", lambda y, t: [inf], [1.0], atol=inf)
out("atol inf for it", lambda y, t: [1.0, inf], [1.0, 2.0], atol=[1e-8, inf])
out("rtol inf", lambda y, t: [inf], [1.0], rtol=inf)
out("y0 inf", lambda y, t: [inf, 1.0], [inf, 1.0])
out("y0 nan", lambda y, t: [1.0, inf], [1.0, nan])
out("tiny tolerances", lambda y, t: [inf], [1.0], rtol=1e-30, atol=1e-30)
# (a NaN alone, or a first step given: a "successful" integration to NaN in SciPy too)
out("nan", lambda y, t: [nan], [1.0])
out("h0", lambda y, t: [inf], [1.0], h0=0.01)

# (a step of 0 for another reason, finite derivatives: as SciPy has it)
for f in (lambda y, t: [0.0], lambda y, t: [1.0]):
    out("hmax 1e-310", f, [1.0], [0.0, 1.0], hmax=1e-310, tcrit=[1.0])
    out("hmax 1e-310, two", f, [1.0], [0.0, 1.0, 2.0], hmax=1e-310, tcrit=[2.0])
