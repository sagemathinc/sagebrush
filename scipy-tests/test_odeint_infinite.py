"""scipy.integrate.odeint where a derivative is infinite at the start against SciPy (scipy-tests/run.py): illegal input
and a warning, with NaN for the infinite components, not a successful integration to NaN."""
import warnings
import numpy as np
from scipy.integrate import odeint

inf, nan = np.inf, np.nan
T = [0.0, 0.125]


def out(label, f, y0, t=T, counts=True, **k):
    calls = []
    g, f = f, lambda y, t: calls.append(t) or g(y, t)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        y, info = odeint(f, y0, t, full_output=True, **k)
    # (SciPy leaves the rows and counters after the failed one uninitialised)
    print(label, y[:2].tolist(), info["message"], counts and [int(info[n][0]) for n in ("nst", "nfe", "nje")], len(calls), [str(x.message) for x in w])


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
for tcrit in ([1.0], [0.125], [0.25], [0.5, 1.0]):  # (SciPy counts the step of 0; with one output it takes it for the end)
    out("tcrit %s" % (tcrit,), lambda y, t: [1.0, inf], [1.0, 2.0], [0.0, 0.125, 0.25], counts=False, tcrit=tcrit)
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
