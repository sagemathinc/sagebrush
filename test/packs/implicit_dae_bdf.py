# MATLAB's ode15i (engine/algo-implicit-dae-bdf).  No library of Python's has it, so under CPython this program prints what the
# solutions are, from closed forms and from SciPy 1.18.1's solve_ivp at 1e-11 on the systems solved for y' by hand: that is
# implicit_dae_bdf.expected.  Under Sagebrush it prints what ode15i finds.
import contextlib
import io
import math
import numpy as np

try:
    import _matlab as m
except ImportError:
    m = None
    from scipy.integrate import solve_ivp


def show(tag, *numbers):
    print(tag, *["%.5f" % (round(float(x), 5) + 0.0) for x in np.ravel(np.concatenate([np.ravel(x) for x in numbers]))])


if m:
    handle = lambda f: m.Builtin(f, "f")
    vec = lambda y: np.array(y, float).reshape(-1)
    col = lambda y: m._unmat(np.asarray(y, float).reshape(-1, 1))

    def ode15i(F, times, y0, yp0, nargout=2, **options):
        f = handle(lambda k, t, y, yp: col(F(t, vec(y), vec(yp))))
        o = m._B["odeset"].f(1, *[z for a, b in options.items() for z in (m.Char(a), b)])
        got = m._B["ode15i"].f(nargout, f, col(times), col(y0), col(yp0), o)
        return got if nargout == 1 else [np.array(m._mat(g)) for g in got]

    def refused(tag, *a, **k):
        try:
            ode15i(*a, **k)
        except Exception as e:
            print(tag, e.args[0][:len(tag)] == tag)

# Robertson's reactions, index 1, over 4 decades of time
rob = lambda t, y, p: [p[0] + 0.04 * y[0] - 1e4 * y[1] * y[2], p[1] - 0.04 * y[0] + 1e4 * y[1] * y[2] + 3e7 * y[1] ** 2, sum(y) - 1]
def rob_y(t, y, p): return m._unmat(np.array([[0.04, -1e4 * y[2], -1e4 * y[1]], [-0.04, 1e4 * y[2] + 6e7 * y[1], 1e4 * y[1]], [1, 1, 1]]))
rob_p = np.diag([1.0, 1.0, 0.0])
times = [0, 0.4, 4, 40, 400]
if m:
    tight = dict(RelTol=1e-8, AbsTol=1e-11)
    none = np.zeros((0, 0))
    both = handle(lambda k, t, y, p: [rob_y(t, vec(y), vec(p)), m._unmat(rob_p)])
    for tag, more in [("no Jacobian", {}), ("both parts", {"Jacobian": both}), ("dfdy", {"Jacobian": handle(lambda k, t, y, p: [rob_y(t, vec(y), vec(p)), none])}),
                      ("dfdyp", {"Jacobian": m.Cell([none, m._unmat(rob_p)], (1, 2))})]:
        show(tag, ode15i(rob, times, [1, 0, 0], [-0.04, 0.04, 0], **tight, **more)[1][:, [0, 2]])
else:
    g = lambda t, y: [-0.04 * y[0] + 1e4 * y[1] * y[2], 0.04 * y[0] - 1e4 * y[1] * y[2] - 3e7 * y[1] ** 2, 3e7 * y[1] ** 2]
    r = solve_ivp(g, (0, 400), [1, 0, 0], method="Radau", rtol=1e-11, atol=1e-14, t_eval=times).y.T[:, [0, 2]]
    for tag in ("no Jacobian", "both parts", "dfdy", "dfdyp"):
        show(tag, r)

# B (y' - s'(t)) + C (y - s(t)) + (y - s)^3 = 0 (backwards with -B), whose solution is s; B has the rank d
r = np.random.RandomState(3)
for case in range(12):
    n, d = [(1, 1), (2, 1), (3, 2), (5, 3), (8, 8), (12, 4)][case % 6]
    w, c = r.uniform(0.5, 3, n), r.uniform(-2, 2, n)
    U, V = np.linalg.qr(r.normal(size=(n, n)))[0], np.linalg.qr(r.normal(size=(n, n)))[0]
    B = (-1) ** case * U[:, :d] @ V[:, :d].T
    C = U @ np.diag(10 ** r.uniform(-1, 2, n)) @ V.T
    s, ds = (lambda t: c * np.sin(w * t)), (lambda t: c * w * np.cos(w * t))
    t = np.array([0, 0.3, 1, 2]) * (-1) ** case + r.uniform(-1, 1)
    if m:
        k = {"MaxOrder": 3.0} if case % 4 == 1 else {"NormControl": m.Char("on")} if case % 4 == 2 else {}
        y = ode15i(lambda t, y, p: B @ (p - ds(t)) + C @ (y - s(t)) + U @ (V.T @ (y - s(t))) ** 3, t, s(t[0]), ds(t[0]), RelTol=1e-7, AbsTol=1e-7, **k)[1]
        print("case", case, y.shape, "%.0e" % 1e-5 if abs(y - [s(x) for x in t]).max() < 1e-5 else "wrong", end=" ")
    else:
        y = np.array([s(x) for x in t])
        print("case", case, y.shape, "1e-05", end=" ")
    print(["%.3f" % x for x in y[-1, :2]] if abs(y[-1, :2] * 1000 % 1 - 0.5).min() > 0.05 else "near a half")

# events of (cos, -sin): zeros of y1; the third one, upwards, ends the run
if m:
    osc = lambda t, y, p: [p[0] - y[1], p[1] + y[0]]
    ev = lambda values: handle(lambda k, t, y, p: [col(q) for q in values(t, vec(y), vec(p))])
    two = ev(lambda t, y, p: ([y[0], y[0]], [0, 1], [-1, 1]))
    t, y, te, ye, ie = ode15i(osc, [0, 10], [1, 0], [0, -1], 5, Events=two, **tight)
    show("events", te, ye, ie, t[-1])
    # (a terminal event in the first step doesn't end the run)
    t, y, te, ye, ie = ode15i(osc, [0, 1], [1, 0], [0, -1], 5, Events=ev(lambda t, y, p: ([t - 1e-9], [1], [0])), InitialStep=1e-3)
    show("first step", te, ie, t[-1])
    show("p of the event's function", ode15i(osc, [0, 10], [1, 0], [0, -1], 5, Events=ev(lambda t, y, p: ([p[1]], [1], [0])), **tight)[2])
    # deval: values and slopes between the steps, in the last one up to the event
    sol = ode15i(osc, [0, 10], [1, 0], [0, -1], 1, Events=two, **tight)
    x = np.linspace(0, float(m._mat(sol.a[0]["x"])[0, -1]), 7)
    show("deval", *[m._mat(v) for v in m._B["deval"].f(2, sol, col(x))])
    show("rows", len(ode15i(osc, [0, 1], [1, 0], [0, -1], Refine=5.0)[0]) % 5)
    refused("ode15i: the initial values are not consistent", osc, [0, 1], [1, 0], [0, 5])
    refused("ode15i: the equations seem to have index 2 or more", lambda t, y, p: [p[0] - y[1], y[0] - t], [0, 1], [0, 1], [1, 0])
    refused("ode15i: y0 and yp0 must have the same length", osc, [0, 1], [1, 0], [0])
    refused("ode15i: the number of events", osc, [0, 1], [1, 0], [0, -1], Events=ev(lambda t, y, p: ([1.0], [t > 0.5], [0])))
    # y y' = -1/2: y = sqrt(1 - t) ends at t = 1. The run stops there and says so, instead of going on without end
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        t, y = ode15i(lambda t, y, p: y * p + 0.5, [0, 2], [1], [-0.5], RelTol=1e-4)
    said = str(m._B["lastwarn"].f(1))
    print("a solution that ends", "%.2f" % t[-1].item(), "the solution may end there" in said, abs(y[t < 0.99] - np.sqrt(1 - t[t < 0.99])).max() < 1e-2)
else:
    pi = math.pi
    show("events", [pi / 2, 3 * pi / 2], [0, -1, 0, 1], [1, 2], 3 * pi / 2)
    show("first step", 0, 1, 1)
    show("p of the event's function", pi / 2)
    x = np.linspace(0, 3 * pi / 2, 7)
    show("deval", np.cos(x), -np.sin(x), -np.sin(x), -np.cos(x))
    show("rows", 1)
    for tag in ("the initial values are not consistent", "the equations seem to have index 2 or more", "y0 and yp0 must have the same length", "the number of events"):
        print("ode15i: " + tag, True)
    print("a solution that ends", "%.2f" % 1, True, True)

# a call that is let in is never refused later: ten shapes, each under the least bound (in steps of 5 %) that lets it in
halfway = 0
if m:
    import _algos, _skltree

    def F(X):
        calls[0] += 1
        n = (X.size - 1) // 2
        return X[0, 1:n + 1] - np.sin(3 * X[0, 0]) + 0.5 * scale[:n] * X[0, n + 1:]

    zero = np.zeros(1)
    for n, share, jac, events, refine, watched in [(1, 1, 0, 0, 1, 0), (50, 0, 0, 0, 1, 0), (100, 0, 1, 0, 1, 0), (90, 0.5, 1, 0, 1, 0), (70, 1, 1, 0, 1, 0),
                                                   (120, 0, 1, 0, 1, 0), (3, 1, 0, 2000, 1, 0), (3, 0, 0, 0, 5000, 1), (20, 1, 1, 0, 500, 0), (30, 0.5, 2, 5, 1, 0)]:
        scale = (np.arange(n) < share * n).astype(float)

        def J(X):  # (2: one that F contradicts)
            return np.concatenate((np.eye(n).ravel() * (50 if jac == 2 else 1), np.diag(0.5 * scale).ravel(), zero))
        args = ("implicit", "dae-bdf", (np.zeros(n), 0 * scale, np.full(n, 1e-2), np.full(n, 1e-1), None, np.zeros(2 * events) if events else None),
                (0, 0.1, refine, 0, 5, 0, 0.05, 0, jac > 0, 1, watched, 1), (F, J, lambda X: np.sin(9 * X[0, 0]) + np.arange(events), lambda X: zero, lambda X: zero, lambda X: zero))
        bound, got = 1.1e6, None
        while got is None:
            calls = [0]
            _skltree._test_bound(int(bound))
            try:
                got = _algos.call(*args)
            except MemoryError:
                halfway += calls[0] > 0
                bound *= 1.05
            finally:
                _skltree._test_bound(None)
        assert type(got) is tuple and got[0][0] == 0, (n, got)
print("refused after the start:", halfway)
