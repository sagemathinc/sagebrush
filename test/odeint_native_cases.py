# odeint's native LSODA core (src/runtime/odeint.ts) against the Python port it mirrors (lib/scipy/_lsoda.py,
# CORE = "python"): every case runs on both cores, and everything observable must be identical: the result's and
# each infodict array's bytes, dtypes and shapes, the other infodict values, the warnings, the exception, and every
# right-hand side (and Dfun) call, its t and y bytes in order. Prints one line per case and "ok N" at the end.
import hashlib
import math
import struct
import sys
import warnings
import numpy as np
from scipy import _lsoda
from scipy.integrate import odeint

FB = lambda x: struct.pack("<d", float(x)).hex()


def run(core, case):
    fun, y0, t, kw = case()
    log = []

    def wrap(f, tag):
        def g(*a):
            yv = a[1] if kw.get("tfirst") else a[0]
            tv = a[0] if kw.get("tfirst") else a[1]
            log.append((tag, FB(tv), np.asarray(yv).tobytes().hex(), type(yv).__name__, getattr(yv, "dtype", None).__str__()))
            return f(*a)
        return g

    kw = dict(kw)
    if "Dfun" in kw:
        kw["Dfun"] = wrap(kw["Dfun"], "J")
    _lsoda.CORE = core
    try:
        with warnings.catch_warnings(record=True) as ws:
            warnings.simplefilter("always")
            try:
                r = odeint(wrap(fun, "F"), y0, t, **kw)
                exc = None
            except BaseException as e:
                r, exc = None, (type(e).__name__, str(e))
    finally:
        _lsoda.CORE = "native"
    rec = {"exc": exc, "warnings": [(w.category.__name__, str(w.message), w.filename, w.lineno) for w in ws], "calls": log}
    if r is not None:
        sol, info = r if kw.get("full_output") else (r, None)
        rec["sol"] = (sol.dtype.str, sol.shape, sol.tobytes().hex())
        if info is not None:
            rec["info"] = {k: ((v.dtype.str, v.shape, v.tobytes().hex()) if isinstance(v, np.ndarray) else (type(v).__name__, v)) for k, v in sorted(info.items())}
    return rec


def course(Y, t, s, r, b):
    x, y, z = Y
    return [s*(y - x), x*(r - y) - x*z, x*y - b*z]


def lorenz(Y, t, s, r, b):
    x, y, z = Y
    return [s*(y - x), x*(r - z) - y, x*y - b*z]


def robertson(Y, t):
    a, b, c = Y
    return [-0.04*a + 1e4*b*c, 0.04*a - 1e4*b*c - 3e7*b*b, 3e7*b*b]


def robertson_jac(Y, t):
    a, b, c = Y
    return [[-0.04, 1e4*c, 1e4*b], [0.04, -1e4*c - 6e7*b, -1e4*b], [0.0, 6e7*b, 0.0]]


def vdp(Y, t, mu):
    return [Y[1], mu*((1 - Y[0]**2)*Y[1]) - Y[0]]


def raises_at(k):
    calls = [0]

    def f(y, t):
        calls[0] += 1
        if calls[0] == k:
            raise ZeroDivisionError("rhs call %d" % k)
        return [-y[0]]
    return f


class Callable:
    def __call__(self, y, t, a):
        return [a*y[1], -y[0]]


def nested(y, t):
    inner = odeint(lambda u, s: [-u[0]], [1.0], [0.0, 0.1])
    return [-y[0]*float(inner[-1, 0])]


L = np.linspace
PAY = struct.unpack(">d", bytes.fromhex("7ff8000000000042"))[0]
PAYS = np.frombuffer(bytes.fromhex("efbe00000000f87f"), dtype=np.float64)
CASES = {
    "course r=28 default tol": lambda: (course, [1., 1., 1.], L(0, 30, 3001), dict(args=(10.0, 28.0, 8/3), full_output=True)),
    "course tight (issue loop)": lambda: (course, [0.01, 0.1, -6], L(0, 100, 10001), dict(args=(10.0, 24.0, 8/3), rtol=1e-9, atol=1e-11, mxstep=5000, full_output=True)),
    "lorenz coarse grid": lambda: (lorenz, [1., 1., 1.], L(0, 40, 81), dict(args=(10., 28., 8/3), rtol=1e-9, atol=1e-11, mxstep=5000, full_output=True)),
    "lorenz ndarray y0, tfirst": lambda: ((lambda t, Y, s, r, b: lorenz(Y, t, s, r, b)), np.array([1., 2., 3.]), L(0, 5, 51), dict(args=(10., 28., 8/3), tfirst=True, full_output=True)),
    "robertson stiff (finite-difference Jacobian)": lambda: (robertson, [1., 0., 0.], np.concatenate([[0.], np.logspace(-6, 5, 60)]), dict(full_output=True)),
    "robertson Dfun": lambda: (robertson, [1., 0., 0.], np.concatenate([[0.], np.logspace(-6, 5, 60)]), dict(Dfun=robertson_jac, full_output=True)),
    "robertson Dfun col_deriv": lambda: (robertson, [1., 0., 0.], np.concatenate([[0.], np.logspace(-6, 4, 40)]), dict(Dfun=lambda Y, t: np.array(robertson_jac(Y, t)).T, col_deriv=True, full_output=True)),
    "vdp mu=1000 switches": lambda: (vdp, [2., 0.], L(0, 3000, 301), dict(args=(1000.0,), full_output=True)),
    "vdp mu=1": lambda: (vdp, [2., 0.], L(0, 20, 201), dict(args=(1.0,), full_output=True)),
    "decay ndarray return": lambda: ((lambda y, t: -y), [1., 2.], L(0, 10, 101), dict(full_output=True)),
    "decay strided ndarray return": lambda: ((lambda y, t: np.concatenate([-y, -y])[::2]), [1., 2.], L(0, 2, 21), {}),
    "tuple return": lambda: ((lambda y, t: (-y[0], -2*y[1])), [1., 2.], L(0, 2, 21), {}),
    "np.float64 and int elements": lambda: ((lambda y, t: [y[1], -1 if t < 1 else -y[0]]), [0., 1.], L(0, 3, 31), dict(full_output=True)),
    "bool and float32 elements": lambda: ((lambda y, t: [True, np.float32(-0.5)*y[1]]), [0., 1.], L(0, 1, 11), {}),
    "0-d array return n=1": lambda: ((lambda y, t: np.array(-y[0])), [1.], L(0, 1, 11), {}),
    "scalar return n=1": lambda: ((lambda y, t: -float(y[0])), [1.], L(0, 1, 11), {}),
    "float32 ndarray return": lambda: ((lambda y, t: (-y).astype(np.float32)), [1., 2.], L(0, 1, 11), {}),
    "int ndarray return": lambda: ((lambda y, t: np.array([1, -1])), [0., 0.], L(0, 1, 11), {}),
    "callable instance with args": lambda: (Callable(), [0., 1.], L(0, 6, 61), dict(args=(1.0,), full_output=True)),
    "wrong size return": lambda: ((lambda y, t: [1.0, 2.0]), [1.], [0., 1.], {}),
    "2-d return": lambda: ((lambda y, t: np.ones((1, 1))), [1.], [0., 1.], {}),
    "complex return": lambda: ((lambda y, t: np.array([1j])), [1.], [0., 1.], {}),
    # (NumPy complex scalars in a list or tuple: real parts with ComplexWarning, attributed to odeint's caller, #7449)
    "complex scalars in a list": lambda: ((lambda y, t: [np.complex128(-y[0] + 1j), np.float64(1.)]), [1., 0.], [0., 1.], {}),
    "complex scalars in a tuple": lambda: ((lambda y, t: (np.complex128(-y[0]),)), [1.], [0., 1.], {}),
    "string elements": lambda: ((lambda y, t: ["1.5"]), [1.], [0., 1.], {}),
    "bad element": lambda: ((lambda y, t: [None]), [1.], [0., 1.], {}),
    "raises at call 7": lambda: (raises_at(7), [1.], L(0, 5, 11), {}),
    "nan from rhs": lambda: ((lambda y, t: [float("nan") if t > 0.5 else -y[0]]), [1.], L(0, 1, 11), dict(full_output=True)),
    "inf - inf from rhs": lambda: ((lambda y, t: [(math.inf - math.inf) if t > 0.5 else -y[0]]), [1.], L(0, 1, 11), dict(full_output=True)),
    "NaN payload in a list": lambda: ((lambda y, t: [PAY if t > 0.5 else -y[0]]), [1.], L(0, 1, 11), dict(full_output=True)),
    "NaN payload ndarray": lambda: ((lambda y, t: PAYS.copy() if t > 0.5 else -y), [1.], L(0, 1, 11), dict(full_output=True)),
    "NaN payload y0": lambda: ((lambda y, t: [-y[0], 0.0]), [1., PAY], L(0, 1, 11), dict(full_output=True)),
    "inf at the start": lambda: ((lambda y, t: [1.0, math.inf]), [1., 2.], L(0, 1, 11), dict(full_output=True)),
    "-inf and nan at the start, tcrit": lambda: ((lambda y, t: [-math.inf, math.nan]), [1., 2.], [0., .125], dict(tcrit=[.0625], full_output=True)),
    "inf at the start, h0": lambda: ((lambda y, t: [math.inf]), [1.], [0., .125], dict(h0=.01, full_output=True)),
    "inf at the start, no weight": lambda: ((lambda y, t: [1.0, math.inf]), [1., 2.], [0., .125], dict(atol=[1e-8, math.inf], full_output=True)),
    "inf at the start, tcrit later": lambda: ((lambda y, t: [-1.0, math.inf]), [-0.0, 2.], [0., .125], dict(tcrit=[1.0], full_output=True)),
    "1e200 at the start": lambda: ((lambda y, t: [1e200, 1.0]), [1., 2.], [0., .125], dict(full_output=True)),
    "inf from rhs": lambda: ((lambda y, t: [math.inf if t > 0.3 else 1.0]), [1.], L(0, 1, 11), dict(full_output=True)),
    "blow-up": lambda: ((lambda y, t: [y[0]*y[0]]), [1.], L(0, 2, 21), dict(full_output=True)),
    "excess work mxstep=20": lambda: (course, [1., 1., 1.], L(0, 30, 31), dict(args=(10.0, 28.0, 8/3), mxstep=20, full_output=True)),
    "excess accuracy": lambda: (course, [1., 1., 1.], L(0, 1, 11), dict(args=(10.0, 28.0, 8/3), rtol=1e-30, atol=1e-30, full_output=True)),
    "zero tolerances": lambda: ((lambda y, t: [-y[0]]), [1.], L(0, 1, 11), dict(rtol=0.0, atol=0.0, full_output=True)),
    "error weight zero mid-run": lambda: ((lambda y, t: [-1.0]), [1.], L(0, 2, 11), dict(rtol=0.0, atol=[0.0], full_output=True)),
    "vector tolerances": lambda: (course, [1., 1., 1.], L(0, 10, 101), dict(args=(10.0, 28.0, 8/3), rtol=[1e-6, 1e-7, 1e-8], atol=[1e-9, 1e-8, 1e-10], full_output=True)),
    "vector rtol scalar atol": lambda: (course, [1., 1., 1.], L(0, 10, 101), dict(args=(10.0, 28.0, 8/3), rtol=[1e-6, 1e-7, 1e-8], full_output=True)),
    "h0 hmax hmin": lambda: (vdp, [2., 0.], L(0, 20, 41), dict(args=(5.0,), h0=1e-3, hmax=0.05, hmin=1e-9, full_output=True)),
    "mxordn=3 mxords=2": lambda: (vdp, [2., 0.], L(0, 300, 31), dict(args=(100.0,), mxordn=3, mxords=2, full_output=True)),
    "mxordn=0 (insufficient workspace at switch)": lambda: (vdp, [2., 0.], L(0, 300, 31), dict(args=(1000.0,), mxordn=0, full_output=True)),
    "n=10 stiff mxords=0 (workspace insufficient at the switch)": lambda: ((lambda y, t: [-(10.0**k)*(y[k] - 1.0) for k in range(10)]), [0.]*10, L(0, 2, 21), dict(mxords=0, full_output=True)),
    "Dfun wrong shape": lambda: (robertson, [1., 0., 0.], L(0, 100, 11), dict(Dfun=lambda Y, t: np.ones((2, 2)), full_output=True)),
    "mxords=0": lambda: (vdp, [2., 0.], L(0, 300, 31), dict(args=(1000.0,), mxords=0, full_output=True)),
    "mxhnil, ixpr": lambda: (vdp, [2., 0.], L(0, 3, 31), dict(args=(1.0,), mxhnil=2, ixpr=1, full_output=True)),
    "ixpr=2 illegal": lambda: (vdp, [2., 0.], L(0, 3, 31), dict(args=(1.0,), ixpr=2, full_output=True)),
    "descending grid": lambda: (lorenz, [1., 1., 1.], L(5, 0, 51), dict(args=(10., 28., 8/3), full_output=True)),
    "repeated times": lambda: ((lambda y, t: [-y[0]]), [1.], [0., 0., 0.5, 0.5, 0.5, 1.0, 1.0], dict(full_output=True)),
    "all repeated": lambda: ((lambda y, t: [-y[0]]), [1.], [0.25, 0.25, 0.25], dict(full_output=True)),
    "single time": lambda: ((lambda y, t: [-y[0]]), [1.], [0.0], dict(full_output=True)),
    "list grid ints": lambda: ((lambda y, t: [-y[0]]), [1.], [0, 1, 2, 3], dict(full_output=True)),
    "tcrit inside": lambda: ((lambda y, t: [1.0 if t < 1.0 else -1.0]), [0.], L(0, 2, 21), dict(tcrit=[1.0], full_output=True)),
    "tcrit several, descending": lambda: ((lambda y, t: [math.cos(t)]), [0.], L(3, 0, 31), dict(tcrit=[2.05, 1.0, 0.5], full_output=True)),
    "tcrit outside": lambda: ((lambda y, t: [-y[0]]), [1.], L(0, 1, 11), dict(tcrit=[5.0], full_output=True)),
    "tcrit at grid points": lambda: ((lambda y, t: [-y[0]]), [1.], L(0, 1, 11), dict(tcrit=[0.0, 0.5, 1.0], full_output=True)),
    "tcrit empty": lambda: ((lambda y, t: [-y[0]]), [1.], L(0, 1, 11), dict(tcrit=[], full_output=True)),
    "tcrit stiff": lambda: (robertson, [1., 0., 0.], L(0, 40, 41), dict(tcrit=[10.0, 20.0], full_output=True)),
    # (h0 clamped to tcrit rounds past it, so it is shortened and the first step's outputs come from its polynomial;
    # tiny times whose product underflows, #7451)
    "tcrit h0 shortened": lambda: ((lambda y, t: [2.**52]), [-4053239664633446.5], [-1., -.1000000000000005, -.1000000000000003, -.1, .5],
                                   dict(h0=2., tcrit=[-.1], atol=1e-12, full_output=True)),
    "tcrit h0 shortened, descending": lambda: ((lambda y, t: [2.**52]), [4053239664633446.5], [1., .1],
                                               dict(h0=-2., tcrit=[.1], atol=1e-12, full_output=True)),
    "tcrit h0 tiny times": lambda: ((lambda y, t: [1e154]), [1.], [1e-154, 1e-157], dict(h0=-2e-154, tcrit=[1e-157], full_output=True)),
    "empty y0": lambda: ((lambda y, t: []), [], L(0, 1, 3), dict(full_output=True)),
    "nested odeint in rhs": lambda: (nested, [1.], L(0, 1, 6), dict(full_output=True)),
    "n=12 coupled stiff": lambda: ((lambda y, t: [-(10.0**k)*(y[k] - math.cos(t)) for k in range(12)]), [0.]*12, L(0, 2, 21), dict(full_output=True)),
    "zero-length interval": lambda: ((lambda y, t: [-y[0]]), [1.], [1.0, 1.0 + 1e-17], dict(full_output=True)),
    "tiny interval": lambda: ((lambda y, t: [-y[0]]), [1.], [1.0, 1.0 + 2e-16], dict(full_output=True)),
    "huge h0 direction": lambda: ((lambda y, t: [-y[0]]), [1.], [0.0, -1.0], dict(h0=0.5, full_output=True)),
    "subnormal state": lambda: ((lambda y, t: [-y[0]]), [5e-320], L(0, 1, 5), dict(full_output=True)),
}

# #10930's LSODA edge cases (test/scipy-odeint-lsoda-edges.test.ts): mxstep counted across an output time's critical
# times, a critical time within roundoff of the initial time, spans near 1e-170 whose direction products underflow,
# a critical time equal to tout at every scale, a subnormal hmax, and integer options past a C int
_one = lambda y, t: [1.]
for _i, (_t, _tc, _mx) in enumerate([([0., 1.], [.5, 1.], 1), ([0., 1.], [.5], 1), ([0., 1.], [.5, 1.], 2), ([0., .5, 1.], [.5, 1.], 1)]):
    CASES["edge mxstep across tcrit %d" % _i] = lambda _t=_t, _tc=_tc, _mx=_mx: (_one, [0.], _t, dict(tcrit=_tc, h0=.5, hmax=.5, mxstep=_mx, full_output=True))
for _i, (_y0, _t, _tc, _kw) in enumerate([([1.], [1., 2.], [math.nextafter(1., 2.)], {}), ([1.], [1., 2.], [1. + 4.4e-16], {}),
                                           ([1.], [1., 2.], [math.nextafter(1., 2.)], dict(h0=1e-3)), ([1.], [2., 1.], [math.nextafter(2., 1.)], {})]):
    CASES["edge tcrit at t0 %d" % _i] = lambda _y0=_y0, _t=_t, _tc=_tc, _kw=_kw: (_one, _y0, _t, dict(tcrit=_tc, full_output=True, **_kw))
for _i, _t in enumerate(([0., 1e-170], [0., 1e-170, 2e-170], [0., -1e-170])):
    CASES["edge 1e-170 span hmax %d" % _i] = lambda _t=_t: ((lambda y, t: [y[0]]), [1.], _t, dict(hmax=1e-171, full_output=True))
for _a, _h in ((2.0**-515, 2.0**-567), (1.0, 2.0**-52), (2.0**40, 2.0**-12)):
    for _k in (8, 3):
        for _tc in ([_a + _k*_h], None):
            CASES["edge tcrit = tout a=%r k=%d tcrit=%s" % (_a, _k, _tc is not None)] = (
                lambda _a=_a, _h=_h, _k=_k, _tc=_tc: ((lambda y, t: [1/_h]), [0.], [_a, _a + _k*_h], dict(h0=_h, hmax=_h, tcrit=_tc, full_output=True)))
CASES["edge subnormal hmax"] = lambda: ((lambda y, t: [0.]), [1.], [0., 1e-308], dict(hmax=1e-309, full_output=True))
for _v in (2**31, 2**40, -2**31 - 1, 2**63 - 1):
    CASES["edge mxstep=%d" % _v] = lambda _v=_v: (_one, [0.], [0., 1.], dict(mxstep=_v, full_output=True))


def main():
    names = sys.argv[1:] or list(CASES)
    for name in names:
        a = run("python", CASES[name])
        b = run("native", CASES[name])
        same = a == b
        if not same:
            for key in a:
                if a.get(key) != b.get(key):
                    print("DIFF", name, key, str(a.get(key))[:300], "|", str(b.get(key))[:300])
        assert len(a["calls"]) == len(b["calls"])
        print(("same " if same else "DIFFERENT ") + name, len(a["calls"]), hashlib.sha256(repr(a).encode()).hexdigest()[:12], a["exc"] and a["exc"][0], len(a["warnings"]))
    # The delay-equation pattern: many short solves, the right-hand side reading a history that grows between them
    for dt in (1.0, 0.1):
        recs = []
        for core in ("python", "native"):
            hist_t, hist_y = [-18.0, 0.0], [1.2, 1.2]
            calls = []

            def rhs(y, t):
                calls.append((FB(t), FB(y[0])))
                yd = float(np.interp(t - 17.0, hist_t, hist_y))
                return [0.2*yd/(1.0 + yd**10.0) - 0.1*y[0]]
            _lsoda.CORE = core
            y = [1.2]
            out = []
            for a_, b_ in zip(np.arange(0.0, 60.0, dt), np.arange(dt, 60.0 + dt/2, dt)):
                sol, info = odeint(rhs, y, [float(a_), float(b_)], full_output=True)
                y = [float(sol[-1, 0])]
                hist_t.append(float(b_))
                hist_y.append(y[0])
                out.append((sol.tobytes(), info["nfe"].tobytes(), info["hu"].tobytes()))
            _lsoda.CORE = "native"
            recs.append((calls, out))
        print(("same " if recs[0] == recs[1] else "DIFFERENT ") + "delay dt=%g" % dt, len(recs[0][0]))
        names.append("dde")
    print("ok", len(names))


main()
