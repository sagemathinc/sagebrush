import sys, itertools
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
import numpy as np
from scipy.integrate import odeint, ode
from fx import robertson, course, counted, FIX
def lsoda(f, y0, t, args=()):
    g, c = counted(f); s, i = odeint(g, y0, t, args=args, full_output=True)
    return "%d/%d/%d" % (i["nfe"][-1], i["nst"][-1], i["nje"][-1])
print("F4 pinned (0 + logspace, 201 pts):", lsoda(robertson, [1., 0, 0], np.concatenate([[0.0], np.logspace(-6, 5, 200)])))
print("F4 '[0] + logspace' (ndarray add: 200 pts from 1e-6):", lsoda(robertson, [1., 0, 0], [0] + np.logspace(-6, 5, 200)))
print("F4 [0]+list(logspace):", lsoda(robertson, [1., 0, 0], [0.0] + list(np.logspace(-6, 5, 200))))
def vode(f, y0, t, args, grid=True, **kw):
    g, c = counted(lambda tt, y, *a: f(y, tt, *a))
    o = ode(g).set_integrator("vode", method="bdf", **kw); o.set_initial_value(y0, t[0]).set_f_params(*args)
    for tt in (t[1:] if grid else t[-1:]):
        o.integrate(tt)
    return c[0]
f, y0, t, args = FIX["C28"]
T = 1.49012e-8
for label, kw in (("mine: with_jacobian=True rtol=atol=1.49e-8 nsteps=1e9", dict(with_jacobian=True, rtol=T, atol=T, nsteps=10**9)),
                  ("with_jacobian=None (default) rtol=atol=1.49e-8 nsteps=1e9", dict(rtol=T, atol=T, nsteps=10**9)),
                  ("vode defaults (rtol 1e-6, atol 1e-12), nsteps=1e9", dict(nsteps=10**9)),
                  ("with_jacobian=True, defaults tol, nsteps=1e9", dict(with_jacobian=True, nsteps=10**9))):
    print("VODE F1", label, vode(f, y0, t, args, **kw), "| F3 r=23", vode(f, y0, t, (10.0, 23, 8/3), **kw))
for name in ("DECAY", "DECAY100"):
    f, y0, t, args = FIX[name]
    print("VODE BDF newton", name, vode(f, y0, t, args, with_jacobian=True, rtol=T, atol=T, nsteps=10**9))
