# scipy.integrate RK23/RK45/DOP853 through solve_ivp, odeint and ode: every accepted t, y, dense value,
# event and count as float.hex. test/scipy_rk_native_cases.expected is master 9bfcc186's output (the Python
# loops); the native Runge-Kutta arithmetic must reproduce it bit for bit, its fallbacks included. Lines for a
# new case are the Python loops' output: this file run with every scipy.integrate._rk_* hook set to return None.
import hashlib
import math
import numpy as np
from scipy.integrate import solve_ivp, odeint, ode

def hx(v):
    if isinstance(v, complex):
        return "c(%s,%s)" % (float(v.real).hex(), float(v.imag).hex())
    return float(v).hex()

def dump(tag, arr):
    # (the values' float.hex, hashed to keep the expected file small; the first and last shown)
    a = np.asarray(arr)
    flat = [hx(x) for x in a.ravel().tolist()]
    print(tag, a.shape, hashlib.sha256(" ".join(flat).encode()).hexdigest()[:24], flat[:1], flat[-1:])

def lorenz(t, u, s=10.0, r=28.0, b=8/3):
    x, y, z = u
    return [s * (y - x), x * (r - z) - y, x * y - b * z]

def decay(t, y):
    return -0.5 * y

def vdp(t, u):
    return [u[1], (1 - u[0] ** 2) * u[1] - u[0]]

def osc(t, u):
    return [u[1], -u[0]]

A = np.diag(-np.arange(1, 51) / 10.0) + np.diag(np.full(49, 0.3), 1)
def lin50(t, y):
    return A @ y

def intrhs(t, y):       # returns Python ints (made floats before the native arithmetic sees them)
    return [0, 1]

def cplx(t, y):         # complex: the native arithmetic returns None, the Python loops compute it
    return 1j * y

def blowup(t, y):       # grows fast but stays finite: the step size fails first (no fallback)
    return [y[0] ** 2]

cases = [
    ("lorenz", lorenz, (0, 5), [1.0, 1.0, 1.0], {}),
    ("lorenz-tight", lorenz, (0, 2), [1.0, 1.0, 1.0], dict(rtol=1e-9, atol=1e-11)),
    ("decay", decay, (0, 10), [2.0, 4.0, 8.0], {}),
    ("decay-back", decay, (10, 0), [2.0, 4.0], {}),
    ("vdp", vdp, (0, 20), [2.0, 0.0], dict(rtol=1e-6)),
    ("osc-maxstep", osc, (0, 10), [1.0, 0.0], dict(max_step=0.1)),
    ("osc-first", osc, (0, 3), [1.0, 0.0], dict(first_step=1e-3)),
    ("lin50", lin50, (0, 4), list(np.linspace(1, 2, 50)), {}),
    ("int-y0", decay, (0, 1), [1, 2], {}),       # (y0 is made float: no fallback)
    ("zeros", decay, (0, 1), [0.0, 0.0], {}),
    ("intrhs", intrhs, (0, 1), [0.0, 0.0], {}),
    ("complex", cplx, (0, 1), [1 + 0j, 0.5j], {}),
    ("complex-noev", cplx, (0, 1), [1 + 0j, 0.5j], dict(events=None)),   # the fallback (the event raises above)
    ("blowup", blowup, (0, 2), [1.0], {}),
    ("vector-atol", vdp, (0, 5), [2.0, 0.0], dict(atol=[1e-6, 1e-9], rtol=1e-5)),
]
for method in ("RK23", "RK45", "DOP853"):
    for name, f, span, y0, kw in cases:
        tag = "%s/%s" % (method, name)
        try:
            kw = dict(kw)
            ev = kw.pop("events", lambda t, y: y[0] - 0.5)
            sol = solve_ivp(f, span, y0, method=method, dense_output=True, events=ev, **kw)
            print(tag, "status", sol.status, "nfev", sol.nfev, "njev", sol.njev, "msg", sol.message)
            dump(tag + " t", sol.t)
            dump(tag + " y", sol.y)
            if sol.t_events is not None:
                dump(tag + " tev", sol.t_events[0])
            if sol.sol is not None and sol.status == 0:
                ts = np.linspace(span[0], span[1], 17)
                dump(tag + " dense", sol.sol(ts))
            te = np.linspace(span[0], span[1], 9)
            s2 = solve_ivp(f, span, y0, method=method, t_eval=te, **kw)
            dump(tag + " teval", s2.y)
        except Exception as e:
            print(tag, "EXC", type(e).__name__, e)

# odeint (Sagebrush's odeint path that uses the RK loop)
for name, f, y0, t, kw in [
    ("lorenz", lambda u, t: lorenz(t, u), [1.0, 1.0, 1.0], np.linspace(0, 3, 31), {}),
    ("lorenz-tight", lambda u, t: lorenz(t, u), [1.0, 1.0, 1.0], np.linspace(0, 1, 11), dict(rtol=1e-9, atol=1e-11)),
    ("decay", lambda y, t: -0.5 * y, [1.0, 3.0], np.linspace(0, 5, 6), {}),
]:
    try:
        r, info = odeint(f, y0, t, full_output=True, **kw)
        dump("odeint/" + name, r)
        print("odeint/" + name, "nfe", list(info["nfe"])[-1], "nst", list(info["nst"])[-1])
    except Exception as e:
        print("odeint/" + name, "EXC", type(e).__name__, e)

# ode class, integrate() called repeatedly (the delay lab's pattern)
for integ in ("dopri5", "dop853", "vode"):
    try:
        r = ode(lambda t, y: [y[1], -y[0]]).set_integrator(integ)
        r.set_initial_value([1.0, 0.0], 0.0)
        out = []
        for k in range(1, 41):
            out.append(r.integrate(k * 0.05))
        dump("ode/" + integ, out)
        print("ode/" + integ, "t", hx(r.t), "ok", r.successful())
    except Exception as e:
        print("ode/" + integ, "EXC", type(e).__name__, e)

# inputs the native arithmetic must leave to the Python loops, through the public API: a NaN carrying a
# payload, a right-hand side that overflows to inf, and a method whose tables are list subclasses
# (their __getitem__ is what the Python loop reads)
import struct
from scipy.integrate import RK23, RK45
nan_payload = struct.unpack("<d", struct.pack("<Q", 0x7FF8000000000123))[0]
class Weights(list):
    def __getitem__(self, i):
        return (1.0, 0.0, 0.0)[i]
class CustomRK23(RK23):
    _tab = dict(RK23._tab, B=Weights([0.0, 0.0, 0.0]))
class Row(list):
    def __getitem__(self, i):
        return list.__getitem__(self, i) * 2
class CustomRK45(RK45):
    _tab = dict(RK45._tab, E=Row(RK45._tab["E"]))
for tag, f, y0, meth, kw in [
    ("payload-nan", lambda t, y: [nan_payload if t > 0.3 else 1.0, -y[1]], [0.0, 1.0], "RK45", {}),
    ("rhs-inf", lambda t, y: [math.inf if t > 0.3 else 1.0], [0.0], "RK45", {}),
    ("subclass-B", lambda t, y: [1.0], [1.0], CustomRK23, dict(first_step=1)),
    ("subclass-E", lambda t, y: [y[1], -y[0]], [1.0, 0.0], CustomRK45, {}),
]:
    try:
        r = solve_ivp(f, (0, 1), y0, method=meth, **kw)
        print("fallback/" + tag, "status", r.status, "nfev", r.nfev)
        dump("fallback/" + tag + " y", r.y)
    except Exception as e:
        print("fallback/" + tag, "EXC", type(e).__name__, e)
