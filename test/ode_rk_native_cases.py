# scipy.integrate.ode's native Runge-Kutta core (src/runtime/rkode.ts) against the Python solver it mirrors
# (lib/scipy/integrate.py with _ODE_CORE = "python"): every case runs on both cores, and everything observable must be
# identical: each integrate() call's result bytes, t, success and return code, the warnings, the exception, every
# call of f (its t and y bytes, in order) and the solver's state after each call. Prints one line per case and
# "ok N" at the end.
import hashlib
import struct
import warnings
import numpy as np
from scipy import integrate as I

FB = lambda x: struct.pack("<d", float(x)).hex()


def val(v):
    if v is None or isinstance(v, (str, int)):
        return repr(v)
    if isinstance(v, float):
        return "f" + FB(v)
    if isinstance(v, np.ndarray):
        return [v.dtype.str, v.shape, v.tobytes().hex()]
    if isinstance(v, list):
        return [val(x) for x in v]
    return repr(type(v))


def clamps(t, y):
    y[0] = max(y[0], 0.0)
    return [-3.0, y[0]]


def shifts(t, y):
    y += 0.01
    return y


STATE = ("t", "t_old", "t_bound", "direction", "status", "nfev", "h_abs", "h_previous", "y", "_f", "y_old", "_K", "n")


def run(core, case):
    name, f, y0, t0, targets, integ, opts, extra = case()
    log = []

    def g(t, y, *a):
        log.append(("F", FB(t), np.asarray(y).tobytes().hex(), type(y).__name__, str(y.dtype), y.shape))
        return f(t, y, *a)

    I._ODE_CORE = core
    recs = []
    try:
        with warnings.catch_warnings(record=True) as ws:
            warnings.simplefilter("always")
            r = I.ode(g).set_integrator(integ, **opts)
            if extra.get("args"):
                r.set_f_params(*extra["args"])
            r.set_initial_value(y0, t0)
            for k, T in enumerate(targets):
                if callable(T):
                    T(r)
                    recs.append(("action", k))
                    continue
                try:
                    y = r.integrate(T)
                    rec = [y.dtype.str, y.shape, y.tobytes().hex(), val(r.t), r.successful(), r.get_return_code(), y is r.y]
                except BaseException as e:
                    rec = ["exc", type(e).__name__, str(e)]
                c = getattr(r, "_solver", None)
                if c is not None:
                    s = c[2]
                    rec.append([(k2, val(getattr(s, k2, "<unset>"))) for k2 in STATE])
                else:
                    rec.append(None)
                recs.append(rec)
    finally:
        I._ODE_CORE = "native"
    return {"recs": recs, "warnings": [(w.category.__name__, str(w.message)) for w in ws], "calls": log}


def C(name, f, y0, t0, targets, integ="dopri5", opts=None, **extra):
    # (opts a function for options each run must have afresh: an array the case changes in place)
    return lambda: (name, f, y0, t0, targets, integ, (opts() if callable(opts) else opts) or {}, extra)


def lorenz(t, Y, s, r, b):
    x, y, z = Y
    return [s * (y - x), x * (r - z) - y, x * y - b * z]


def vdp(t, y, mu):
    return np.array([y[1], mu * (1 - y[0] ** 2) * y[1] - y[0]])


calls = [0]


def raising(t, y):
    calls[0] += 1
    if calls[0] == 7:
        raise ArithmeticError("call 7")
    return -y


def nan_y(r):
    r.y[0] = np.nan


def set_rtol(r):
    r._integrator["rtol"][0] = 1e-9


def reentrant(t, y):
    inner = I.ode(lambda tt, yy: -2 * yy).set_integrator("dopri5")
    inner.set_initial_value(y, t)
    return -inner.integrate(t + 0.1)


hist = {"x": np.array([-1.0, 0.0]), "y": np.array([[1.0], [1.0]])}


def delay(t, y):
    from scipy.interpolate import interp1d
    yd = interp1d(hist["x"], hist["y"], kind="linear", bounds_error=False, axis=0, fill_value="extrapolate")(t - 1.0)
    return -yd + 0.1 * y


def grow(r):
    hist["x"] = np.hstack([hist["x"], [r.t]])
    hist["y"] = np.vstack([hist["y"], [r.y]])


CASES = [
    C("decay 300 steps", lambda t, y: -y, np.array([1.0]), 0, [0.01 * (k + 1) for k in range(300)]),
    C("decay int t0, list return", lambda t, y: [-y[0]], [1.0], 0, [0.5, 1.0, 1.5]),
    C("lorenz args rtol atol", lorenz, [1.0, 1.0, 1.0], 0.0, [0.1 * k for k in range(1, 40)], "dopri5",
      {"rtol": 1e-8, "atol": 1e-10}, args=(10.0, 28.0, 8 / 3)),
    C("vdp dop853", vdp, [2.0, 0.0], 0.0, [0.5 * k for k in range(1, 30)], "dop853", {"rtol": 1e-9}, args=(5.0,)),
    C("vode warns each call", lambda t, y: -2 * y, [1.0, 2.0], 0.0, [0.25, 0.5, 0.75], "vode"),
    C("vode bdf", lambda t, y: -2 * y, [1.0, 2.0], 0.0, [0.25, 0.5], "vode", {"method": "bdf"}),
    C("lsoda", lambda t, y: -2 * y, [1.0], 0.0, [0.25, 0.5], "lsoda"),
    C("budget nsteps=3", vdp, [2.0, 0.0], 0.0, [5.0, 10.0], "dopri5", {"nsteps": 3}, args=(10.0,)),
    C("budget nsteps=0", lambda t, y: -y, [1.0], 0.0, [1.0, 2.0], "dopri5", {"nsteps": 0}),
    C("huge nsteps", lambda t, y: -y, [1.0], 0.0, [1.0, 2.0], "dopri5", {"nsteps": 2 ** 70}),
    C("blow-up fails", lambda t, y: y * y, [1.0], 0.0, [0.5, 2.0, 3.0]),
    C("overflow to inf", lambda t, y: 1e300 * y, [1e10], 0.0, [0.1, 1.0, 2.0], "dopri5", {"atol": 1e300}),
    C("raises at call 7, then continues", raising, [1.0], 0.0, [0.5, 1.0, 1.5, 2.0]),
    C("0-d return", lambda t, y: np.float64(-y[0]) * np.ones(()), [1.0], 0.0, [0.5, 1.0]),
    C("scalar float return", lambda t, y: -float(y[0]), [1.0], 0.0, [0.5, 1.0]),
    C("int list return", lambda t, y: [1, -1], [0.0, 0.0], 0.0, [0.5, 1.0]),
    C("np.float64 list return", lambda t, y: [np.float64(-y[0])], [1.0], 0.0, [0.5, 1.0]),
    C("bool list return", lambda t, y: [True], [1.0], 0.0, [0.5]),
    C("float32 array return", lambda t, y: (-y).astype(np.float32), [1.0, 2.0], 0.0, [0.5, 1.0]),
    C("longer return (extra ignored)", lambda t, y: np.array([-y[0], 5.0, 6.0]), [1.0], 0.0, [0.5, 1.0]),
    C("2-d return", lambda t, y: np.array([[-y[0], -y[1]]]), [1.0, 2.0], 0.0, [0.5, 1.0]),
    C("short return (error)", lambda t, y: np.array([1.0]), [1.0, 2.0], 0.0, [0.5, 1.0]),
    C("complex return (error)", lambda t, y: -y + 0j, [1.0], 0.0, [0.5, 1.0]),
    C("string return (error)", lambda t, y: "x", [1.0], 0.0, [0.5]),
    C("first_step", lambda t, y: -y, [1.0], 0.0, [0.5, 1.0, 1.5], "dopri5", {"first_step": 0.01}),
    C("first_step exceeds bounds", lambda t, y: -y, [1.0], 0.0, [0.005, 0.5, 0.505], "dopri5", {"first_step": 0.01}),
    C("max_step", lambda t, y: -y, [1.0], 0.0, [0.5, 1.0], "dopri5", {"max_step": 0.05}),
    C("backward", lambda t, y: -y, [1.0], 1.0, [0.5, 0.0, -0.5]),
    C("non-finite y at restart", lambda t, y: -y, [1.0], 0.0, [0.5, nan_y, 1.0, 1.5]),
    C("rtol array changed in place", lambda t, y: -y, [1.0], 0.0, [0.5, set_rtol, 1.0, 1.5], "dopri5",
      lambda: {"rtol": np.array([1e-3])}),
    C("atol 0, y 0: division by zero", lambda t, y: y, [0.0], 0.0, [0.5, 1.0], "dopri5", {"atol": 0.0}),
    C("zero derivative", lambda t, y: 0 * y, [0.0, 1.0], 0.0, [0.5, 1.0]),
    C("re-entrant f", reentrant, [1.0], 0.0, [0.3, 0.6]),
    C("delay with growing history", delay, [1.0], 0.0, [x for k in range(1, 40) for x in (0.05 * k, grow)]),
    C("complex y (python solver)", lambda t, y: -1j * y, np.array([1.0 + 0j]), 0.0, [0.5, 1.0]),
    C("same t, then on", lambda t, y: -y, [1.0], 0.0, [0.0, 0.5, 0.5, 1.0]),
    C("np.float64 times", lambda t, y: -y, [1.0], np.float64(0.0), [np.float64(0.5), np.float64(1.0)]),
    C("rtol below 100 eps (not kept)", lambda t, y: -y, [1.0], 0.0, [0.5, 1.0], "dopri5", {"rtol": 1e-20}),
    # (master's #8516 semantics: an infinite or NaN derivative and a zero weight are NumPy's division, not a
    # ZeroDivisionError; np.maximum's NaN in the weights; a list holding an array; an empty state's any return)
    C("infinite derivative", lambda t, y: np.array([np.inf]), [1.0], 0.0, [0.5, 1.0]),
    C("infinite derivative dop853", lambda t, y: np.array([np.inf, -y[1]]), [1.0, 1.0], 0.0, [0.5], "dop853"),
    C("NaN derivative", lambda t, y: np.array([np.nan]), [1.0], 0.0, [0.5, 1.0]),
    C("NaN after t 0.3", lambda t, y: -y if t < 0.3 else np.array([np.nan]), [1.0], 0.0, [0.2, 0.5, 1.0]),
    C("atol 0, y 0, dop853", lambda t, y: y, [0.0], 0.0, [0.5, 1.0], "dop853", {"atol": 0.0}),
    C("list holding a 1-d array", lambda t, y: [np.array([-y[0]])], [1.0], 0.0, [0.5, 1.0]),
    C("empty state, any return", lambda t, y: np.zeros((2, 2)), np.zeros(0), 0.0, [0.5]),
    # (#20280: what f changes in place in the state's own array is kept by dopri5 and dop853, not by vode and lsoda)
    C("f clamps y in place", clamps, [1.0, 0.0], 0.0, [0.25, 0.5, 1.0]),
    C("f clamps y in place, dop853", clamps, [1.0, 0.0], 0.0, [0.25, 0.5, 1.0], "dop853"),
    C("f clamps y in place, vode", clamps, [1.0, 0.0], 0.0, [0.25, 0.5, 1.0], "vode"),
    C("f shifts y in place and returns it", shifts, [1.0], 0.0, [0.5, 1.0]),
    C("f counts at 0.5 in place", lambda t, y: (y.__iadd__(t == 0.5), [0.0])[1], [1.0], 0.0, [0.5, 1.0]),
    C("f counts at 0.5 in place, dop853", lambda t, y: (y.__iadd__(t == 0.5), [0.0])[1], [1.0], 0.0, [0.5, 1.0],
      "dop853"),
    C("a column view of y", lambda t, y: y[:, None], [1.0, 2.0], 0.0, [0.125, 0.5], "dopri5",
      {"first_step": np.float64(0.125)}),
    C("a column view of y, dop853", lambda t, y: y[:, None], [1.0, 2.0], 0.0, [0.125, 0.5], "dop853",
      {"first_step": 0.125}),
    C("dop853 n=3 lorenz", lorenz, [1.0, 0.0, 20.0], 0.0, [0.2 * k for k in range(1, 20)], "dop853", {},
      args=(10.0, 28.0, 8 / 3)),
]

n = 0
for case in CASES:
    name = case()[0]
    if name == "raises at call 7, then continues":
        calls[0] = 0
    hist.update(x=np.array([-1.0, 0.0]), y=np.array([[1.0], [1.0]]))
    a = run("python", case)
    if name == "raises at call 7, then continues":
        calls[0] = 0
    hist.update(x=np.array([-1.0, 0.0]), y=np.array([[1.0], [1.0]]))
    b = run("native", case)
    h = lambda d: hashlib.sha256(repr(d).encode()).hexdigest()[:16]
    print(("same " if a == b else "DIFF ") + name, len(a["calls"]), h(a))
    if a != b:
        for key in a:
            if a[key] != b[key]:
                print("  ", key, "python:", repr(a[key])[:600])
                print("  ", key, "native:", repr(b[key])[:600])
    n += 1
print("ok", n)
