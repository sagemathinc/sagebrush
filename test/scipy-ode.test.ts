import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// scipy.integrate.ode: SciPy's class interface to its ODE integrators. Sagebrush integrates with embedded Runge-Kutta
// pairs under each integrator's tolerances, so the numbers are checked within tolerance: against exact solutions,
// and against SciPy 1.18's own results (the Lotka-Volterra values, from CPython). The return codes, warnings and
// errors are SciPy's exactly.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });
const close = (got: number, want: number, rel: number, what: string) =>
  assert.ok(Math.abs(got - want) <= rel * Math.abs(want), `${what}: ${got} is not within ${rel} of ${want}`);

test("each integrator, stepped with integrate(r.t + dt), against exact solutions and SciPy's values", () => {
  const out = py(`
import json, math
from scipy.integrate import ode
res = {}
for name, kw in (("vode", {}), ("vode", {"method": "bdf"}), ("lsoda", {}), ("dopri5", {}), ("dop853", {})):
    key = name + ("-bdf" if kw else "")
    r = ode(lambda t, y, k: [-k * y[0]]).set_integrator(name, **kw)
    r.set_initial_value(2.0, 0.0).set_f_params(0.5)
    while r.successful() and r.t < 3.99:
        r.integrate(r.t + 0.25)
    osc = ode(lambda t, y: [y[1], -y[0]]).set_integrator(name, **kw).set_initial_value([1.0, 0.0], 0.0)
    osc.integrate(math.pi)
    lv = ode(lambda t, y, a, b: [a * y[0] - y[0] * y[1], -b * y[1] + y[0] * y[1]]).set_integrator(name, **kw)
    lv.set_initial_value([1.0, 0.5], 0.0).set_f_params(1.1, 0.4)
    for _ in range(5):
        lv.integrate(lv.t + 2.0)
    res[key] = [r.t, r.y.tolist(), osc.y.tolist(), lv.t, lv.y.tolist(), r.successful(), r.get_return_code(), type(r.y).__name__]
print(json.dumps(res))
`);
  const res = JSON.parse(out);
  const codes: Record<string, number> = { vode: 2, "vode-bdf": 2, lsoda: 2, dopri5: 1, dop853: 1 };
  for (const [k, [t, y, osc, tl, lv, ok, code, typ]] of Object.entries(res) as any) {
    assert.equal(t, 4.0, k);
    close(y[0], 2 * Math.exp(-2), 1e-5, `${k} decay`);
    close(osc[0], -1, 1e-5, `${k} cos(pi)`);
    assert.ok(Math.abs(osc[1]) < 1e-5, `${k} -sin(pi)`);
    // (SciPy's vode for this system: 0.55551689, 0.36591570; its integrators differ among themselves by about 2e-5)
    assert.equal(tl, 10.0);
    close(lv[0], 0.55551689, 1e-4, `${k} prey`);
    close(lv[1], 0.3659157, 1e-4, `${k} predators`);
    assert.deepEqual([ok, code, typ], [true, codes[k], "ndarray"], k);
  }
});

test("a subclass overrides integrate and set_initial_value and calls ode's, as SciPy's allows", () => {
  const out = py(`
from scipy.integrate import ode
class Logged(ode):
    def __init__(self, f):
        self.seen = []
        ode.__init__(self, f)
        self.set_f_params(None)
    def integrate(self, t, step=0, relax=0):
        ode.integrate(self, t, step, relax)
        self.seen.append(round(self.t, 6))
        return self.y
    def set_initial_value(self, y):
        ode.set_initial_value(self, y, 0.0)
d = Logged(lambda t, y, extra: -0.5 * y)
d.set_initial_value(2.0)
ys = [d.integrate(d.t + 0.5)[0] for _ in range(4)]
print(d.seen, round(ys[-1], 6), d.f_params)
d.set_f_params([1, 2])
print(d.f_params, isinstance(d, ode))
`);
  assert.equal(out, "[0.5, 1.0, 1.5, 2.0] 0.735759 (None,)\n([1, 2],) True\n");
});

test("a stiff method asked for (vode's bdf, lsoda) is said, once per integrate() call, to run on a non-stiff solver", () => {
  const out = py(`
import warnings
from scipy.integrate import ode
for name, kw in (("vode", {"method": "bdf"}), ("lsoda", {}), ("vode", {}), ("dopri5", {}), ("dop853", {})):
    r = ode(lambda t, y: [-y[0]]).set_integrator(name, **kw).set_initial_value([1.0], 0.0)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        r.integrate(0.5)
        r.integrate(1.0)
    print(name, kw, len(w), [x.category.__name__ for x in w][:1], str(w[0].message) if w else "", round(float(r.y[0]), 5))
`);
  assert.equal(out, [
    "vode {'method': 'bdf'} 2 ['RuntimeWarning'] scipy.integrate.ode: vode(method='bdf') is integrated with a non-stiff Runge-Kutta solver in Sagebrush, not SciPy's stiff/multistep method 0.36788",
    "lsoda {} 2 ['RuntimeWarning'] scipy.integrate.ode: lsoda is integrated with a non-stiff Runge-Kutta solver in Sagebrush, not SciPy's stiff/multistep method 0.36788",
    "vode {} 0 []  0.36788",
    "dopri5 {} 0 []  0.36788",
    "dop853 {} 0 []  0.36788",
    "",
  ].join("\n"));
});

test("the options reach the solver: tight rtol and atol give a tight result; max_step with nsteps stops it where they say", () => {
  const out = py(`
import math, warnings
from scipy.integrate import ode
for name in ("vode", "lsoda", "dopri5", "dop853"):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        r = ode(lambda t, y: [-y[0]]).set_integrator(name, rtol=1e-12, atol=1e-14).set_initial_value([1.0], 0.0)
        err = abs(float(r.integrate(4.0)[0]) - math.exp(-4))
        s = ode(lambda t, y: [-y[0]]).set_integrator(name, max_step=0.01, nsteps=10).set_initial_value([1.0], 0.0)
        y = float(s.integrate(1.0)[0])
    budget = [str(x.message) for x in w if x.category is UserWarning]
    print(name, err < 1e-12, round(s.t, 10), s.successful(), s.get_return_code(), len(budget), abs(y - math.exp(-s.t)) < 1e-9)
`);
  // (tight tolerances: errors near 1e-14, never the 1e-8 of the defaults; ten steps of at most 0.01: t = 0.1, a failure)
  assert.equal(out, [
    "vode True 0.1 False -1 1 True",
    "lsoda True 0.1 False -1 1 True",
    "dopri5 True 0.1 False -2 1 True",
    "dop853 True 0.1 False -2 1 True",
    "",
  ].join("\n"));
});

test("the step budget, the return codes and SciPy's warnings and errors", () => {
  const out = py(`
import warnings
from scipy.integrate import ode
for name in ("vode", "lsoda", "dopri5", "dop853"):
    r = ode(lambda t, y: [y[1], -1000 * y[0]]).set_integrator(name, nsteps=5)
    r.set_initial_value([1.0, 0.0], 0)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        r.integrate(10.0)
    print(name, r.successful(), r.get_return_code(), [str(x.message) for x in w], [x.category.__name__ for x in w])
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    r = ode(lambda t, y: -y).set_integrator("dopri5").set_integrator("rk4")
print([str(x.message) for x in w], r.set_initial_value(1.0).integrate(1.0).round(4), r.get_return_code())
for bad in (lambda: ode(None).set_integrator("vode", method="euler"), lambda: ode(None).set_integrator("vode", tol=1)):
    try:
        bad()
    except (ValueError, TypeError) as e:
        print(type(e).__name__, e)
for bad in (lambda: ode(None).set_integrator("zvode"), lambda: ode(lambda t, y: y).set_initial_value(1.0).integrate(1.0, step=True)):
    try:
        bad()
    except NotImplementedError as e:
        print("NotImplementedError", e)
`);
  assert.equal(out, [
    "vode False -1 ['vode: Excess work done on this call. (Perhaps wrong MF.)'] ['UserWarning']",
    "lsoda False -1 [\"scipy.integrate.ode: lsoda is integrated with a non-stiff Runge-Kutta solver in Sagebrush, not SciPy's stiff/multistep method\", 'lsoda: Excess work done on this call (perhaps wrong Dfun type).'] ['RuntimeWarning', 'UserWarning']",
    "dopri5 False -2 ['dopri5: larger nsteps is needed'] ['UserWarning']",
    "dop853 False -2 ['dop853: larger nsteps is needed'] ['UserWarning']",
    "[\"No integrator name match with 'rk4' or is not available.\"] [0.3679] 1",
    "ValueError Unknown integration method euler",
    "TypeError vode.__init__() got an unexpected keyword argument 'tol'. Did you mean 'rtol'?",
    "NotImplementedError scipy.integrate.ode: the zvode integrator is not supported in Sagebrush",
    "NotImplementedError scipy.integrate.ode.integrate: step= and relax= are not supported in Sagebrush",
    "",
  ].join("\n"));
});

test("successive integrate() calls restart the kept solver: the values and f's calls of a new ode per call, bit for bit", () => {
  // (the solver of the last call is kept, its wrapped f and tolerances reused, and restarted with a fresh first step at
  // (r.t, r.y): exactly what a new solver does, so the results are a fresh ode's for each call. set_f_params,
  // set_initial_value and set_integrator drop it, as does a changed y kind or shape)
  const out = py(`
import numpy as np
from scipy.integrate import ode
calls = []
def f(t, y, a):
    calls.append(t)
    return [y[1], -a * y[0] + 0.1 * np.sin(t)]
def kept(name, ts):
    r = ode(f).set_integrator(name).set_initial_value([1.0, 0.0], 0.0).set_f_params(2.0)
    out, same = [], []
    for k, t in enumerate(ts):
        if k == 6:
            r.set_f_params(3.0)
        if k == 9:
            r.set_initial_value(r.y * 0.5, r.t)
        if k == 12:
            r.set_integrator(name, rtol=1e-9)
        before = r._solver
        out.append([v.hex() for v in r.integrate(t).tolist()] + [r.t.hex(), r.get_return_code()])
        same.append(before is not None and before[2] is r._solver[2])
    return out, same
def fresh(name, ts):
    y, t0, a, opts, out = [1.0, 0.0], 0.0, 2.0, {}, []
    for k, t in enumerate(ts):
        if k == 6:
            a = 3.0
        if k == 9:
            y = [v * 0.5 for v in y]
        if k == 12:
            opts = {"rtol": 1e-9}
        r = ode(f).set_integrator(name, **opts).set_initial_value(y, t0).set_f_params(a)
        y, t0 = r.integrate(t).tolist(), t
        out.append([v.hex() for v in y] + [r.t.hex(), r.get_return_code()])
    return out
ts = [0.01, 0.02, 0.5, 0.5, 1.3, 1.0, 0.7, 0.71, 2.0, 2.5, 2.6, 2.4, 3.0, 3.5, -1.0]
for name in ("dopri5", "dop853"):
    del calls[:]
    a, same = kept(name, ts)
    ca = list(calls)
    del calls[:]
    b = fresh(name, ts)
    print(name, a == b, ca == calls, "".join("k" if s else "." for s in same))
`);
  // (a new solver at the first call and at each call after a set_* (calls 6, 9 and 12); kept at every other)
  assert.equal(out, ["dopri5 True True .kkkkk.kk.kk.kk", "dop853 True True .kkkkk.kk.kk.kk", ""].join("\n"));
});

test("the kept solver at the rtol floor: kept at exactly 100 eps, not kept (warning at every call) below it", () => {
  // (an rtol of 100 eps is not raised, so no warning and the solver is kept, as above it; one below is raised to
  // 100 eps with a warning, and that solver is never kept, so each call warns again)
  const out = py(`
import math, warnings
from scipy.integrate import ode
for k in (99, 100, 101):
    r = ode(lambda t, y: [1.0]).set_integrator("dopri5", rtol=[k * math.ulp(1.0)]).set_initial_value([0.0])
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        r.integrate(0.1)
        a = r._solver is not None
        r.integrate(0.2)
    print(k, len(w), a, r._solver is not None, round(r.y[0], 12))
# (the given rtol is converted once per call, by the new solver: an object whose __float__ may be read only twice
# serves two calls)
for name in ("dopri5", "dop853"):
    readings = iter([100 * math.ulp(1.0)] * 2)
    class Tolerance:
        def __float__(self):
            return next(readings)
    r = ode(lambda t, y: [1.0]).set_integrator(name, rtol=Tolerance()).set_initial_value([0.0])
    print(name, round(r.integrate(0.1)[0], 12), round(r.integrate(0.2)[0], 12))
# (whether a solver is kept is decided by the rtol it was made with: one below 100 eps, raised to 100 eps inside f
# during the call, still warns at the next call)
rt = [50 * math.ulp(1.0)]
def f(t, y):
    rt[0] = 1e-6
    return [1.0]
r = ode(f).set_integrator("dopri5", rtol=rt).set_initial_value([0.0])
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    r.integrate(0.1)
    rt[0] = 50 * math.ulp(1.0)
    r.integrate(0.2)
print("changed in f", len(w))
`);
  assert.equal(out, ["99 2 False False 0.2", "100 0 True True 0.2", "101 0 True True 0.2", "dopri5 0.1 0.2",
    "dop853 0.1 0.2", "changed in f 2", ""].join("\n"));
});

test("the kept solver: an option array changed in place, a copy, a nested call and pickling, each as a new ode per call", () => {
  // (an rtol, atol or max_step array changed in place is a change; a copy or a deep copy never shares the solver;
  // a call made from inside f, on the object or a copy of it, never restarts the solver the outer call is using;
  // the object pickles and copies without it. Each line is what master gives)
  const out = py(`
import copy, pickle, warnings
import numpy as np
from scipy.integrate import ode
warnings.simplefilter("ignore")
rt = [1e-3]
r = ode(lambda t, y: y).set_integrator("dopri5", rtol=rt).set_initial_value([1.0], 0.0)
r.integrate(0.01)
rt[0] = 1e-12
print("rtol", abs(r.integrate(4.0)[0] - np.exp(4.0)) < 1e-9)
at = np.array([1e-6])
r = ode(lambda t, y: [1.0]).set_integrator("dopri5", atol=at).set_initial_value([0.0], 0.0)
r.integrate(0.01)
at[0] = -1
try:
    r.integrate(0.02)
    print("atol ok")
except ValueError as e:
    print("atol", e)
ms = np.array(1.0)
r = ode(lambda t, y: [1.0]).set_integrator("dopri5", max_step=ms, nsteps=3).set_initial_value([0.0], 0.0)
r.integrate(0.01)
ms[()] = 0.001
r.integrate(0.02)
print("max_step", r.t < 0.02, r.get_return_code())
p = [1]
r = ode(lambda t, y, p: [p[0]]).set_integrator("dopri5").set_f_params(p).set_initial_value([0.0], 0.0)
r.integrate(0.1)
q = copy.deepcopy(r)
q.f_params[0][0] = 2
print("deepcopy", round(q.integrate(0.2)[0], 12), round(r.integrate(0.2)[0], 12))
box = {}
def g(t, y):
    if box.get("c") is not None and not box.get("done"):
        box["done"] = True
        box["c"].integrate(0.2)
    return [1.0]
r = ode(g).set_integrator("dopri5").set_initial_value([0.0], 0.0)
r.integrate(0.1)
box["c"] = copy.copy(r)
print("nested copy", round(r.integrate(0.3)[0], 12), round(box["c"].y[0], 12), round(r.integrate(0.4)[0], 12))
box2 = {}
def h(t, y):
    if box2.get("r") is not None and not box2.get("done"):
        box2["done"] = True
        box2["r"].integrate(box2["r"].t + 0.05)
    return [1.0]
r = ode(h).set_integrator("dopri5").set_initial_value([0.0], 0.0)
r.integrate(0.1)
box2["r"] = r
print("nested self", round(r.integrate(0.3)[0], 12), round(r.integrate(0.4)[0], 12))
r = ode(lambda t, y: [1.0]).set_integrator("dopri5").set_initial_value([0.0], 0.0)
r.integrate(0.1)
print("pickle state", "_solver" in r.__dict__, "_solver" in r.__getstate__(), "_solver" in copy.copy(r).__dict__)
`);
  assert.equal(out, ["rtol True", "atol `atol` must be positive.", "max_step True -2", "deepcopy 0.3 0.2",
    "nested copy 0.3 0.2 0.4", "nested self 0.3 0.4", "pickle state True False False", ""].join("\n"));
});

test("the kept solver: a subclass's slots kept through copies and pickles, and options compared by value only when plain", () => {
  // (copy, deepcopy and pickle.dumps keep a slotted subclass's slots; an object or string tolerance array, or a
  // number-like max_step whose value can change, is never taken as unchanged, so the solver is built afresh as on
  // master. Each line is what master gives)
  const out = py(`
import copy, pickle, warnings
import numpy as np
from scipy.integrate import ode
warnings.simplefilter("ignore")
def fone(t, y):
    return [1.0]
class Tagged(ode):
    __slots__ = ("tag",)
r = Tagged(fone).set_integrator("dopri5")
r.tag = "trial-7"
r.set_initial_value([0.0], 0.0)
r.integrate(0.1)
print("slots", copy.copy(r).tag, copy.deepcopy(r).tag, type(pickle.dumps(r)).__name__)
class Slotted(ode):
    __slots__ = ("_solver",)
s = Slotted(fone).set_integrator("dopri5").set_initial_value([0.0], 0.0)
s.integrate(0.1)
print("solver slot", type(pickle.dumps(s)).__name__)
for at in (np.array(1e-6, dtype=object), np.array("0.000001", dtype="U8")):
    q = ode(fone).set_integrator("dopri5", atol=at).set_initial_value([0.0], 0.0)
    print("atol", round(q.integrate(0.1)[0], 12), q.get_return_code())
class Cap:
    def __init__(self, v):
        self.v = v
    def __float__(self):
        return float(self.v)
    def __le__(self, o):
        return self.v <= o
    def __lt__(self, o):
        return self.v < o
    def __ge__(self, o):
        return self.v >= o
    def __gt__(self, o):
        return self.v > o
cap = Cap(1.0)
q = ode(fone).set_integrator("dopri5", max_step=cap, nsteps=3).set_initial_value([0.0], 0.0)
q.integrate(0.01)
cap.v = 0.001
q.integrate(0.02)
print("cap", q.t < 0.02, q.get_return_code())
`);
  assert.equal(out, ["slots trial-7 trial-7 bytes", "solver slot bytes", "atol 0.1 1", "atol 0.1 1", "cap True -2", ""].join("\n"));
});

test("what f returns is checked by each integrator's own rule, SciPy's, not solve_ivp's (#5549)", () => {
  const out = py(`
import warnings
import numpy as np
from scipy.integrate import ode
cases = [("surplus", lambda t, y: np.array([1., -2., 0.]), [10., 20.]), ("list", lambda t, y: [1., -2., 0.], [10., 20.]),
         ("2x1", lambda t, y: np.array([[1.], [-2.]]), [10., 20.]), ("2x2", lambda t, y: np.array([[1., 0.], [-2., 0.]]), [10., 20.]),
         ("nan", lambda t, y: np.array([1., -2., np.nan]), [10., 20.]), ("short", lambda t, y: np.array([1.]), [10., 20.]),
         ("scalar", lambda t, y: 1.0, [10., 20.]), ("empty", lambda t, y: np.array([]), [10., 20.]),
         ("n1", lambda t, y: np.float64(3.0), [1.])]
for name in ("dopri5", "dop853", "vode", "lsoda"):
    for what, f, y0 in cases:
        r = ode(f).set_integrator(name).set_initial_value(y0, 0.0)
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", RuntimeWarning)
                got = [round(v, 9) for v in r.integrate(1.0).tolist()]
        except Exception as e:
            got = "%s: %s" % (type(e).__name__, e)
        print(name, what, got)
`);
  // (SciPy 1.18.1's: dopri5 and dop853 use the first n values, in C order, of any shape; vode wants exactly n, lsoda
  // odeint's rule and words. Fewer than n leave SciPy's dopri5 and dop853 reading values never returned: refused)
  const dopri = (name: string) => [
    `${name} surplus [11.0, 18.0]`, `${name} list [11.0, 18.0]`, `${name} 2x1 [11.0, 18.0]`, `${name} 2x2 [11.0, 20.0]`,
    `${name} nan [11.0, 18.0]`,
    `${name} short ValueError: ode: the function returned an array of size 1; dopri5 and dop853 need at least the size of y0, 2`,
    `${name} scalar ValueError: ode: the function returned an array of size 1; dopri5 and dop853 need at least the size of y0, 2`,
    `${name} empty ValueError: ode: the function returned an array of size 0; dopri5 and dop853 need at least the size of y0, 2`,
    `${name} n1 [4.0]`,
  ];
  const vode = "ValueError: DVODE function must return array of length NEQ";
  const size = (k: number) => `RuntimeError: The size of the array returned by func (${k}) does not match the size of y0 (2).`;
  const ndim = "RuntimeError: The array returned by func must be one-dimensional, but got ndim=2.";
  assert.equal(out, [
    ...dopri("dopri5"), ...dopri("dop853"),
    `vode surplus ${vode}`, `vode list ${vode}`, `vode 2x1 ${vode}`, `vode 2x2 ${vode}`, `vode nan ${vode}`, `vode short ${vode}`,
    `vode scalar ${vode}`, `vode empty ${vode}`, "vode n1 [4.0]",
    `lsoda surplus ${size(3)}`, `lsoda list ${size(3)}`, `lsoda 2x1 ${ndim}`, `lsoda 2x2 ${ndim}`, `lsoda nan ${size(3)}`,
    `lsoda short ${size(1)}`, `lsoda scalar ${size(1)}`, `lsoda empty ${size(0)}`, "lsoda n1 [4.0]",
    "",
  ].join("\n"));
});

test("f's return is cast safely and a list of arrays is two-dimensional, under each integrator's rule, as SciPy's", () => {
  const out = py(`
import warnings
import numpy as np
from scipy.integrate import ode
cases = [("c3", lambda t, y: np.array([1+2j, -2+0j, 9+0j]), [10., 20.]), ("c2", lambda t, y: np.array([1+2j, -2+0j]), [10., 20.]),
         ("o3", lambda t, y: np.array([1., -2., 9.], dtype=object), [10., 20.]), ("u3", lambda t, y: np.array(["1.", "-2.", "9."]), [10., 20.]),
         ("c0", lambda t, y: np.array(1+0j), [10.]), ("listarr", lambda t, y: [np.array([1.]), np.array([-2.])], [10., 20.]),
         ("list0d", lambda t, y: [np.array(1.), np.array(-2.)], [10., 20.]), ("ragged", lambda t, y: [1., np.array([-2.])], [10., 20.])]
for name in ("dopri5", "dop853", "vode", "lsoda"):
    for what, f, y0 in cases:
        r = ode(f).set_integrator(name).set_initial_value(y0, 0.0)
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error")
                warnings.simplefilter("ignore", RuntimeWarning)
                got = [round(v, 9) for v in r.integrate(1.0).tolist()]
        except Exception as e:
            got = type(e).__name__ + (": " + str(e) if isinstance(e, TypeError) or "NEQ" in str(e) or "ndim" in str(e) else "")
        print(name, what, got)
`);
  // (SciPy 1.18.1's, for every integrator: a complex, object or string array of any size is refused by the safe cast
  // to float64; a list of one-value arrays is a (2, 1) array, which only dopri5 and dop853 take; a ragged list is a
  // ValueError)
  const cast = (d: string, what = "array data") => `TypeError: Cannot cast ${what} from dtype('${d}') to dtype('float64') according to the rule 'safe'`;
  const rows = (name: string, listarr: string) => [
    `${name} c3 ${cast("complex128")}`, `${name} c2 ${cast("complex128")}`, `${name} o3 ${cast("O")}`, `${name} u3 ${cast("<U3")}`,
    `${name} c0 ${cast("complex128", "scalar")}`, `${name} listarr ${listarr}`, `${name} list0d [11.0, 18.0]`, `${name} ragged ValueError`,
  ];
  assert.equal(out, [
    ...rows("dopri5", "[11.0, 18.0]"), ...rows("dop853", "[11.0, 18.0]"),
    ...rows("vode", "ValueError: DVODE function must return array of length NEQ"),
    ...rows("lsoda", "RuntimeError: The array returned by func must be one-dimensional, but got ndim=2."),
    "",
  ].join("\n"));
});
