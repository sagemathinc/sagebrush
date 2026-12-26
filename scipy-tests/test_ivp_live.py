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

# ---- every solver attribute is an ordinary one: a subclass may keep it by a property of its own
for c in SOLVERS:
    for nm in ("y", "y_old", "t"):
        def own():
            k = type("Own", (c,), {nm: property(lambda s: getattr(s, "_own_" + nm),
                                                lambda s, v: setattr(s, "_own_" + nm, v))})
            q = solve_ivp(lambda t, y: -y, (0, 1), [1.0, 2.0], method=k, first_step=0.25, dense_output=True)
            return q.nfev, r(q.y), r(q.sol(0.3))

        show("%s own %s" % (c.__name__, nm), own)

    class Clipped(c):
        y = property(lambda s: s._own_y_, lambda s, v: setattr(s, "_own_y_", np.maximum(v, 0.5)))

    show(c.__name__ + " own y, clipped",
         lambda: r(solve_ivp(lambda t, y: -y, (0, 1), [1.0, 0.4], method=Clipped, first_step=0.5).y))

# ---- the arrays fun got or returned are the solver's own
for c in (RK45, RK23, DOP853):
    nm = c.__name__

    def kept(at):
        a, calls = [], [0]

        def f(t, y):
            calls[0] += 1
            a.append(y)
            if calls[0] == at:
                a[-at + c.n_stages + 1][0] += 1.0
            return [0.0]

        s = c(f, 0.0, [1.0], 1.0, first_step=0.25)
        s.step()
        if not at:
            a[-1][0] = 7.0
        s.step()
        return r(s.y), r(s.y_old)

    show(nm + " kept by fun, written after the step", lambda: kept(0))
    for more in (2, 3, 4):
        show("%s kept by fun, written in call %d of the next step" % (nm, more), lambda: kept(c.n_stages + 1 + more))

    def buffer(shape, vectorized=False):
        b = np.zeros(2)

        def f(t, y):
            y = y.ravel()
            b[0], b[1] = y[1], -y[0] - t
            return b.reshape(shape)

        q = solve_ivp(f, (0, 2), [1.0, 0.0], method=c, dense_output=True, first_step=1.0, rtol=1e-5,
                      vectorized=vectorized)
        return q.nfev, np.round(q.y[:, -1], 5).tolist(), np.round(q.sol(0.7), 5).tolist()

    show(nm + " fun returns one buffer", lambda: buffer((2,)))
    show(nm + " fun returns one buffer, (1, n)", lambda: buffer((1, 2)))
    show(nm + " fun returns one buffer, vectorized", lambda: buffer((2, 1), True))

    def interpolant(how):
        s = c(lambda t, y: y, 0.0, [1.0], 1.0, first_step=0.25)
        s.step()
        how(s)
        return r(s.dense_output()(0.125))

    show(nm + " dense output, y written", lambda: interpolant(lambda s: s.y.__setitem__(0, 5.0)))
    show(nm + " dense output, y replaced", lambda: interpolant(lambda s: setattr(s, "y", np.array([5.0]))))

    def linked():
        s = c(lambda t, y: [0.0], 0.0, [1.0], 1.0, first_step=0.25)
        s.step()
        a = s.y
        s.step()
        d = s.dense_output()
        a[0] = 4.0
        return r(s.y_old), r(d(0.5)), r(d([0.3, 0.5]))

    show(nm + " an interpolant follows y_old", linked)

    def other():
        s = c(lambda t, y: -y, 0.0, [1.0], 1.0, first_step=0.1)
        s.step()
        f = s.fun
        s.fun = lambda t, y: f(t, y) + 3.0
        s.step()
        s.step()
        return r(s.y), s.nfev

    show(nm + " another fun", other)

    def derivative():
        s = c(lambda t, y: -y, 0.0, [1.0, 2.0], 1.0, first_step=0.1)
        s.step()
        f = r(s.f)
        s.f = np.array([1.0, 1.0])
        s.step()
        return f, r(s.y)

    show(nm + " f", derivative)
    for v in (np.array([[2.0]]), [2.0], 2.0, np.array(3.0), np.array([1.0, 2.0]), np.array([])):
        def replaced():
            s = c(lambda t, y: -y, 0.0, [1.0], 1.0, first_step=0.1)
            s.step()
            s.y = v
            s.step()
            return np.shape(s.y), r(s.y), np.shape(s.y_old)

        show("%s y replaced by %r:" % (nm, v), replaced)

    def none():
        s = c(lambda t, y: -y, 0.0, [1.0], 1.0, first_step=0.1)
        s.step()
        s.y = None
        try:
            s.step()
        except TypeError:
            return "TypeError"

    show(nm + " y replaced by None", none)
    for f in (lambda t, y: -y[None], lambda t, y: [-y], lambda t, y: -1.0, lambda t, y: np.array([-1.0])):
        def shapes():
            seen = []
            s = c(lambda t, y: (seen.append(np.shape(y)), f(t, y))[1], 0.0, [1.0, 2.0], 1.0)
            s.step()
            return s.f.shape, sorted(set(seen)), r(s.y)

        show(nm + " shapes", shapes)

for c in SOLVERS:
    for v in (False, True):
        def functions():
            s = c(lambda t, y: y, 0.0, [1.0, 2.0], 1.0, vectorized=v)
            k = s.nfev
            a, b, m = s.fun(0.0, s.y), s.fun_single(0.0, s.y), s.fun_vectorized(0.0, np.eye(2))
            y = s.y
            y[0] = 5.0
            return s.nfev - k, a is y, b is y, r(a), r(b), r(m)

        show("%s fun, fun_single, fun_vectorized, vectorized=%s" % (c.__name__, v), functions)


class InPlace(Euler):
    def _step_impl(self):
        self.y += self.h
        self.t += self.h
        return True, None


class Single(Euler):
    def _step_impl(self):
        self.y = self.y + self.h * self.fun_single(self.t, self.y)
        self.t += self.h
        return True, None


class Vectorized(Euler):
    def _step_impl(self):
        self.y = self.y + self.h * self.fun_vectorized(self.t, self.y[:, None])[:, 0]
        self.t += self.h
        return True, None


class Lists(Euler):
    def _step_impl(self):
        self.y = [v + self.h for v in self.y]
        self.t += self.h
        return True, None


for c in (InPlace, Single, Vectorized, Lists):
    for y0 in ([1.0], np.array([1.0]), np.array([1]), (1.0, 2.0)):
        show("%s %r:" % (c.__name__, y0), lambda: (lambda q: (q.nfev, r(q.y)))(
            solve_ivp(lambda t, y: np.ones_like(y), (0, 1), y0, method=c, h=0.5)))

for name in ("dopri5", "dop853"):
    for step in (0.125, np.float64(0.125)):
        for nm, f in (("y[:, None]", lambda t, y: y[:, None]), ("y[::-1]", lambda t, y: y[::-1]), ("y", lambda t, y: y),
                      ("y[None]", lambda t, y: y[None])):
            show("ode %s returns %s:" % (name, nm), lambda: r(
                ode(f).set_integrator(name, first_step=step).set_initial_value([1.0, 2.0]).integrate(0.125)))


# ---- a mixin after the solver class in the inheritance order keeps its own state and derivative
class Save:
    y_old = property(lambda s: s.prev, lambda s, v: setattr(s, "prev", None if v is None else v.copy()))
class Rules:
    y = property(lambda s: s.state, lambda s, v: setattr(s, "state", np.maximum(v, 0.)))
    fun = property(lambda s: s.f, lambda s, g: setattr(s, "f", lambda t, y: 2 * np.asarray(g(t, y))))
class ScaledEuler(OdeSolver, Rules):
    def _step_impl(self):
        self.y = self.y + .5 * self.fun(self.t, self.y)
        self.t += .5
        return True, None
for c in (RK23, RK45, DOP853):
    s = type("Snapshot", (c, Save), {})(lambda t, y: [1.], 0., [1.], 1., first_step=.5)
    a = s.y
    s.step()
    a[0] = 7.
    print(c.__name__, s.y_old.tolist(), s.dense_output()(.25).round(8).tolist())
for rate in (-2., 1.):
    print(solve_ivp(lambda t, y: [rate], (0, 1), [.5], method=ScaledEuler).y.tolist())
class Twice:
    fun = property(lambda s: s.g, lambda s, g: setattr(s, "g", lambda t, y: 2 * np.asarray(g(t, y))))
class Clip:
    f = property(lambda s: s.kept, lambda s, v: setattr(s, "kept", np.minimum(v, 0.5)))
class Asked:
    def __getattr__(self, name):
        if name.startswith("_") or name == "f":
            raise AttributeError(name)
        return "asked for " + name
for c in (RK23, RK45, DOP853, Radau, BDF):
    s = type("Doubled", (c, Twice), {})(lambda t, y: [1. + t], 0., [1.], 1., first_step=.5)
    s.step()
    print(c.__name__, "a mixin's fun:", r(s.y), s.nfev)
    for bases in ((c, Clip), (Clip, c)) if c is not BDF else ():  # (BDF has no f)
        s = type("Clipped", bases, {})(lambda t, y: [1. + t], 0., [1.], 1., first_step=.5)
        s.step(), s.step()
        print(c.__name__, "a mixin's f:", r(s.y), r(s.f))
    s = type("Asking", (c, Asked), {})(lambda t, y: [1. + t], 0., [1.], 1., first_step=.5)
    s.step()
    print(c.__name__, "a mixin's __getattr__:", s.colour, c is BDF or (r(s.f), s.f is s.f))
    s = c(lambda t, y: [1. + t], 0., [1.], 1., first_step=.5)
    print(c is BDF or s.f is s.f, "y" in vars(s), "fun" in vars(s))
    if c in (RK23, RK45, DOP853):
        s.f = np.array([5.])
        s.step()
        print(c.__name__, "from another f:", r(s.y), r(s.f))
for c in (OdeSolver, RK23, RK45, DOP853, Radau, BDF):
    print(c.__name__, [k for k in ("fun", "t", "t_old", "y", "y_old", "f", "nfev", "status") if hasattr(c, k)])
