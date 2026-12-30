# MATLAB's ode23tb over the kernel of engine/algo-ode-sdirk: against exact solutions and SciPy 1.18.1's Radau at 1e-12.
# Each row prints what must hold, so ode_sdirk.expected has no digits of ours.
import math
import numpy as np
import _algos
import _matlab as m
import _skltree
from _packs import ode_sdirk

B = m._B
arr = lambda v: np.array(m._arr(v), dtype=float)
vec = lambda v: arr(v).reshape(-1)
column = lambda v: m._unmat(np.array(v, dtype=float))
calls = [0]


def fun(f):
    def g(nargout, t, y):
        calls[0] += 1
        return column(f(float(t), vec(y)))
    return m.Builtin(g, "f")


def options(**kw):
    args = []
    for k, v in kw.items():
        args += [m.Char(k), m._unmat(v) if isinstance(v, np.ndarray) else v]
    return B["odeset"].f(1, *args)


def solve(f, ts, y0, nargout=2, **kw):
    r = B["ode23tb"].f(nargout, fun(f), column(ts), column(y0), options(**kw))
    return r if nargout == 1 else [vec(r[0]), arr(r[1]).T] + [vec(x) for x in r[2:]]


def off(y, want, rtol, atol):
    """the largest error, in tolerances"""
    y, want = np.asarray(y), np.asarray(want)
    return float(np.max(np.abs(y - want) / np.maximum(rtol * np.abs(want), atol)))


def refused(f):
    try:
        f()
    except m.MatlabError as e:
        return str(e)


robertson = lambda t, y: [-0.04 * y[0] + 1e4 * y[1] * y[2], 0.04 * y[0] - 1e4 * y[1] * y[2] - 3e7 * y[1] ** 2, 3e7 * y[1] ** 2]
ROB = [[0.966459737333003, 3.074626578578609e-05, 0.03350951640121256], [0.8413699238416659, 1.623390937991906e-05, 0.15861384224895425],
       [0.7158270687195982, 9.185534764565176e-06, 0.2841637457456379]]
relax = lambda t, y: [500 * (2 * y[0] - y[0] ** 3 - y[1]), y[0] + 0.2]  # (ours: slow stretches and jumps)
RELAX = [[-1.3968451538353532, -0.06882006609430445], [1.4900239396375003, -0.3273354658354016], [-1.5100644601228002, 0.42272184208447783]]
t, y = solve(robertson, [0, 1, 10, 40], [1, 0, 0], AbsTol=1e-8)
print("Robertson", t.tolist(), y.shape, off(y[1:], ROB, 1e-3, 1e-8) < 2)
t, y = solve(relax, [0, 1, 2.5, 4], [1, 1], RelTol=1e-5, AbsTol=1e-7)
print("relaxation", off(y[1:], RELAX, 1e-5, 1e-7) < 30)
stiff = lambda t, y: [-1e4 * (y[0] - math.cos(t)) - math.sin(t)]
t, y = solve(stiff, [0, 3], [1])
print("a stiff forcing, at every step", t[0] == 0, t[-1] == 3, off(y[:, 0], np.cos(t), 1e-3, 1e-6) < 1)
t, y = solve(lambda t, y: [y[0], 2 * y[1]], [1, 0, -2], [1, 1], RelTol=1e-6)
print("backward", t.tolist(), off(y, [[math.exp(s - 1), math.exp(2 * s - 2)] for s in t], 1e-6, 1e-6) < 20)

# MATLAB's documented test of a step, |error| <= max(RelTol |y|, AbsTol), also where both are the same size
worst = 0
for w, size in ((5, 0.1), (12, 0.1), (30, 0.3)):
    t, y = solve(lambda t, y: [size * w * math.cos(w * t)], [0, 4], [1], RelTol=1e-3, AbsTol=1e-3)
    y = y[:, 0]
    e = np.abs(np.diff(y) - size * np.diff(np.sin(w * t)))
    worst = max(worst, float(np.max(e / np.maximum(1e-3 * np.maximum(y[1:], y[:-1]), 1e-3))))
print("the error of each step", worst <= 1)

# a mass matrix, regular and singular
M = np.array([[2.0, 1.0], [0.0, 1.0]])
t, y = solve(lambda t, y: M @ [-y[0], -3 * y[1]], [0, 1, 2], [1, 2], Mass=M, RelTol=1e-5)
plain = solve(lambda t, y: [-y[0], -3 * y[1]], [0, 1, 2], [1, 2], RelTol=1e-5)[1]
print("regular mass", off(y, [[math.exp(-s), 2 * math.exp(-3 * s)] for s in t], 1e-5, 1e-6) < 20, off(y, plain, 1e-9, 1e-11) < 1)
M = np.array([[1.0, 0.0], [0.0, 0.0]])
t, y = solve(lambda t, y: [-y[0] + y[1], y[0] + y[1] - 1], [0, 1], [0, 1], Mass=M)
half = (1 - np.exp(-2 * t)) / 2
print("singular mass", off(y, np.array([half, 1 - half]).T, 1e-3, 1e-6) < 5, float(np.max(np.abs(y.sum(axis=1) - 1))) < 1e-6)
print(refused(lambda: solve(lambda t, y: [y[1], y[0] - t], [0, 1], [0, 1], Mass=M)))
# (y0 breaks the algebraic equation: the nearest start that doesn't is found, y2 = 1)
t, y = solve(lambda t, y: [-y[0] + y[1], y[0] + y[1] - 1], [0, 1], [0, 3], Mass=M)
half = (1 - np.exp(-2 * t)) / 2
print("a start of its own", y[0].tolist(), off(y, np.array([half, 1 - half]).T, 1e-3, 1e-6) < 5)
print(refused(lambda: solve(stiff, [0, 1], [1], Mass=np.array([[np.inf]]))))
print(refused(lambda: solve(stiff, [-1e308, 1e308], [1])))
print(refused(lambda: solve(stiff, [0, 1], [1], MinStep=1e-3)))

# the first step: InitialStep only makes it smaller; MaxStep; a given Jacobian spares calls of the function
decay = lambda t, y: -np.arange(1.0, 9.0) * y
own = solve(decay, [0, 1], np.ones(8))[0]
print("InitialStep", solve(decay, [0, 1], np.ones(8), InitialStep=1e-9)[0][1] <= 1e-9,
      solve(decay, [0, 1], np.ones(8), InitialStep=1.0)[0][1] == own[1],
      "MaxStep", float(np.max(np.diff(solve(decay, [0, 1], np.ones(8), MaxStep=0.01)[0]))) <= 0.01 * (1 + 1e-12))
calls[0] = 0
s = solve(decay, [0, 1], np.ones(8), nargout=1, Jacobian=-np.diag(np.arange(1.0, 9.0))).a[0]
st = s["stats"].a[0]
given = calls[0]
calls[0] = 0
s = solve(decay, [0, 1], np.ones(8), nargout=1).a[0]
print("Jacobian", given < calls[0], st["nfevals"] == given, s["stats"].a[0]["nfevals"] == calls[0], st["nsteps"] == vec(s["x"]).size - 1,
      st["npds"] >= 1)

# deval: y itself at the ends of the steps, and the interpolant between them
s = solve(stiff, [0, 3], [1], nargout=1)
x = vec(s.a[0]["x"])
print("deval", vec(B["deval"].f(1, s, column(x))).tolist() == vec(s.a[0]["y"]).tolist(),
      off(vec(B["deval"].f(1, s, column(np.linspace(0, 3, 500)))), np.cos(np.linspace(0, 3, 500)), 0, 1e-3) < 1)
v, slope = B["deval"].f(2, solve(lambda t, y: [math.cos(t)], [0, 3], [0], nargout=1, RelTol=1e-6), column([0.5, 2.5]))
print("its slope", off(vec(slope), np.cos([0.5, 2.5]), 1e-3, 1e-6) < 1)

# a terminal event ends the run in its step: the function is never asked far behind it
latest = [0]
def fall(t, y):
    latest[0] = max(latest[0], t)
    return [y[1], -9.8]
ground = m.Builtin(lambda nargout, t, y: [column([vec(y)[0], vec(y)[1]]), column([1, 0]), column([-1, 0])], "ground")
t, y, te, ye, ie = solve(fall, [0, 1000], [1, 2], nargout=5, Events=ground, MaxStep=0.1)
end = (2 + math.sqrt(4 + 2 * 9.8)) / 9.8
print("events", ie.tolist(), off(te, [2 / 9.8, end], 1e-9, 0) < 1, t[-1] == te[1], latest[0] < end + 0.2)

# what can't be followed ends with what was reached; an exception of the function comes back; a call inside a call
B["lastwarn"].f(0, m.Char(""))
B["warning"].f(0, m.Char("off"), m.Char("all"))
t, y = solve(lambda t, y: [y[0] ** 2], [0, 2], [1])
print("a pole", 0.99 < t[-1] < 1.01, "step size" in m._text(B["lastwarn"].f(1)))
t, y = solve(lambda t, y: [math.nan], [0, 1], [1])
print("not finite", t.tolist(), y.tolist())
def fails(t, y):
    raise KeyError("mine")
try:
    solve(fails, [0, 1], [1])
except KeyError as e:
    print("KeyError", e)
inner = lambda: solve(lambda t, y: -y, [0, 1, 2], [1])[1][1, 0]
want = solve(lambda t, y: -inner() * y, [0, 1, 2], [1])[1]
print("inside a call", off(want[1:, 0], [math.exp(-math.exp(-1)), math.exp(-2 * math.exp(-1))], 1e-3, 1e-6) < 3)
print("no unknowns", [a.shape for a in solve(lambda t, y: y, [0, 1, 2], [])])

# memory: whatever the bound, a run is refused before it starts or gets to its end (sizes above the host's own slack)
late = started = refusals = 0
for n, kind in ((1, 0), (1, 1), (7, 2), (90, 1), (450, 0), (300, 1), (420, 2), (450, 3), (20, 0), (420, 0)):
    # M: none, regular, half its rank, 0
    M = [None, np.eye(n) + 0.1 / n, np.diag([1.0] * (n - n // 2) + [0.0] * (n // 2)), np.zeros((n, n))][kind]
    J, y0 = -np.eye(n), np.zeros(n)
    y0[0] = kind < 2 or n > 1 and kind == 2
    low, high = 2 ** 20, 2 ** 23 + 80 * n * n
    for _ in range(4):
        bound, admitted = (low + high) // 2, False
        _skltree._test_bound(bound)
        try:
            _algos.room("ode", "sdirk", [n, n, 0 if M is None else n * n], [n, 0, 0, 1, 1e-2, 1, 1, 1])
            admitted = True
            ode_sdirk.Solver("ode23tb", lambda t, y: J @ y, lambda t, y: J, M, 1e-2, np.full(n, 1e-2)).run(0.0, 1.0, y0, None, 0.5, lambda *step: False)
            started, high = started + 1, bound
        except MemoryError:
            refusals, late, low = refusals + 1, late + admitted, bound
        finally:
            _skltree._test_bound(None)
print("memory", started > 9, refusals > 5, "refused after the start:", late)
