import sys, warnings, math
import numpy as np
from scipy.integrate import odeint

KEYS = ["hu", "tcur", "tolsf", "nst", "nfe", "nje", "imxer", "mused"]


def run(label, f, y0, t, keys=("tcur", "nst", "nfe", "imxer", "tolsf"), **kw):
    seen = []

    def g(y, tt, *a):
        seen.append(tt)
        return f(y, tt, *a)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            sol, info = odeint(g, y0, t, full_output=True, **kw)
        except Exception as e:
            print("== %s: RAISES %s: %s" % (label, type(e).__name__, e)); return
    print("== %s: msg %r warn %d | rows %s | %s | t-eval max %.6g n %d" % (
        label, info["message"], len(w), np.array2string(sol.ravel()[:8], precision=6),
        " ".join("%s=%s" % (k, np.asarray(info[k]).tolist()) for k in keys), max(seen) if seen else float("nan"), len(seen)))


dec = lambda y, t: [-y[0]]
guard = lambda y, t: [-y[0]] if t <= 1.5 else [float("nan")]
print("--- tcrit")
for t, tc in (([0.0, 1.0, 1.5, 2.0], [1.5]), ([0.0, 1.2, 1.6], [1.5]), ([0.0, 1.0, 1.4], [1.5]), ([0.0, 1.4], [1.5]),
              ([0.0, 1.5], [1.5]), ([0.0, 1.5], None), ([0.0, 1.0, 1.4], [1.5, 3.0]), ([0.0, 2.0], [1.0, 1.5])):
    run("guard t=%s tcrit=%s" % (t, tc), guard, [1.0], t, keys=("tcur", "nst", "hu"), tcrit=tc)
for t, tc in (([0.0, 1.0, 2.0, 3.0], [1.5]), ([0.0, 1.0, 2.0, 3.0], [2.0]), ([0.0, 1.0, 2.0, 3.0], [3.0]), ([0.0, 3.0], [1.5])):
    run("decay t=%s tcrit=%s" % (t, tc), dec, [1.0], t, keys=("tcur", "nst"), tcrit=tc)
print("--- hmin / hmax")
for kw in ({}, {"hmin": 0.5}, {"hmin": 5.0}, {"hmin": 1e-3}):
    run("decay [0,10] %s" % kw, dec, [1.0], [0.0, 10.0], keys=("hu", "nst", "nfe"), **kw)
for kw in ({}, {"hmin": 0.1}, {"hmin": 1.0}):
    run("stiff PR %s" % kw, lambda y, t: [-1e4 * (y[0] - math.cos(t)) - math.sin(t)], [1.0], [0.0, 1.0, 10.0], keys=("hu", "nst", "nfe"), **kw)
print("--- tolsf")
for y0, rt, at in ((1.0, 1e-20, 1e-20), (1.0, 1e-20, 0.0), (3.0, 1e-18, 0.0), (1.0, 1e-17, 0.0), (1.0, 1e-16, 0.0), (1.0, 3e-15, 0.0)):
    run("decay y0=%g rtol=%g atol=%g" % (y0, rt, at), dec, [y0], [0.0, 1.0], keys=("tolsf", "nst", "imxer"), rtol=rt, atol=at)
run("2-comp y0=[1,4] rtol=1e-20 atol=0", lambda y, t: [-y[0], -y[1]], [1.0, 4.0], [0.0, 1.0], keys=("tolsf", "imxer"), rtol=1e-20, atol=0.0)
run("growth y'=y atol=1e-15 rtol=0 [0,1,..,40]", lambda y, t: [y[0]], [1.0], np.arange(0.0, 41.0, 5.0), keys=("tolsf", "tcur", "nst", "imxer"), rtol=0.0, atol=1e-15)
print("--- failure messages, imxer")
rng = np.random.default_rng(1)
noise = lambda y, t: [rng.standard_normal() * 1e3, -y[1]]
run("noise rhs comp 0", noise, [0.0, 1.0], [0.0, 1.0], keys=KEYS)
rng = np.random.default_rng(1)
run("noise rhs comp 0, hmin=1e-3", noise, [0.0, 1.0], [0.0, 1.0], keys=KEYS, hmin=1e-3)
sq = lambda y, t: [-1e6 * y[0] * abs(y[0]) ** 0.5 + 1.0, -y[1]]
run("stiff nonsmooth", sq, [1.0, 1.0], [0.0, 1.0, 100.0], keys=KEYS)
flip = lambda y, t: [(1e5 if int(y[0] * 1e9) % 2 else -1e5), -y[1]]
run("chattering rhs", flip, [0.0, 1.0], [0.0, 1.0], keys=KEYS)
run("mxstep=5 2-comp", lambda y, t: [-y[0], -100 * y[1]], [1.0, 1.0], [0.0, 10.0], keys=KEYS, mxstep=5)
