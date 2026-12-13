# The native Runge-Kutta arithmetic's contract (_numpy._rk_*, used by lib/scipy/integrate.py):
# its results on direct calls, its fallbacks (None: the caller's Python loop computes it), that a
# step overwrites every stage row of K, and that the Butcher tables stay as registered.
import copy
import math
import _numpy as N
import scipy.integrate as I
from scipy.integrate import solve_ivp

K = [[0.5, 1.5], [0.25, -1.0], [2.0, 3.0]]
assert N._rk_stage([1.0, 2.0], K, [(0, 0.2), (1, 0.3)], 0.1) == [1.0 + (0.5 * 0.2 + 0.25 * 0.3) * 0.1, 2.0 + (1.5 * 0.2 + -1.0 * 0.3) * 0.1]
assert N._rk_bcomb([1.0, 2.0], K, [0.1, 0.0, 0.9], 0.1) == [1.0 + 0.1 * (0.5 * 0.1 + 0.25 * 0.0 + 2.0 * 0.9), 2.0 + 0.1 * (1.5 * 0.1 + -1.0 * 0.0 + 3.0 * 0.9)]
e0 = abs((0.5 * 0.1 + 2.0 * -0.2) * 0.1 / 1.5)
e1 = abs((1.5 * 0.1 + 3.0 * -0.2) * 0.1 / 2.5)
assert N._rk_error_norm(K, [0.1, 0.0, -0.2], None, None, 0.1, [1.5, 2.5]) == math.sqrt((0.0 + e0 * e0 + e1 * e1) / 2)
assert N._rk_scale([1e-6, 1e-6], [1e-3, 1e-3], [1.0, -2.0], [1.5, 2.5]) == [1e-6 + 1.5 * 1e-3, 1e-6 + 2.5 * 1e-3]
assert N._rk_error_norm(K, [0.1], None, None, 0.1, []) == 0.0
# the fallbacks: an int, a bigint, a NaN, an inf, a complex, a tuple for a list, an overflowing result
for y in ([1, 2.0], [2 ** 70, 2.0], [float("nan"), 2.0], [math.inf, 2.0], [1j, 2.0], (1.0, 2.0)):
    assert N._rk_stage(y, K, [(0, 0.2)], 0.1) is None, y
assert N._rk_stage([1e308, 2.0], [[1e308, 1.0]], [(0, 10.0)], 10.0) is None
assert N._rk_stage([1.0, 2.0], [[1, 2]], [(0, 0.2)], 0.1) is None
assert N._rk_bcomb([1.0, 2.0], K, [0.1, 0.0], math.nan) is None
# -0.0 and integral floats come back as floats with their signs
r = N._rk_stage([-0.0, 3.0], [[0.0, 1.0]], [(0, 0.0)], 0.5)
assert math.copysign(1.0, r[0]) == 1.0 and type(r[1]) is float and r[1] == 3.0

# a step overwrites every stage row: no NaN sentinel survives
for tab in (I._RK23, I._RK45, I._DOP853):
    n = 3
    K = [[math.nan] * n for _ in range(len(tab["C"]) + 1 + len(tab.get("C_EXTRA", ())))]
    f = lambda t, y: [y[1], -y[0], 0.5 * y[2]]
    y0 = [1.0, 0.0, 2.0]
    I._rk_step(f, 0.0, y0, f(0.0, y0), 0.01, tab, K)
    for k in range(len(tab["C"]) + 1):
        assert not any(v != v for v in K[k]), (tab["order"], k)

# the tables stay as registered: same objects, same contents, after solves through every path
snap = {name: (id(getattr(I, name)), copy.deepcopy(getattr(I, name))) for name in ("_RK23", "_RK45", "_DOP853")}
for method in ("RK23", "RK45", "DOP853"):
    solve_ivp(lambda t, y: [y[1], -y[0]], (0, 2), [1.0, 0.0], method=method, dense_output=True)
for name, (ident, contents) in snap.items():
    assert id(getattr(I, name)) == ident and getattr(I, name) == contents, name
# a long Butcher row (150,000 and 400,000 terms) takes the native path and equals the Python fold, with no
# stack overflow before the fallback (a spread of the stage indices into Math.max overflowed at 150,000)
for m in (150000, 400000):
    terms = [(0, 1e-6)] * m
    acc = 0.0
    for k, a in terms:
        acc += 1.0 * a
    want = [1.0 + acc * 0.5]
    assert N._rk_stage([1.0], [[1.0]], terms, 0.5) == want, m
    tab = {"C": [0.0, 0.5], "A": [[], terms], "B": [0.5, 0.5]}
    Ks = [None, None, None]
    y_new, f_new = I._rk_step(lambda t, y: [1.0], 0.0, [1.0], [1.0], 0.5, tab, Ks)
    assert Ks[1] == [1.0] and y_new == [1.0 + 0.5 * (1.0 * 0.5 + 1.0 * 0.5)], m
# a tuple, or a list subclass, where the loops take lists: None (the Python loop reads it)
assert N._rk_bcomb([1.0], ([2.0],), [0.5], 0.5) is None
assert N._rk_stage([1.0], [[2.0]], ([0, 0.5],), 0.5) == [1.0 + (2.0 * 0.5) * 0.5]
class L(list):
    pass
assert N._rk_stage(L([1.0]), [[2.0]], [(0, 0.5)], 0.5) is None
assert N._rk_bcomb([1.0], [L([2.0])], [0.5], 0.5) is None
assert N._rk_bcomb([1.0], [[2.0]], L([0.5]), 0.5) is None

# the public API reaches the fallback with every method: count the None returns while solving with a NaN
# payload, an inf and a complex right-hand side, and check the fallback's result as SciPy gives it: the
# non-finite derivative is a failed solve (status -1 just before t = 0.3, every accepted state finite), the
# complex one a successful solve (status 0 at t = 1, y close to exp(i t) y0)
import struct
counts = {"none": 0}
for name in ("_rk_stage", "_rk_bcomb", "_rk_scale", "_rk_error_norm", "_rk_interp_q"):
    real = getattr(I, name)
    def wrapped(*a, _real=real):
        r = _real(*a)
        if r is None:
            counts["none"] += 1
        return r
    setattr(I, name, wrapped)
payload = struct.unpack("<d", struct.pack("<Q", 0x7FF8000000000123))[0]
for method in ("RK23", "RK45", "DOP853"):
    for tag, f, y0, status in [
        ("payload-nan", lambda t, y: [payload if t > 0.3 else 1.0, -y[1]], [0.0, 1.0], -1),
        ("rhs-inf", lambda t, y: [math.inf if t > 0.3 else 1.0], [0.0], -1),
        ("complex", lambda t, y: 1j * y, [1 + 0j, 0.5j], 0),   # scipy_rk_native_cases.py's complex-noev
    ]:
        counts["none"] = 0
        r = solve_ivp(f, (0, 1), y0, method=method, dense_output=True)
        assert counts["none"] > 0, (method, tag, counts)
        ts, ys = r.t.tolist(), r.y.tolist()
        assert r.status == status and r.success == (status == 0), (method, tag, r.status, r.message)
        assert all(math.isfinite(v.real) and math.isfinite(v.imag) for row in ys for v in row), (method, tag)
        if status == 0:
            assert ts[-1] == 1.0, (method, tag, ts[-1])
            assert all(abs(row[-1] - v * complex(math.cos(1.0), math.sin(1.0))) < 1e-2 for row, v in zip(ys, y0)), (method, tag)
        else:
            assert 0.25 < ts[-1] <= 0.3, (method, tag, ts[-1])
print("rk native contract: ok")
