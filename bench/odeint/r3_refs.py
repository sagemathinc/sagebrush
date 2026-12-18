# Reference coverage: is the max default-tolerance error on the stored points (all outputs with t <= 10,
# plus every 100th output) the whole-grid max?  And F3/F18 ceilings.
import sys
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
import numpy as np
from scipy.integrate import odeint, solve_ivp
from fx import course
t = np.linspace(0, 1000, 100001)
idx = np.unique(np.concatenate([np.nonzero(t <= 10)[0], np.arange(0, 100001, 100)]))
print("stored points per 100,001-point fixture:", len(idx))
def lz_zxy(Y, tt, r):
    z, x, y = Y
    return [x * y - 8 / 3 * z, 10.0 * (y - x), r * x - y - z * x]
cases = [("F1", course, [1., 1, 1], (10., 28., 8 / 3), {}, None), ("F2", course, [1., 1, 1], (10., 10., 8 / 3), {}, None)]
cases += [("F3 r=%d" % r, course, [1., 1, 1], (10.0, r, 8 / 3), {}, None) for r in (23, 24, 25)]
cases += [("F18 r=%d" % r, lz_zxy, [0.01, 0.1, -6.0], (r,), dict(rtol=1e-9, atol=1e-11, mxstep=5000), 20.0 if r == 25 else None) for r in (10, 23, 24, 25)]
for name, f, y0, args, kw, window in cases:
    tight = dict(rtol=1e-13, atol=1e-15 if kw else 1e-13, mxstep=10 ** 7)
    ref = odeint(f, y0, t, args=args, **tight)
    ref12 = odeint(f, y0, t, args=args, **dict(tight, rtol=1e-12, atol=1e-14 if kw else 1e-12))
    rad = solve_ivp(lambda tt, y, *a: f(y, tt, *a), (0, 1000) if window is None else (0, window), y0, method="Radau",
                    rtol=1e-13, atol=tight["atol"], args=args, t_eval=t if window is None else t[t <= window]).y.T
    d = odeint(f, y0, t, args=args, **kw)
    k = np.ones(len(t), bool) if window is None else (t <= window)
    e = np.abs(d - ref).max(axis=1)
    ek = np.where(k, e, 0)
    full = ek.max(); stored = ek[idx].max()
    print("%-9s window %-5s ref-vs-Radau %.1e ref-vs-1e-12 %.1e | default err: whole grid %.2e at t=%.2f, stored points %.2e (%.0f%%)" % (
        name, window, np.abs(ref[:len(rad)] - rad).max(), np.abs(ref - ref12)[k].max(), full, t[np.argmax(ek)], stored, 100 * stored / full), flush=True)
