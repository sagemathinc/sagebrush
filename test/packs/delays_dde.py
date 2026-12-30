# MATLAB's dde23 over the kernel of engine/algo-delays-dde.  No library here has it as a reference, so delays_dde.expected is
# what this program prints under CPython with SciPy 1.18.1, where a row's second function is called: the delay equation as
# ordinary ones, a piece no longer than the shortest delay each (solve_ivp, DOP853, tolerance 1e-12).
import sys
import numpy as np

OURS = sys.implementation.name != "cpython"
try:
    import _algos, _skltree, _matlab_examples
    from _packs import delays_dde as pack
    OURS = True
except ImportError:
    OURS = False


def row(name, ours, reference):
    print(name + ":", ours() if OURS else reference())


def digits(y):
    return " ".join("%.5f" % (v + 0.0) for v in np.ravel(y))


def steps(f, lags, history, t0, tf, ts, y0=None, jumps=()):
    """y at the times ts, by the method of steps"""
    from scipy.integrate import solve_ivp
    lags = np.array(lags, float)
    pts = {t0, tf, *jumps, *np.arange(t0, tf, lags.min()).round(12)}
    new = {t0, *jumps}
    for _ in range(9):
        new = {round(p + l, 12) for p in new for l in lags if p + l < tf}
        pts |= new
    pts, pieces = sorted(p for p in pts if t0 <= p <= tf), []

    def past(s, mid):
        return np.array(history(s), float) if mid < t0 else pieces[np.searchsorted(pts, mid) - 1](s)
    y = np.array(history(t0) if y0 is None else y0, float)
    for a, b in zip(pts, pts[1:]):
        m = (a + b) / 2
        # (f at the times inside the piece, so that the ends of a jump of f are on its side)
        s = solve_ivp(lambda t, y: f(min(max(t, a + 1e-13), b - 1e-13), y, [past(t - l, m - l) for l in lags]), (a, b), y, method="DOP853",
                      rtol=1e-12, atol=1e-13, dense_output=True)
        pieces.append(s.sol)
        y = s.y[:, -1]
    return np.array([pieces[max(0, np.searchsorted(pts, t) - 1)](t) for t in ts])


def solve(f, lags, history, t0, tf, ts, y0=None, jumps=(), **more):
    n = np.size(history(t0))
    s = pack.solve(lambda t, y, Z: np.array(f(t, y, Z), float), lags, lambda t: np.array(history(t), float), t0, tf, n, 1e-8, 1e-9, y0=y0, jumps=jumps, **more)
    return s.at(np.array(ts, float))[0]


def matlab(code):
    return _matlab_examples.run(code).strip()


# values: two delays in three equations; a history that jumps at t0; a jump of f inside a step; delays shorter than a step
P1 = lambda t, y, Z: [-Z[0][1], y[0] - 0.5 * Z[1][0], 0.3 * Z[0][2] - y[1]]
P2 = lambda t, y, Z: [-2 * Z[0][0] / (1 + Z[0][0] ** 2) - y[0] + np.sin(3 * t)]
P3 = lambda t, y, Z: [-y[0] + 0.5 * Z[0][1] + (t >= 0.77), y[0] - Z[1][0]]
P4 = lambda t, y, Z: [y[1], -y[0] + 0.3 * Z[0][1]]
for name, args, more in [
    ("two delays", (P1, [1.5, 0.4], lambda t: [1, 0, 2], 0.0, 6.0, [0.3, 1.7, 3.1, 6]), {}),
    ("another initial value", (P2, [0.8], lambda t: [np.cos(t)], -1.0, 3.0, [-1, -0.5, 0.7, 3]), {"y0": np.array([0.25])}),
    ("a jump of f", (P3, [0.5, 1.1], lambda t: [t, 1 - t], 0.0, 3.0, [0.7, 0.8, 1.9, 3]), {"jumps": (0.77,)}),
    ("a short delay", (P4, [0.013], lambda t: [np.sin(t), np.cos(t)], 0.0, 1.0, [0.3, 1]), {}),
]:
    row(name, lambda: digits(solve(*args, **more)), lambda: digits(steps(*args, **more)))


# a run in many small parts is the run in one, to the last bit: with events; with a jump of f that isn't declared, so that steps
# are rejected; and with steps longer than a delay, whose earlier values are guessed from the step before
def parts():
    kept, same, calls = pack._ROOM, [], []
    g = lambda t, y, Z: np.sin(np.array([3.0, 7.0]) * t)
    for lags, tf, tol in [([0.5, 1.1], 6.0, 1e-6), ([0.02, 0.3], 12.0, 1e-2)]:
        two = []
        for room in (1, 1 << 20):
            pack._ROOM, calls = room, []
            f = lambda t, y, Z: (calls.append(float(t)), np.array([-9 * y[0] + 0.5 * Z[0][1] + 5 * (t % 0.7 > 0.3), y[0] - 4 * Z[1][0] - y[1]]))[1]
            s = pack.solve(f, lags, np.array([0.0, 1.0]), 0.0, tf, 2, tol, tol, events=(g, [0, 0], [0, 1]), max_step=1.0)
            two.append([p.tobytes() for p in s.parts] + [s.steps, s.failed, s.f_calls, calls])
        same.append(two[0] == two[1] and s.failed > 20)
    pack._ROOM = kept
    return same


row("a run in parts", parts, lambda: [True, True])


# deval's values are those the kernel gave f: the same doubles, on the right side of the jump at 1
def same():
    seen = []
    s = pack.solve(lambda t, y, Z: (seen.append((float(t), Z[0].copy())), np.array([-Z[0][0]]))[1], [1.0], np.array([1.0]), 0.0, 4.0, 1, y0=np.array([2.0]))
    # (while t - 1 is in the steps done before the one f is called for)
    seen = [(t - 1, z) for t, z in seen if t > 2.5 and (t - 1) not in (0.0, 1.0, 2.0, 3.0)]
    y = s.at(np.array([t for t, _ in seen]))[0]
    return len(seen) > 5, np.array_equal(y, np.array([z for _, z in seen]))


row("the same earlier values", same, lambda: (True, True))


# every point where a derivative up to the third may jump is a mesh point, however many there are
def mesh():
    lags = np.sqrt(np.arange(2, 26))
    sums = {0.0}
    for _ in range(3):
        sums |= {a + b for a in sums for b in lags}
    s = pack.solve(lambda t, y, Z: np.ones(1), lags, np.ones(1), 0.0, 10.0, 1, y0=np.zeros(1))
    x, sums = s.mesh()[0], np.array([p for p in sums if p <= 10])
    near = x[np.clip(np.searchsorted(x, sums), 1, len(x) - 1)[:, None] - [1, 0]]
    return len(sums) > 1024, bool(np.all(np.min(np.abs(near - sums[:, None]), axis=1) < 1e-13))


row("many breaks", mesh, lambda: (True, True))

# MATLAB's side.  y = 1 - t to 1, then t^2/2 - 2t + 3/2; continued from y = 1 at t = 0.75, where y was 1/4
for name, code, said in [
    ("an event ends a run, another goes on", "o = ddeset('Events', @(t,y,Z) deal(y - 0.25, 1, 0)); s = dde23(@(t,y,Z) -Z, 1, 1, [0 5], o); "
     "r = dde23(@(t,y,Z) -Z, 1, s, [s.x(end) 1.5], ddeset('InitialY', 1)); "
     "fprintf('%.5f ', s.xe, s.ye, s.ie, r.y(end), deval(r, [0.5 s.x(end) 1.5]))",
     lambda: digits([0.75, 0.25, 1, 0.375, 0.5, 1, 0.375])),
    ("directions", "s = dde23(@(t,y,Z) [y(2);-y(1)], [], [0;1], [0 10], ddeset('Events',@(t,y,Z) deal([y(1);y(2)],[0;0],[1;-1]),'RelTol',1e-6,'AbsT',1e-7)); fprintf('%.4f ', s.xe); fprintf('%d ', s.ie)",
     lambda: "%.4f " * 4 % tuple(np.pi * np.array([0, 0.5, 2, 2.5])) + "1 2 1 2"),
    ("deval", "s = dde23(@(t,y,Z) -Z, int8(1), single([1;2]), [0 2]); [y, p] = deval(s, [0.5; 1.5], 2); fprintf('%.5f ', y, p); disp(class(s.y)); disp(size(deval(s, [])))",
     lambda: "1.00000 -0.75000 -2.00000 -1.00000 single\n     2     0"),
    ("a declared jump", "s = dde23(@(t,y,Z) t >= 0.35, 1, 0, [0 1], ddeset('Jumps', 0.35)); fprintf('%.14f', s.y(end))", lambda: "%.14f" % 0.65),
    ("a pole", "s = dde23(@(t,y,Z) y^2, 1, 1, [0 5]); fprintf('%.2f', s.x(end))",
     lambda: "Warning: dde23: at t = 1.00127 the step size fell below the spacing of the numbers there, so the tolerances cannot be met; the solution so far is returned.\n1.00"),
    ("an error in the function", "try, dde23(@(t,y,Z) error('my:id','boo'), 1, 1, [0 5]), catch e, disp(e.identifier), end", lambda: "my:id"),
    ("a run inside a run", "g = @(t) deval(dde23(@(t,y,Z) -Z, 1, 1, [0 1]), 0.5); s = dde23(@(t,y,Z) -g(t)*Z, 1, 1, [0 1]); fprintf('%.6f', s.y(end))", lambda: "0.500000"),
    ("no delays", "s = dde23(@(t,y,Z) -y, [], 1, [0 1], ddeset('RelTol',1e-9,'AbsTol',1e-10)); fprintf('%.6f', s.y(end))", lambda: "%.6f" % np.exp(-1)),
    *((c, "try, dde23(%s), catch e, disp(e.message), end" % c, (lambda m: lambda: m)(m)) for c, m in [
        ("@(t,y,Z) y, 0, 1, [0 2]", "dde23: the delays must be positive and finite."),
        ("@(t,y,Z) y, 1, 1, [2 0]", "dde23: tspan must be increasing, t0 < tf."),
        ("@(t,y,Z) y, 1, NaN, [0 2]", "dde23: the initial value must be finite."),
        ("@(t,y,Z) [y y], 1, 1, [0 2]", "dde23: the DDE function must return a column vector of length 1."),
        ("@(t,y,Z) 1, 1, 0, [0 5], ddeset('Events',@(t,y,Z) deal(y-2,t>1,0))", "dde23: isterminal and direction of the event function must not change during a run in Sagebrush."),
        ("@(t,y,Z) y, 1, 1, [0 1], odeset('Mass',1)", "ddeset: unrecognized property name 'Mass'."),
        ("@(t,y,Z) y, 1", "Not enough input arguments."),
    ]),
    ("options", "o = ddeset(ddeset('RelTol',1e-5,'STATS','on'), ddeset('relt',1e-7)); fprintf('%g %s %g %d', o.RelTol, o.Stats, ddeget(o,'maxs',7), isempty(ddeget([],'Jumps')))",
     lambda: "1e-07 on 7 1"),
]:
    row(name, lambda: matlab(code), said)


# a call that starts is never refused halfway: the bound is raised until it starts, and then it must end
def need():
    r, ran = np.random.default_rng(3), 0
    for n, m, e, room, most, jumps in [(1, 1, 0, 1, 50, 0), (1, 3, 1, 9000, 1024, 0), (2, 0, 7, 65536, 1, 0), (5, 20, 3, 100, 30000, 0), (1, 45, 0, 100, 60000, 0),
                                       (30, 1, 0, 18000, 4000, 900), (9000, 1, 2, 40000, 50, 0), (700, 2, 0, 300000, 50, 0), (700, 0, 10, 400000, 50, 0), (40, 3, 1, 40000, 50, 0), (1, 0, 15, 65536, 1, 0)]:
        state, numbers = [None] * 6 + [np.zeros(2)], np.zeros(9)
        f = lambda X: np.ones(n)
        g = lambda X: np.sin(X[0, 0] * np.arange(2.0, e + 2) * (1e3 if e == 10 else 1))
        given = np.stack([r.uniform(0, 3, jumps), np.ones(jumps)], 1).reshape(-1).copy() if jumps else None
        for part in range(3):
            # (a small part after a large one, whose steps it holds)
            room = room if part % 2 == 0 else 100
            # (a call that fails gives up its instance, so that this part runs in a new one, not in what an earlier one grew to)
            try:
                _algos.call("delays", "dde", (), (1,))
            except SystemError:
                pass
            got, bound = None, 3e5
            while got is None:
                _skltree._test_bound(int(bound))
                bound *= 1.1
                arrays = (np.linspace(0.02, 1, m) ** 1.5, np.ones(1) * 1e-3, *state[:6], np.zeros(n), None, given, *((np.zeros(e), np.zeros(e)) if e else (None, None)))
                numbers_ = (n, 0.0, 3.0, 1e-3, 0, 0.01 if n < 1000 else 0.2, float("nan"), room, most, *state[6].tolist(), *numbers[1:].tolist(), 0)
                admitted = False
                try:
                    _algos.room("delays", "dde", [0 if a is None else a.size for a in arrays], numbers_)
                    admitted = True
                    got = _algos.call("delays", "dde", arrays, numbers_, (f, f, g))
                except MemoryError:
                    if admitted:
                        return "refused after the start: %s" % ((n, m, e, part),)
                finally:
                    _skltree._test_bound(None)
            ran += 1
            if type(got) is int or got[7][0] != 6:
                break
            *state, numbers = got
    return "refused after the start 0, enough of them %s" % (ran >= 18)


row("need", need, lambda: "refused after the start 0, enough of them True")
