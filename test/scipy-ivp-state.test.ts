import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Where Sagebrush's solve_ivp solver classes differ from SciPy 1.18.1 on purpose, so that
// scipy-tests/test_ivp_state.py can't compare the two.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `
import numpy as np
from scipy.integrate import BDF, DOP853, RK23, RK45, Radau, solve_ivp
ALL = RK23, RK45, DOP853, Radau, BDF
${code}`], { encoding: "utf8" });

test("a solver copies y0: neither changes the other (SciPy: a float array y0 is the solver's y)", () => {
  assert.equal(py(`
for M in ALL:
    y0 = np.array([1.0, 2.0])
    s = M(lambda t, y: -y, 0.0, y0, 1.0)
    s.y[0] = 7.0
    y0[1] = 9.0
    print(s.y.tolist(), y0.tolist())
`), "[7.0, 2.0] [1.0, 9.0]\n".repeat(5));
});

test("a derivative, Jacobian or event function that changes its y doesn't change the solution (SciPy: it can)", () => {
  assert.equal(py(`
def f(t, y):
    d = -y
    y[:] = 3.0
    return d
def jac(t, y):
    y[:] = 3.0
    return -np.eye(2)
def event(t, y):
    v = y[0] - 10
    y[:] = 5.0
    return v
for M in ALL:
    for given in ((False, True) if M in (Radau, BDF) else (False,)):
        a, b = {}, {}
        if given:
            a, b = {"jac": jac}, {"jac": lambda t, y: -np.eye(2)}
        a, b = (solve_ivp(g, [0, 1], np.array([1.0, 2.0]), method=M, **k) for g, k in ((f, {"events": event, **a}), (lambda t, y: -y, b)))
        print(np.array_equal(a.y, b.y), a.nfev == b.nfev, a.y[:, 0].tolist())
`), "True True [1.0, 2.0]\n".repeat(7));
});

test("a Runge-Kutta dense output keeps its values when y_old is changed later (SciPy: it changes)", () => {
  assert.equal(py(`
for M in (RK23, RK45, DOP853):
    s = M(lambda t, y: -y, 0.0, [1.0, 2.0], 1.0)
    s.step(), s.step()
    d = s.dense_output()
    a = d(s.t).tolist()
    s.y[0] = s.y_old[0] = 9.0
    print(d(s.t).tolist() == a)
`), "True\nTrue\nTrue\n");
});

test("a list or a number assigned to y is read by every solver, a wrong size refused at once", () => {
  assert.equal(py(`
for M in ALL:
    for v in ([5.0, 6.0], 7.0):
        s, r = (M(lambda t, y: -y, 0.0, [1.0, 2.0], 1.0) for _ in range(2))
        s.y, r.y = v, np.full(2, v)
        s.step(), r.step()
        assert s.y.tolist() == r.y.tolist()
    try:
        s.y = [1.0, 2.0, 3.0]
    except ValueError as e:
        print(e, "|")
`), "operands could not be broadcast together with shapes (3,) (2,)  |\n".repeat(5));
});

test("a complex y is refused by a solver started with a real y0 (SciPy: the state becomes complex), and None by all", () => {
  assert.equal(py(`
for M in ALL:
    s = M(lambda t, y: -y, 0.0, [1.0, 2.0], 1.0)
    for v in ([1j, 2], None):
        try:
            s.y = v
        except TypeError as e:
            print(e)
    print(s.y.tolist())
`), "a complex y needs a solver started with a complex y0\na solver's y must be an array of numbers, not None\n[1.0, 2.0]\n".repeat(5));
});

test("BDF given jac takes a one-value derivative with an extra dimension, as Radau does (SciPy: ValueError)", () => {
  assert.equal(py(`
want = solve_ivp(lambda t, y: -y, [0, 1], [1.0], method="BDF", jac=[[-1.0]])
for f in (lambda t, y: [-y], lambda t, y: (-y)[:, None], lambda t, y: [[-y]]):
    r = solve_ivp(f, [0, 1], [1.0], method="BDF", jac=[[-1.0]])
    print(r.success, r.y.shape == want.y.shape, bool(abs(r.y - want.y).max() < 1e-12))
`), "True True True\n".repeat(3));
});
