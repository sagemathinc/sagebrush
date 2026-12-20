"""Dense implicit solvers against SciPy 1.18.1 with NumPy 2.5.1.

Pin steps and counters where they agree across OpenBLAS kernels. When
roundoff changes the adaptive mesh, compare at common output times.
"""
import sys
import warnings
import numpy as np
from scipy.integrate import BDF, Radau, solve_ivp
from _check import check

sys.tracebacklimit = 0


def values(name, a, tol=2e-7):
    check(name, a.real, tol, 1e-10)
    if np.iscomplexobj(a):
        check(name + " imag", a.imag, tol, 1e-10)


def run(name, method, f, span, y, counts=True, **kw):
    r = solve_ivp(f, span, y, method=method, **kw)
    work = (r.nfev, r.njev, r.nlu) if counts else ()
    print(name, r.status, r.success, r.message, work,
          r.t.shape, r.t.dtype, r.y.shape, r.y.dtype)
    values(name + " t", r.t)
    if name == "relaxation oscillations":
        # After two fast transitions the references differ by up to
        # 6.5e-5 (Radau) or 1.6e-3 (BDF) in the small velocity component.
        values(name + " y", r.y[:, :4])
        values(name + " late", r.y[:, 4:], 7e-5 if method == "Radau" else 2e-3)
    else:
        values(name + " y", r.y)
    return r


def robertson(t, y):
    a, b, c = y
    x = -.04*a + 1e4*b*c
    z = 3e7*b*b
    return [x, -x-z, z]


def vdp(t, y, mu):
    return [y[1], mu*(1-y[0]**2)*y[1] - y[0]]


def jac(t, y, mu):
    return [[0, 1], [-2*mu*y[0]*y[1] - 1, mu*(1-y[0]**2)]]


def cannon(t, y):
    return [y[1], -.5]


def ground(t, y):
    return y[0]


ground.terminal = True
ground.direction = -1


def apex(t, y):
    return y[1]


def lotka(t, y, a, b, c, d):
    x, z = y
    return [a*x - b*x*z, -c*z + d*x*z]


for solver in (Radau, BDF):
    method = solver.__name__
    print(method)
    run("kinetics", method, robertson, [0, 1e5], [1, 0, 0],
        t_eval=np.logspace(-5, 5, 51) if solver is Radau else None)
    run("component atol", method, robertson, [0, 100], [1, 0, 0],
        atol=[1e-8, 1e-12, 1e-8], rtol=1e-6,
        t_eval=np.logspace(-5, 2, 71) if solver is Radau else None)
    # nfev/njev/nlu on Haswell, SkylakeX and Prescott respectively:
    # Radau 2857/98/434, 2868/99/440, 2880/99/436
    # BDF   1888/102/194, 1893/102/194, 1892/102/194
    run("relaxation oscillations", method, vdp, [0, 3000], [2, 0], args=(1000,),
        t_eval=np.arange(0, 3001, 500), counts=False)
    for j in (None, jac):
        run("Van der Pol", solver, vdp, [0, 100], [2, 0], args=(1000,), jac=j)
    A = np.array([[-1000., 999.], [0., -1.]])
    run("constant", method, lambda t, y: A @ y, [0, 1], [0, 1], jac=A)
    calls = []

    def batch(t, y):
        calls.append(y.shape)
        return A @ y

    run("vectorized", method, batch, [0, 1], [0, 1], vectorized=True, jac_sparsity=None)
    print(len(calls), calls.count((2, 2)), calls.count((2, 1)))
    r = run("backwards", method, lambda t, y: -y, [2, 0], [1], first_step=.2,
            max_step=.15, t_eval=[2, 1, 0], dense_output=True)
    values("unsorted", r.sol([0., 1.25, .25, 2., .25]))

    def half(t, y, k):
        return y[0] - 1

    half.terminal = True
    half.direction = -1
    r = run("terminal grid", method, lambda t, y, k: -k*y, [0, 5], [2], args=(.5,),
            t_eval=[0, 1, 2, 3], jac=lambda t, y, k: [[-k]], events=half, dense_output=True)
    values("terminal time", r.t_events[0])
    values("terminal state", r.y_events[0])

    # solve_ivp Examples
    for te in (None, [0, 1, 2, 4, 10]):
        run("decay", method, lambda t, y: -.5*y, [0, 10], [2, 4, 8], t_eval=te)
    for events in (ground, (ground, apex)):
        # Radau 51/1/14, 51/1/14, 58/1/14.
        r = run("cannon", method, cannon, [0, 100], [0, 10], events=events, dense_output=True,
                t_eval=np.arange(40) if solver is Radau else None, counts=solver is BDF)
        for t, y in zip(r.t_events, r.y_events):
            values("event t", t)
            values("event y", y)
        values("apex", r.sol(20))
    r = run("Lotka-Volterra", method, lotka, [0, 15], [10, 5],
            args=(1.5, 1, 3, 1), dense_output=True, t_eval=np.linspace(0, 15, 61))
    values("population", r.sol(np.linspace(0, 15, 300)))

    # The saved first interpolant must survive later changes of order and h.
    # At .125 BDF switches to order 4 on Haswell and Prescott but
    # stays at order 3 on SkylakeX. At .1 all three agree step by step.
    s = solver(lambda t, y: -y, 0., [2, 1], 1., first_step=.01, max_step=.1)
    try:
        s.dense_output()
    except Exception as e:
        print(type(e).__name__, str(e))
    while s.status == "running":
        print(s.step(), s.status, s.nfev, s.njev, s.nlu, getattr(s, "order", None))
        if s.t_old == 0:
            first = s.dense_output()
        values("steps", np.array([s.t_old, s.t, s.step_size]))
        values("state", s.y)
        values("midpoint", s.dense_output()((s.t_old + s.t)/2))
    values("saved", first([.01, .005, 0]))
    try:
        s.step()
    except Exception as e:
        print(type(e).__name__, str(e))

    # Two equal RHS components give exactly zero initial Radau error.
    # The following nonzero error limits the next step's growth.
    # Radau 43/2/8, 43/2/8, 30/1/6.
    run("constant slope", method, lambda t, y: np.ones_like(y), [0, 10], [1, 2],
        t_eval=np.arange(11) if solver is Radau else None, counts=solver is BDF)
    run("too small", method, lambda t, y: 1e20*y, [1, 2], [1])
    run("empty", method, lambda t, y: -y, [0, 1], [])
    run("zero span", method, lambda t, y: -y, [1, 1], [2])
    run("scalar tolerances", method, lambda t, y: -y, [0, 1], [1],
        rtol=np.array([1e-3]), atol=np.array(1e-6))
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        solver(lambda t, y: -y, 0., [1], 1., rtol=0.)
        print([(type(w.message).__name__, str(w.message)) for w in seen])
    for te in ([], [np.nan]):
        r = solve_ivp(lambda t, y: -y, [0, 1], [1], method=method, t_eval=te, dense_output=True)
        print(r.t, r.y)
        try:
            r.sol([])
        except Exception as e:
            print(type(e).__name__, str(e))
    for y, opts in [(np.array(1.), {}), ([[1]], {}), ([np.nan], {}), ([np.inf], {}),
                    ([1], dict(jac=1)), ([1, 2], dict(jac=lambda t, y: [0, 0])),
                    ([1], dict(jac=[[np.inf]])), ([1], dict(jac=[[1j]])),
                    ([1], dict(rtol=np.array([]))), ([1], dict(atol=[1, 2])),
                    ([1], dict(atol=-1)), ([1, 2], dict(rtol=np.array([1e-5, 1e-4]))),
                    ([1, 2], dict(rtol=[1e-5, 1e-4])), ([1], dict(first_step=0)),
                    ([1], dict(first_step=2)), ([1], dict(max_step=0))]:
        try:
            solve_ivp(lambda t, y: -y, [0, 1], y, method=method, **opts)
            print("accepted")
        except Exception as e:
            print(type(e).__name__, str(e))
    for y0, f in (([1], lambda t, y: []), ([1], lambda t, y: np.ones((1, 2))),
                  ([1], lambda t, y: np.ones(2)), ([1, 2], lambda t, y: np.ones((2, 1))),
                  ([1, 2], lambda t, y: 1.), ([1, 2], lambda t, y: np.nan*y), ([1, 2], lambda t, y: np.inf*y)):
        try:
            with np.errstate(invalid="ignore", divide="ignore"):
                solve_ivp(f, [0, 1], y0, method=method)
            print("accepted")
        except Exception as e:
            print(type(e).__name__, str(e))

# Complex vector and flattened matrix from solve_ivp Examples.
A = np.array([[-.25+.14j, 0, .33+.44j], [.25+.58j, -.2+.14j, 0], [0, .2+.4j, -.1+.97j]])
for y in (np.array([10, 20, 30], complex), np.array([2, 3, 4, 5, 6, 7, 9, 34, 78], complex)):
    def deriv(t, z):
        return A @ z if y.size == 3 else (A @ z.reshape(3, 3)).flatten()

    try:
        solve_ivp(deriv, [0, 25], y, method="Radau")
    except Exception as e:
        print(type(e).__name__, str(e))
    run("complex", "BDF", deriv, [0, 25], y, t_eval=np.linspace(0, 25, 101))


# Validation and interpolation depend on the original scalar and array dtypes.
def decay(t, y):
    return -y


for method in ("RK45", "Radau", "BDF"):
    for dtype in (object, np.complex64, complex):
        r = solve_ivp(decay, [0, 1], [1.], method=method, t_eval=np.array([0, 1], dtype))
        print("grid", method, r.t.dtype, r.y.dtype, r.t.tolist())
        values("grid", r.y.astype(complex), 1e-12)

for solver in (Radau, BDF):
    r = solve_ivp(decay, [.7, 1], [1.], method=solver, t_eval=np.array([.7, .71, 1], np.float32))
    print("float32 grid", solver.__name__, r.t.dtype, r.y.dtype, r.t.tolist())
    values("float32 interpolation", r.y, 1e-12)

    for options in (dict(t_eval=np.array([1, 0], np.uint8)), dict(t_eval=np.array([True, False])),
                    dict(atol="1e-3"), dict(atol=["1e-3", "1e-3"]), dict(rtol="1e-3")):
        try:
            solve_ivp(decay, [1, 0], [1.], method=solver, **options)
            print("accepted")
        except Exception as e:
            print(type(e).__name__, str(e))

    s = solver(decay, np.float32(100000), [1.], np.float32(100016))
    for _ in range(3):
        message = s.step()
        print("standalone", message, s.status, type(s.t).__name__, s.nfev, s.njev, s.nlu)
        values("state", s.y, 1e-12)
        if s.status != "running":
            break
        values("time", np.array([s.t, s.step_size]), 1e-12)

    for tol in (0., np.array([0.]), np.float32(-1.), np.array([-1.])):
        for mode in ("ignore", "raise", "warn", "call", "log") if tol == 0 else ("ignore", "raise", "warn"):
            with warnings.catch_warnings(record=True) as seen:
                warnings.simplefilter("always")
                try:
                    with np.errstate(divide=mode, invalid=mode if mode in ("ignore", "raise") else "warn"):
                        print(mode, solver(decay, 0, [1.], 1., rtol=tol).status)
                except Exception as e:
                    print(mode, type(e).__name__, str(e))
                print([(type(w.message).__name__, str(w.message)) for w in seen])

# The magnitude overflows, but neither component is infinite.
z = 1.5e308 + 1.5e308j
r = solve_ivp(lambda t, y: 0*y, [0, 1], [z], method=BDF, jac=[[0.]])
print("finite components", r.success, r.y.dtype, r.y.shape, bool(np.all(r.y == z)), r.nfev, r.njev, r.nlu)
values("zero derivative steps", r.t)
