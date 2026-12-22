"""solve_ivp's solver classes stepped by hand: the state y and y_old as the
caller sees, changes and replaces them between steps (#20280), and a
derivative with an extra dimension for the implicit ones (#20282). Where
Sagebrush differs on purpose, see test/scipy-ivp-state.test.ts."""
import sys
import numpy as np
from scipy.integrate import BDF, DOP853, RK23, RK45, Radau, solve_ivp
from _check import check

sys.tracebacklimit = 0
SOLVERS = RK23, RK45, DOP853, Radau, BDF


def row(name, f):
    """f's exact part printed, its numbers checked."""
    try:
        exact, numbers = f()
    except Exception as e:
        print(name, "!!", type(e).__name__, e)
        return
    print(name, exact)
    a = np.asarray(numbers)
    check(name, a.real, 1e-9, 1e-12)
    if np.iscomplexobj(a):
        check(name + " imag", a.imag, 1e-9, 1e-12)


for M in SOLVERS:
    N = M.__name__

    def new(steps, y0=(1.0, 2.0)):
        s = M(lambda t, y: -y, 0.0, np.array(y0), 1.0)
        for _ in range(steps):
            s.step()
        return s

    def issue():
        s = M(lambda t, y: 0 * y, 0.0, [1.0], 1.0)
        s.y[0] = 2.0
        s.step()
        return s.status, [*s.y, s.t]
    row(N + " issue", issue)

    def identity():
        s = new(1)
        a, kept = s.y, s.y.copy()
        same = s.y is a
        s.step()
        # (the array read before the step keeps its values, and is y_old now)
        return (same, a is s.y, getattr(s, "y_old", a) is a, bool((a == kept).all()), s.y.dtype, type(s.y).__name__), s.y
    row(N + " identity", identity)

    for steps in (0, 1, 2):
        def edit():
            s = new(steps)
            s.y[1] = -5.0
            s.step()
            return s.status, [*s.y, s.t]
        row("%s edit after %d" % (N, steps), edit)

    def twice():
        s = new(1)
        s.y *= 2
        s.step()
        s.y += 1
        s.step()
        return s.status, [*s.y, s.t]
    row(N + " in place", twice)
    # (SciPy's Radau fails for one number assigned to a state of two)
    for what, v in (("array", np.array([5.0, 6.0])), ("ints", np.array([5, 6])), ("float32", np.array([5, 6], np.float32)),
                    ("one", np.array([7.0])))[:3 if M is Radau else 4]:
        def assign():
            s = new(1)
            s.y = v
            s.step()
            return (s.status, v.tolist()), [*s.y, s.t]
        row("%s assign %s" % (N, what), assign)

    def replaced():
        s = new(1)
        v = np.array([5.0, 6.0])
        s.y = v
        return s.y is v, s.y
    row(N + " assigned is", replaced)

    def edited_dense():
        s = new(2)
        s.y[0] = 9.0
        return None, s.dense_output()((s.t + s.t_old) / 2)
    row(N + " dense after an edit", edited_dense)

    def run():
        s = new(0)
        while s.status == "running":
            s.y[0] = 1.0
            s.step()
        return s.status, [*s.y, s.t]
    row(N + " held", run)

    def empty():
        s = new(0, ())
        s.step()
        return (s.status, s.y.shape), s.y
    row(N + " empty", empty)
    if M is not BDF:
        def old():
            s = new(2)
            s.y_old[0] = 9.0
            return None, s.dense_output()((s.t + s.t_old) / 2)
        row(N + " y_old edited", old)
        print(N, "y_old at first", new(0).y_old)
    if M is not Radau:
        def nan():
            s = new(1)
            s.y[0] = np.nan
            message = s.step()
            return (message, s.status, np.isnan(s.y).tolist()), s.y[1:]
        row(N + " nan", nan)

        def cplx():
            s = new(1, (1 + 0j, 2))
            s.y[0] = 1j
            s.step()
            return s.y.dtype, s.y
        row(N + " complex", cplx)
for M in (RK23, RK45, DOP853):
    def assign_long():
        s = M(lambda t, y: -y, 0.0, [1.0, 2.0], 1.0)
        s.y = np.array([1.0, 2.0, 3.0])
        s.step()
        return None, s.y
    row(M.__name__ + " assign long", assign_long)

FORMS = {"nested": lambda t, y: [-y], "column": lambda t, y: (-y)[:, None], "deep": lambda t, y: [[-y]],
         "matrix": lambda t, y: np.outer(y, y) / 4, "scalar": lambda t, y: -y[0]}
for M in SOLVERS:
    for form, f in FORMS.items():
        for n in (1, 2, 3):
            # (a shape no solver takes gets NumPy's or LAPACK's words for it, not always the same)
            if M is BDF and form != "scalar" or n > 1 and (form == "matrix" or form == "deep" and M is Radau):
                continue
            J = {} if M not in (Radau, BDF) else {"jac": -np.eye(n)}
            for kw in ({}, {"first_step": 0.1}):
                def solve():
                    r = solve_ivp(f, [0, 1], np.arange(1.0, n + 1), method=M, **J, **kw)
                    return (r.status, r.nfev, r.nlu, r.y.shape), r.y
                row("%s %s %d %s" % (M.__name__, form, n, len(kw)), solve)
