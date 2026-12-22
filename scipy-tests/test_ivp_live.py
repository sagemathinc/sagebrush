"""The solver state is one live array (#20280), and derivatives with extra axes (#20282).

SciPy's solvers keep their state in an array that user code may change: through s.y between steps, in a subclass's
step, or in place inside fun and inside an event. The next step starts from the changed values.
"""
import copy
import warnings

import numpy as np
from scipy.integrate import BDF, DOP853, RK23, RK45, DenseOutput, OdeSolver, Radau, ode, solve_ivp

warnings.simplefilter("ignore")
SOLVERS = (RK45, RK23, DOP853, Radau, BDF)


def r(v):
    return (np.round(np.asarray(v), 6) + 0.0).tolist()


def show(name, f):
    try:
        print(name, f())
    except Exception as e:
        print(name, type(e).__name__, e)


def new(c, fun=lambda t, y: -y, y0=(1.0,)):
    return c(fun, 0.0, list(y0), 1.0)


# ---- writes to s.y
for c in SOLVERS:
    nm = c.__name__

    def write(how, before=1, fun=lambda t, y: -y, y0=(1.0,)):
        s = new(c, fun, y0)
        for _ in range(before):
            s.step()
        how(s)
        s.step()
        return r(s.t), r(s.y), s.nfev

    def item(s):
        s.y[0] = 5.0

    def replace(s):
        s.y = np.array([5.0])

    def integers(s):
        s.y = np.array([5])

    def scaled(s):
        s.y *= 2

    def view(s):
        s.y[:] = [1.0, 2.0, 3.0]

    show(nm + " item", lambda: write(item))
    show(nm + " before the first step", lambda: write(item, 0))
    show(nm + " replaced", lambda: write(replace))
    show(nm + " integers", lambda: write(integers))
    show(nm + " in-place product", lambda: write(scaled))
    show(nm + " all items", lambda: write(view, 1, lambda t, y: -y, (1.0, 1.0, 1.0)))
    show(nm + " zero derivative", lambda: write(item, 0, lambda t, y: 0 * y))
    show(nm + " f returns y", lambda: write(item, 1, lambda t, y: y))
    show(nm + " f returns y, replaced", lambda: write(replace, 1, lambda t, y: y))

    def nan():
        s = new(c)
        s.step()
        s.y[0] = np.nan
        return s.step(), s.status

    show(nm + " nan", nan)

    def identity():
        s = new(c)
        s.step()
        a, b = s.y, s.y.copy()
        s.step()
        return s.y is s.y, a is s.y, r(a) == r(b)

    show(nm + " one object per step", identity)

    def caller():
        y0 = np.array([1.0, 2.0])
        s = c(lambda t, y: -y, 0.0, y0, 1.0)
        y0[0] = 50.0
        s.step()
        return r(s.y), r(y0)

    show(nm + " the caller's y0", caller)

for c in (RK45, RK23, DOP853):
    def complex_state():
        s = new(c, lambda t, y: 1j * y, (1 + 0j,))
        s.step()
        s.y[0] = 2j
        s.step()
        return r(s.t), r(s.y.real), r(s.y.imag)

    show(c.__name__ + " complex", complex_state)

    def dense():
        s = new(c)
        s.step()
        s.step()
        m = (s.t + s.t_old) / 2
        a = r(s.dense_output()(m))
        s.y[0] = 9.0
        b = r(s.dense_output()(m))
        s.y_old[0] = 9.0
        return a, b, r(s.dense_output()(m))

    show(c.__name__ + " dense output", dense)

# ---- a derivative that is the state itself, or a view of it, changes with it
for c in (RK45, RK23, DOP853, Radau):
    for nm, f in (("y", lambda t, y: y), ("y[::-1]", lambda t, y: y[::-1]), ("y.ravel()", lambda t, y: y.ravel()),
                  ("copy", lambda t, y: y[::-1].copy())):
        def viewed():
            s = c(f, 0.0, [1.0, 0.5], 2.0)
            s.step()
            s.y[0] = 5.0
            s.step()
            v = c(f, 0.0, [1.0, 0.5], 2.0, vectorized=True)
            v.step()
            return r(s.t), r(s.y), r(v.y)

        show("%s f returns %s" % (c.__name__, nm), viewed)


def copied():
    s = RK45(lambda t, y: y, 0.0, [1.0, 0.5], 3.0)
    s.step()
    d = copy.deepcopy(s)
    for v in (s, d):
        while v.status == "running":
            v.step()
    return r(s.y), r(d.y)


show("deepcopy", copied)


# ---- fun and events that change y in place
def clamp(t, y):
    y[0] = max(y[0], 0.0)
    return [-3.0, y[0]]


def clamp_all(t, y):
    y[y < 0.5] = 0.5
    return -y


def floor_event(t, y):
    y[0] = max(y[0], 0.6)
    return y[0] - 0.1


def sets_event(t, y):
    y[0] = 7.0
    return 1.0


for m in ("RK45", "RK23", "DOP853", "Radau", "BDF"):
    for nm, f, y0 in (("clamp", clamp, [1.0, 0.0]), ("clamp all", clamp_all, [1.0, 2.0])):
        def solved():
            q = solve_ivp(f, [0, 1], y0, method=m)
            d = solve_ivp(f, [0, 1], y0, method=m, t_eval=[0, 0.5, 1], dense_output=True)
            return q.nfev, r(q.y[:, -1]), r(d.y), r(d.sol(0.3)), y0

        show("%s fun: %s" % (m, nm), solved)
    # (without Radau's floor: its later steps are near the rounding of t)
    if m != "Radau":
        show(m + " event: floor", lambda: r(solve_ivp(lambda t, y: -y, [0, 1], [1.0], method=m, events=floor_event).y))

    def sets():
        y0 = np.array([1.0])
        a = solve_ivp(lambda t, y: -y, [0, 1], y0, method=m, events=sets_event).y
        b = solve_ivp(lambda t, y: -y, [0, 1], [1.0], method=m, events=sets_event).y
        return r(a), r(y0), r(b)

    show(m + " event: sets", sets)

# (the first state reported is the caller's y0; an event at the start gets the caller's array)
for m in ("RK45", "DOP853", "Radau", "BDF"):
    for y0 in ([-1.0, 2.0], np.array([-1.0, 2.0]), np.array([-1, 2]), np.array([-1, 2], dtype=np.float32)):
        def start():
            q = solve_ivp(clamp, [0, 1], y0, method=m)
            return r(q.y[:, 0]), r(q.y[:, -1]), q.nfev, r(y0)

        show("%s start: clamp" % m, start)


def half_event(t, y):
    y[0] = 0.5
    return 1.0


for y0 in (np.array([1, 2]), np.array([1.0, 2.0])):
    show("start: event", lambda: (lambda q: (q.nfev, r(q.y[:, -1]), r(y0)))(
        solve_ivp(lambda t, y: -y, [0, 1], y0, events=half_event)))

# (vode and lsoda keep what the first call of f changes, and nothing later)
for name in ("dopri5", "dop853", "vode", "lsoda"):
    def first():
        q = ode(clamp).set_integrator(name)
        q.set_initial_value([-1.0, 2.0])
        return np.round([q.integrate(t).tolist() for t in (0.25, 0.5)], 4).tolist()

    show("ode %s start: clamp" % name, first)

for name in ("dopri5", "dop853", "vode"):
    for nm, f, y0 in (("clamp", clamp, [1.0, 0.0]), ("clamp all", clamp_all, [1.0, 2.0])):
        def integrated():
            q = ode(f).set_integrator(name)
            q.set_initial_value(y0)
            return np.round([q.integrate(t).tolist() for t in (0.25, 0.5, 0.75, 1.0)], 4).tolist()

        show("ode %s: %s" % (name, nm), integrated)


# ---- subclasses
class Floor(RK45):
    def _step_impl(self):
        q = super()._step_impl()
        self.y[0] = max(self.y[0], 0.6)
        return q


class FloorStep(RK23):
    def step(self):
        q = super().step()
        np.maximum(self.y, 0.6, out=self.y)
        return q


class Euler(OdeSolver):
    def __init__(self, fun, t0, y0, t_bound, vectorized=False, h=0.25, **extra):
        super().__init__(fun, t0, y0, t_bound, vectorized)
        self.h = h

    def _step_impl(self):
        t = min(self.t + self.h, self.t_bound)
        self.y_old = self.y
        self.y = self.y + (t - self.t) * self.fun(self.t, self.y)
        self.t = t
        return True, None


class Line(DenseOutput):
    def __init__(self, t_old, t, a, b):
        super().__init__(t_old, t)
        self.a, self.b = a, b

    def _call_impl(self, t):
        x = (t - self.t_old) / (self.t - self.t_old)
        return self.a + (self.b - self.a) * x if x.ndim == 0 else self.a[:, None] + (self.b - self.a)[:, None] * x


class EulerDense(Euler):
    def _dense_output_impl(self):
        return Line(self.t_old, self.t, self.y_old, self.y)


class Mixed(RK45):
    def _dense_output_impl(self):
        if self.t < 0.5:
            return Line(self.t_old, self.t, self.y_old, self.y)
        return super()._dense_output_impl()


class Kept(Euler):
    @property
    def y(self):
        return self._kept

    @y.setter
    def y(self, v):
        self._kept = np.array(v)


for c in (Floor, FloorStep, Euler, EulerDense, Mixed, Kept):
    show(c.__name__, lambda: (lambda q: (r(q.t), r(q.y), q.nfev))(
        solve_ivp(lambda t, y: -y, [0, 1], [1.0, 2.0], method=c)))
    show(c.__name__ + " dense", lambda: (lambda q: (r(q.y), r(q.sol(0.3)), r(q.sol([0.9, 0.1, 0.3]))))(
        solve_ivp(lambda t, y: -y, [0, 1], [1.0, 2.0], method=c, dense_output=True, t_eval=[0.1, 0.2, 0.9])))

# ---- derivatives with extra axes, with a Jacobian given
for m in ("Radau", "BDF"):
    for n in (1, 2):
        for nm, f in (("[-y]", lambda t, y: [-y]), ("[[-y]]", lambda t, y: [[-y]]),
                      ("column", lambda t, y: -np.asarray(y)[:, None])):
            for jn, jac in (("constant", (-np.eye(n)).tolist()), ("callable", lambda t, y: -np.eye(len(y))),
                            ("half", (-0.5 * np.eye(n)).tolist())):
                def nested():
                    q = solve_ivp(f, [0, 1], [1.0] * n, method=m, jac=jac)
                    return q.success, r(q.y[:, -1]), q.nfev, q.njev, q.nlu

                show("%s n=%d %s, %s jac:" % (m, n, nm, jn), nested)
