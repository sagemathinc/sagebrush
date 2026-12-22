import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// scipy.integrate.ode's native Runge-Kutta core (src/runtime/rkode.ts, #12139) against the Python solver it mirrors
// (lib/scipy/integrate.py with _ODE_CORE = "python"), and which runs by default.
const cli = join(__dirname, "../src/cli.js");
const py = (code: string) => execFileSync(process.execPath, [cli, "-c", code], { encoding: "utf8", timeout: 280_000, killSignal: "SIGKILL" });

test("ode: the native core and the Python solver agree bit for bit on every case (results, t, codes, warnings, errors, each call of f, the solver's state)", { timeout: 300_000 }, () => {
  const out = execFileSync(process.execPath, [cli, join(__dirname, "../../test/ode_rk_native_cases.py")], {
    encoding: "utf8", timeout: 280_000, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024,
  });
  const lines = out.trim().split("\n");
  const last = lines.pop()!;
  assert.match(last, /^ok \d+$/);
  assert.equal(lines.length, Number(last.split(" ")[1]));
  for (const line of lines) assert.match(line, /^same /, line);
  // (the cases reach the paths that matter: both tableaus, the step budget, a failed step, f raising, the conversions
  // off the fast paths and their errors, first_step's errors in the restart, options changed in place, re-entry)
  for (const name of ["decay 300 steps", "vdp dop853", "budget nsteps=3", "huge nsteps", "blow-up fails", "overflow to inf",
    "raises at call 7, then continues", "np.float64 list return", "short return (error)", "complex return (error)",
    "first_step exceeds bounds", "non-finite y at restart", "rtol array changed in place", "atol 0, y 0: division by zero",
    "re-entrant f", "delay with growing history", "complex y (python solver)", "infinite derivative", "NaN derivative",
    "atol 0, y 0, dop853"]) {
    assert.ok(lines.some((l) => l.startsWith("same " + name + " ")), name);
  }
});

test("ode: the native core runs by default, for a new solver's steps and for every restart; _ODE_CORE = 'python' runs the Python solver", () => {
  assert.equal(py(`
import numpy as np
from scipy import integrate as I
counts = {"restart": 0, "step": 0}
restart, step = I._RungeKutta._restart, I.OdeSolver.step
def r(self, *a):
    counts["restart"] += 1
    return restart(self, *a)
def s(self):
    counts["step"] += 1
    return step(self)
I._RungeKutta._restart, I.OdeSolver.step = r, s
def run():
    o = I.ode(lambda t, y: -y).set_integrator("dopri5")
    o.set_initial_value(np.array([1.0]), 0.0)
    for k in range(5):
        o.integrate(0.1 * (k + 1))
    return o.y.tobytes().hex()
a = run()
print(I._ODE_CORE, counts)
I._ODE_CORE = "python"
b = run()
print(counts, a == b)
`), "native {'restart': 0, 'step': 0}\n{'restart': 4, 'step': 10} True\n");
});

test("ode: a warning f issues with stacklevel=2 is attributed to one line under the default filter, as the Python solver's (once)", () => {
  assert.equal(py(`
import warnings
from scipy import integrate as I
def f(t, y):
    warnings.warn("RHS diagnostic", RuntimeWarning, stacklevel=2)
    return -y
def run():
    with warnings.catch_warnings(record=True) as w:
        warnings.resetwarnings()
        warnings.simplefilter("default")
        I.__dict__.pop("__warningregistry__", None)
        r = I.ode(f).set_integrator("dopri5").set_initial_value([1.], 0.)
        r.integrate(.1)
        r.integrate(.2)
    return [(x.category.__name__, str(x.message), x.filename.rsplit("/", 1)[-1], x.lineno) for x in w]
a = run()
I._ODE_CORE = "python"
b = run()
print(len(a), a == b)
`), "1 True\n");
});
