# MATLAB's ode23s over the kernel of engine/algo-ode-rosenbrock.  The same program under CPython with SciPy 1.18.1 solves
# these problems by solve_ivp (Radau, 1e-10) and writes ode_rosenbrock.expected.
import math, random
import numpy as np

try:
    import _matlab as m
except ImportError:
    m = None


def solve(f, tspan, y0, events=None, **options):
    """t, y (a row for each t), and the events' times"""
    if m is None:
        from scipy.integrate import solve_ivp
        M = np.array(options.get("Mass", np.eye(len(y0))), dtype=float)
        every = len(tspan) > 2
        # (a singular M: y2 = 1 - y1, put in by hand below)
        s = solve_ivp(lambda t, y: np.linalg.solve(M, f(t, y)), (tspan[0], tspan[-1]), np.array(y0, dtype=float), method="Radau",
                      rtol=1e-10, atol=1e-13, t_eval=tspan if every else None, events=events)
        return s.t, s.y.T, s.t_events[0] if events else []
    function = lambda g: m.Builtin(lambda nargout, *a: g(*a), "f")
    column = lambda y: np.asarray(m._arr(y)).reshape(-1)
    value = lambda v: m._unmat(np.array(v, dtype=float).reshape((-1, 1)))
    pairs = []
    for k, v in options.items():
        if callable(v):
            v = function(lambda t, y, v=v: m._unmat(np.array(v(float(t), column(y)), dtype=float)))
        pairs += [m.Char(k), m._unmat(np.array(v, dtype=float)) if isinstance(v, (list, np.ndarray)) else v]
    if events:
        pairs += [m.Char("Events"), m.Builtin(lambda nargout, t, y: [float(events(float(t), column(y))), 1.0, 0.0][:nargout], "e")]
    got = m._B["ode23s"].f(5, function(lambda t, y: value(f(float(t), column(y)))), m._unmat(np.array([tspan], dtype=float)), value(y0), m._B["odeset"].f(1, *pairs))
    return column(got[0]), np.asarray(m._arr(got[1])).T.reshape((-1, len(y0))), column(got[2])


def show(name, rows):
    print(name, *["[" + " ".join("%.3g" % (x + 0.0 if abs(x) > 1e-12 else 0.0) for x in row) + "]" for row in np.atleast_2d(rows)])


tight = {"RelTol": 1e-6, "AbsTol": 1e-9}

# values: at the end, at times asked for, backwards, with a mass matrix, with the Jacobian given as a matrix and as a function
rob = lambda t, y: [-0.04 * y[0] + 1e4 * y[1] * y[2], 0.04 * y[0] - 1e4 * y[1] * y[2] - 3e7 * y[1] ** 2, 3e7 * y[1] ** 2]
rob_y = lambda t, y: [[-0.04, 1e4 * y[2], 1e4 * y[1]], [0.04, -1e4 * y[2] - 6e7 * y[1], -1e4 * y[1]], [0, 6e7 * y[1], 0]]
show("robertson", solve(rob, [0, 1, 10, 40], [1, 0, 0], RelTol=1e-5, AbsTol=1e-9)[1])
show("robertson, J", solve(rob, [0, 40, 4e4], [1, 0, 0], RelTol=1e-6, AbsTol=1e-10, Jacobian=rob_y)[1])
show("relaxation", solve(lambda t, y: [100 * (2 * y[0] - y[0] ** 3 - y[1]), y[0] + 0.2], [0, 1, 3], [1, 1], RelTol=1e-6, AbsTol=1e-8)[1])
show("backwards", solve(lambda t, y: [y[1] + t, -y[0]], [2, 1, 0], [1, -1], **tight)[1])
A = [[-3, 1], [2, -400]]
show("mass", solve(lambda t, y: [-3 * y[0] + y[1], 2 * y[0] - 400 * y[1] + t], [0, 0.5, 1], [1, 2], Mass=[[2, 1], [0.5, 3]], Jacobian=A, **tight)[1])
D = np.diag(np.full(40, -2.0)) + np.diag(np.ones(39), 1) + np.diag(np.ones(39), -1)
show("heat", solve(lambda t, y: 41 ** 2 * (D @ y), [0, 0.02, 0.1], np.sin(np.pi * np.arange(1, 41) / 41), RelTol=1e-6, AbsTol=1e-8)[1][:, ::13])
# a terminal event
t, y, te = solve(lambda t, y: [y[1], -9.8 - 0.1 * y[1]], [0, 5], [10, 0], events=type("E", (), {"terminal": True, "__call__": lambda self, t, y: y[0]})(), **tight)
show("event", [t[-1], te[0], y[-1][1]])

# growth out of amounts far below the default AbsTol: each keeps its sign.  (The error test alone lost 18 of 300)
r, right = random.Random(5), 0
for i in range(25):
    a, y0 = 10 ** r.uniform(-2, 3), r.choice([-1, 1]) * 10 ** -r.uniform(3, 12)
    T = (math.log(1 / abs(y0)) + r.uniform(12, 60)) / a
    end = math.copysign(1.0, y0) if m is None else solve(lambda t, y: [a * (y[0] - y[0] ** 3)], [0, T], [y0])[1][-1, 0]
    right += abs(end - math.copysign(1, y0)) < 1e-2
print("growth", right)
# a Jacobian that is wrong: it held the solution still at 1 without a word
if m:
    m._lastwarn[0] = ""
show("wrong Jacobian", solve(lambda t, y: [-y[0]], [0, 1], [1], Jacobian=-1e12, **tight)[1][-1])
print("said", m is None or "doesn't agree" in m._lastwarn[0])


# a function with no value below 0, where only the tests of the kernel ask it; and one that fails on the way
def root(t, y):
    if y[0] < 0:
        raise ValueError("below 0")
    return [2 - math.sqrt(y[0])]


show("root", solve(root, [0, 1, 3], [0], **tight)[1])


def late(t, y):
    if t > 0.5:
        raise ValueError("too late")
    return [-y[0]]


try:
    solve(late, [0, 1], [1])
except ValueError as e:
    print(e)

if m is None:
    print("steps True True")
    show("singular", [(1 - math.exp(-2)) / 2, (1 + math.exp(-2)) / 2])
    print("need 12 0")
else:
    t = solve(lambda t, y: [-y[0]], [0, 1], [1], MaxStep=0.02, InitialStep=1e-3)[0]
    print("steps", max(np.diff(t)) < 0.02 * (1 + 1e-9), t[1] == 1e-3)
    # (a singular M is for the steps in Python: y1' = y2 - y1 with y1 + y2 = 1, so y1 = (1 - exp(-2 t)) / 2)
    show("singular", solve(lambda t, y: [y[1] - y[0], y[0] + y[1] - 1], [0, 1], [0, 1], Mass=[[1, 0], [0, 0]], **tight)[1][-1])

    # need: at the smallest bound that lets a call start, none is refused halfway
    import _skltree
    from _packs import ode_rosenbrock as side

    def admitted(bound, *shape):
        _skltree._test_bound(bound)
        try:
            side.ready(*shape)
            return True
        except MemoryError:
            return False

    rng, ran, late = np.random.default_rng(1), 0, 0
    for n, mass, given in [(1, 0, 0), (2, 1, 0), (5, 0, 1), (16, 1, 1), (31, 0, 0), (32, 1, 0), (33, 0, 0), (40, 1, 1), (64, 0, 1), (65, 1, 0), (350, 0, 1), (400, 1, 1)]:
        J = rng.normal(size=(n, n)) - np.diag(1e7 * rng.random(n) * (rng.random(n) < 0.5))
        M = np.eye(n) * 3 + 0.1 * rng.normal(size=(n, n)) if mass else None
        jac = (lambda t, y: J) if given else None
        lo, hi = 0, 200_000_000
        while hi - lo > 65536:
            mid = (lo + hi) // 2
            lo, hi = (lo, mid) if admitted(mid, n, M, jac) else (mid, hi)
        _skltree._test_bound(hi)
        calls, steps = [0], [0]

        def f(t, y):
            calls[0] += 1
            return J @ y + math.sin(t)

        def each(*step):
            steps[0] += 1
            return steps[0] == 3

        try:
            side.run(f, jac, each, 0.0, 10.0, rng.normal(size=n), 1e-3, np.full(n, 1e-6), M, None, None, lambda: None)
            ran += 1
        except MemoryError:
            late += calls[0] > 0
    _skltree._test_bound(None)
    print("need", ran, late)
