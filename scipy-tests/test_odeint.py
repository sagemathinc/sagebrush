# odeint: Sagebrush's is the Dormand-Prince 5(4) method, SciPy's LSODA, so
# results agree within a tolerance (here 2e-5 relative to max(|y|, 1): each
# is within about 1e-5 of the true solution at odeint's default tolerances,
# and Sagebrush's usually much closer).
import math
import numpy as np
from scipy.integrate import odeint
from _check import check

TOL = 2e-5


def scaled(name, y, rtol=TOL):
    """y within rtol of SciPy's, relative to max(|y|, 1)"""
    check(name, y, rtol, rtol)


def lotka_volterra(state, t):
    tuna, shark = state
    return [0.9 * tuna - 0.05 * shark * tuna, 0.5 * 0.05 * shark * tuna - 0.4 * shark]


def seimr(state, t, c, beta, alpha, gamma, w):
    S, E, I, M, R = state
    N = S + E + I + M + R
    return [-c * beta * I / N * S, c * beta * I / N * S - alpha * E, alpha * E - gamma * I, gamma * I - w * M, w * M]


t = np.linspace(0, 100, 1000)
sol = odeint(lotka_volterra, [60, 20], t)
print(sol.shape, sol.dtype, sol[0])
scaled("lotka-volterra", sol)
sol = odeint(seimr, [9990, 10, 0, 0, 0], t, args=(3, 0.2, 1, 0.1, 0.2))
print(sol.shape)
scaled("seimr", sol)
sol = odeint(seimr, [9990, 10, 0, 0, 0], np.linspace(0, 200, 1000), args=(0, 0.2, 1, 0.1, 0.2))
scaled("seimr c=0", sol)

# the lab's shark removal: a second run from the first one's last row.  Taking
# 50 of 52.4 sharks amplifies the first run's error (5e-7 in each), so the
# two odeints differ by 1e-4 here, though each is within 1e-6 of the solution.
sol2 = odeint(lotka_volterra, [85, 20], np.linspace(0, 30, 1000))
sv2 = sol2[-1, :]
sv2[1] = sv2[1] - 50
sol2b = odeint(lotka_volterra, sv2, np.linspace(0, 30, 1000))
scaled("removal", np.concatenate((sol2, sol2b), axis=0), 1e-3)

print(odeint(lambda y, t: -y, 1.0, [0.0, 1.0]).shape)
scaled("scalar y0", odeint(lambda y, t: -y, 1.0, np.linspace(0, 5, 11)))
scaled("tfirst", odeint(lambda t, y: [y[1], -y[0]], [0.0, 1.0], np.linspace(0, 10, 21), tfirst=True))
scaled("decreasing t", odeint(lambda y, t: [-0.5 * y[0]], [1.0], np.linspace(4, 0, 9)))
scaled("repeated t", odeint(lambda y, t: [-y[0]], [1.0], [0.0, 0.0, 1.0, 1.0, 2.0]))
scaled("one time", odeint(lambda y, t: [-y[0]], [3.0, 4.0], [2.0]))
scaled("vdp", odeint(lambda y, t, mu: [y[1], mu * (1 - y[0] ** 2) * y[1] - y[0]], [2.0, 0.0], np.linspace(0, 20, 201), args=(1.0,)))
scaled("kepler", odeint(lambda y, t: [y[2], y[3], -y[0] / (y[0] ** 2 + y[1] ** 2) ** 1.5, -y[1] / (y[0] ** 2 + y[1] ** 2) ** 1.5],
                        [0.4, 0.0, 0.0, 2.0], np.linspace(0, 20, 500)), 1e-3)
scaled("rtol atol", odeint(lotka_volterra, [60, 20], np.linspace(0, 20, 50), rtol=1e-10, atol=1e-10), 1e-7)
scaled("loose", odeint(lotka_volterra, [60, 20], np.linspace(0, 20, 50), rtol=1e-4, atol=1e-6), 2e-2)
scaled("atol vector", odeint(lotka_volterra, [60, 20], np.linspace(0, 20, 50), atol=[1e-9, 1e-6]))
scaled("hmax", odeint(lambda y, t: [math.cos(t)], [0.0], np.linspace(0, 10, 5), hmax=0.1))
scaled("h0", odeint(lambda y, t: [-y[0]], [1.0], np.linspace(0, 3, 4), h0=1e-3))
scaled("tcrit", odeint(lambda y, t: [1.0 if t < 1 else 0.0], [0.0], [0.0, 2.0], tcrit=[1.0]), 1e-6)
scaled("numpy return", odeint(lambda y, t: -np.array(y) * 2, [1.0, 2.0], np.linspace(0, 1, 5)))
scaled("tuple return", odeint(lambda y, t: (y[1], -y[0]), [1.0, 0.0], np.linspace(0, 3, 7)))
scaled("int y0", odeint(lambda y, t: [y[0] * 0.1], [3], [0, 1, 2]))

sol, info = odeint(lotka_volterra, [60, 20], np.linspace(0, 10, 5), full_output=True)
print(info["message"], len(info["hu"]), len(info["tcur"]), len(info["nst"]), len(info["nfe"]), info["nje"])
print(all(info["tcur"] >= np.linspace(0, 10, 5)[1:]), all(np.diff(info["nst"]) >= 0), all(info["hu"] > 0))
try:
    odeint(lambda y, t: [-y[0]], [1.0], [0.0, 2.0, 1.0])
except ValueError as e:
    print("ValueError", e)

# a scalar (or one-value) derivative for a one-value state, as SciPy accepts it: odeint by size, solve_ivp by
# broadcasting into y0's shape (a course's delay-equation helper returns a scalar)
from scipy.integrate import solve_ivp
_t = np.linspace(0, 1, 3)
for _lab, _y0, _f in (("n1 scalar", [1.0], lambda y: -y[0]), ("n1 0-d", [1.0], lambda y: np.float64(-y[0])),
                      ("y0 scalar", 1.0, lambda y: -y[0]), ("n2 scalar", [1.0, 2.0], lambda y: -y[0])):
    try:
        print(_lab, "odeint", np.round(odeint(lambda y, t: _f(y), _y0, _t)[-1], 6).tolist())
    except RuntimeError as e:
        print(_lab, "odeint RuntimeError", e)
    _s = solve_ivp(lambda t, y: _f(y), (0, 1), np.atleast_1d(_y0), rtol=1e-8, atol=1e-10)
    print(_lab, "solve_ivp", np.round(_s.y[:, -1], 6).tolist())
try:
    odeint(lambda y, t: np.array([[-y[0]]]), [1.0], _t)
except RuntimeError as e:
    print("odeint 2-d", e)
import warnings
# a NaN derivative ends odeint at once, never a hang (Codex review of af683897): SciPy returns NaN with a warning,
# Sagebrush raises; only the fact of stopping is compared (solve_ivp's case, which SciPy itself never ends, is in
# test/scipy-integrate.test.ts)
try:
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        odeint(lambda y, t: float("nan"), [1.0], [0.0, 0.25], mxstep=1)
    print("nan odeint stopped")
except RuntimeError:
    print("nan odeint stopped")
# the all-NaN norm (#4323): LSODA's max norm starts from 0 and C's fmax ignores a NaN, so a NaN derivative (or
# state) has norm 0 and every step passes. SciPy returns NaN rows, "Integration successful." and no warning;
# the rows, message, counters, step sizes and warnings are compared exactly, also with a finite component beside
# the NaN (first or last: a NaN must not reset the finite component's error estimate), a NaN y0, a NaN that
# appears mid-run, descending t and a Jacobian (one that is called, on a stiff run turning NaN, counted)
_t = [0, 0.25, 0.5, 0.75, 1]
_nan = float("nan")
_jac_calls = [0]


def _nan_jac(y, t):
    _jac_calls[0] += 1
    return [[_nan]]


for _lab, _f, _y0, _tt, _kw in (("all-NaN", lambda y, t: [_nan], [1.0], _t, {}),
                                ("all-NaN n=2", lambda y, t: [_nan, _nan], [1.0, 2.0], _t, {}),
                                ("one NaN of 2", lambda y, t: [_nan, -y[1]], [1.0, 2.0], _t, {}),
                                ("NaN last of 2", lambda y, t: [-y[0], _nan], [2.0, 1.0], _t, {}),
                                ("NaN y0", lambda y, t: [-y[0]], [_nan], _t, {}),
                                ("NaN mid-run", lambda y, t: [_nan if t > 0.5 else -y[0]], [1.0], _t, {}),
                                ("all-NaN descending", lambda y, t: [_nan], [1.0], _t[::-1], {}),
                                ("all-NaN Dfun", lambda y, t: [_nan], [1.0], _t, {"Dfun": _nan_jac}),
                                ("stiff NaN Dfun", lambda y, t: [-1000 * y[0] if t <= 0.06 else _nan], [1.0],
                                 [0, 0.01, 0.04, 0.1, 0.25, 0.5, 1], {"Dfun": _nan_jac})):
    _jac_calls[0] = 0
    with warnings.catch_warnings(record=True) as _ws:
        warnings.simplefilter("always")
        _sol, _info = odeint(_f, _y0, _tt, full_output=True, **_kw)
    print(_lab, _sol.tolist(), _info["message"], [str(w.message) for w in _ws], "jac calls", _jac_calls[0])
    print(_lab, [_info[k].tolist() for k in ("nst", "nfe", "nje", "nqu", "mused", "hu", "tcur", "tolsf")])
# odeint casts a zero-dimensional array safely: a complex or object one is refused, a real one is a scalar
import warnings
for _lab, _v in (("complex 0-d", np.array(2 + 3j)), ("object 0-d", np.array(2.0, dtype=object)), ("int 0-d", np.array(2))):
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            print(_lab, np.round(odeint(lambda y, t: _v, [1.0], [0.0, 0.25])[-1], 6).tolist())
    except TypeError as e:
        print(_lab, "TypeError", e)
# what func returns is converted as SciPy's: an ndarray of any dimension cast safely (complex, object and text refused),
# a list of arrays of values two-dimensional (#3820)
for _lab, _v, _y0 in (("complex 1-d", np.array([1 + 0j]), [1.0]), ("complex64 1-d", np.array([1 + 0j], dtype=np.complex64), [1.0]),
                      ("object 1-d", np.array([1.0], dtype=object), [1.0]), ("text 1-d", np.array(["1.5"]), [1.0]),
                      ("complex 2-d", np.array([[1 + 0j]]), [1.0]), ("[array([2.0])]", [np.array([2.0])], [1.0]),
                      ("[array, array]", [np.array([1.0]), np.array([2.0])], [1.0, 1.0]),
                      ("[array, float]", [np.array([1.0]), 2.0], [1.0, 1.0]),
                      ("[0-d, 0-d object]", [np.array(1.0), np.array(2.0, dtype=object)], [1.0, 1.0]),
                      ("[float32 array]", [np.array([1.0], dtype=np.float32)], [1.0]), ("[[2.0]]", [[2.0]], [1.0]),
                      ("uint64 1-d", np.array([1], dtype=np.uint64), [1.0]), ("bool 1-d", np.array([True]), [1.0])):
    try:
        print(_lab, np.round(odeint(lambda y, t: _v, _y0, [0.0, 0.25]), 6).tolist())
    except (TypeError, ValueError, RuntimeError) as e:
        print(_lab, type(e).__name__, e)
# arrays of different ranks in func's list: NumPy's inhomogeneous-shape ValueError, as SciPy's conversion (PR #8516)
for _lab, _v in (("[array([2.]), array(3.)]", [np.array([2.]), np.array(3.)]), ("[array(3.), array([2.])]", [np.array(3.), np.array([2.])])):
    try:
        print(_lab, np.round(odeint(lambda y, t: _v, [1.0, 1.0], [0.0, 0.125]), 6).tolist())
    except (ValueError, RuntimeError) as e:
        print(_lab, type(e).__name__, e)
# so does it an array that func or Dfun returns, before any shape check (#5037): a complex, object or string one is
# refused, never cast with a ComplexWarning; an int or bool one is cast
_stiff = lambda y, t: [-1000 * y[0]]
for _lab, _kw in (("Dfun complex", {"Dfun": lambda y, t: np.array([[-1000 + 1j]])}),
                  ("Dfun complex zero imaginary", {"Dfun": lambda y, t: np.array([[-1000 + 0j]])}),
                  ("Dfun complex64", {"Dfun": lambda y, t: np.array([[-1000]], dtype=np.complex64)}),
                  ("Dfun complex col_deriv", {"Dfun": lambda y, t: np.array([[-1000 + 1j]]), "col_deriv": 1}),
                  ("Dfun complex tfirst", {"Dfun": lambda t, y: np.array([[-1000 + 1j]]), "tfirst": True}),
                  ("Dfun complex 0-d", {"Dfun": lambda y, t: np.array(-1000 + 1j)}),
                  ("Dfun complex 3-d", {"Dfun": lambda y, t: np.array([[[-1000 + 1j]]])}),
                  ("Dfun complex wrong shape", {"Dfun": lambda y, t: np.array([[-1000 + 1j, 0j]])}),
                  ("Dfun object", {"Dfun": lambda y, t: np.array([[-1000.0]], dtype=object)}),
                  ("Dfun str", {"Dfun": lambda y, t: np.array([["-1000"]])}),
                  ("Dfun int", {"Dfun": lambda y, t: np.array([[-1000]])}),
                  ("Dfun float32", {"Dfun": lambda y, t: np.array([[-1000]], dtype=np.float32)})):
    _fn = (lambda t, y: _stiff(y, t)) if _kw.get("tfirst") else _stiff
    try:
        with warnings.catch_warnings(record=True) as _ws:
            warnings.simplefilter("always")
            _r = odeint(_fn, [1.0], [0.0, 1.0], **_kw)
        print(_lab, [float(v).hex() for v in _r[-1]], [w.category.__name__ for w in _ws])
    except TypeError as e:
        print(_lab, "TypeError", e)
for _lab, _g in (("func complex", lambda y, t: np.array([-y[0] + 0j])), ("func complex64", lambda y, t: np.array([-y[0]], dtype=np.complex64)),
                 ("func complex 2-d", lambda y, t: np.array([[-y[0] + 0j]])), ("func complex size 2", lambda y, t: np.array([1j, 1j])),
                 ("func object", lambda y, t: np.array([-y[0]], dtype=object)), ("func str", lambda y, t: np.array(["1"])),
                 ("func empty str", lambda y, t: np.array([], dtype=str)), ("func bool", lambda y, t: np.array([True]))):
    try:
        with warnings.catch_warnings(record=True) as _ws:
            warnings.simplefilter("always")
            _r = odeint(_g, [1.0], [0.0, 0.25])
        print(_lab, np.round(_r[-1], 6).tolist(), [w.category.__name__ for w in _ws])
    except TypeError as e:
        print(_lab, "TypeError", e)
# integer options are a C long, then (ixpr, mxstep, mxhnil, mxordn, mxords) a C int: OverflowError outside the long
# range before any callback, otherwise the low 32 bits, signed; workspace sizes wrap as C ints too (#5036). (No case
# leaves a workspace size at or just under 2**31-1 unwrapped: SciPy then allocates about 16 GiB, and whether that
# succeeds or is a MemoryError depends on the host's memory, so its output is not a fixed reference.)
for _kw in (dict(mxstep=2**32 + 1), dict(mxstep=-2**32 + 1), dict(mxstep=2**31), dict(mxstep=2**63 - 1),
            dict(mxstep=-2**63), dict(mxstep=np.int64(2**32 + 1)), dict(mxhnil=2**63 - 1), dict(ixpr=2**32),
            dict(ixpr=2**31 - 1), dict(mxordn=2**32 + 1), dict(mxordn=2**31), dict(mxordn=2**32 - 30),
            dict(mxordn=2**31 - 24), dict(mxords=2**31), dict(mxords=-2**31 - 1),
            dict(col_deriv=2**32), dict(mxstep=2**63), dict(mxstep=-2**63 - 1), dict(mxstep=np.uint64(2**63)),
            dict(mxhnil=2**64 + 1), dict(ixpr=2**63), dict(mxordn=2**63), dict(mxords=-2**63 - 1),
            dict(col_deriv=2**63), dict(mxordn=2**31, mxstep=2**63),
            dict(mxstep=2**63, args=5), dict(mxordn=2**31 - 24, mxords=2**31 - 27),
            dict(mxordn=2**31 - 1, mxords=2**31 - 1),
            dict(mxordn=2**31 - 24, mxords=2**31 - 27, args=5), dict(mxordn=2**31 - 24, mxords=2**31 - 27, rtol=[1, 2])):
    _calls = []
    try:
        with warnings.catch_warnings(record=True) as _w:
            warnings.simplefilter("always")
            _r, _info = odeint(lambda y, t: _calls.append(t) or -y, [1.0], [0.0, 1.0], full_output=True, **_kw)
        print("int option", _kw, _info["message"], _info["nst"].tolist(), np.round(_r[-1], 6).tolist(),
              [str(x.message)[:30] for x in _w])
    except Exception as e:
        print("int option", _kw, type(e).__name__, e, len(_calls))
_r = odeint(lambda y, t: -y, [1.0], [0.0, 1.0], full_output=2**32)
print("full_output 2**32", type(_r).__name__, len(_r))
try:
    odeint(lambda y, t: -y, [1.0], [0.0, 1.0], full_output=-2**63 - 1)
except OverflowError as e:
    print("full_output -2**63-1", e)
# both workspace sizes wrapped negative: MemoryError before any callback, even with one output time; with two
# equations the sizes wrap negative at mxordn=2**30, and back to small positive (illegal input) at 2**31-1 (#5036)
for _y0, _t, _kw in (([1.0], [0.0], dict(mxordn=2**31 - 24, mxords=2**31 - 27)),
                     ([1.0, 1.0], [0.0, 1.0], dict(mxordn=2**30, mxords=2**30)),
                     ([1.0, 1.0], [0.0, 1.0], dict(mxordn=2**31 - 1, mxords=2**31 - 1))):
    _calls = []
    try:
        with warnings.catch_warnings(record=True) as _w:
            warnings.simplefilter("always")
            _r, _info = odeint(lambda y, t: _calls.append(t) or -y, _y0, _t, full_output=True, **_kw)
        print("workspace", len(_y0), len(_t), _kw, _info["message"], [str(x.message)[:30] for x in _w])
    except MemoryError as e:
        print("workspace", len(_y0), len(_t), _kw, "MemoryError", repr(e), len(_calls))
# col_deriv is a C long, not narrowed to 32 bits: 2**32 still says the Jacobian is column-major, so it is
# transposed (an asymmetric Jacobian; narrowed to 0 the step and Jacobian counts differ)
for _cd in (0, 1, 2**32, 2**32 + 1, -2**32, 2**63 - 1):
    _jcalls = []
    _r, _info = odeint(lambda y, t: [-1000 * y[0] + y[1], -y[1]], [1.0, 1.0], [0.0, 1.0],
                       Dfun=lambda y, t: _jcalls.append(t) or [[-1000.0, 0.0], [1.0, -1.0]], col_deriv=_cd,
                       full_output=True)
    print("col_deriv", _cd, _info["message"], _info["nst"].tolist(), _info["nje"].tolist(), len(_jcalls))
